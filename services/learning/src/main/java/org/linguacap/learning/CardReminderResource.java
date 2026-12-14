package org.linguacap.learning;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.inject.Inject;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;
import org.linguacap.common.IdentityClient;
import org.linguacap.learning.CardRules.CardRow;
import org.linguacap.learning.CardRules.Plan;
import org.linguacap.learning.CardRules.Summary;

/**
 * Cartes du jour d'un élève pour le rappel du soir (EVO-062), route interne appelée par Suivi pour le compte de l'élève
 * (non exposée par la passerelle). Le jeu est lu en base seulement, comme le résumé servi à l'équipe pédagogique : ni
 * recherche de nouvelles sources, ni appel au catalogue, ni écriture. Un compte qui n'est pas élève reçoit 404.
 */
@Path("/v1/internal/learning/cards/today")
@Produces(MediaType.APPLICATION_JSON)
public class CardReminderResource {
    @Inject Actor actor;
    @Inject IdentityClient identities;
    @Inject CardDeck decks;

    @GET
    public Today today() {
        UUID learnerId = actor.id();
        JsonNode me = identities.current(learnerId);
        if (!"learner".equals(me.path("role").asText())) throw HttpError.notFound("Élève introuvable.");
        String languageId = LibraryContent.nullable(me.path("languageId"));
        Instant now = Instant.now();
        CardDeck.Deck deck = decks.stored(learnerId, languageId == null ? LibraryContent.LEGACY_LANGUAGE : languageId, now);
        List<CardRow> active = deck.active();
        Plan plan = CardRules.plan(active, deck.order(), deck.today(), deck.settings(), now, null);
        Summary summary = CardRules.summary(active, plan, deck.today(), deck.streak());
        return new Today(summary.due(), summary.newAvailable(), summary.reviewedToday(), summary.streakDays(), summary.total());
    }

    /**
     * due : cartes à revoir aujourd'hui ; newAvailable : nouvelles cartes encore possibles ; reviewedToday : révisions
     * du jour du pilote ; streakDays : jours consécutifs avec au moins une révision ; total : cartes du jeu.
     */
    public record Today(int due, int newAvailable, int reviewedToday, int streakDays, int total) {}
}
