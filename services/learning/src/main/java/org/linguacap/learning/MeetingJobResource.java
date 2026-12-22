package org.linguacap.learning;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.common.Actor;
import org.linguacap.learning.MeetingStore.MeetingRow;
import org.linguacap.learning.MeetingStore.SeriesRow;

/**
 * Rencontres en ligne (EVO-137), par le traitement de Suivi (toutes les 15 minutes, secret interne, non exposé par la
 * passerelle) : {@code POST /v1/internal/learning/meetings/remind-due} → { created, reminded }.
 * <ul>
 *   <li>rencontres régulières des séries actives créées jusqu'à huit semaines à l'avance ;</li>
 *   <li>rappels : la veille (à partir de 18 h, heure de Paris) et dans les 20 minutes avant le début, un événement
 *   {@code learning.meeting_reminder} par rencontre et par rappel (reminder day | soon, hasLink), dont Suivi fait les
 *   avis de l'élève et du professeur (et leurs notifications push). Une série suspendue ou arrêtée ne rappelle rien.</li>
 * </ul>
 */
@Path("/v1/internal/learning/meetings")
@Produces(MediaType.APPLICATION_JSON)
public class MeetingJobResource {
    private static final Logger LOG = Logger.getLogger(MeetingJobResource.class);
    static final int BATCH = 200;

    @Inject Actor actor;
    @Inject MeetingStore store;

    @POST
    @Path("/remind-due")
    @Consumes(MediaType.APPLICATION_JSON)
    public Report remindDue(JsonNode body) {
        actor.id();
        OffsetDateTime now = OffsetDateTime.now();
        int created = store.transaction("top up meetings", connection -> {
            int count = 0;
            LocalDate before = now.atZoneSameInstant(MeetingRules.ZONE).toLocalDate().plusDays(MeetingRules.HORIZON_DAYS);
            for (SeriesRow row : MeetingStore.dueForTopUp(connection, before, BATCH)) {
                count += MeetingResource.topUp(connection, row, now);
            }
            return count;
        });
        int reminded = store.transaction("remind meetings", connection -> {
            int count = 0;
            Map<UUID, SeriesRow> series = new HashMap<>();
            for (MeetingRow row : MeetingStore.remindable(connection, now, BATCH)) {
                String reminder = row.remindedSoonAt() == null && MeetingRules.soonReminderDue(row.startsAt(), now) ? "soon"
                        : row.remindedDayAt() == null && MeetingRules.dayReminderDue(row.startsAt(), now) ? "day" : null;
                if (reminder == null) continue;
                SeriesRow of = series.get(row.seriesId());
                if (of == null) {
                    of = MeetingStore.series(connection, row.seriesId());
                    if (of != null) series.put(of.id(), of);
                }
                boolean hasLink = row.link() != null || of != null && of.link() != null;
                MeetingStore.reminded(connection, row.id(), reminder);
                MeetingStore.emit(connection, "learning.meeting_reminder", row.id(), row.learnerId(),
                        MeetingStore.data(row, null).put("reminder", reminder).put("hasLink", hasLink));
                count++;
            }
            return count;
        });
        if (created + reminded > 0) LOG.infof("Meetings created: %d, reminded: %d", created, reminded);
        return new Report(created, reminded);
    }

    public record Report(int created, int reminded) {}
}
