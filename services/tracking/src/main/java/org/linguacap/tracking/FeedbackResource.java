package org.linguacap.tracking;

import com.fasterxml.jackson.annotation.JsonProperty;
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
import jakarta.ws.rs.core.Response;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.linguacap.common.HttpError;
import org.linguacap.common.IdentityClient;
import org.linguacap.tracking.ExchangeRules.Caller;
import org.linguacap.tracking.ExchangeStore.Person;
import org.linguacap.tracking.FeedbackStore.FeedbackRow;
import org.linguacap.tracking.FeedbackStore.RatingRow;
import org.linguacap.tracking.FeedbackStore.ReplyRow;
import org.linguacap.tracking.ReportResource.PersonView;

/**
 * Avis et notes (EVO-091). Tout compte donne son avis sur LinguaKarl ou une fonctionnalité, note les contenus qu'il suit
 * et répond, de loin en loin, à « Recommanderiez-vous LinguaKarl ? » ; le serveur décide des invitations à noter, sur tous
 * les appareils. L'administration seule (tout administrateur, sans droit délégable) lit la boîte de réception, répond,
 * marque « traité » et suit les indicateurs ; l'auteur lit les réponses signées « L'équipe LinguaKarl » dans « Mes
 * retours ». Indépendant des avis des testeurs (EVO-058) et des signalements (EVO-048).
 */
@Path("/v1/feedback")
@Produces(MediaType.APPLICATION_JSON)
public class FeedbackResource {
    @Inject ExchangeDirectory directory;
    @Inject FeedbackStore store;
    @Inject ExchangeStore exchanges;
    @Inject TestAccountClient testAccounts;

    /** Première invitation à la note de recommandation : N jours après la première visite (14 par défaut). */
    @ConfigProperty(name = "lingua.feedback.nps-first-days", defaultValue = "14") int npsFirstDays;

    // --- Utilisateur ------------------------------------------------------------------------------------------------

    /** « Mes retours » : ses notes, ses avis avec les réponses de l'équipe, la note de recommandation. */
    @GET
    @Path("/me")
    public MyFeedback me() {
        Caller caller = directory.caller();
        List<RatingView> ratings = store.ratingsOf(caller.id(), FeedbackRules.MY_RATINGS_LIMIT).stream()
                .map(FeedbackResource::rating).toList();
        List<FeedbackRow> rows = store.mine(caller.id(), FeedbackRules.MY_ITEMS_LIMIT);
        List<FeedbackItem> items = items(rows, false);
        OffsetDateTime last = store.lastNps(caller.id());
        return new MyFeedback(ratings, items,
                new NpsStatus(FeedbackRules.NPS_ROLES.contains(caller.role()), MessageResource.instant(last)));
    }

    /**
     * Avis sur LinguaKarl (app) ou une fonctionnalité (feature, rubrique de son profil ou commune) : 201, ou 200 et le même
     * avis si clientId est rejoué ; 409 au-delà de 5 avis par jour.
     */
    @POST
    @Consumes(MediaType.APPLICATION_JSON)
    public Response create(FeedbackRequest request) {
        Caller caller = directory.caller();
        String role = FeedbackRules.authorRole(caller.role());
        if (request == null) throw HttpError.badRequest("Écrivez votre avis (1 000 caractères au plus).");
        String kind = FeedbackRules.requestKind(request.kind());
        String area = FeedbackRules.areaFor(kind, role, request.area());
        String screen = FeedbackRules.screen(request.screen());
        String text = FeedbackRules.text(request.text());
        UUID clientId = ExchangeRules.clientId(request.clientId());
        FeedbackStore.Created created = store.create(new FeedbackStore.NewFeedback(caller.id(), role, testAccount(), kind,
                area, screen, text, clientId), OffsetDateTime.now());
        return Response.status(created.replay() ? Response.Status.OK : Response.Status.CREATED)
                .entity(item(created.item(), false)).build();
    }

    /**
     * Note d'un contenu ou d'une fonctionnalité, une par compte, modifiable : contenu (400), droit de noter (403), requête
     * (400), puis 409 au-delà de 100 écritures par jour.
     */
    @PUT
    @Path("/ratings/{targetKind}/{targetRef}")
    @Consumes(MediaType.APPLICATION_JSON)
    public RatingView rate(@PathParam("targetKind") String targetKind, @PathParam("targetRef") String targetRef,
                           RatingRequest request) {
        Caller caller = directory.caller();
        RatingRequest body = request == null ? new RatingRequest(null, null, null, null, null, null, null) : request;
        FeedbackStore.NewRating rating = FeedbackRules.newRating(caller.id(), caller.role(), testAccount(), targetKind,
                targetRef, body.title(), body.levelCode(), body.languageId(), body.trackVersionId(), body.rating(),
                body.reasons(), body.comment());
        return rating(store.saveRating(rating, OffsetDateTime.now(), npsFirstDays));
    }

    /**
     * Invitation à noter ce contenu, ou à la note de recommandation (nps), décidée par le serveur : {@code ask} la note
     * comme montrée ; jamais 403 (un compte qui ne peut pas noter reçoit {@code ask: false}).
     */
    @POST
    @Path("/prompts")
    @Consumes(MediaType.APPLICATION_JSON)
    public PromptDecision prompt(PromptRequest request) {
        Caller caller = directory.caller();
        String kind = FeedbackRules.promptKind(request == null ? null : request.targetKind());
        String ref = FeedbackRules.NPS.equals(kind) ? null : FeedbackRules.targetRef(kind, request.targetRef());
        // EVO-127 : moment de la demande facultative (fin de module, de séance, de jeu, première utilisation).
        String occasion = FeedbackRules.NPS.equals(kind) ? null : FeedbackRules.occasion(request.occasion());
        if (FeedbackRules.NPS.equals(kind) && request.occasion() != null && !request.occasion().isBlank()) {
            throw HttpError.badRequest("La note de recommandation n’a pas de moment.");
        }
        String game = FeedbackRules.NPS.equals(kind) ? null : FeedbackRules.game(occasion, kind, ref, request.game());
        FeedbackStore.Decision decision = store.claim(caller.id(), caller.role(), kind, ref, occasion, game,
                OffsetDateTime.now(), npsFirstDays);
        return new PromptDecision(decision.ask(), decision.promptKey(), MessageResource.instant(decision.retryAfter()));
    }

    /**
     * « Plus tard » (l'invitation revient dans trois jours ; une demande de fin de séance ou de jeu revient simplement un
     * autre jour) ou « Ne plus demander pour ceci » (EVO-127) sur une invitation montrée au compte (404 sinon).
     */
    @POST
    @Path("/prompts/dismiss")
    @Consumes(MediaType.APPLICATION_JSON)
    public PromptDismissal dismiss(PromptDismissRequest request) {
        Caller caller = directory.caller();
        String key = FeedbackRules.existingKey(request == null ? null : request.promptKey());
        String choice = FeedbackRules.dismissChoice(request.choice());
        FeedbackStore.Dismissal dismissal = store.dismiss(caller.id(), key, choice, OffsetDateTime.now(), npsFirstDays);
        return new PromptDismissal(dismissal.promptKey(), dismissal.choice(), MessageResource.instant(dismissal.retryAfter()));
    }

    /**
     * « Recommanderiez-vous LinguaKarl ? » de 0 à 10 : élève, professeur, suiveur (403 sinon) ; 201, ou 200 et la même
     * réponse si clientId est rejoué ; 409 si une réponse date de moins de 80 jours.
     */
    @POST
    @Path("/nps")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response nps(NpsRequest request) {
        Caller caller = directory.caller();
        FeedbackRules.requireNps(caller.role());
        if (request == null) throw HttpError.badRequest("Choisissez une note de 0 à 10.");
        int score = FeedbackRules.npsScore(request.score());
        String comment = FeedbackRules.comment(request.comment());
        UUID clientId = ExchangeRules.clientId(request.clientId());
        FeedbackStore.NpsCreated created = store.nps(new FeedbackStore.NewNps(caller.id(), caller.role(), testAccount(),
                score, comment, clientId), OffsetDateTime.now());
        FeedbackStore.NpsRow row = created.response();
        return Response.status(created.replay() ? Response.Status.OK : Response.Status.CREATED)
                .entity(new NpsResponse(row.id(), row.score(), row.comment(), MessageResource.instant(row.createdAt())))
                .build();
    }

    /** Un avis : son auteur (réponses signées de l'équipe) ou l'administration (auteur nommé) ; 404 sinon. */
    @GET
    @Path("/{feedbackId}")
    public FeedbackItem one(@PathParam("feedbackId") String feedbackId) {
        Caller caller = directory.caller();
        FeedbackRow row = store.feedback(feedbackId(feedbackId));
        boolean admin = FeedbackRules.isAdmin(caller.role());
        if (!admin && !caller.id().equals(row.authorId())) throw HttpError.notFound("Avis introuvable.");
        return item(row, admin);
    }

    // --- Administration ---------------------------------------------------------------------------------------------

    /** Boîte de réception : 200 avis au plus, plus récents d'abord ; nombres à traiter et traités sous les mêmes filtres. */
    @GET
    @Path("/inbox")
    public FeedbackInbox inbox(@QueryParam("status") String status, @QueryParam("kind") String kind,
                               @QueryParam("role") String role, @QueryParam("area") String area,
                               @QueryParam("targetKind") String targetKind) {
        FeedbackRules.requireAdmin(directory.caller().role());
        FeedbackStore.InboxFilter filter = new FeedbackStore.InboxFilter(FeedbackRules.statusFilter(status),
                FeedbackRules.kindFilter(kind), FeedbackRules.roleFilter(role), FeedbackRules.areaFilter(area),
                FeedbackRules.targetKindFilter(targetKind));
        List<FeedbackItem> items = items(store.inbox(filter, FeedbackRules.LIST_LIMIT), true);
        FeedbackStore.Counts counts = store.counts(filter);
        return new FeedbackInbox(items, new InboxCounts(counts.fresh(), counts.handled()));
    }

    /** Réponse visible de l'auteur (avis feedback_answered) ; clientId rejoué : l'avis tel qu'enregistré. */
    @POST
    @Path("/{feedbackId}/reply")
    @Consumes(MediaType.APPLICATION_JSON)
    public FeedbackItem reply(@PathParam("feedbackId") String feedbackId, FeedbackReplyRequest request) {
        Caller caller = directory.caller();
        FeedbackRules.requireAdmin(caller.role());
        UUID id = feedbackId(feedbackId);
        if (request == null) throw HttpError.badRequest("Écrivez votre réponse (2 000 caractères au plus).");
        String text = FeedbackRules.replyText(request.text());
        UUID clientId = ExchangeRules.clientId(request.clientId());
        return item(store.reply(id, caller.id(), text, clientId, OffsetDateTime.now()).item(), true);
    }

    /** « Traité » (409 s'il l'est déjà), note facultative ; avis feedback_handled à l'auteur. */
    @POST
    @Path("/{feedbackId}/handle")
    @Consumes(MediaType.APPLICATION_JSON)
    public FeedbackItem handle(@PathParam("feedbackId") String feedbackId, FeedbackHandleRequest request) {
        Caller caller = directory.caller();
        FeedbackRules.requireAdmin(caller.role());
        UUID id = feedbackId(feedbackId);
        String text = FeedbackRules.handleText(request == null ? null : request.text());
        return item(store.handle(id, caller.id(), text, OffsetDateTime.now()), true);
    }

    /** Remis « à traiter » (409 s'il l'est déjà), sans avis à l'auteur. */
    @POST
    @Path("/{feedbackId}/reopen")
    @Consumes(MediaType.APPLICATION_JSON)
    public FeedbackItem reopen(@PathParam("feedbackId") String feedbackId, JsonNode body) {
        FeedbackRules.requireAdmin(directory.caller().role());
        return item(store.reopen(feedbackId(feedbackId), OffsetDateTime.now()), true);
    }

    /** Notes d'un contenu : synthèse sans les comptes de test ni ceux sans accord d’analyse, 200 notes au plus (auteur nommé). */
    @GET
    @Path("/ratings")
    public RatingList ratings(@QueryParam("targetKind") String targetKind, @QueryParam("targetRef") String targetRef) {
        Caller caller = directory.caller();
        FeedbackRules.requireAdmin(caller.role());
        String kind = FeedbackRules.targetKind(targetKind);
        String ref = FeedbackRules.targetRef(kind, targetRef);
        TestAccountClient.Excluded lists = testAccounts.lists(caller.id());
        Set<UUID> testIds = lists == null ? null : lists.tests();
        FeedbackKpis.Summary summary = FeedbackKpis.summary(store.ratingFacts(kind, ref), lists == null ? null : lists.all());
        List<RatingRow> rows = store.ratingsFor(kind, ref, FeedbackRules.LIST_LIMIT);
        Set<UUID> ids = new LinkedHashSet<>();
        for (RatingRow row : rows) if (row.raterId() != null) ids.add(row.raterId());
        Map<UUID, Person> people = exchanges.people(ids);
        List<RatingItem> items = rows.stream().map(row -> new RatingItem(row.id(),
                ReportResource.person(row.raterId(), row.raterRole(), people), row.rating(), row.reasons(), row.comment(),
                row.source(), row.testAccount() || row.raterId() != null && testIds != null && testIds.contains(row.raterId()),
                MessageResource.instant(row.createdAt()), MessageResource.instant(row.updatedAt()))).toList();
        return new RatingList(summary, items);
    }

    /** Indicateurs des avis et des notes (90 derniers jours par défaut, deux ans au plus), comptes de test exclus. */
    @GET
    @Path("/kpis")
    public FeedbackKpis.Kpis kpis(@QueryParam("from") String from, @QueryParam("to") String to,
                                  @QueryParam("role") String role, @QueryParam("level") String level,
                                  @QueryParam("targetKind") String targetKind) {
        Caller caller = directory.caller();
        FeedbackRules.requireAdmin(caller.role());
        LocalDate today = FeedbackRules.parisDay(OffsetDateTime.now());
        LocalDate[] period = FeedbackRules.period(from, to, today);
        FeedbackKpis.Filters filters = new FeedbackKpis.Filters(period[0], period[1], FeedbackRules.roleFilter(role),
                FeedbackRules.levelFilter(level), FeedbackRules.targetKindFilter(targetKind));
        return store.kpis(filters, testAccounts.ids(caller.id()));
    }

    // --- Vues -------------------------------------------------------------------------------------------------------

    private boolean testAccount() {
        return IdentityClient.testAccount(directory.me());
    }

    private static UUID feedbackId(String value) {
        UUID id = ExchangeRules.uuidOrNull(value);
        if (id == null) throw HttpError.notFound("Avis introuvable.");
        return id;
    }

    /** Avis servis avec leurs réponses ; admin : auteur et signataires nommés. */
    private List<FeedbackItem> items(List<FeedbackRow> rows, boolean admin) {
        if (rows.isEmpty()) return List.of();
        List<UUID> ids = rows.stream().map(FeedbackRow::id).toList();
        List<ReplyRow> replies = store.replies(ids);
        Map<UUID, Person> people = admin ? exchanges.people(peopleIds(rows, replies)) : Map.of();
        List<FeedbackItem> items = new ArrayList<>();
        for (FeedbackRow row : rows) {
            List<ReplyRow> own = replies.stream().filter(reply -> reply.feedbackId().equals(row.id())).toList();
            items.add(view(row, own, admin, people));
        }
        return items;
    }

    private FeedbackItem item(FeedbackRow row, boolean admin) {
        return items(List.of(row), admin).get(0);
    }

    private static Set<UUID> peopleIds(List<FeedbackRow> rows, List<ReplyRow> replies) {
        Set<UUID> ids = new LinkedHashSet<>();
        for (FeedbackRow row : rows) if (row.authorId() != null) ids.add(row.authorId());
        for (ReplyRow reply : replies) if (reply.authorId() != null) ids.add(reply.authorId());
        return ids;
    }

    /**
     * Avis servi. Pour l'auteur : sans auteur ni drapeau de compte de test, réponses signées « L'équipe LinguaKarl ». Pour
     * l'administration : auteur nommé (« Compte supprimé » après effacement), signataire nommé (« Ancien membre de
     * l'équipe » après son effacement).
     */
    static FeedbackItem view(FeedbackRow row, List<ReplyRow> replies, boolean admin, Map<UUID, Person> people) {
        List<ReplyView> replyViews = replies.stream().map(reply -> new ReplyView(reply.id(), reply.kind(), reply.text(),
                admin ? signer(reply.authorId(), people) : ExchangeRules.TEAM_NAME,
                MessageResource.instant(reply.createdAt()))).toList();
        FeedbackStore.RatingLink link = row.rating();
        RatingLinkView rating = link == null ? null : new RatingLinkView(link.targetKind(), link.targetRef(),
                link.targetTitle(), link.rating(), link.reasons());
        return new FeedbackItem(row.id(), row.number(), row.kind(), row.area(), row.screen(), row.text(), row.status(),
                MessageResource.instant(row.createdAt()), MessageResource.instant(row.updatedAt()),
                MessageResource.instant(row.handledAt()),
                admin ? ReportResource.person(row.authorId(), row.authorRole(), people) : null,
                admin && row.testAccount(), rating, row.npsScore(), replyViews);
    }

    private static String signer(UUID authorId, Map<UUID, Person> people) {
        Person person = authorId == null ? null : people.get(authorId);
        return person == null ? ExchangeRules.FORMER_STAFF : person.name();
    }

    static RatingView rating(RatingRow row) {
        return new RatingView(row.targetKind(), row.targetRef(), row.targetTitle(), row.levelCode(), row.languageId(),
                row.trackVersionId(), row.rating(), row.reasons(), row.comment(), row.feedbackId(), row.source(),
                MessageResource.instant(row.createdAt()), MessageResource.instant(row.updatedAt()));
    }

    // --- Formes -----------------------------------------------------------------------------------------------------

    public record FeedbackRequest(String kind, String area, String screen, String text, String clientId) {}

    public record RatingRequest(String title, String levelCode, String languageId, String trackVersionId, Integer rating,
                                List<String> reasons, String comment) {}

    /** occasion et game : demandes facultatives (EVO-127), absents pour une invitation d'origine. */
    public record PromptRequest(String targetKind, String targetRef, String occasion, String game) {}

    public record PromptDismissRequest(String promptKey, String choice) {}

    public record PromptDismissal(String promptKey, String choice, String retryAfter) {}

    public record NpsRequest(Integer score, String comment, String clientId) {}

    public record FeedbackReplyRequest(String text, String clientId) {}

    public record FeedbackHandleRequest(String text) {}

    public record ReplyView(UUID id, String kind, String text, String author, String createdAt) {}

    public record RatingLinkView(String targetKind, String targetRef, String targetTitle, int rating, List<String> reasons) {}

    public record FeedbackItem(UUID id, long number, String kind, String area, String screen, String text, String status,
                               String createdAt, String updatedAt, String handledAt, PersonView author,
                               boolean testAccount, RatingLinkView rating, Integer npsScore, List<ReplyView> replies) {}

    public record RatingView(String targetKind, String targetRef, String targetTitle, String levelCode, String languageId,
                             UUID trackVersionId, int rating, List<String> reasons, String comment, UUID feedbackId,
                             String source, String createdAt, String updatedAt) {}

    public record NpsStatus(boolean eligible, String lastAnsweredAt) {}

    public record MyFeedback(List<RatingView> ratings, List<FeedbackItem> items, NpsStatus nps) {}

    /** retryAfter (EVO-127) : quand redemander (remise à plus tard, autre demande déjà faite ce jour-là), null sinon. */
    public record PromptDecision(boolean ask, String promptKey, String retryAfter) {}

    public record NpsResponse(UUID id, int score, String comment, String createdAt) {}

    public record InboxCounts(@JsonProperty("new") int fresh, int handled) {}

    public record FeedbackInbox(List<FeedbackItem> items, InboxCounts counts) {}

    public record RatingItem(UUID id, PersonView rater, int rating, List<String> reasons, String comment, String source,
                             boolean testAccount, String createdAt, String updatedAt) {}

    public record RatingList(FeedbackKpis.Summary summary, List<RatingItem> items) {}
}
