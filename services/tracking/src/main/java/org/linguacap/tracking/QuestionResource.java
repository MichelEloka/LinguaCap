package org.linguacap.tracking;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.linguacap.common.HttpError;
import org.linguacap.common.ServiceClient;
import org.linguacap.tracking.ExchangeDirectory.Learner;
import org.linguacap.tracking.ExchangeRules.Caller;
import org.linguacap.tracking.ExchangeStore.Person;
import org.linguacap.tracking.ExchangeStore.QuestionMessageRow;
import org.linguacap.tracking.ExchangeStore.QuestionRow;

/**
 * Questions sur un élément du cours (EVO-013) : l'élève cite un bloc de texte, une question ou un support d'une activité
 * (séance, bibliothèque ou espace exercices) ; le professeur référent, le correcteur désigné ou, à défaut,
 * l'administration répond ; la réponse s'affiche sous l'élément, dans toute version du niveau. L'activité et l'élément
 * cité sont vérifiés au catalogue (routes internes {@code /v1/internal/tracks/{id}} et
 * {@code /v1/internal/tracks/{id}/activities/{activityId}}, sans corrigé).
 */
@Path("/v1/questions")
@Produces(MediaType.APPLICATION_JSON)
public class QuestionResource {
    private static final int LIST_LIMIT = 200;

    @Inject ExchangeDirectory directory;
    @Inject ExchangeStore store;
    @Inject ServiceClient services;

    @ConfigProperty(name = "lingua.services.catalogue") String catalogueUrl;

    /**
     * Question de l'élève : 201 et la question, ou 200 et la question déjà enregistrée si clientId est rejoué ; 400 ancre
     * invalide (élément absent, extrait hors du texte) ; 404 activité inconnue, d'une autre langue ou non publiée ; 409
     * au-delà des débits ou pendant un examen (contexte « exam »).
     */
    @POST
    @Consumes(MediaType.APPLICATION_JSON)
    public Response ask(AskRequest request) {
        Caller caller = directory.caller();
        if (!caller.learner()) throw HttpError.forbidden("Seuls les élèves posent une question sur le cours.");
        // Pendant un examen (vague 3) : 409 avant tout autre contrôle ; le signalement reste permis (POST /reports).
        if (request != null && ExchangeRules.EXAM.equals(request.context())) ExchangeRules.context(request.context());
        if (request == null || request.anchor() == null) throw HttpError.badRequest("Indiquez l’élément du cours concerné.");
        UUID versionId = ExchangeRules.uuid(request.trackVersionId(), "Version de parcours invalide.");
        String activityId = ExchangeRules.activityId(request.activityId());
        String context = ExchangeRules.context(request.context());
        UUID sessionId = null;
        if ("session".equals(context)) sessionId = ExchangeRules.uuid(request.sessionId(), "Indiquez la séance de la question.");
        String text = ExchangeRules.text(request.text(), ExchangeRules.QUESTION_MAX, "La question");
        UUID clientId = ExchangeRules.clientId(request.clientId());
        String languageId = ExchangeDirectory.text(directory.me(), "languageId");
        if (languageId == null) throw HttpError.notFound("Choisissez d’abord la langue que vous apprenez.");

        JsonNode track = track(caller.id(), versionId);
        if (track == null || !languageId.equals(languageOf(track))) {
            throw HttpError.notFound("Cette activité ne fait pas partie de vos cours.");
        }
        JsonNode activity = activityOf(track, activityId);
        if (activity == null) throw HttpError.notFound("Cette activité ne fait pas partie de vos cours.");
        String title = activity.path("title").asText(activityId);
        AnchorRequest anchor = request.anchor();
        JsonNode content = "activity".equals(anchor.kind()) ? null : content(caller.id(), versionId, activityId);
        ExchangeRules.Anchor checked = ExchangeRules.anchor(anchor.kind(), blank(anchor.ref()), anchor.index(), anchor.excerpt(),
                title, content == null ? com.fasterxml.jackson.databind.node.MissingNode.getInstance() : content);
        ExchangeStore.Asked asked = store.ask(new ExchangeStore.NewQuestion(caller.id(), languageId,
                track.path("levelCode").asText(), versionId, activityId, title, checked, context, sessionId, text, clientId),
                OffsetDateTime.now());
        Learner self = self(caller);
        return Response.status(asked.replay() ? Response.Status.OK : Response.Status.CREATED)
                .entity(view(caller, asked.question(), Map.of(self.id(), self))).build();
    }

    /**
     * Questions de l'élève sur une activité, toutes versions du niveau ({@code trackVersionId} et {@code activityId}) ;
     * sinon boîte de réception du personnel (élèves dont il reçoit les questions, toutes pour l'administration) ou
     * toutes les questions de l'élève. {@code learnerId} : un élève précis ; {@code status} : open, answered ou closed.
     */
    @GET
    public QuestionList list(@QueryParam("trackVersionId") String versionValue, @QueryParam("activityId") String activityValue,
                             @QueryParam("status") String statusValue, @QueryParam("learnerId") String learnerValue) {
        Caller caller = directory.caller();
        if (caller.follower()) throw HttpError.forbidden("Un suiveur n’accède pas aux questions de l’élève.");
        String status = ExchangeRules.status(statusValue);
        String level = null;
        String activityId = null;
        if (versionValue != null || activityValue != null) {
            UUID versionId = ExchangeRules.uuid(versionValue, "Version de parcours invalide.");
            activityId = ExchangeRules.activityId(activityValue);
            JsonNode track = track(caller.id(), versionId);
            if (track == null) throw HttpError.notFound("Version de parcours introuvable.");
            level = track.path("levelCode").asText();
        }
        Map<UUID, Learner> learners;
        Collection<UUID> scope;
        if (caller.learner()) {
            if (learnerValue != null && !caller.id().equals(MessageResource.learnerId(learnerValue))) {
                throw HttpError.forbidden("Ces questions appartiennent à un autre élève.");
            }
            Learner self = self(caller);
            learners = Map.of(self.id(), self);
            scope = List.of(caller.id());
        } else if (learnerValue != null) {
            Learner learner = directory.learner(MessageResource.learnerId(learnerValue));
            ExchangeRules.questionRole(caller, learner.team());
            learners = Map.of(learner.id(), learner);
            scope = List.of(learner.id());
        } else {
            learners = new LinkedHashMap<>();
            if (caller.teacher()) learners.putAll(directory.roster());
            if (caller.correction()) learners.putAll(directory.reviewed());
            scope = caller.admin() ? null : learners.keySet();
        }
        List<QuestionRow> rows = store.questions(scope, null, level, activityId, status, LIST_LIMIT);
        if (scope == null) learners = completed(learners, rows);
        List<CourseQuestion> questions = new ArrayList<>();
        Map<UUID, Person> people = authors(rows);
        for (QuestionRow row : rows) questions.add(view(caller, row, learners, people));
        return new QuestionList(questions);
    }

    @GET
    @Path("/{id}")
    public CourseQuestion get(@PathParam("id") String id) {
        Caller caller = directory.caller();
        QuestionRow question = store.question(questionId(id));
        Learner learner = directory.learner(question.learnerId());
        ExchangeRules.questionRole(caller, learner.team());
        return view(caller, question, Map.of(learner.id(), learner));
    }

    /**
     * Réponse de la personne qui répond (la question passe à « answered ») ou relance de l'élève (« open »). Un clientId
     * rejoué renvoie la question telle qu'enregistrée.
     */
    @POST
    @Path("/{id}/messages")
    @Consumes(MediaType.APPLICATION_JSON)
    public CourseQuestion reply(@PathParam("id") String id, ReplyRequest request) {
        Caller caller = directory.caller();
        QuestionRow question = store.question(questionId(id));
        Learner learner = directory.learner(question.learnerId());
        String role = writer(caller, learner);
        if (request == null) throw HttpError.badRequest("Écrivez votre message avant de l’envoyer.");
        boolean learnerSide = ExchangeRules.LEARNER.equals(role);
        String text = ExchangeRules.text(request.text(), learnerSide ? ExchangeRules.QUESTION_MAX : ExchangeRules.ANSWER_MAX,
                learnerSide ? "La relance" : "La réponse");
        UUID clientId = ExchangeRules.clientId(request.clientId());
        return view(caller, store.post(question.id(), caller.id(), role, text, clientId).question(), Map.of(learner.id(), learner));
    }

    /** Question close (« Résolu ») par l'élève ou par la personne qui répond. */
    @POST
    @Path("/{id}/close")
    @Consumes(MediaType.APPLICATION_JSON)
    public CourseQuestion close(@PathParam("id") String id, JsonNode body) {
        Caller caller = directory.caller();
        QuestionRow question = store.question(questionId(id));
        Learner learner = directory.learner(question.learnerId());
        writer(caller, learner);
        return view(caller, store.close(question.id()), Map.of(learner.id(), learner));
    }

    /** Question vue : réponses vues par l'élève, question ou relance vues par la personne qui répond. */
    @POST
    @Path("/{id}/read")
    @Consumes(MediaType.APPLICATION_JSON)
    public CourseQuestion read(@PathParam("id") String id, JsonNode body) {
        Caller caller = directory.caller();
        QuestionRow question = store.question(questionId(id));
        Learner learner = directory.learner(question.learnerId());
        String role = ExchangeRules.questionRole(caller, learner.team());
        if ("reader".equals(role)) return view(caller, question, Map.of(learner.id(), learner));
        return view(caller, store.seen(question.id(), ExchangeRules.LEARNER.equals(role)), Map.of(learner.id(), learner));
    }

    // --- Aides ----------------------------------------------------------------------------------------------------

    /** L'élève appelant, d'après son profil (son équipe n'est pas utile à sa propre vue). */
    private Learner self(Caller caller) {
        return new Learner(caller.id(), directory.me().path("displayName").asText(""),
                ExchangeDirectory.text(directory.me(), "photoUrl"), null, null, false);
    }

    /** Rôle d'auteur de l'appelant sur cette question ; l'administration en lecture seule reçoit 403. */
    private static String writer(Caller caller, Learner learner) {
        String role = ExchangeRules.questionRole(caller, learner.team());
        if ("reader".equals(role)) {
            throw HttpError.forbidden("Le professeur référent ou le correcteur désigné de cet élève répond à ses questions.");
        }
        return role;
    }

    /** Noms des élèves absents de la liste (administration) : lus en direct chez Identités. */
    private Map<UUID, Learner> completed(Map<UUID, Learner> known, List<QuestionRow> rows) {
        Set<UUID> missing = new LinkedHashSet<>();
        for (QuestionRow row : rows) if (!known.containsKey(row.learnerId())) missing.add(row.learnerId());
        if (missing.isEmpty()) return known;
        Map<UUID, Learner> all = new HashMap<>(known);
        all.putAll(directory.learners(missing));
        return all;
    }

    private Map<UUID, Person> authors(List<QuestionRow> rows) {
        Set<UUID> ids = new LinkedHashSet<>();
        for (QuestionRow row : rows) {
            for (QuestionMessageRow message : row.messages()) {
                if (!ExchangeRules.learnerSide(message.authorRole())) ids.add(message.authorId());
            }
        }
        return store.people(ids);
    }

    private CourseQuestion view(Caller caller, QuestionRow row, Map<UUID, Learner> learners) {
        return view(caller, row, learners, authors(List.of(row)));
    }

    private static CourseQuestion view(Caller caller, QuestionRow row, Map<UUID, Learner> learners, Map<UUID, Person> people) {
        Learner learner = learners.get(row.learnerId());
        boolean learnerView = caller.id().equals(row.learnerId());
        boolean canReply = learnerView || learner != null && canAnswer(caller, learner, ExchangeRules.responder(learner.team()));
        String learnerName = learner == null ? "" : learner.name();
        List<QuestionMessage> messages = new ArrayList<>();
        OffsetDateTime seen = learnerView ? row.learnerSeenAt() : row.staffSeenAt();
        boolean unseen = false;
        for (QuestionMessageRow message : row.messages()) {
            boolean learnerSide = ExchangeRules.learnerSide(message.authorRole());
            String name;
            if (learnerSide) name = learnerName;
            else if (learnerView && ExchangeRules.ADMIN.equals(message.authorRole())) name = ExchangeRules.TEAM_NAME;
            else {
                // Auteur inconnu de Suivi : compte du personnel effacé (EVO-049), sa réponse reste sous la question.
                Person person = people.get(message.authorId());
                name = person != null ? person.name() : ExchangeRules.FORMER_STAFF;
            }
            if (learnerSide != learnerView && (seen == null || message.createdAt().isAfter(seen))) unseen = true;
            // Message masqué par la modération (EVO-048) : texte servi à l'administration seule.
            String text = message.hidden() && !caller.admin() ? ExchangeRules.HIDDEN_TEXT : message.text();
            messages.add(new QuestionMessage(message.id(), message.authorId(), message.authorRole(), name, text,
                    MessageResource.instant(message.createdAt()), message.authorId().equals(caller.id()), message.hidden()));
        }
        // Le personnel qui ne répond pas (administration en lecture) n'a rien de « nouveau » à traiter.
        if (!learnerView && !canReply) unseen = false;
        ExchangeRules.Anchor anchor = row.anchor();
        return new CourseQuestion(row.id(), row.learnerId(), learnerName, row.levelCode(), row.trackVersionId(), row.activityId(),
                row.activityTitle(), new AnchorView(anchor.kind(), anchor.ref(), anchor.index(), anchor.excerpt()),
                row.context(), row.sessionId(), row.status(), messages, MessageResource.instant(row.createdAt()),
                MessageResource.instant(row.updatedAt()), unseen,
                ExchangeRules.link(row.context(), row.sessionId(), row.trackVersionId(), row.activityId()), canReply);
    }

    private static boolean canAnswer(Caller caller, Learner learner, String responder) {
        // Référent, ou professeur de l'école de l'élève (EVO-098).
        if (ExchangeRules.TEACHER.equals(responder)) return learner.team().teaches(caller);
        if (ExchangeRules.REVIEWER.equals(responder)) return caller.id().equals(learner.reviewerId()) && learner.canGrade();
        return caller.admin();
    }

    private JsonNode track(UUID callerId, UUID versionId) {
        return track(services, catalogueUrl, callerId, versionId);
    }

    private JsonNode content(UUID callerId, UUID versionId, String activityId) {
        return content(services, catalogueUrl, callerId, versionId, activityId);
    }

    /**
     * Structure d'une version publiée ou retirée, lue au catalogue ; null si elle n'existe pas (ou est un brouillon).
     * Partagée avec les signalements (EVO-048), qui vérifient l'élément cité de la même façon.
     */
    static JsonNode track(ServiceClient services, String catalogueUrl, UUID callerId, UUID versionId) {
        var result = services.exchange(catalogueUrl, "/v1/internal/tracks/" + versionId, "GET", callerId, null, "", "", false, "");
        if (result.status() == 404) return null;
        if (result.status() != 200 || !result.body().isObject()) {
            throw HttpError.unavailable("Le cours est temporairement indisponible.");
        }
        return result.body();
    }

    /** Contenu de l'activité sans corrigé : texte de la leçon, questions (vues élève) et supports placés. */
    static JsonNode content(ServiceClient services, String catalogueUrl, UUID callerId, UUID versionId, String activityId) {
        var result = services.exchange(catalogueUrl, "/v1/internal/tracks/" + versionId + "/activities/" + activityId, "GET",
                callerId, null, "", "", false, "");
        if (result.status() == 404) throw HttpError.notFound("Cette activité ne fait pas partie de vos cours.");
        if (result.status() != 200 || !result.body().isObject()) {
            throw HttpError.unavailable("Le cours est temporairement indisponible.");
        }
        return result.body();
    }

    static JsonNode activityOf(JsonNode track, String activityId) {
        for (JsonNode module : track.path("modules")) {
            for (JsonNode activity : module.path("activities")) {
                if (activityId.equals(activity.path("id").asText())) return activity;
            }
        }
        return null;
    }

    /** Langue d'une version (catalogue antérieur aux langues : allemand, comme la bibliothèque). */
    static String languageOf(JsonNode track) {
        String languageId = track.path("languageId").asText("");
        return languageId.isEmpty() ? "de" : languageId;
    }

    private static String blank(String value) {
        return value == null || value.isBlank() ? null : value;
    }

    private static UUID questionId(String value) {
        UUID id = ExchangeRules.uuidOrNull(value);
        if (id == null) throw HttpError.notFound("Question introuvable.");
        return id;
    }

    public record AnchorRequest(String kind, String ref, Integer index, String excerpt) {}

    public record AskRequest(String trackVersionId, String activityId, AnchorRequest anchor, String context, String sessionId,
                             String text, String clientId) {}

    public record ReplyRequest(String text, String clientId) {}

    public record QuestionList(List<CourseQuestion> questions) {}

    public record AnchorView(String kind, String ref, Integer index, String excerpt) {}

    /** hidden (vague 3, ajout compatible) : masqué par la modération ; text vaut alors HIDDEN_TEXT hors administration. */
    public record QuestionMessage(UUID id, UUID authorId, String authorRole, String authorName, String text, String sentAt,
                                  boolean mine, boolean hidden) {}

    /** canReply (ajout compatible) : l'appelant peut répondre, relancer ou clore (faux pour l'administration en lecture). */
    public record CourseQuestion(UUID id, UUID learnerId, String learnerName, String levelCode, UUID trackVersionId,
                                 String activityId, String activityTitle, AnchorView anchor, String context, UUID sessionId,
                                 String status, List<QuestionMessage> messages, String createdAt, String updatedAt,
                                 boolean unseen, String link, boolean canReply) {}
}
