package org.linguacap.assessment;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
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
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.regex.Pattern;
import org.linguacap.assessment.LiveRules.Question;
import org.linguacap.assessment.LiveRules.Viewer;
import org.linguacap.assessment.LiveStore.Quiz;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;
import org.linguacap.assessment.LiveAccess.Caller;

/**
 * Quiz du quiz en direct (EVO-122) et quiz partagés de l'école (EVO-126) : bibliothèque du professeur (« Mes quiz »,
 * « Quiz de l'école »), éditeur avec le corrigé, contrôle de version et historique, archivage, copie personnelle, et
 * brouillon proposé par LinguaKlar à partir d'un cours publié. Mêmes règles de partage que les ressources d'école (lot A) :
 * un quiz d'un professeur membre d'une école est partagé par défaut ; tout professeur actif de l'école le lit, le
 * modifie et l'anime ; l'auteur ou le principal retire le partage ou l'archive ; l'auteur parti n'y a plus accès.
 */
@Path("/v1/live/quizzes")
@Produces(MediaType.APPLICATION_JSON)
public class LiveQuizResource {
    static final String FORMER_MEMBER = "Ancien membre de l’école";
    private static final Pattern MODULE_ID = Pattern.compile("[a-z0-9]+(-[a-z0-9]+)*");
    private static final SecureRandom SEEDS = new SecureRandom();

    @Inject Actor actor;
    @Inject LiveAccess access;
    @Inject LiveCircles circles;
    @Inject LiveStore store;
    @Inject ObjectMapper json;

    Caller caller(UUID id) {
        return access.caller(id);
    }

    private static void requireTeacher(Viewer viewer) {
        if (!viewer.teacher()) throw HttpError.forbidden("Les quiz en direct sont préparés par les professeurs.");
    }

    @GET
    public QuizList list(@QueryParam("scope") String scope) {
        Caller caller = caller(actor.id());
        Viewer viewer = caller.viewer();
        if (!viewer.teacher() && !viewer.admin()) throw HttpError.forbidden("Les quiz en direct sont préparés par les professeurs.");
        String chosen = scope == null ? "mine" : scope;
        if (!chosen.equals("mine") && !chosen.equals("school")) throw HttpError.badRequest("Portée inconnue : mine ou school.");
        List<Quiz> quizzes = chosen.equals("mine") ? store.quizzesOf(viewer.id(), viewer.schoolId())
                : viewer.schoolStaff() ? store.schoolQuizzes(viewer.schoolId()) : List.of();
        Map<UUID, String> names = names(caller, quizzes.stream().anyMatch(quiz -> quiz.schoolId() != null));
        SchoolRef school = viewer.schoolStaff() ? new SchoolRef(viewer.schoolId(), caller.schoolName()) : null;
        return new QuizList(chosen, school, quizzes.stream().map(quiz -> summary(quiz, viewer, names)).toList());
    }

    @POST
    @Consumes(MediaType.APPLICATION_JSON)
    public Response create(JsonNode body) {
        Caller caller = caller(actor.id());
        Viewer viewer = caller.viewer();
        requireTeacher(viewer);
        if (body == null || !body.isObject()) throw HttpError.badRequest("Un objet JSON est attendu.");
        LiveStore.Content content = content(body, body.path("source").asText("teacher"));
        boolean share = body.path("shareWithSchool").asBoolean(viewer.schoolStaff());
        if (share && !viewer.schoolStaff()) throw HttpError.conflict("Rejoignez une école pour partager vos quiz avec ses professeurs.");
        UUID clientId = LiveRules.uuid(body.path("clientId").asText(null));
        LiveStore.Created created = store.create(viewer.id(), share ? viewer.schoolId() : null, content, clientId, "created");
        Quiz quiz = created.quiz();
        if (!LiveRules.canRead(viewer, quiz.ref())) throw HttpError.conflict("Ce quiz a été créé avant votre départ de l’école.");
        return Response.status(created.created() ? 201 : 200).entity(detail(quiz, caller)).build();
    }

    @GET
    @Path("/{id}")
    public QuizDetail read(@PathParam("id") UUID id) {
        Caller caller = caller(actor.id());
        Quiz quiz = readable(caller.viewer(), id);
        return detail(quiz, caller);
    }

    @PUT
    @Path("/{id}")
    @Consumes(MediaType.APPLICATION_JSON)
    public QuizDetail update(@PathParam("id") UUID id, JsonNode body) {
        Caller caller = caller(actor.id());
        Viewer viewer = caller.viewer();
        Quiz current = readable(viewer, id);
        if (!LiveRules.canEdit(viewer, current.ref())) throw HttpError.forbidden("Vous ne pouvez pas modifier ce quiz.");
        if (body == null || !body.isObject() || !body.path("version").canConvertToInt()) {
            throw HttpError.badRequest("Indiquez la version du quiz que vous modifiez.");
        }
        int version = body.path("version").asInt();
        boolean hasContent = body.has("questions") || body.has("title") || body.has("levelCode") || body.has("questionSeconds");
        LiveStore.Content content = hasContent ? content(merged(current, body), current.source()) : null;
        UUID schoolId = current.schoolId();
        boolean shareChanged = false;
        if (body.has("shareWithSchool")) {
            boolean share = body.path("shareWithSchool").asBoolean();
            if (share && current.schoolId() == null) {
                if (!LiveRules.canShare(viewer, current.ref())) {
                    throw HttpError.forbidden("Seul l’auteur, membre d’une école, partage ce quiz avec l’école.");
                }
                schoolId = viewer.schoolId();
                shareChanged = true;
            } else if (!share && current.schoolId() != null) {
                if (!LiveRules.canArchive(viewer, current.ref())) {
                    throw HttpError.forbidden("Seuls l’auteur et le principal retirent ce quiz de l’école.");
                }
                schoolId = null;
                shareChanged = true;
            }
        }
        List<String> fields = content == null ? List.of() : changedFields(current, content);
        if (shareChanged) {
            fields = new ArrayList<>(fields);
            fields.add("shared");
        }
        if (content != null && fields.isEmpty() && !shareChanged) return detail(current, caller);
        String change = !shareChanged ? "edited" : fields.size() > 1 ? "edited" : schoolId == null ? "unshared" : "shared";
        Quiz quiz = store.update(id, viewer.id(), version, content, schoolId, shareChanged, change, List.copyOf(fields));
        // Partage retiré par le principal : le quiz redevient personnel à son auteur et sort de la vue du principal.
        if (!LiveRules.canRead(viewer, quiz.ref())) return detail(current, caller, true);
        return detail(quiz, caller);
    }

    @POST
    @Path("/{id}/archive")
    @Consumes(MediaType.APPLICATION_JSON)
    public QuizDetail archive(@PathParam("id") UUID id, JsonNode ignored) {
        Caller caller = caller(actor.id());
        Quiz current = readable(caller.viewer(), id);
        if (!LiveRules.canArchive(caller.viewer(), current.ref())) {
            throw HttpError.forbidden("Seuls l’auteur et le principal archivent ce quiz.");
        }
        return detail(store.archive(id, caller.viewer().id()), caller);
    }

    @POST
    @Path("/{id}/duplicate")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response duplicate(@PathParam("id") UUID id, JsonNode body) {
        Caller caller = caller(actor.id());
        Viewer viewer = caller.viewer();
        requireTeacher(viewer);
        Quiz current = readable(viewer, id);
        String title = current.title().length() > 72 ? current.title().substring(0, 72) : current.title();
        LiveStore.Content content = new LiveStore.Content(title + " (copie)", current.levelCode(), current.source(),
                current.questionSeconds(), current.questions());
        UUID clientId = body == null ? null : LiveRules.uuid(body.path("clientId").asText(null));
        LiveStore.Created created = store.create(viewer.id(), null, content, clientId, "duplicated");
        return Response.status(created.created() ? 201 : 200).entity(detail(created.quiz(), caller)).build();
    }

    @GET
    @Path("/{id}/history")
    public QuizHistory history(@PathParam("id") UUID id) {
        Caller caller = caller(actor.id());
        Quiz quiz = readable(caller.viewer(), id);
        Map<UUID, String> names = names(caller, quiz.schoolId() != null);
        List<RevisionView> revisions = store.history(id).stream().map(revision -> new RevisionView(revision.version(),
                revision.editedAt().toString(), person(revision.editedBy(), names), revision.change(), revision.fields())).toList();
        return new QuizHistory(id, revisions);
    }

    /**
     * Brouillon proposé par LinguaKlar à partir du cours publié du niveau (modules choisis, sinon tout le cours) : jamais
     * enregistré ; le professeur le relit, le modifie puis l'enregistre comme un quiz (source « generated »).
     */
    @POST
    @Path("/generate")
    @Consumes(MediaType.APPLICATION_JSON)
    public ObjectNode generate(JsonNode body) {
        UUID callerId = actor.id();
        Viewer viewer = caller(callerId).viewer();
        requireTeacher(viewer);
        if (body == null || !body.isObject()) throw HttpError.badRequest("Un objet JSON est attendu.");
        String level = LiveRules.level(body.path("levelCode").asText(null));
        int count = body.path("count").asInt(10);
        List<String> kinds = LiveGenerator.kinds(body.path("kinds"));
        List<String> modules = new ArrayList<>();
        for (JsonNode module : body.path("moduleIds")) {
            String value = module.asText("");
            if (!MODULE_ID.matcher(value).matches() || value.length() > 64) throw HttpError.badRequest("Module inconnu.");
            if (!modules.contains(value)) modules.add(value);
        }
        if (modules.size() > 30) throw HttpError.badRequest("Choisissez 30 modules au plus.");
        long seed = body.path("seed").canConvertToLong() ? body.path("seed").asLong() : SEEDS.nextLong() & 0xFFFFFFFFFFFFL;
        UUID versionId = circles.publishedVersion(callerId, level, "de");
        JsonNode pool = circles.pool(callerId, versionId, modules);
        LiveGenerator.Generated generated = LiveGenerator.generate(json, pool, count, kinds, seed);
        ObjectNode result = json.createObjectNode();
        result.set("questions", LiveRules.questionsJson(json, generated.questions(), true));
        result.set("sources", generated.sources());
        return result;
    }

    // ——— Outils ———

    Quiz readable(Viewer viewer, UUID id) {
        return access.readable(viewer, id);
    }

    private JsonNode merged(Quiz current, JsonNode body) {
        ObjectNode merged = json.createObjectNode();
        merged.put("title", body.has("title") ? body.path("title").asText("") : current.title());
        merged.put("levelCode", body.has("levelCode") ? body.path("levelCode").asText("") : current.levelCode());
        if (body.has("questionSeconds")) merged.set("questionSeconds", body.path("questionSeconds"));
        else merged.put("questionSeconds", current.questionSeconds());
        merged.set("questions", body.has("questions") ? body.path("questions")
                : LiveRules.questionsJson(json, current.questions(), true));
        return merged;
    }

    private static LiveStore.Content content(JsonNode body, String source) {
        String title = LiveRules.title(body.path("title").asText(null));
        String level = LiveRules.level(body.path("levelCode").asText(null));
        Integer requested = body.hasNonNull("questionSeconds") ? body.path("questionSeconds").asInt() : null;
        int seconds = LiveRules.seconds(requested, LiveRules.DEFAULT_SECONDS);
        List<Question> questions = LiveRules.questions(body.path("questions"));
        String kept = "generated".equals(source) ? "generated" : "teacher";
        return new LiveStore.Content(title, level, kept, seconds, questions);
    }

    private static List<String> changedFields(Quiz current, LiveStore.Content next) {
        List<String> fields = new ArrayList<>();
        if (!current.title().equals(next.title())) fields.add("title");
        if (!current.levelCode().equals(next.levelCode())) fields.add("levelCode");
        if (current.questionSeconds() != next.questionSeconds()) fields.add("questionSeconds");
        if (!Objects.equals(current.questions(), next.questions())) fields.add("questions");
        return fields;
    }

    /** Noms des professeurs de l'école (membres lus chez Identités) et du compte lui-même. */
    private Map<UUID, String> names(Caller caller, boolean school) {
        Map<UUID, String> names = new HashMap<>();
        Viewer viewer = caller.viewer();
        if (school && viewer.schoolStaff()) {
            JsonNode members = circles.members(viewer.id(), "school", viewer.schoolId());
            for (JsonNode member : members.path("members")) {
                UUID id = LiveRules.uuid(member.path("id").asText(null));
                if (id != null && !"learner".equals(member.path("role").asText())) {
                    names.put(id, member.path("displayName").asText(member.path("shortName").asText("")));
                }
            }
        }
        names.put(viewer.id(), caller.name());
        return names;
    }

    private static Person person(UUID id, Map<UUID, String> names) {
        if (id == null) return null;
        String name = names.get(id);
        return new Person(id, name == null || name.isBlank() ? FORMER_MEMBER : name);
    }

    private QuizSummary summary(Quiz quiz, Viewer viewer, Map<UUID, String> names) {
        return new QuizSummary(quiz.id(), quiz.title(), quiz.levelCode(), quiz.source(), quiz.questionCount(),
                quiz.questionSeconds(), quiz.schoolId() != null, quiz.schoolId(), person(quiz.ownerId(), names),
                quiz.updatedBy() == null || quiz.updatedBy().equals(quiz.ownerId()) && quiz.version() == 1 ? null
                        : person(quiz.updatedBy(), names),
                quiz.createdAt().toString(), quiz.updatedAt().toString(), quiz.version(),
                quiz.archivedAt() == null && LiveRules.canEdit(viewer, quiz.ref()),
                quiz.archivedAt() == null && LiveRules.canArchive(viewer, quiz.ref()),
                quiz.archivedAt() == null ? null : quiz.archivedAt().toString());
    }

    private QuizDetail detail(Quiz quiz, Caller caller) {
        return detail(quiz, caller, false);
    }

    private QuizDetail detail(Quiz quiz, Caller caller, boolean released) {
        Map<UUID, String> names = names(caller, quiz.schoolId() != null);
        QuizSummary summary = summary(quiz, caller.viewer(), names);
        ArrayNode questions = LiveRules.questionsJson(json, quiz.questions(), true);
        return new QuizDetail(summary.id(), summary.title(), summary.levelCode(), summary.source(), summary.questionCount(),
                summary.questionSeconds(), summary.shared(), summary.schoolId(), summary.author(), summary.updatedBy(),
                summary.createdAt(), summary.updatedAt(), summary.version(), summary.canEdit() && !released,
                summary.canArchive() && !released, summary.archivedAt(), questions, released);
    }

    public record SchoolRef(UUID id, String name) {}

    public record Person(UUID id, String name) {}

    public record QuizList(String scope, SchoolRef school, List<QuizSummary> quizzes) {}

    public record QuizSummary(UUID id, String title, String levelCode, String source, int questionCount,
                              int questionSeconds, boolean shared, UUID schoolId, Person author, Person updatedBy,
                              String createdAt, String updatedAt, int version, boolean canEdit, boolean canArchive,
                              String archivedAt) {}

    /** Quiz avec ses questions et leur corrigé ; released : partage retiré par le principal (le quiz quitte sa vue). */
    public record QuizDetail(UUID id, String title, String levelCode, String source, int questionCount,
                             int questionSeconds, boolean shared, UUID schoolId, Person author, Person updatedBy,
                             String createdAt, String updatedAt, int version, boolean canEdit, boolean canArchive,
                             String archivedAt, ArrayNode questions, boolean released) {}

    public record RevisionView(int version, String editedAt, Person editor, String change, List<String> fields) {}

    public record QuizHistory(UUID quizId, List<RevisionView> revisions) {}
}
