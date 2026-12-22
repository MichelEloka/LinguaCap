package org.linguacap.tracking;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.inject.Inject;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.MediaType;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.linguacap.common.HttpError;
import org.linguacap.common.ServiceClient;
import org.linguacap.tracking.ExchangeDirectory.FollowLink;
import org.linguacap.tracking.ExchangeRules.Caller;

/**
 * Synthèse d'un élève pour son suiveur (EVO-022) : {@code GET /tracking/followed/{learnerId}}. Réservée au suiveur dont
 * le lien avec l'élève est actif, contrôlé chez Identités à chaque lecture (sans cache) : 403 pour un autre rôle, 404
 * sans lien actif (lien retiré, élève ou suiveur désactivé). Objectif et avancement du niveau lus chez Apprentissage
 * (route interne {@code follow-summary}, appelée seulement après ce contrôle ; indisponible : objectif null, avancement
 * tiré des séances), le reste dans les projections de Suivi ; forme et liste blanche dans {@link FollowerRules}.
 */
@Path("/v1/tracking/followed")
@Produces(MediaType.APPLICATION_JSON)
public class FollowerResource {
    private static final Logger LOG = Logger.getLogger(FollowerResource.class);

    @Inject ExchangeDirectory directory;
    @Inject FollowerStore store;
    @Inject ServiceClient services;

    @ConfigProperty(name = "lingua.services.learning") String learningUrl;

    @GET
    @Path("/{learnerId}")
    public FollowerView view(@PathParam("learnerId") String learnerIdValue) {
        Caller caller = directory.caller();
        if (!caller.follower()) throw HttpError.forbidden("Cette synthèse est réservée aux suiveurs de l’élève.");
        UUID learnerId = FollowerRules.learnerId(learnerIdValue);
        FollowLink link = directory.follow(caller.id(), learnerId);
        if (link == null || !link.active() || !learnerId.equals(link.learnerId()) || !caller.id().equals(link.followerId())) {
            throw HttpError.notFound("Élève introuvable.");
        }
        OffsetDateTime now = OffsetDateTime.now();
        return FollowerRules.view(link, followSummary(caller.id(), learnerId), store.facts(learnerId, caller.id(), now), now,
                store.underFifteen(learnerId));
    }

    /** Synthèse d'Apprentissage, ou null si elle est indisponible (la vue se dégrade sans échouer). */
    private JsonNode followSummary(UUID callerId, UUID learnerId) {
        try {
            var result = services.exchange(learningUrl, "/v1/internal/learning/follow-summary?learnerId=" + learnerId, "GET",
                    callerId, null, "", "", false, "");
            if (result.status() == 200 && result.body() != null && result.body().isObject()) return result.body();
            LOG.warnf("Follow summary unavailable (HTTP %d)", result.status());
        } catch (WebApplicationException error) {
            LOG.warnf("Follow summary unavailable (HTTP %d)", error.getResponse().getStatus());
        }
        return null;
    }

    /**
     * Synthèse servie au suiveur (contrat 1.16.0), liste blanche : élève, objectif, niveau, semaine, 4 semaines, retard,
     * prochaine échéance, compétences, examens blancs, jalons, professeur, fil du suiveur, fraîcheur, série (EVO-066),
     * rencontres en ligne (EVO-137, élève de moins de 15 ans).
     */
    public record FollowerView(LearnerCard learner, Objective objective, Level level, Week week, List<WeekMinutes> weeks,
                               int lateSessions, String nextDueDate, List<Competence> competences, MockExams mockExams,
                               List<Milestone> milestones, Teacher teacher, ThreadInfo thread, Freshness freshness,
                               PlanStreak streak, Meetings meetings) {}

    /**
     * Rencontres en ligne avec le professeur (EVO-137), pour le suiveur d'un élève de moins de 15 ans seulement (null
     * sinon) : rencontres tenues, date de la dernière, dernier compte rendu et sa date.
     */
    public record Meetings(int held, String lastHeldAt, String lastReport, String lastReportAt) {}

    /** Série de jours prévus tenus d'affilée et meilleure série (EVO-066) ; null si Apprentissage ne répond pas. */
    public record PlanStreak(int current, int best) {}

    public record LearnerCard(UUID id, String displayName, String photoUrl, String languageId) {}

    /** examDate : date de session d'examen, non servie par Apprentissage (toujours null). */
    public record Objective(String startLevel, String targetLevel, String targetDate, Certificate targetCertificate,
                            String examDate) {}

    public record Certificate(String name, String issuer, String format, String levelCode) {}

    public record Level(String code, String title, int progressPercent, String status) {}

    public record Week(int minutes, int sessionsDone, int sessionsPlanned, List<DayMinutes> days) {}

    public record DayMinutes(String date, int minutes) {}

    public record WeekMinutes(String weekStart, int minutes) {}

    public record Competence(String competence, int percent) {}

    public record MockExams(int count, MockResult last) {}

    public record MockResult(String family, String levelCode, List<SectionPercent> sections) {}

    public record SectionPercent(String section, int percent) {}

    public record Milestone(String kind, String date, String label) {}

    /**
     * Professeur référent de l'élève ; certificatePending (EVO-142) : il n'a pas encore son titre (mention « Professeur
     * en attente de certificat », comme pour l'élève).
     */
    public record Teacher(String displayName, boolean certificatePending) {}

    public record ThreadInfo(int unread, String lastMessageAt) {}

    public record Freshness(String syncedAt) {}
}
