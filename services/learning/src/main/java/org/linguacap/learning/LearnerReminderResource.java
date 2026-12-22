package org.linguacap.learning;

import com.fasterxml.jackson.databind.JsonNode;
import io.agroal.api.AgroalDataSource;
import jakarta.inject.Inject;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import java.sql.Connection;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;
import org.linguacap.common.IdentityClient;
import org.linguacap.learning.CardRules.CardRow;
import org.linguacap.learning.CardRules.Plan;
import org.linguacap.learning.CardRules.Summary;

/**
 * Ce qui attend un élève pour les rappels du soir (EVO-062, EVO-064), route interne appelée par Suivi pour le compte de
 * l'élève (non exposée par la passerelle) : cartes du jour, propositions de contrat de son équipe qui attendent sa
 * réponse et série de jours prévus tenus (EVO-066). Le jeu de cartes est lu en base seulement, comme le résumé servi à l'équipe pédagogique : ni recherche de
 * nouvelles sources, ni appel au catalogue, ni écriture. Un compte qui n'est pas élève reçoit 404.
 */
@Path("/v1/internal/learning/reminders")
@Produces(MediaType.APPLICATION_JSON)
public class LearnerReminderResource {
    private static final Logger LOG = Logger.getLogger(LearnerReminderResource.class);

    @Inject Actor actor;
    @Inject IdentityClient identities;
    @Inject CardDeck decks;
    @Inject AgroalDataSource dataSource;

    @GET
    public Reminders reminders() {
        UUID learnerId = actor.id();
        JsonNode me = identities.current(learnerId);
        if (!"learner".equals(me.path("role").asText())) throw HttpError.notFound("Élève introuvable.");
        String languageId = LibraryContent.nullable(me.path("languageId"));
        Instant now = Instant.now();
        CardDeck.Deck deck = decks.stored(learnerId, languageId == null ? LibraryContent.LEGACY_LANGUAGE : languageId, now);
        List<CardRow> active = deck.active();
        Plan plan = CardRules.plan(active, deck.order(), deck.today(), deck.settings(), now, null);
        Summary summary = CardRules.summary(active, plan, deck.today(), deck.streak());
        Awaiting awaiting = awaiting(learnerId);
        StreakRules.Streak streak = planStreak(learnerId);
        return new Reminders(summary.due(), summary.newAvailable(), summary.reviewedToday(), summary.streakDays(),
                summary.total(), awaiting.count(), awaiting.since() == null ? null : awaiting.since().toString(),
                streak.current(), streak.today(),
                new CardsReminder(deck.settings().reminderEnabled(), deck.settings().reminderHour()));
    }

    /** Rappel des cartes réglé par l'élève (EVO-124) : activé ou non, heure de Paris (7 à 21, 18 par défaut). */
    public record CardsReminder(boolean enabled, int hour) {}

    /** Série de jours prévus tenus (EVO-066), pour le rappel « votre série est en jeu ». */
    private StreakRules.Streak planStreak(UUID learnerId) {
        try (Connection connection = dataSource.getConnection()) {
            return StreakResource.read(connection, learnerId, OffsetDateTime.now(), false);
        } catch (SQLException error) {
            LOG.errorf("Learner reminder streak failed (SQLSTATE %s)", error.getSQLState());
            throw HttpError.unavailable("La série est temporairement indisponible.");
        }
    }

    private record Awaiting(int count, OffsetDateTime since) {}

    /** Propositions de l'équipe qui attendent la réponse de l'élève sur un parcours en cours (comme la cloche). */
    private Awaiting awaiting(UUID learnerId) {
        try (Connection connection = dataSource.getConnection();
             var query = connection.prepareStatement("""
                     select count(*), min(c.created_at) from learning.contracts c join learning.paths p on p.id = c.path_id
                     where p.learner_id = ? and p.status = 'active' and c.status = 'pending_learner'
                     """)) {
            query.setObject(1, learnerId);
            try (var rows = query.executeQuery()) {
                rows.next();
                return new Awaiting(rows.getInt(1), rows.getObject(2, OffsetDateTime.class));
            }
        } catch (SQLException error) {
            LOG.errorf("Learner reminder contracts failed (SQLSTATE %s)", error.getSQLState());
            throw HttpError.unavailable("Les contrats sont temporairement indisponibles.");
        }
    }

    /**
     * due : cartes à revoir aujourd'hui ; newAvailable : nouvelles cartes encore possibles ; reviewedToday : révisions
     * du jour du pilote ; streakDays : jours consécutifs avec au moins une révision ; total : cartes du jeu ;
     * contractsAwaiting : propositions de contrat qui attendent sa réponse, la plus ancienne depuis contractsWaitingSince
     * (date ISO, null sans proposition) ; planStreak : jours prévus tenus d'affilée (EVO-066) ; planToday : état du jour
     * (kept, pending, rest).
     */
    public record Reminders(int due, int newAvailable, int reviewedToday, int streakDays, int total, int contractsAwaiting,
                            String contractsWaitingSince, int planStreak, String planToday, CardsReminder cardsReminder) {}
}
