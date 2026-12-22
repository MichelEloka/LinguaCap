package org.linguacap.learning;

import io.agroal.api.AgroalDataSource;
import jakarta.inject.Inject;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import java.sql.Connection;
import java.sql.SQLException;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;
import org.linguacap.learning.PathStore.PathRow;
import org.linguacap.learning.PathStore.StepRow;

/**
 * Résumés internes du parcours d'un élève (secret interne, non exposés par la passerelle), lus directement en base :
 * <ul>
 *   <li>{@code GET /v1/internal/learning/follow-summary?learnerId=} : synthèse du suiveur (EVO-022, §7.5 du plan), lue
 *   par Suivi après contrôle du lien actif chez Identités. Liste blanche : objectif, niveau en cours, activités ; ni la
 *   date de session d'examen, ni les notes, ni les contrats ; EVO-137 : rencontres en ligne tenues, date de la dernière
 *   et dernier compte rendu (montrés seulement au suiveur d'un élève de moins de 15 ans).</li>
 *   <li>{@code GET /v1/internal/learning/request-summary?learnerId=} : ce que le professeur voit d'une demande de suivi
 *   (EVO-023, §8.5) : langue, niveau en cours, objectif et rythme ; Identités contrôle l'accès à la demande.</li>
 * </ul>
 * Sans parcours : statut « none » et champs nuls (jamais 404, l'élève peut ne pas avoir commencé).
 */
@Path("/v1/internal/learning")
@Produces(MediaType.APPLICATION_JSON)
public class FollowSummaryResource {
    private static final Logger LOG = Logger.getLogger(FollowSummaryResource.class);

    @Inject Actor actor;
    @Inject PathStore paths;
    @Inject AgroalDataSource dataSource;

    @GET
    @Path("/follow-summary")
    public FollowSummary followSummary(@QueryParam("learnerId") String learnerId) {
        actor.id();
        UUID learner = LearnerAccess.parse(learnerId);
        PathRow path = paths.latest(learner);
        if (path == null) {
            return new FollowSummary(null, null, null, null, null, null, 0, 0, FollowStatus.NONE.code, 0, 0, meetings(learner));
        }
        StepRow current = currentStep(paths.steps(path.id()));
        int[] counts = current == null || current.enrollmentId() == null ? new int[] {0, 0} : activities(current.enrollmentId());
        StreakRules.Streak streak = streak(learner);
        return new FollowSummary(path.languageId(), path.startLevel(), path.targetLevel(), text(path.targetDate()),
                certificate(path), currentLevel(path, current), counts[0], counts[1], status(path).code,
                streak.current(), streak.best(), meetings(learner));
    }

    /**
     * Rencontres en ligne (EVO-137) : nombre de rencontres tenues, date de la dernière et dernier compte rendu ; null
     * sans aucune rencontre. Suivi ne la montre qu'au suiveur d'un élève de moins de 15 ans.
     */
    private MeetingSummary meetings(UUID learnerId) {
        try (Connection connection = dataSource.getConnection();
             var query = connection.prepareStatement("""
                     select count(*) filter (where status = 'held') as held,
                            max(starts_at) filter (where status = 'held') as last_held,
                            (array_agg(report order by starts_at desc) filter (where report is not null and status = 'held'))[1] as report,
                            (array_agg(starts_at order by starts_at desc) filter (where report is not null and status = 'held'))[1] as report_at,
                            count(*) as total
                     from learning.meetings where learner_id = ? and starts_at <= now()
                     """)) {
            query.setObject(1, learnerId);
            try (var rows = query.executeQuery()) {
                if (!rows.next() || rows.getInt("total") == 0) return null;
                return new MeetingSummary(rows.getInt("held"), text(rows.getObject("last_held", java.time.OffsetDateTime.class)),
                        rows.getString("report"), text(rows.getObject("report_at", java.time.OffsetDateTime.class)));
            }
        } catch (SQLException error) {
            // Table absente (Apprentissage plus récent que la base) ou base indisponible : la synthèse se passe de la ligne.
            LOG.warnf("Follow summary meetings unavailable (SQLSTATE %s)", error.getSQLState());
            return null;
        }
    }

    /** Série de jours prévus tenus (EVO-066) : chiffres seulement, sans le détail des jours. */
    private StreakRules.Streak streak(UUID learnerId) {
        try (Connection connection = dataSource.getConnection()) {
            return StreakResource.read(connection, learnerId, java.time.OffsetDateTime.now(), false);
        } catch (SQLException error) {
            LOG.errorf("Follow summary streak failed (SQLSTATE %s)", error.getSQLState());
            throw HttpError.unavailable("La synthèse est temporairement indisponible.");
        }
    }

    @GET
    @Path("/request-summary")
    public RequestSummary requestSummary(@QueryParam("learnerId") String learnerId) {
        actor.id();
        PathRow path = paths.latest(LearnerAccess.parse(learnerId));
        if (path == null) return new RequestSummary(null, FollowStatus.NONE.code, null, null, null, null, null, null);
        StepRow current = currentStep(paths.steps(path.id()));
        return new RequestSummary(path.languageId(), status(path).code, path.startLevel(), currentLevel(path, current),
                path.targetLevel(), text(path.targetDate()), certificate(path), path.weeklyMinutes());
    }

    /** État lisible du parcours : brouillon, en cours, en pause, terminé ou arrêté. */
    enum FollowStatus {
        NONE("none"), DRAFT("draft"), ACTIVE("active"), PAUSED("paused"), COMPLETED("completed"), WITHDRAWN("withdrawn");

        final String code;

        FollowStatus(String code) {
            this.code = code;
        }
    }

    static FollowStatus status(PathRow path) {
        if (path == null) return FollowStatus.NONE;
        return switch (path.status()) {
            case "draft" -> FollowStatus.DRAFT;
            case "active" -> path.pausedAt() != null ? FollowStatus.PAUSED : FollowStatus.ACTIVE;
            case "completed" -> FollowStatus.COMPLETED;
            default -> FollowStatus.WITHDRAWN;
        };
    }

    /** Niveau ouvert ; à défaut le dernier niveau terminé (parcours entre deux niveaux ou terminé). */
    static StepRow currentStep(List<StepRow> steps) {
        StepRow active = steps.stream().filter(step -> "active".equals(step.status())).findFirst().orElse(null);
        if (active != null) return active;
        return steps.stream().filter(step -> "completed".equals(step.status()))
                .max(Comparator.comparingInt(StepRow::rank)).orElse(null);
    }

    /** Niveau en cours : celui du niveau ouvert, le niveau visé d'un parcours terminé, rien pour un brouillon. */
    static String currentLevel(PathRow path, StepRow current) {
        if ("draft".equals(path.status())) return null;
        if ("completed".equals(path.status())) return path.targetLevel();
        return current == null ? null : current.levelCode();
    }

    /** Certificat visé, copie de l'équivalence du catalogue ; null pour un objectif de niveau. */
    private static PathResource.CertificateView certificate(PathRow path) {
        return PathResource.certificateView(path.targetCertificate(), null);
    }

    /**
     * Activités du niveau : faites (terminées, séances écartées comprises) et prévues (séances en vigueur, plus les
     * activités déjà faites ailleurs).
     */
    private int[] activities(UUID enrollmentId) {
        try (Connection connection = dataSource.getConnection();
             var query = connection.prepareStatement("""
                     select count(distinct activity_id) filter (where done), count(distinct activity_id) from (
                         select sa.activity_id, false as done from learning.session_activities sa
                         join learning.sessions s on s.id = sa.session_id
                         where s.enrollment_id = ? and s.superseded_at is null
                         union all
                         select ap.activity_id, true from learning.activity_progress ap
                         join learning.sessions s on s.id = ap.session_id
                         where s.enrollment_id = ? and ap.completed_at is not null
                     ) planned
                     """)) {
            query.setObject(1, enrollmentId);
            query.setObject(2, enrollmentId);
            try (var rows = query.executeQuery()) {
                rows.next();
                return new int[] {rows.getInt(1), rows.getInt(2)};
            }
        } catch (SQLException error) {
            LOG.errorf("Follow summary read failed (SQLSTATE %s)", error.getSQLState());
            throw HttpError.unavailable("Le parcours est temporairement indisponible.");
        }
    }

    private static String text(Object value) {
        return value == null ? null : value.toString();
    }

    /**
     * Synthèse du suiveur. activitiesDone / activitiesPlanned : activités du niveau en cours (faites / prévues) ;
     * status : none | draft | active | paused | completed | withdrawn. languageId : ajout compatible.
     */
    public record FollowSummary(String languageId, String startLevel, String targetLevel, String targetDate,
                                PathResource.CertificateView targetCertificate, String currentLevel, int activitiesDone,
                                int activitiesPlanned, String status, int streakDays, int bestStreak,
                                MeetingSummary meetings) {}

    /** EVO-137 : rencontres tenues, date de la dernière, dernier compte rendu et sa date (ajout compatible). */
    public record MeetingSummary(int held, String lastHeldAt, String lastReport, String lastReportAt) {}

    /** Résumé de l'élève dans une demande de suivi : langue, état, niveaux, objectif et engagement hebdomadaire. */
    public record RequestSummary(String languageId, String status, String startLevel, String currentLevel,
                                 String targetLevel, String targetDate, PathResource.CertificateView targetCertificate,
                                 Integer weeklyMinutes) {}
}
