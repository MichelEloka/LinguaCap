package org.linguacap.tracking;

import com.fasterxml.jackson.databind.JsonNode;
import io.agroal.api.AgroalDataSource;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.sql.Connection;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.linguacap.common.Parallel;
import org.linguacap.common.RequestLog;
import org.linguacap.common.ServiceClient;
import org.linguacap.tracking.NotificationFeed.Avis;

/**
 * Rencontres en ligne d'Apprentissage (EVO-137), par le traitement de 15 minutes avec l'acteur technique de Suivi :
 * {@code POST /v1/internal/learning/meetings/remind-due} crée les rencontres régulières à venir et émet les rappels
 * (veille, 15 minutes avant), importés aussitôt comme avis par le même passage. Une indisponibilité est seulement
 * notée : le passage suivant la refait (un rappel déjà émis ne repart pas).
 * <p>
 * EVO-143, même passage de {@code jobs/sync}, juste après {@code remind-due} (aucune tâche planifiée nouvelle) : le lundi
 * à partir de 9 h (heure de Paris), avis hebdomadaire à chaque professeur dont des élèves n'ont aucune rencontre prévue
 * dans les sept prochains jours. Le compte est lu chez Apprentissage pour le compte du professeur
 * ({@code GET /v1/learning/meetings/to-plan}, la règle du bandeau de son accueil). Une fois par professeur et par semaine :
 * vérification retenue dans {@code tracking.reminder_checks} (genre {@code meeting_week}, jour = lundi de la semaine,
 * même sans élève concerné) et identifiant de source fixe ; un passage manqué est rattrapé jusqu'au dimanche ; une
 * source injoignable est réessayée au passage suivant. Rien pour un professeur qui a masqué la catégorie « meeting ».
 */
@ApplicationScoped
class LearningMeetings {
    private static final Logger LOG = Logger.getLogger(LearningMeetings.class);
    static final String WEEKLY_CHECK = MeetingNotices.WEEKLY_KIND;
    static final String TO_PLAN = "/v1/learning/meetings/to-plan";
    /** Professeurs vérifiés par lot, lots par passage, appels simultanés. */
    static final int WEEKLY_BATCH = 25;
    static final int WEEKLY_BATCHES = 4;
    static final int WEEKLY_PARALLEL = 5;

    @Inject ServiceClient services;
    @Inject AgroalDataSource dataSource;

    @ConfigProperty(name = "lingua.services.learning") String learningUrl;

    @FunctionalInterface
    interface SqlWork<T> {
        T run(Connection connection) throws SQLException;
    }

    void remindDue() {
        try {
            ServiceClient.Result result = services.exchange(learningUrl, "/v1/internal/learning/meetings/remind-due", "POST",
                    TrackingSync.SYSTEM, Map.of(), "", "", false, "");
            // 404 : Apprentissage pas encore déployé avec les rencontres.
            if (result.status() != 200 && result.status() != 404) {
                LOG.warnf("Meeting reminders unavailable (HTTP %d)", result.status());
            }
        } catch (RuntimeException error) {
            LOG.warnf("Meeting reminders failed: %s", error.getClass().getSimpleName());
        }
    }

    /** Avis hebdomadaire aux professeurs (EVO-143) ; renvoie le nombre d'avis créés. Une erreur est notée sans bloquer. */
    int weekly(OffsetDateTime now) {
        LocalDate monday = MeetingNotices.weekOf(now);
        if (monday == null) return 0;
        String requestId = RequestLog.active();
        int created = 0;
        try {
            for (int batch = 0; batch < WEEKLY_BATCHES; batch++) {
                List<UUID> teachers = transaction(connection -> weeklyCandidates(connection, monday, WEEKLY_BATCH));
                if (teachers.isEmpty()) break;
                List<Integer> counts = Parallel.map(teachers, teacher -> toPlan(teacher, requestId), WEEKLY_PARALLEL);
                Map<UUID, Integer> checked = new LinkedHashMap<>();
                for (int index = 0; index < teachers.size(); index++) {
                    if (counts.get(index) >= 0) checked.put(teachers.get(index), counts.get(index));
                }
                created += transaction(connection -> weeklyRecord(connection, monday, checked));
                // Une source injoignable : les autres professeurs attendent le passage suivant.
                if (checked.size() < teachers.size()) break;
            }
        } catch (SQLException | RuntimeException error) {
            LOG.warnf("Meeting weekly notices failed: %s", error instanceof SQLException sql ? "SQLSTATE " + sql.getSQLState()
                    : error.getClass().getSimpleName());
        }
        if (created > 0) LOG.infof("Sent %d meeting weekly notices", created);
        return created;
    }

    /** Élèves sans rencontre prévue lus chez Apprentissage pour le compte du professeur (voir {@link #weeklyCount}). */
    private int toPlan(UUID teacher, String requestId) {
        try {
            ServiceClient.Result result = services.exchange(learningUrl, TO_PLAN, "GET", teacher, null, "", "", false, requestId);
            return weeklyCount(result.status(), result.body());
        } catch (RuntimeException error) {
            return -1;
        }
    }

    /**
     * Nombre d'élèves concernés d'après la réponse d'Apprentissage : la liste lue (200) ; 0 si le compte n'est plus
     * professeur ou n'a plus accès (401, 403 : vérifié sans avis) ; -1 sinon (route absente, réponse illisible, service
     * indisponible : nouvel essai au passage suivant).
     */
    static int weeklyCount(int status, JsonNode body) {
        if (status == 401 || status == 403) return 0;
        if (status != 200 || body == null || !body.path("learners").isArray()) return -1;
        return body.path("learners").size();
    }

    /**
     * Professeurs connus du Suivi (référents d'au moins un élève, {@code learner_contacts}) pas encore vérifiés cette
     * semaine et qui n'ont pas masqué les avis des rencontres.
     */
    static List<UUID> weeklyCandidates(Connection connection, LocalDate monday, int limit) throws SQLException {
        List<UUID> teachers = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select distinct c.teacher_id from tracking.learner_contacts c
                where c.teacher_id is not null
                  and not exists (select 1 from tracking.reminder_checks r
                                  where r.recipient_id = c.teacher_id and r.kind = ? and r.day = ?)
                  and not exists (select 1 from tracking.notification_settings n
                                  where n.user_id = c.teacher_id and ? = any(n.muted))
                order by c.teacher_id limit ?
                """)) {
            query.setString(1, WEEKLY_CHECK);
            query.setObject(2, monday);
            query.setString(3, MeetingNotices.CATEGORY);
            query.setInt(4, limit);
            try (var rows = query.executeQuery()) {
                while (rows.next()) teachers.add(rows.getObject(1, UUID.class));
            }
        }
        return teachers;
    }

    /**
     * Retient la vérification de la semaine de chaque professeur (une seule fois) et crée son avis s'il a au moins un
     * élève concerné. Renvoie le nombre d'avis créés.
     */
    static int weeklyRecord(Connection connection, LocalDate monday, Map<UUID, Integer> counts) throws SQLException {
        int created = 0;
        for (Map.Entry<UUID, Integer> entry : counts.entrySet()) {
            Avis avis = MeetingNotices.weekly(entry.getKey(), entry.getValue());
            try (var claim = connection.prepareStatement("""
                    insert into tracking.reminder_checks (recipient_id, kind, day, sent) values (?, ?, ?, ?)
                    on conflict do nothing
                    """)) {
                claim.setObject(1, entry.getKey());
                claim.setString(2, WEEKLY_CHECK);
                claim.setObject(3, monday);
                claim.setBoolean(4, avis != null);
                if (claim.executeUpdate() == 0) continue;
            }
            if (avis != null) {
                created += NotificationFeed.insert(connection, MeetingNotices.weeklySource(entry.getKey(), monday), List.of(avis));
            }
        }
        return created;
    }

    private <T> T transaction(SqlWork<T> work) throws SQLException {
        try (Connection connection = dataSource.getConnection()) {
            connection.setAutoCommit(false);
            try {
                T result = work.run(connection);
                connection.commit();
                return result;
            } catch (SQLException | RuntimeException error) {
                connection.rollback();
                throw error;
            } finally {
                connection.setAutoCommit(true);
            }
        }
    }
}
