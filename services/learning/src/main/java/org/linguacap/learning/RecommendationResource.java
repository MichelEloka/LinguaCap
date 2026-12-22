package org.linguacap.learning;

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
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;
import org.linguacap.common.ServiceClient;

/**
 * Cours proposé hors planning (EVO-014) : le professeur référent, un professeur de l'école de l'élève (EVO-098) ou
 * l'administration propose à l'élève une activité ou un module d'une version de cours publiée de sa langue, ou une de
 * ses ressources, avec une note de 300 caractères. Sans effet sur le planning, le contrat ni les durées (règle du
 * Ciné-club) : c'est un conseil, ouvert à tous les professeurs de l'élève ; l'élève l'écarte ou la marque terminée.
 */
@Path("/v1/learning/course-recommendations")
@Produces(MediaType.APPLICATION_JSON)
public class RecommendationResource {
    private static final String SLUG = "[a-z0-9]+(-[a-z0-9]+)*";

    @Inject Actor actor;
    @Inject LearnerAccess access;
    @Inject ServiceClient services;
    @Inject RecommendationStore store;
    @Inject ResourceResource resources;
    @Inject PathStore paths;
    @Inject TeachingLevels teaching;

    @ConfigProperty(name = "lingua.services.catalogue")
    String catalogueUrl;

    @POST
    @Consumes(MediaType.APPLICATION_JSON)
    public Response recommend(RecommendationRequest request) {
        UUID callerId = actor.id();
        if (request == null || request.learnerId() == null) throw HttpError.badRequest("Indiquez l’élève.");
        UUID learnerId = LearnerAccess.parse(request.learnerId());
        LearnerAccess.Viewer viewer = access.viewer(callerId, learnerId);
        if (!viewer.staff()) {
            throw HttpError.forbidden("Les professeurs de l’élève et l’administration lui proposent des cours.");
        }
        String note = request.note() == null ? "" : request.note().strip();
        if (note.length() > 300) throw HttpError.badRequest("La note tient en 300 caractères au plus.");
        RecommendationStore.Target target = request.resourceId() != null ? resourceTarget(request, viewer)
                : courseTarget(request, viewer);
        // Un professeur certifié ne propose que des cours des niveaux qu'il peut enseigner (EVO-109).
        teaching.require(callerId, viewer.role(), TeachingRules.levels(target.levelCode()));
        RecommendationStore.RecommendationRow row = store.create(learnerId, target, callerId,
                viewer.teacher() ? "teacher" : "admin", note);
        return Response.status(Response.Status.CREATED).entity(view(row, resourceViews(callerId, List.of(row)))).build();
    }

    /** Propositions de l'élève (lui-même, ses professeurs ou l'administration avec learnerId). */
    @GET
    public RecommendationList list(@QueryParam("learnerId") String learnerId) {
        UUID callerId = actor.id();
        UUID learner = access.resolve(callerId, learnerId);
        List<RecommendationStore.RecommendationRow> rows = store.list(learner);
        Map<UUID, ResourceResource.TeacherResourceView> views = resourceViews(callerId, rows);
        return new RecommendationList(rows.stream().map(row -> view(row, views)).toList());
    }

    @POST
    @Path("/{id}/dismiss")
    @Consumes(MediaType.APPLICATION_JSON)
    public CourseRecommendation dismiss(@PathParam("id") UUID id) {
        return close(id, false);
    }

    @POST
    @Path("/{id}/done")
    @Consumes(MediaType.APPLICATION_JSON)
    public CourseRecommendation done(@PathParam("id") UUID id) {
        return close(id, true);
    }

    private CourseRecommendation close(UUID id, boolean done) {
        UUID callerId = actor.id();
        RecommendationStore.RecommendationRow row = store.byId(id);
        if (row == null) throw HttpError.notFound("Proposition introuvable.");
        if (!row.learnerId().equals(callerId)) throw HttpError.forbidden("Seul l’élève clôt une proposition qui lui est faite.");
        RecommendationStore.RecommendationRow closed = store.close(id, done);
        return view(closed, resourceViews(callerId, List.of(closed)));
    }

    /** Ressource du professeur appelant (l'administration : toute ressource), non archivée. */
    private RecommendationStore.Target resourceTarget(RecommendationRequest request, LearnerAccess.Viewer viewer) {
        if (request.trackVersionId() != null || request.moduleId() != null || request.activityId() != null) {
            throw HttpError.badRequest("Proposez une ressource, ou une activité ou un module du catalogue.");
        }
        UUID resourceId = LearnerAccess.parse(request.resourceId());
        ResourceStore.ResourceRow resource = resources.row(resourceId);
        if (resource == null) throw HttpError.notFound("Ressource introuvable.");
        // EVO-126 : la sienne, ou une ressource de son école actuelle.
        if (!viewer.admin() && !resources.usableBy(viewer.callerId(), resource)) {
            throw HttpError.forbidden("Vous ne proposez que vos ressources et celles de votre école.");
        }
        if (resource.archived()) throw HttpError.conflict("Cette ressource est archivée.");
        return new RecommendationStore.Target(resource.levelCode(), null, null, null, resourceId, resource.title());
    }

    /** Activité ou module d'une version de cours publiée, dans la langue de l'élève. */
    private RecommendationStore.Target courseTarget(RecommendationRequest request, LearnerAccess.Viewer viewer) {
        if (request.trackVersionId() == null || request.moduleId() == null || !request.moduleId().matches(SLUG)
                || request.moduleId().length() > 120 || request.activityId() != null
                && (!request.activityId().matches(SLUG) || request.activityId().length() > 120)) {
            throw HttpError.badRequest("Indiquez la version, le module (ou l’activité), ou une ressource.");
        }
        UUID versionId = LearnerAccess.parse(request.trackVersionId());
        JsonNode track = services.request(catalogueUrl, "/v1/internal/tracks/" + versionId, "GET", viewer.callerId(), null);
        if (!"published".equals(track.path("status").asText())) {
            throw HttpError.conflict("Seule une version publiée peut être proposée.");
        }
        if (!"course".equals(track.path("kind").asText("course"))) {
            throw HttpError.conflict("Proposez un cours : les banques d’exercices ont leur espace.");
        }
        String language = track.hasNonNull("languageId") ? track.path("languageId").asText() : "de";
        String learnerLanguage = viewer.languageId();
        if (learnerLanguage == null) {
            PathStore.PathRow path = paths.latest(viewer.learnerId());
            learnerLanguage = path == null ? null : path.languageId();
        }
        if (learnerLanguage != null && !learnerLanguage.equals(language)) {
            throw HttpError.conflict("Cette version n’est pas dans la langue de l’élève.");
        }
        JsonNode module = null;
        for (JsonNode candidate : track.path("modules")) {
            if (request.moduleId().equals(candidate.path("id").asText())) module = candidate;
        }
        if (module == null) throw HttpError.notFound("Module introuvable dans cette version.");
        String title = module.path("title").asText();
        if (request.activityId() != null) {
            JsonNode activity = null;
            for (JsonNode candidate : module.path("activities")) {
                if (request.activityId().equals(candidate.path("id").asText())) activity = candidate;
            }
            if (activity == null) throw HttpError.notFound("Activité introuvable dans ce module.");
            title = activity.path("title").asText(title);
        }
        if (title.isBlank()) title = request.activityId() != null ? request.activityId() : request.moduleId();
        String level = track.path("levelCode").asText(null);
        return new RecommendationStore.Target(level != null && level.matches("[ABC][12]") ? level : null, versionId,
                request.moduleId(), request.activityId(), null, title.length() > 160 ? title.substring(0, 160) : title);
    }

    private Map<UUID, ResourceResource.TeacherResourceView> resourceViews(UUID callerId,
                                                                          List<RecommendationStore.RecommendationRow> rows) {
        return resources.views(callerId, rows.stream().map(RecommendationStore.RecommendationRow::resourceId)
                .filter(Objects::nonNull).distinct().toList(), true);
    }

    private static CourseRecommendation view(RecommendationStore.RecommendationRow row,
                                             Map<UUID, ResourceResource.TeacherResourceView> resources) {
        return new CourseRecommendation(row.id(), row.learnerId(), row.levelCode(), row.trackVersionId(), row.moduleId(),
                row.activityId(), row.resourceId(), row.title(), row.recommendedBy(), row.recommendedByRole(), row.note(),
                row.createdAt().toString(), text(row.doneAt()), text(row.dismissedAt()),
                row.resourceId() == null ? null : resources.get(row.resourceId()));
    }

    private static String text(Object value) {
        return value == null ? null : value.toString();
    }

    // --- Formes JSON (linguacap-react/src/integration/sessions.ts) ---------------------------------------------------

    public record RecommendationRequest(String learnerId, String trackVersionId, String moduleId, String activityId,
                                        String resourceId, String note) {}

    /** resource : vue de la ressource proposée (null pour un cours du catalogue, ou une ressource effacée). */
    public record CourseRecommendation(UUID id, UUID learnerId, String levelCode, UUID trackVersionId, String moduleId,
                                       String activityId, UUID resourceId, String title, UUID recommendedBy,
                                       String recommendedByRole, String note, String createdAt, String doneAt,
                                       String dismissedAt, ResourceResource.TeacherResourceView resource) {}

    public record RecommendationList(List<CourseRecommendation> recommendations) {}
}
