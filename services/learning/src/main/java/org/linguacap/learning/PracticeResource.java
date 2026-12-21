package org.linguacap.learning;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;
import org.linguacap.common.IdentityClient;
import org.linguacap.common.ServiceClient;
import org.linguacap.learning.PracticeRules.Context;
import org.linguacap.learning.PracticeRules.PracticeLevel;
import org.linguacap.learning.PracticeRules.PracticeOverview;
import org.linguacap.learning.PracticeRules.PracticeRecommendation;

/**
 * Espace exercices (EVO-045), facultatif : banques d'entraînement par type et modèles d'épreuves au format des
 * certifications, publiés au catalogue comme des versions de genre practice et certification, avec la progression de
 * l'élève, ses recommandations et les séries (ou sujets d'examens blancs, EVO-018) proposés par son professeur référent,
 * son correcteur désigné ou l'administration. Lecture : l'élève, son référent, son correcteur désigné (permission
 * Correction) et l'administration, décidés par Identités ; un tiers est refusé. Lecture d'une série, remise, répétition et
 * production : routes existantes de la bibliothèque et d'Évaluations ; un sujet proposé s'ouvre par les examens blancs
 * d'Évaluations. Aucun événement : hors parcours, hors contrat, hors durées conseillées.
 */
@Path("/v1/learning")
@Produces(MediaType.APPLICATION_JSON)
public class PracticeResource {
    private static final Logger LOG = Logger.getLogger(PracticeResource.class);

    @Inject Actor actor;
    @Inject IdentityClient identities;
    @Inject ServiceClient services;
    @Inject LibraryContent content;
    @Inject PracticeStore store;
    @Inject ObjectMapper mapper;
    @Inject PathStore paths;
    @Inject PathResource pathResource;
    @Inject TeachingLevels teaching;

    @ConfigProperty(name = "lingua.services.identity") String identityUrl;
    @ConfigProperty(name = "lingua.services.catalogue") String catalogueUrl;
    @ConfigProperty(name = "lingua.services.assessment") String assessmentUrl;

    /**
     * Élève consulté et place de l'appelant : learner (l'élève lui-même), teacher (référent), reviewer (correcteur
     * désigné) ou admin. languageId : langue de l'élève, null si elle est inconnue.
     */
    record Reader(UUID callerId, UUID learnerId, String role, String languageId) {
        boolean self() {
            return callerId.equals(learnerId);
        }
    }

    /**
     * Espace exercices d'un niveau (paramètre level, sinon le niveau en cours) : types et séries avec le dernier
     * résultat, modèles de certification avec le résultat par épreuve, trois recommandations au plus. Sans Évaluations,
     * l'espace reste lisible sans résultats.
     */
    @GET
    @Path("/practice")
    public PracticeOverview practice(@QueryParam("level") String level, @QueryParam("learnerId") String learnerId) {
        UUID callerId = actor.id();
        String requested = PracticeRules.level(level);
        Reader reader = reader(callerId, learnerId);
        if (reader.languageId() == null) {
            if (requested != null) throw HttpError.notFound("Ce niveau n’a pas encore d’espace exercices.");
            return new PracticeOverview(null, List.of(), null, List.of(), null, List.of());
        }
        Context context = store.context(reader.learnerId());
        List<PracticeLevel> levels = PracticeRules.levels(tracks(callerId, reader.languageId(), null),
                tracks(callerId, reader.languageId(), "practice"), tracks(callerId, reader.languageId(), "certification"),
                context.levelCode());
        PracticeLevel selected = PracticeRules.selected(levels, requested, context.levelCode());
        if (selected == null) return PracticeRules.overview(reader.languageId(), levels, null, null);
        JsonNode practice = selected.practiceVersionId() == null ? null : content.track(callerId, selected.practiceVersionId());
        JsonNode certification = selected.certificationVersionId() == null ? null
                : content.track(callerId, selected.certificationVersionId());
        List<PracticeRecommendation> proposals = store.recommendations(reader.learnerId());
        PracticeRules.Inputs inputs = new PracticeRules.Inputs(practice, certification,
                content.grades(callerId, reader.learnerId()), missions(reader), proposals, context,
                mockSubjects(reader, selected.levelCode(), proposals));
        return withCertificate(callerId, reader, context, PracticeRules.overview(reader.languageId(), levels, selected, inputs));
    }

    /**
     * Sujets d'examens blancs du niveau et tentatives de l'élève (GET /v1/assessments/mock-exams, lu avec l'identité de
     * l'appelant), seulement si un sujet y est proposé et pas écarté : titre et format de la recommandation, et « passé
     * depuis la proposition ». Sans Évaluations, la proposition attend (l'examen ne pourrait pas s'ouvrir non plus).
     */
    private Map<String, PracticeRules.MockSubjectState> mockSubjects(Reader reader, String levelCode,
                                                                     List<PracticeRecommendation> proposals) {
        boolean proposed = proposals.stream().anyMatch(proposal -> proposal.dismissedAt() == null
                && proposal.levelCode().equals(levelCode) && PracticeRules.isMockSubject(proposal.activityId()));
        if (!proposed) return Map.of();
        String path = "/v1/assessments/mock-exams?level=" + levelCode + (reader.self() ? "" : "&learnerId=" + reader.learnerId());
        try {
            return PracticeRules.mockSubjects(services.request(assessmentUrl, path, "GET", reader.callerId(), null));
        } catch (WebApplicationException error) {
            LOG.debugf("Assessment mock exams unavailable for the practice space (HTTP %d)", error.getResponse().getStatus());
            return Map.of();
        }
    }

    /**
     * Objectif « certificat » du parcours en cours (EVO-021) : « Examen blanc au format … » en tête des recommandations
     * du dernier niveau, si un sujet de ce format (ou qui le prépare) est publié.
     */
    private PracticeOverview withCertificate(UUID callerId, Reader reader, Context context, PracticeOverview overview) {
        PathStore.PathRow path = paths.latest(reader.learnerId());
        if (path == null || !"active".equals(path.status()) || path.targetCertificate() == null
                || path.targetCertificate().format() == null || !path.targetCertificate().levelCode().equals(overview.level())
                || !overview.level().equals(context.levelCode())) {
            return overview;
        }
        CertificateRules.TargetCertificate certificate = path.targetCertificate();
        boolean available = pathResource.catalogue(callerId)
                .mockOffer(path.languageId(), certificate.levelCode(), certificate.format()) != null;
        List<PracticeRules.Recommendation> recommendations = PracticeRules.withCertificate(overview.recommendations(),
                certificate, overview.level(), context.levelCode(), available);
        if (recommendations == overview.recommendations()) return overview;
        return new PracticeOverview(overview.languageId(), overview.levels(), overview.level(), overview.skills(),
                overview.certification(), recommendations);
    }

    @GET
    @Path("/practice-recommendations")
    public List<PracticeRecommendation> recommendations(@QueryParam("learnerId") String learnerId) {
        return store.recommendations(reader(actor.id(), learnerId).learnerId());
    }

    /**
     * Propose une série d'une banque publiée (ou une partie d'un modèle de certification), ou un sujet d'examen blanc
     * publié (activityId « b1-m3 » ou « b1-c1 », EVO-018), de la langue et du niveau indiqués : professeur référent,
     * professeur de l'école de l'élève (EVO-098), correcteur désigné ou administration (403 pour tout autre compte, élève
     * compris), même note de 300 caractères.
     * Rien n'est planifié ; l'élève voit la proposition dans ses recommandations, sur la série ou vers la présentation du
     * sujet.
     */
    @POST
    @Path("/practice-recommendations")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response recommend(RecommendationRequest request) {
        UUID callerId = actor.id();
        if (request == null || request.learnerId() == null) throw HttpError.badRequest("Indiquez l’élève, le niveau et la série.");
        String note = PracticeRules.recommendationNote(request.levelCode(), request.activityId(), request.note());
        if (callerId.equals(request.learnerId())) {
            throw HttpError.forbidden("Seuls les professeurs de l’élève, son correcteur désigné et l’administration proposent une série.");
        }
        Reader staff = staff(callerId, request.learnerId());
        String levelCode = PracticeRules.level(request.levelCode());
        if (PracticeRules.isMockSubject(request.activityId())) {
            if (staff.languageId() == null || !mockSubject(callerId, staff.languageId(), levelCode, request.activityId())) {
                throw HttpError.notFound("Examen blanc introuvable parmi les sujets publiés de ce niveau.");
            }
        } else if (staff.languageId() == null || !bankActivity(callerId, staff.languageId(), levelCode, request.activityId())) {
            throw HttpError.notFound("Série introuvable dans l’espace exercices de ce niveau.");
        }
        // Un professeur certifié (référent, de l'école ou correcteur désigné) ne propose que des séries des niveaux
        // qu'il peut enseigner (EVO-109) ; l'administration n'est jamais limitée.
        teaching.require(callerId, "admin".equals(staff.role()) ? "admin" : "teacher", TeachingRules.levels(levelCode));
        PracticeRecommendation created = store.recommend(staff.learnerId(), levelCode, request.activityId(), callerId,
                staff.role(), note);
        return Response.status(Response.Status.CREATED).entity(created).build();
    }

    @POST
    @Path("/practice-recommendations/{recommendationId}/dismiss")
    @Consumes(MediaType.APPLICATION_JSON)
    public PracticeRecommendation dismiss(@PathParam("recommendationId") String recommendationId) {
        Reader learner = learnerOnly(actor.id(), "Seul l’élève écarte une série proposée.");
        return store.dismiss(learner.learnerId(), id(recommendationId));
    }

    /**
     * Le sujet d'examen blanc est publié pour cette langue et ce niveau : route interne du catalogue GET
     * /v1/internal/mock-exams?languageId=&level= (celle que lisent le planning et l'objectif « certificat »). Un catalogue
     * qui ne répond pas donne 503, jamais un « introuvable ».
     */
    private boolean mockSubject(UUID callerId, String languageId, String levelCode, String key) {
        if (!languageId.matches("[a-z]{2}")) return false;
        JsonNode listing = services.request(catalogueUrl, "/v1/internal/mock-exams?languageId=" + languageId + "&level="
                + levelCode, "GET", callerId, null);
        return PracticeRules.listedMockSubject(listing, levelCode, key) != null;
    }

    /** La série ou la partie existe dans la banque ou le modèle publiés de cette langue et de ce niveau. */
    private boolean bankActivity(UUID callerId, String languageId, String levelCode, String activityId) {
        for (String kind : List.of("practice", "certification")) {
            for (JsonNode summary : tracks(callerId, languageId, kind)) {
                if (!levelCode.equals(summary.path("levelCode").asText())) continue;
                JsonNode track = content.track(callerId, UUID.fromString(summary.path("versionId").asText()));
                if (track == null) continue;
                for (JsonNode module : track.path("modules")) {
                    for (JsonNode activity : module.path("activities")) {
                        if (activityId.equals(activity.path("id").asText())
                                && PracticeRules.SERIES_KINDS.contains(activity.path("kind").asText())) {
                            return true;
                        }
                    }
                }
            }
        }
        return false;
    }

    /**
     * Versions publiées d'un genre (null : les cours) dans la langue de l'élève, dans l'ordre du catalogue. Le genre de
     * chaque version est revérifié : un catalogue antérieur aux genres ignorerait ?kind= et ne servirait que des cours,
     * jamais pris pour une banque.
     */
    private List<JsonNode> tracks(UUID callerId, String languageId, String kind) {
        String path = kind == null ? "/v1/tracks" : "/v1/tracks?kind=" + kind;
        String expected = kind == null ? "course" : kind;
        return LibraryContent.publishedTracks(services.request(catalogueUrl, path, "GET", callerId, null), languageId).stream()
                .filter(track -> expected.equals(track.path("kind").asText("course"))).toList();
    }

    /**
     * Productions de l'élève, les plus récentes d'abord : lues avec l'identité de l'appelant (l'élève, ou ?learnerId=
     * pour le référent et l'administration). Un correcteur désigné n'y a pas accès chez Évaluations : l'espace reste
     * lisible sans l'état des productions, comme si Évaluations était indisponible.
     */
    private JsonNode missions(Reader reader) {
        String path = "/v1/assessments/missions" + (reader.self() ? "" : "?learnerId=" + reader.learnerId());
        try {
            return services.request(assessmentUrl, path, "GET", reader.callerId(), null);
        } catch (WebApplicationException error) {
            LOG.debugf("Assessment missions unavailable for the practice space (HTTP %d)", error.getResponse().getStatus());
            return mapper.createArrayNode();
        }
    }

    /** Lecteur : l'élève lui-même (sans paramètre), ou un élève demandé par son référent, son correcteur ou l'administration. */
    private Reader reader(UUID callerId, String requestedLearnerId) {
        if (requestedLearnerId != null) {
            UUID learnerId = LearnerAccess.parse(requestedLearnerId);
            if (!learnerId.equals(callerId)) return staff(callerId, learnerId);
        }
        return learnerOnly(callerId, "Sélectionnez un élève auquel votre compte a accès.");
    }

    private Reader learnerOnly(UUID callerId, String refusal) {
        JsonNode me = identities.current(callerId);
        if (!"learner".equals(me.path("role").asText())) throw HttpError.forbidden(refusal);
        return new Reader(callerId, callerId, "learner", LibraryContent.nullable(me.path("languageId")));
    }

    /**
     * Membre de l'équipe pédagogique de l'élève : Identités dit si l'appelant peut corriger cet élève (administration,
     * professeur référent, professeur de son école (EVO-098), correcteur désigné avec la permission Correction). La
     * langue de l'élève vient d'Identités pour tous sauf le correcteur désigné, qui la lit dans son parcours.
     */
    private Reader staff(UUID callerId, UUID learnerId) {
        JsonNode right = null;
        for (JsonNode item : services.request(identityUrl, "/v1/internal/identity/graders", "POST", callerId,
                Map.of("learnerIds", List.of(learnerId)))) {
            if (learnerId.toString().equals(item.path("learnerId").asText())) right = item;
        }
        if (right == null) throw HttpError.notFound("Élève introuvable.");
        if (!right.path("canGrade").asBoolean()) {
            throw HttpError.forbidden("Seuls l’élève, ses professeurs, son correcteur désigné et l’administration"
                    + " ont accès à l’espace exercices de cet élève.");
        }
        LearnerAccess.Staff staff = LearnerAccess.staff(callerId,
                "admin".equals(identities.current(callerId).path("role").asText()), right);
        String languageId = staff.readsLearnerProfile()
                ? LibraryContent.nullable(identities.learner(callerId, learnerId).path("languageId"))
                : store.pathLanguage(learnerId);
        return new Reader(callerId, learnerId, staff.role, languageId);
    }

    private static UUID id(String value) {
        try {
            UUID id = UUID.fromString(value);
            if (id.toString().equalsIgnoreCase(value)) return id;
        } catch (IllegalArgumentException | NullPointerException ignored) {
            // Même réponse pour toutes les formes invalides.
        }
        throw HttpError.notFound("Proposition introuvable.");
    }

    /** note : 300 caractères au plus, facultative. */
    public record RecommendationRequest(UUID learnerId, String levelCode, String activityId, String note) {}
}
