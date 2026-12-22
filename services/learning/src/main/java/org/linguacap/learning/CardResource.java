package org.linguacap.learning;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Predicate;
import java.util.stream.Collectors;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;
import org.linguacap.common.IdentityClient;
import org.linguacap.common.ServiceClient;
import org.linguacap.learning.CardRules.Access;
import org.linguacap.learning.CardRules.CardRow;
import org.linguacap.learning.CardRules.LevelCount;
import org.linguacap.learning.CardRules.Plan;
import org.linguacap.learning.CardRules.Settings;
import org.linguacap.learning.CardRules.Summary;

/**
 * Cartes de révision (EVO-047) : jeu de cartes de l'élève tiré du lexique des modules qu'il a commencés et des mots
 * de son carnet qui ont une traduction, répétition espacée au jour du pilote, cartes du jour dans la révision de chaque
 * module (première étape, 15 cartes au plus, durée du créneau inchangée) et page « Mes cartes ». L'élève seul révise,
 * suspend et règle ses cartes ; son professeur référent, son correcteur désigné et l'administration lisent son résumé
 * (lecture seule, droit décidé par Identités). Aucune carte n'entre dans les résultats, le contrat ni les durées, et
 * aucun événement n'est émis.
 */
@Path("/v1/learning")
@Produces(MediaType.APPLICATION_JSON)
public class CardResource {
    @Inject Actor actor;
    @Inject IdentityClient identities;
    @Inject ServiceClient services;
    @Inject CardDeck decks;
    @Inject CardStore store;
    @Inject CineStore notebook;

    @ConfigProperty(name = "lingua.services.identity")
    String identityUrl;

    /**
     * Cartes du jour, dans l'ordre de présentation et les plafonds de l'élève, avec le résumé de son jeu (complété à
     * la lecture). context=session&sessionId= : révision de module d'une séance de l'élève, cartes de ce module
     * d'abord (15 au plus) ; context=deck (défaut) : page « Mes cartes ».
     */
    @GET
    @Path("/cards")
    public CardQueue cards(@QueryParam("context") String context, @QueryParam("sessionId") String sessionId,
                           @QueryParam("limit") String limit) {
        UUID learnerId = actor.id();
        boolean session = "session".equals(CardRules.context(context));
        int size = CardRules.limit(limit, session);
        boolean timed = !session && (limit == null || limit.isBlank());
        UUID revisionId = session ? id(sessionId, "Indique la séance de la révision (sessionId).", true) : null;
        String languageId = learnerLanguage(learnerId);
        Predicate<CardRow> focus = null;
        if (session) {
            CardStore.Revision revision = store.revision(revisionId);
            if (revision == null || !learnerId.equals(revision.learnerId())) throw HttpError.notFound("Séance introuvable.");
            Set<String> prefixes = revision.moduleIds().stream()
                    .map(moduleId -> CardRules.modulePrefix(revision.levelCode(), moduleId)).collect(Collectors.toSet());
            focus = card -> CardRules.LEXICON.equals(card.sourceKind())
                    && prefixes.stream().anyMatch(prefix -> card.sourceRef().startsWith(prefix));
        }
        Instant now = Instant.now();
        CardDeck.Deck deck = decks.deck(learnerId, languageId, now, true);
        List<CardRow> active = deck.active();
        Map<String, Long> order = deck.order();
        Plan all = CardRules.plan(active, order, deck.today(), deck.settings(), now, null);
        Plan served = session ? CardRules.plan(active, order, deck.today(), deck.settings(), now, focus) : all;
        // EVO-124 : séance minutée de « Mes cartes » (sans limit) : nombre de cartes tiré de la durée médiane d'une carte.
        CardRules.SessionPlan plan = timed ? CardRules.session(deck.settings().sessionMinutes(),
                deck.settings().sessionMinutes() == null ? List.of() : store.recentDurations(learnerId)) : null;
        if (plan != null) size = plan.cards();
        List<CardRow> cards = store.converted(learnerId, served.cards().subList(0, Math.min(size, served.cards().size())));
        return new CardQueue(CardRules.day(now).toString(), CardRules.summary(active, all, deck.today(), deck.streak()),
                decks.views(learnerId, cards, deck.contents(), now, deck.settings()), plan);
    }

    /**
     * Résumé du jeu : l'élève (jeu complété à la lecture), ou en lecture seule son professeur référent, son correcteur
     * désigné ou l'administration (?learnerId=) ; taux de réussite des 30 derniers jours et cartes par niveau.
     */
    @GET
    @Path("/cards/summary")
    public CardStats summary(@QueryParam("learnerId") String requestedLearnerId) {
        UUID callerId = actor.id();
        UUID learnerId = requestedLearnerId == null ? callerId : LearnerAccess.parse(requestedLearnerId);
        Instant now = Instant.now();
        CardDeck.Deck deck = learnerId.equals(callerId)
                ? decks.deck(callerId, learnerLanguage(callerId), now, true)
                : decks.stored(learnerId, staffLanguage(callerId, learnerId), now);
        List<CardRow> active = deck.active();
        Plan plan = CardRules.plan(active, deck.order(), deck.today(), deck.settings(), now, null);
        int[] retention = store.retention(learnerId, now.minus(Duration.ofDays(30)));
        return new CardStats(CardRules.summary(active, plan, deck.today(), deck.streak()),
                CardRules.retention(retention[0], retention[1]), CardRules.byLevel(active));
    }

    @GET
    @Path("/cards/settings")
    public Settings settings() {
        UUID learnerId = actor.id();
        String languageId = learnerLanguage(learnerId);
        return CardDeck.effective(store.snapshot(learnerId, languageId, Instant.now()));
    }

    /**
     * Réglages : 0 à 30 nouvelles cartes par jour, 20 à 200 révisions par jour, au moins une face ; EVO-124 : durée de
     * séance, ordres, exigence, rappel, son et exemples. Un champ absent garde sa valeur.
     */
    @PUT
    @Path("/cards/settings")
    @Consumes(MediaType.APPLICATION_JSON)
    public Settings saveSettings(JsonNode request) {
        UUID learnerId = actor.id();
        String languageId = learnerLanguage(learnerId);
        if (request == null || !request.isObject()) throw HttpError.badRequest("Indique les réglages des cartes.");
        Settings current = CardDeck.effective(store.snapshot(learnerId, languageId, Instant.now()));
        return store.saveSettings(learnerId, CardRules.update(current, request));
    }

    /**
     * Note d'une carte : again, hard, good ou easy. clientId rend la révision idempotente ; 600 révisions par jour au
     * plus (409) ; carte d'un autre élève : 404 ; membre de l'équipe pédagogique : 403.
     */
    @POST
    @Path("/cards/{cardId}/review")
    @Consumes(MediaType.APPLICATION_JSON)
    public CardResult review(@PathParam("cardId") String cardId, ReviewRequest request) {
        UUID callerId = actor.id();
        UUID id = id(cardId, "Carte introuvable.", false);
        if (request == null || request.grade() == null || !CardRules.GRADES.contains(request.grade())) {
            throw HttpError.badRequest("Note invalide : again, hard, good ou easy.");
        }
        String context = CardRules.context(request.context());
        UUID sessionId = null;
        if (request.sessionId() != null) {
            if (!"session".equals(context)) throw HttpError.badRequest("sessionId accompagne context=session.");
            sessionId = uuid(request.sessionId(), "sessionId invalide.");
        }
        UUID clientId = request.clientId() == null ? null : uuid(request.clientId(), "clientId invalide.");
        Integer durationMs = CardRules.duration(request.durationMs());
        Instant now = Instant.now();
        CardStore.Reviewed reviewed = store.review(callerId, id, request.grade(), context, sessionId, durationMs,
                clientId, now);
        if (reviewed == null) throw refusal(callerId);
        return result(callerId, reviewed.card(), now);
    }

    /** « Ne plus montrer » : la carte sort des files et des comptes jusqu'à sa réactivation. */
    @POST
    @Path("/cards/{cardId}/suspend")
    public CardResult suspend(@PathParam("cardId") String cardId) {
        UUID callerId = actor.id();
        CardRow card = store.suspend(callerId, id(cardId, "Carte introuvable.", false));
        if (card == null) throw refusal(callerId);
        return result(callerId, card, Instant.now());
    }

    /** Réactive une carte suspendue par l'élève (409 pour une carte retirée du cours ou du carnet). */
    @POST
    @Path("/cards/{cardId}/unsuspend")
    public CardResult unsuspend(@PathParam("cardId") String cardId) {
        UUID callerId = actor.id();
        CardRow card = store.unsuspend(callerId, id(cardId, "Carte introuvable.", false));
        if (card == null) throw refusal(callerId);
        return result(callerId, card, Instant.now());
    }

    /** Carte mise à jour (avec son contenu) et résumé du jeu après l'action. */
    private CardResult result(UUID learnerId, CardRow card, Instant now) {
        CardDeck.Deck deck = decks.deck(learnerId, card.languageId(), now, false);
        List<CardRow> active = deck.active();
        Plan plan = CardRules.plan(active, deck.order(), deck.today(), deck.settings(), now, null);
        return new CardResult(decks.views(learnerId, List.of(card), deck.contents(), now, deck.settings()).get(0),
                CardRules.summary(active, plan, deck.today(), deck.streak()));
    }

    /** Langue de l'élève appelant (allemand pour un compte antérieur au choix de la langue) ; 403 pour un autre rôle. */
    private String learnerLanguage(UUID callerId) {
        JsonNode me = identities.current(callerId);
        if (!"learner".equals(me.path("role").asText())) {
            throw HttpError.forbidden("Seul l’élève révise et règle ses cartes ; son équipe pédagogique consulte son résumé.");
        }
        String languageId = LibraryContent.nullable(me.path("languageId"));
        return languageId == null ? LibraryContent.LEGACY_LANGUAGE : languageId;
    }

    /**
     * Membre de l'équipe pédagogique de l'élève (référent, professeur de son école (EVO-098), correcteur désigné avec
     * la permission Correction, administration), décidé par Identités ; langue de l'élève lue chez Identités pour tous
     * sauf le correcteur désigné, qui la lit dans son parcours.
     */
    private String staffLanguage(UUID callerId, UUID learnerId) {
        JsonNode right = null;
        for (JsonNode item : services.request(identityUrl, "/v1/internal/identity/graders", "POST", callerId,
                Map.of("learnerIds", List.of(learnerId)))) {
            if (learnerId.toString().equals(item.path("learnerId").asText())) right = item;
        }
        Access access = CardRules.summaryReader(false, null, right == null ? null : right.path("canGrade").asBoolean());
        if (access == Access.NOT_FOUND) throw HttpError.notFound("Élève introuvable.");
        if (access != Access.STAFF_READ) {
            throw HttpError.forbidden("Seuls l’élève, ses professeurs, son correcteur désigné et l’administration"
                    + " consultent ses cartes.");
        }
        LearnerAccess.Staff staff = LearnerAccess.staff(callerId,
                "admin".equals(identities.current(callerId).path("role").asText()), right);
        String languageId = staff.readsLearnerProfile()
                ? LibraryContent.nullable(identities.learner(callerId, learnerId).path("languageId"))
                : notebook.pathLanguage(learnerId);
        return languageId == null ? LibraryContent.LEGACY_LANGUAGE : languageId;
    }

    /** Carte introuvable pour l'appelant : 404 pour un élève, 403 pour un membre de l'équipe pédagogique. */
    private RuntimeException refusal(UUID callerId) {
        Access access = CardRules.cardAction(false, identities.current(callerId).path("role").asText());
        return access == Access.NOT_FOUND ? HttpError.notFound("Carte introuvable.")
                : HttpError.forbidden("Seul l’élève révise ses cartes ; son équipe pédagogique consulte son résumé.");
    }

    private static UUID id(String value, String message, boolean badRequest) {
        try {
            UUID id = UUID.fromString(value);
            if (id.toString().equalsIgnoreCase(value)) return id;
        } catch (IllegalArgumentException | NullPointerException ignored) {
            // Même réponse pour toutes les formes invalides.
        }
        throw badRequest ? HttpError.badRequest(message) : HttpError.notFound(message);
    }

    private static UUID uuid(String value, String message) {
        return id(value, message, true);
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Formes

    /**
     * day : jour du pilote (Paris, AAAA-MM-JJ) ; cards : file du jour dans l'ordre de présentation ; session : séance
     * minutée de « Mes cartes » (EVO-124), null sans durée réglée ou avec limit.
     */
    public record CardQueue(String day, Summary summary, List<CardView> cards, CardRules.SessionPlan session) {}

    /**
     * Carte servie. state : new, learning, review, relearning (suspended après « Ne plus montrer ») ; dueAt : null pour
     * une carte nouvelle ; word, article (der, die, das ou null), plural, partOfSpeech, translation (traduction du
     * lexique, ou note de l'élève pour un mot du carnet ; word et translation vides pour une carte dont la source a
     * disparu), translationEn (traduction anglaise du lexique, EVO-070, ou null), example ; audio : segment du son de
     * lexique (url null si Médias ne l'a pas fournie, ou sans jeton de l'élève), null sans son ; next (ajout au plan) :
     * issue de chaque note, null pour une carte suspendue.
     */
    public record CardView(UUID id, String facet, String state, String dueAt, int intervalDays, CardSource source,
                           String word, String article, String plural, String partOfSpeech, String translation,
                           String translationEn, String example, LexiconContent.LexiconAudio audio, CardOutcomes next) {}

    /**
     * Source : kind lexicon (levelCode, moduleId, moduleTitle, entryId) ou word (wordId, avec l'entrée de lexique à
     * laquelle le mot se rattache le cas échéant).
     */
    public record CardSource(String kind, String levelCode, String moduleId, String moduleTitle, String entryId,
                             UUID wordId) {}

    public record CardOutcomes(CardOutcome again, CardOutcome hard, CardOutcome good, CardOutcome easy) {}

    /** Issue d'une note : état, prochaine échéance et intervalle (0 pendant les étapes). */
    public record CardOutcome(String state, String dueAt, int intervalDays) {}

    public record CardResult(CardView card, Summary summary) {}

    /**
     * retention30d : part des révisions des 30 derniers jours notées autrement que « À revoir » (0 à 1), null sans
     * révision ; byLevel : levelCode null pour les mots du carnet.
     */
    public record CardStats(Summary summary, Double retention30d, List<LevelCount> byLevel) {}

    /** grade : again, hard, good ou easy ; context : session ou deck (défaut) ; sessionId avec session seulement. */
    public record ReviewRequest(String grade, Integer durationMs, String context, String sessionId, String clientId) {}

}
