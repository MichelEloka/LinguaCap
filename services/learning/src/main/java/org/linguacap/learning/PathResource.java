package org.linguacap.learning;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.NullNode;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;
import org.linguacap.common.IdentityClient;
import org.linguacap.common.ServiceClient;
import org.linguacap.learning.AdjustmentStore.AdjustmentRow;
import org.linguacap.learning.LearnerAccess.Viewer;
import org.linguacap.learning.PathStore.AdditionRow;
import org.linguacap.learning.PathStore.LevelChoice;
import org.linguacap.learning.PathStore.PathRow;
import org.linguacap.learning.PathStore.RevisionRow;
import org.linguacap.learning.PathStore.StepRow;
import org.linguacap.learning.Planner.Day;

/**
 * Parcours multi-niveaux : accueil de l'élève, estimation d'un objectif, brouillon, jours, planning global, validation,
 * pause, reprise, passage au niveau suivant et ajouts de cours. Les routes historiques des inscriptions et le lien avec
 * Évaluations délèguent ici quand l'inscription appartient à un parcours. EVO-014 : modifications d'une séance par le
 * professeur (exceptions de jour, déplacement, retrait, ordre, note), entrées du planificateur relues à chaque
 * proposition, et ajouts « dans cette séance » ou d'une ressource du professeur.
 */
@ApplicationScoped
@Path("/v1/learning")
@Produces(MediaType.APPLICATION_JSON)
public class PathResource {
    private static final Logger LOG = Logger.getLogger(PathResource.class);
    private static final String SLUG = "[a-z0-9]+(-[a-z0-9]+)*";
    /**
     * Origine d'une proposition calculée après une action de l'équipe sur le contenu ou les séances (modification,
     * annulation d'une modification, ajout ou retrait d'un cours ou d'une ressource) : gardée dans le plan proposé et
     * portée par learning.plan_validated (cause) quand cette proposition est validée, pour que Suivi ne double pas
     * l'avis de séance modifiée ou de cours ajouté par un avis « planning mis à jour ».
     */
    static final String CAUSE_ADJUSTMENT = "adjustment";

    @Inject Actor actor;
    @Inject LearnerAccess access;
    @Inject IdentityClient identities;
    @Inject ServiceClient services;
    @Inject PathStore paths;
    @Inject ContractStore contracts;
    @Inject GoalStore goals;
    @Inject CourseStore courses;
    @Inject ObjectMapper mapper;
    @Inject AdjustmentStore adjustments;
    @Inject StaffNames names;
    @Inject ResourceResource resources;
    @Inject TeachingLevels teaching;

    @ConfigProperty(name = "lingua.services.catalogue")
    String catalogueUrl;
    @ConfigProperty(name = "lingua.services.assessment")
    String assessmentUrl;
    @ConfigProperty(name = "lingua.services.identity")
    String identityUrl;

    // --- Accueil et estimation ------------------------------------------------------------------------------

    /** Étapes de l'accueil de l'élève : langue, test de niveau, résultat, objectif, jours, planning, démarrage. */
    @GET
    @Path("/onboarding")
    public OnboardingState onboarding() {
        UUID callerId = actor.id();
        JsonNode me = identities.current(callerId);
        if (!"learner".equals(me.path("role").asText())) throw HttpError.forbidden("L’accueil est réservé aux élèves.");
        Viewer viewer = access.viewer(callerId, callerId);
        String languageId = me.hasNonNull("languageId") ? me.path("languageId").asText() : viewer.languageId();
        OnboardingTeacher teacher = viewer.teacherId() == null ? null
                : new OnboardingTeacher(viewer.teacherId().toString(), teacherName(callerId));
        PathRow path = paths.latest(callerId);
        if (path != null && "withdrawn".equals(path.status())) path = null;
        JsonNode placement = latestPlacement(callerId, callerId, languageId);
        if (languageId == null && path != null) languageId = path.languageId();

        JsonNode language = languageId == null ? null : language(callerId, languageId);
        OnboardingProgress progress = onboardingProgress(catalogue(callerId), languageId, language,
                path == null ? null : path.status(), path != null && path.availabilityConfirmedAt() != null, placement);
        // Identités ne bloque pas le changement de langue : elle se verrouille dès que le parcours démarre ou que
        // l'élève est suivi (langue choisie par le professeur).
        return new OnboardingState(viewer.accompanied(), languageId, viewer.accompanied() || progress.started(), teacher,
                placement == null ? null : new OnboardingPlacement(placement.path("id").asText(),
                        placement.path("status").asText(), progress.placedLevel(), text(placement.path("completedAt"))),
                path == null ? null : new OnboardingPath(path.id().toString(), path.status(), path.validatedRevision()),
                progress.steps(), progress.started(), progress.blocked(),
                PathRules.startCeiling(null, paths.completedTargets(callerId)));
    }

    /**
     * Calcul de l'accueil d'un élève, partagé avec la vue du professeur (LearnerStateResource) : étapes, démarrage et
     * blocage. pathStatus : parcours ouvert ou le plus récent, null sans parcours (ou retiré) ; language : langue du
     * catalogue (null si le catalogue ne la décrit pas) ; placement : dernière tentative du test de niveau, ou null.
     */
    OnboardingProgress onboardingProgress(Catalogue catalogue, String languageId, JsonNode language, String pathStatus,
                                          boolean availabilityConfirmed, JsonNode placement) {
        boolean placed = placement != null && "completed".equals(placement.path("status").asText());
        String placedLevel = placed ? text(placement.path("placedLevel")) : null;
        boolean started = pathStatus != null && !"draft".equals(pathStatus);
        String blocked = null;
        if (!started && language != null) {
            if (!"available".equals(language.path("status").asText("available"))) blocked = "language_unavailable";
            else if (!placed && !language.path("placementAvailable").asBoolean(true)) blocked = "placement_unavailable";
        }
        if (!started && blocked == null && placed && pathStatus == null && languageId != null
                && PathRules.allowedTargets(placedLevel, catalogue.published(languageId).keySet()).isEmpty()) {
            blocked = "no_target_available";
        }
        return new OnboardingProgress(OnboardingRules.steps(languageId != null, placed, pathStatus, availabilityConfirmed,
                blocked), started, blocked, placedLevel);
    }

    /** Étapes de l'accueil, démarrage du parcours, blocage éventuel et niveau placé par le test. */
    record OnboardingProgress(List<OnboardingStep> steps, boolean started, String blocked, String placedLevel) {}

    /** Charge et difficulté d'un objectif, bandes du barème, cibles autorisées et jours proposés. */
    @POST
    @Path("/paths/estimate")
    @Consumes(MediaType.APPLICATION_JSON)
    public Estimate estimate(EstimateRequest request) {
        UUID callerId = actor.id();
        if (request == null || request.targetDate() == null) {
            throw HttpError.badRequest("Indiquez le niveau visé et la date cible.");
        }
        UUID learnerId = request.learnerId() == null ? callerId : LearnerAccess.parse(request.learnerId());
        if (request.learnerId() == null) access.resolve(callerId, null);
        Viewer viewer = access.viewer(callerId, learnerId);
        PathRow path = null;
        if (request.pathId() != null) {
            path = paths.byId(parseId(request.pathId(), "Parcours introuvable."));
            if (path == null || !path.learnerId().equals(learnerId)) throw HttpError.notFound("Parcours introuvable.");
        }
        String languageId = path != null ? path.languageId() : viewer.languageId() != null ? viewer.languageId() : "de";
        CertificateRules.TargetCertificate certificate = certificate(callerId, languageId, request.targetCertificate(),
                path == null ? null : path.targetCertificate());
        String targetLevel = CertificateRules.targetLevel(request.targetLevel(), certificate);
        String startLevel = request.startLevel() != null ? PathRules.checkStartLevel(request.startLevel())
                : path != null ? path.startLevel() : placedLevel(callerId, learnerId, languageId);
        LocalDate today = today();
        boolean active = path != null && "active".equals(path.status());
        LocalDate start = request.startDate() != null ? date(request.startDate())
                : active ? later(today, path.startDate()) : path != null ? path.startDate() : today;
        LocalDate target = date(request.targetDate());
        PathRules.checkTarget(start, target);
        LocalDate examDate = CertificateRules.checkExamDate(request.examDate(), certificate, target, today);

        Catalogue catalogue = catalogue(callerId);
        Map<String, Track> published = catalogue.published(languageId);
        List<String> allowed = PathRules.allowedTargets(startLevel, published.keySet());
        List<Slot> slots = active ? slotsFor(path, paths.steps(path.id()), targetLevel, catalogue)
                : freshSlots(startLevel, targetLevel, published, allowed);
        List<PathPlanner.Level> levels = levels(slots, catalogue, active ? paths.additions(path.id()) : List.of(),
                active ? adjustments.active(path.id()) : List.of(), new Goal(certificate, examDate));
        int required = PathPlanner.requiredMinutes(levels);
        PathRules.Difficulty difficulty = PathRules.difficulty(required, start, target);
        int weekly = difficulty.requiredWeeklyMinutes();
        List<EstimateLevel> estimateLevels = new ArrayList<>();
        for (int index = 0; index < slots.size(); index++) {
            PathPlanner.Level level = levels.get(index);
            if (!level.open()) continue;
            estimateLevels.add(new EstimateLevel(level.levelCode(), slots.get(index).versionId().toString(),
                    PathPlanner.levelMinutes(level)));
        }
        long days = ChronoUnit.DAYS.between(start, target);
        return new Estimate(languageId, startLevel, targetLevel, start.toString(), target.toString(),
                Math.round(days / 7.0 * 10) / 10.0, required, estimateLevels, weekly,
                new DailyMinutes((int) Math.ceil(weekly / 5.0), (int) Math.ceil(weekly / 7.0)), difficulty,
                PathRules.bands(required, start), allowed, start.plusDays(7).toString(),
                start.plusDays(PathRules.MAX_PATH_DAYS).toString(), PathRules.suggestedAvailability(weekly),
                mockItems(levels), CertificateRules.examDateWarning(target, examDate));
    }

    /**
     * Certificat visé d'une demande (EVO-021) : équivalence de la langue choisie dans le catalogue, null sans choix.
     * {@code current} : certificat déjà retenu, gardé tel quel même s'il a quitté le catalogue depuis.
     */
    CertificateRules.TargetCertificate certificate(UUID callerId, String languageId, TargetCertificateRequest choice,
                                                   CertificateRules.TargetCertificate current) {
        if (choice == null) return null;
        return CertificateRules.resolve(new CertificateRules.CertificateChoice(choice.name(), choice.issuer()),
                language(callerId, languageId), current);
    }

    /** Examens blancs au format planifiés dans les niveaux ouverts (estimation), dans l'ordre du planning. */
    static List<MockItem> mockItems(List<PathPlanner.Level> levels) {
        List<MockItem> items = new ArrayList<>();
        for (PathPlanner.Level level : levels) {
            if (!level.open() || level.mocks() == null) continue;
            for (Planner.Item item : PathPlanner.levelItems(level)) {
                if (CertificateRules.MOCK.equals(item.kind())) items.add(new MockItem(item.mockFamily(), item.minutes()));
            }
        }
        return items;
    }

    // --- Brouillon et objectif ------------------------------------------------------------------------------

    /** L'élève crée son parcours à partir de son test de niveau : brouillon et proposition n°1. */
    @POST
    @Path("/paths")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response create(PathCreateRequest request) {
        UUID callerId = actor.id();
        if (!"learner".equals(access.role(callerId))) throw HttpError.forbidden("Seul l’élève crée son parcours.");
        if (request == null || request.placementAttemptId() == null || request.startDate() == null
                || request.targetDate() == null) {
            throw HttpError.badRequest("Indiquez votre test de niveau, le niveau visé et les dates.");
        }
        Viewer viewer = access.viewer(callerId, callerId);
        UUID attemptId = parseId(request.placementAttemptId(), "Test de niveau introuvable.");
        JsonNode placement = placement(callerId, callerId, attemptId);
        if (!"completed".equals(placement.path("status").asText())) {
            throw HttpError.conflict("Terminez votre test de niveau avant de choisir votre objectif.");
        }
        // Nouveau contrat après un parcours terminé (EVO-118) : le niveau atteint vaut le résultat du test.
        String placedLevel = PathRules.startCeiling(text(placement.path("placedLevel")), paths.completedTargets(callerId));
        String languageId = text(placement.path("languageId")) != null ? text(placement.path("languageId"))
                : viewer.languageId() != null ? viewer.languageId() : "de";
        String startLevel = request.startLevel() == null ? placedLevel : PathRules.checkStartLevel(request.startLevel());
        PathRules.checkStartLevel(startLevel);
        PathRules.checkStartNotAbovePlacement(startLevel, placedLevel);
        CertificateRules.TargetCertificate certificate = certificate(callerId, languageId, request.targetCertificate(), null);
        String targetLevel = CertificateRules.targetLevel(request.targetLevel(), certificate);
        LocalDate start = date(request.startDate());
        LocalDate target = date(request.targetDate());
        PathRules.checkDates(start, target, today());
        LocalDate examDate = CertificateRules.checkExamDate(request.examDate(), certificate, target, today());

        Catalogue catalogue = catalogue(callerId);
        Map<String, Track> published = catalogue.published(languageId);
        List<Slot> slots = freshSlots(startLevel, targetLevel, published, PathRules.allowedTargets(startLevel, published.keySet()));
        List<PathPlanner.Level> levels = levels(slots, catalogue, List.of(), List.of(), new Goal(certificate, examDate));
        int required = PathPlanner.requiredMinutes(levels);
        PathRules.Difficulty difficulty = PathRules.difficulty(required, start, target);
        PathRules.checkObjective(difficulty.code());
        List<Day> days = PathRules.suggestedAvailability(difficulty.requiredWeeklyMinutes());
        UUID pathId = paths.createDraft(callerId, languageId, startLevel, targetLevel, start, target,
                difficulty.requiredWeeklyMinutes(), required, difficulty.code(), attemptId, choices(slots), days, certificate,
                examDate);
        PathRow path = paths.byId(pathId);
        propose(path, callerId, days, start, target, catalogue);
        return Response.status(Response.Status.CREATED).entity(view(paths.byId(pathId), viewer)).build();
    }

    /** Parcours de l'élève (ouvert, sinon le plus récent), ou null. */
    @GET
    @Path("/path")
    public JsonNode path(@QueryParam("learnerId") String requestedLearnerId) {
        UUID callerId = actor.id();
        UUID learnerId = access.resolve(callerId, requestedLearnerId);
        PathRow path = paths.latest(learnerId);
        if (path == null) return NullNode.getInstance();
        return mapper.valueToTree(view(path, access.viewer(callerId, learnerId)));
    }

    /** Nouvel objectif d'un brouillon (l'élève) : niveaux, dates et niveau de départ. */
    @PUT
    @Path("/paths/{pathId}/objective")
    @Consumes(MediaType.APPLICATION_JSON)
    public PathView objective(@PathParam("pathId") UUID pathId, ObjectiveRequest request) {
        UUID callerId = actor.id();
        PathRow path = readable(pathId);
        Viewer viewer = access.viewer(callerId, path.learnerId());
        if (!viewer.learner()) throw HttpError.forbidden("L’élève choisit lui-même l’objectif de son brouillon.");
        if (!"draft".equals(path.status())) {
            throw HttpError.conflict("L’objectif d’un parcours démarré se modifie par un avenant au contrat.");
        }
        if (request == null || request.startDate() == null || request.targetDate() == null) {
            throw HttpError.badRequest("Indiquez le niveau visé et les dates.");
        }
        String placedLevel = path.placementAttemptId() == null ? null
                : PathRules.startCeiling(text(placement(callerId, callerId, path.placementAttemptId()).path("placedLevel")),
                        paths.completedTargets(path.learnerId()));
        String startLevel = request.startLevel() == null ? path.startLevel() : PathRules.checkStartLevel(request.startLevel());
        PathRules.checkStartNotAbovePlacement(startLevel, placedLevel);
        CertificateRules.TargetCertificate certificate = certificate(callerId, path.languageId(), request.targetCertificate(),
                path.targetCertificate());
        String targetLevel = CertificateRules.targetLevel(request.targetLevel(), certificate);
        LocalDate start = date(request.startDate());
        LocalDate target = date(request.targetDate());
        PathRules.checkDates(start, target, today());
        LocalDate examDate = CertificateRules.checkExamDate(request.examDate(), certificate, target, today());
        Catalogue catalogue = catalogue(callerId);
        Map<String, Track> published = catalogue.published(path.languageId());
        List<Slot> slots = freshSlots(startLevel, targetLevel, published, PathRules.allowedTargets(startLevel, published.keySet()));
        int required = PathPlanner.requiredMinutes(levels(slots, catalogue, List.of(), List.of(),
                new Goal(certificate, examDate)));
        PathRules.Difficulty difficulty = PathRules.difficulty(required, start, target);
        PathRules.checkObjective(difficulty.code());
        paths.updateObjective(pathId, startLevel, targetLevel, start, target, difficulty.requiredWeeklyMinutes(), required,
                difficulty.code(), choices(slots), certificate, examDate);
        List<Day> days = paths.availability(pathId);
        if (path.availabilityConfirmedAt() == null) {
            // Jours encore jamais confirmés : ils suivent la nouvelle charge.
            days = PathRules.suggestedAvailability(difficulty.requiredWeeklyMinutes());
            List<Day> suggested = days;
            paths.transaction("suggest days", connection -> {
                paths.writeAvailability(connection, pathId, suggested);
                return null;
            });
        }
        propose(paths.byId(pathId), callerId, days, start, target, catalogue);
        return view(paths.byId(pathId), viewer);
    }

    // --- Jours, proposition et validation -----------------------------------------------------------------

    @PUT
    @Path("/paths/{pathId}/availability")
    @Consumes(MediaType.APPLICATION_JSON)
    public PathProposal availability(@PathParam("pathId") UUID pathId, AvailabilityRequest request) {
        UUID callerId = actor.id();
        PathRow path = readable(pathId);
        if (request == null) throw HttpError.badRequest("Les disponibilités sont requises.");
        return changeAvailability(path, access.viewer(callerId, path.learnerId()), request.days(),
                request.targetDate() == null ? null : date(request.targetDate()));
    }

    @GET
    @Path("/paths/{pathId}/proposal")
    public PathProposal proposal(@PathParam("pathId") UUID pathId) {
        UUID callerId = actor.id();
        PathRow path = readable(pathId);
        PathProposal proposal = currentProposal(path, access.viewer(callerId, path.learnerId()));
        if (proposal == null) throw HttpError.notFound("Aucune proposition de planning pour ce parcours.");
        return proposal;
    }

    /** Validation : l'élève démarre son brouillon ; ensuite l'élève, le professeur référent ou l'administration. */
    @POST
    @Path("/paths/{pathId}/proposal/validate")
    @Consumes(MediaType.APPLICATION_JSON)
    public PathView validate(@PathParam("pathId") UUID pathId, GoalResource.ValidationRequest request) {
        UUID callerId = actor.id();
        PathRow path = readable(pathId);
        Viewer viewer = access.viewer(callerId, path.learnerId());
        if (request == null || request.number() == null) throw HttpError.badRequest("Indiquez la proposition à valider.");
        validateProposal(path, viewer, request.number());
        return view(paths.byId(pathId), viewer);
    }

    @POST
    @Path("/paths/{pathId}/pause")
    @Consumes(MediaType.APPLICATION_JSON)
    public PathView pause(@PathParam("pathId") UUID pathId) {
        UUID callerId = actor.id();
        PathRow path = readable(pathId);
        Viewer viewer = access.viewer(callerId, path.learnerId());
        pausePath(path, viewer);
        return view(paths.byId(pathId), viewer);
    }

    @POST
    @Path("/paths/{pathId}/resume")
    @Consumes(MediaType.APPLICATION_JSON)
    public PathProposal resume(@PathParam("pathId") UUID pathId, GoalResource.ResumeRequest request) {
        UUID callerId = actor.id();
        PathRow path = readable(pathId);
        if (request == null || request.resumeDate() == null) throw HttpError.badRequest("Indiquez la date de reprise.");
        return resumePath(path, access.viewer(callerId, path.learnerId()), date(request.resumeDate()),
                request.targetDate() == null ? null : date(request.targetDate()));
    }

    /**
     * Passage au niveau suivant : automatique à la remise de l'examen blanc (à la réussite d'un examen de passage,
     * Q11), possible ensuite pour l'élève si l'ouverture n'a pas eu lieu ; le professeur référent ou l'administration
     * peut le forcer à tout moment.
     */
    @POST
    @Path("/paths/{pathId}/advance")
    @Consumes(MediaType.APPLICATION_JSON)
    public PathView advance(@PathParam("pathId") UUID pathId) {
        UUID callerId = actor.id();
        PathRow path = readable(pathId);
        Viewer viewer = access.viewer(callerId, path.learnerId());
        viewer.require(LearnerAccess.Decision.ADVANCE);
        if (!"active".equals(path.status())) throw HttpError.conflict("Ce parcours n’est plus actif.");
        List<StepRow> steps = paths.steps(pathId);
        StepRow active = activeStep(steps);
        StepRow next = active == null ? null : nextStep(steps, active);
        if (next == null) throw HttpError.conflict("Aucun niveau suivant n’est prévu dans ce parcours.");
        if (!viewer.educator() && !PathRules.learnerMayAdvance(active.goalStatus(), active.finalRule())) {
            throw HttpError.conflict(PathRules.RULE_PASSAGE.equals(active.finalRule())
                    ? "Le niveau suivant s’ouvre après la réussite de l’examen de passage du niveau en cours."
                    : "Le niveau suivant s’ouvre à la remise de l’examen blanc du niveau en cours.");
        }
        // Un professeur certifié n'ouvre que les niveaux qu'il peut enseigner (EVO-109).
        teaching.require(callerId, viewer.role(), TeachingRules.levels(next.levelCode()));
        if (paths.activateNext(pathId, null, callerId, today(), prerequisites(steps, callerId)) != null) {
            afterActivation(pathId, callerId);
        }
        return view(paths.byId(pathId), viewer);
    }

    // --- Ajouts de cours -----------------------------------------------------------------------------------

    @GET
    @Path("/paths/{pathId}/additions")
    public List<AdditionView> additions(@PathParam("pathId") UUID pathId) {
        UUID callerId = actor.id();
        PathRow path = readable(pathId);
        access.viewer(callerId, path.learnerId());
        Catalogue catalogue = catalogue(callerId);
        Map<UUID, Map<String, CourseStore.ProgressRow>> progress = new HashMap<>();
        return paths.additions(pathId).stream().map(row -> additionView(row, catalogue, progress)).toList();
    }

    /**
     * Le professeur référent ou l'administration ajoute un module ou une activité d'une version publiée de la langue, ou
     * une ressource du professeur (resourceId). placement : next, end_of_level, ou before (« dans cette séance » :
     * juste avant beforeActivityId, niveau en cours seulement).
     */
    @POST
    @Path("/paths/{pathId}/additions")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response addCourse(@PathParam("pathId") UUID pathId, AdditionRequest request) {
        UUID callerId = actor.id();
        PathRow path = readable(pathId);
        Viewer viewer = access.viewer(callerId, path.learnerId());
        viewer.require(LearnerAccess.Decision.ADDITION);
        if (!viewer.educator()) throw HttpError.forbidden("Le professeur référent ou l’administration ajoute des cours.");
        if (!"active".equals(path.status())) throw HttpError.conflict("Des cours s’ajoutent à un parcours en cours.");
        boolean resource = request != null && request.resourceId() != null;
        if (request == null || request.stepLevel() == null
                || !("next".equals(request.placement()) || "end_of_level".equals(request.placement())
                || "before".equals(request.placement()))
                || "before".equals(request.placement()) != (request.beforeActivityId() != null)
                || request.beforeActivityId() != null && !AdjustmentRules.slug(request.beforeActivityId())
                || (resource ? request.trackVersionId() != null || request.moduleId() != null || request.activityId() != null
                : request.trackVersionId() == null || request.moduleId() == null || !request.moduleId().matches(SLUG)
                || request.activityId() != null && !request.activityId().matches(SLUG))) {
            throw HttpError.badRequest("Indiquez le niveau, la version, le module (ou l’activité) ou la ressource, et la place de l’ajout.");
        }
        String note = request.note() == null || request.note().isBlank() ? null : request.note().strip();
        if (note != null && note.length() > 500) throw HttpError.badRequest("La note de l’ajout tient en 500 caractères au plus.");
        List<StepRow> steps = paths.steps(pathId);
        StepRow step = steps.stream()
                .filter(row -> row.levelCode().equals(request.stepLevel())
                        && ("planned".equals(row.status()) || "active".equals(row.status())))
                .findFirst().orElseThrow(() -> HttpError.conflict("Ce niveau n’est pas à venir ou en cours dans le parcours."));
        Catalogue catalogue = catalogue(callerId);
        if ("before".equals(request.placement())) {
            if (!"active".equals(step.status())) {
                throw HttpError.conflict("Ce niveau n’a pas encore commencé : seuls les ajouts en fin de niveau sont possibles.");
            }
            if (path.pausedAt() != null) throw HttpError.conflict("Reprenez d’abord le parcours.");
            PathPlanner.Level level = levelOf(steps, step, catalogue, paths.additions(pathId), adjustments.active(pathId));
            if (PathPlanner.indexOf(PathPlanner.levelItems(level), request.beforeActivityId()) < 0) {
                throw PathPlanner.activityTitles(level).containsKey(request.beforeActivityId())
                        ? HttpError.conflict("Cette activité est déjà terminée ou retirée : choisissez une séance à venir.")
                        : HttpError.notFound("Activité introuvable dans le niveau en cours.");
            }
        }
        UUID additionId;
        if (resource) {
            UUID resourceId = parseId(request.resourceId(), "Ressource introuvable.");
            ResourceStore.ResourceRow row = resources.row(resourceId);
            if (row == null) throw HttpError.notFound("Ressource introuvable.");
            // EVO-126 : la sienne, ou une ressource de son école actuelle.
            if (!viewer.admin() && !resources.usableBy(callerId, row)) {
                throw HttpError.forbidden("Vous n’ajoutez que vos ressources et celles de votre école.");
            }
            if (row.archived()) throw HttpError.conflict("Cette ressource est archivée.");
            // Un professeur certifié n'ajoute de cours qu'aux niveaux qu'il peut enseigner (EVO-109).
            teaching.require(callerId, viewer.role(), TeachingRules.levels(step.levelCode(), row.levelCode()));
            additionId = paths.insertAddition(pathId, step.id(), null, null, null, null, row.title(),
                    Math.max(1, Math.min(120, row.estimatedMinutes())), request.placement(), note, callerId, resourceId,
                    request.beforeActivityId());
        } else {
            UUID versionId = parseId(request.trackVersionId(), "Version introuvable.");
            JsonNode track = catalogue.track(versionId);
            if (!"published".equals(track.path("status").asText())) {
                throw HttpError.conflict("Seule une version publiée peut servir à un ajout de cours.");
            }
            if (!"course".equals(track.path("kind").asText("course"))) {
                throw HttpError.conflict("Une banque d’exercices ne s’attribue pas comme un cours.");
            }
            if (track.hasNonNull("languageId") && !path.languageId().equals(track.path("languageId").asText())) {
                throw HttpError.conflict("Cette version n’est pas dans la langue du parcours.");
            }
            JsonNode module = null;
            for (JsonNode candidate : track.path("modules")) if (request.moduleId().equals(candidate.path("id").asText())) module = candidate;
            if (module == null) throw HttpError.notFound("Module introuvable dans cette version.");
            String title = module.path("title").asText();
            int minutes = 0;
            boolean found = request.activityId() == null;
            for (JsonNode activity : module.path("activities")) {
                if (request.activityId() == null) minutes += activity.path("estimatedMinutes").asInt();
                else if (request.activityId().equals(activity.path("id").asText())) {
                    found = true;
                    title = activity.path("title").asText();
                    minutes = activity.path("estimatedMinutes").asInt();
                }
            }
            if (!found) throw HttpError.notFound("Activité introuvable dans ce module.");
            teaching.require(callerId, viewer.role(),
                    TeachingRules.levels(step.levelCode(), text(track.path("levelCode"))));
            if (title.isBlank()) title = request.moduleId();
            additionId = paths.insertAddition(pathId, step.id(), versionId, track.path("levelCode").asText(),
                    request.moduleId(), request.activityId(), title.length() > 160 ? title.substring(0, 160) : title,
                    Math.max(1, Math.min(2000, minutes)), request.placement(), note, callerId, null,
                    request.beforeActivityId());
        }
        PathRow current = paths.byId(pathId);
        PathProposal proposal = reproposal(current, viewer, paths.availability(pathId), catalogue, CAUSE_ADJUSTMENT);
        AdditionView addition = additionView(paths.addition(additionId), catalogue, new HashMap<>());
        return Response.status(Response.Status.CREATED).entity(new AdditionCreated(addition, proposal)).build();
    }

    @POST
    @Path("/paths/{pathId}/additions/{additionId}/remove")
    @Consumes(MediaType.APPLICATION_JSON)
    public AdditionRemoved removeCourse(@PathParam("pathId") UUID pathId, @PathParam("additionId") UUID additionId) {
        UUID callerId = actor.id();
        PathRow path = readable(pathId);
        Viewer viewer = access.viewer(callerId, path.learnerId());
        viewer.require(LearnerAccess.Decision.ADDITION_REMOVAL);
        if (!viewer.educator()) throw HttpError.forbidden("Le professeur référent ou l’administration retire un ajout.");
        AdditionRow row = paths.addition(additionId);
        if (row == null || !row.pathId().equals(pathId)) throw HttpError.notFound("Ajout introuvable.");
        if (row.removedAt() != null) throw HttpError.conflict("Cet ajout a déjà été retiré.");
        Catalogue catalogue = catalogue(callerId);
        if ("completed".equals(additionView(row, catalogue, new HashMap<>()).status())) {
            throw HttpError.conflict("Cet ajout est déjà terminé : il reste dans le parcours.");
        }
        paths.removeAddition(pathId, additionId, callerId);
        return new AdditionRemoved(reproposal(paths.byId(pathId), viewer, paths.availability(pathId), catalogue,
                CAUSE_ADJUSTMENT));
    }

    // --- Modifications d'une séance par le professeur (EVO-014) --------------------------------------------

    /** Modifications du parcours, actives et annulées (référent, administration ; l'élève en lecture). */
    @GET
    @Path("/paths/{pathId}/adjustments")
    public AdjustmentList adjustmentList(@PathParam("pathId") UUID pathId) {
        UUID callerId = actor.id();
        PathRow path = readable(pathId);
        Viewer viewer = access.viewer(callerId, path.learnerId());
        return new AdjustmentList(adjustmentViews(path, viewer, adjustments.recent(pathId), catalogue(callerId)));
    }

    /**
     * Modifie une séance à venir : exception d'un jour (day), déplacement d'une séance (move_session : deux exceptions
     * liées, l'ordre des contenus est conservé, Q5), retrait d'une activité (skip), nouvel ordre (order) ou note pour
     * l'élève (note). Chaque modification, sauf une note, produit une nouvelle proposition, à valider comme un ajout.
     * Le retrait et le nouvel ordre ne touchent que le niveau en cours ; une note vaut aussi pour un niveau à venir.
     */
    @POST
    @Path("/paths/{pathId}/adjustments")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response adjust(@PathParam("pathId") UUID pathId, AdjustmentRequest request) {
        UUID callerId = actor.id();
        PathRow path = readable(pathId);
        Viewer viewer = access.viewer(callerId, path.learnerId());
        viewer.require(LearnerAccess.Decision.ADJUSTMENT);
        if (!viewer.educator()) throw HttpError.forbidden("Le professeur référent ou l’administration modifie une séance.");
        if (!"active".equals(path.status())) throw HttpError.conflict("Ce parcours n’est plus en cours.");
        if (path.pausedAt() != null) throw HttpError.conflict("Reprenez d’abord le parcours.");
        if (request == null || request.kind() == null || !AdjustmentRules.REQUEST_KINDS.contains(request.kind())) {
            throw HttpError.badRequest("Genre de modification inconnu : day, move_session, skip, order ou note.");
        }
        LocalDate today = today();
        Catalogue catalogue = catalogue(callerId);
        List<StepRow> steps = paths.steps(pathId);
        List<AdditionRow> additions = paths.additions(pathId);
        List<AdjustmentRow> active = adjustments.active(pathId);
        List<Day> days = paths.availability(pathId);
        AdjustmentPlan plan = switch (request.kind()) {
            case "day" -> dayAdjustment(path, request, today);
            case "move_session" -> moveAdjustment(path, request, today, steps, active, days);
            case "skip" -> skipAdjustment(request, steps, catalogue, additions, active);
            case "order" -> orderAdjustment(request, steps, catalogue, additions, active);
            default -> noteAdjustment(request, steps, catalogue, additions, active);
        };
        List<AdjustmentRow> created = adjustments.create(pathId, plan.rows(), callerId, plan.announce(), today);
        PathRow current = paths.byId(pathId);
        PathProposal proposal = "note".equals(request.kind()) ? currentProposal(current, viewer)
                : reproposal(current, viewer, days, catalogue, CAUSE_ADJUSTMENT);
        return Response.status(Response.Status.CREATED)
                .entity(new AdjustmentCreated(adjustmentViews(current, viewer, created, catalogue), proposal)).build();
    }

    /** Annule une modification (les deux moitiés d'un déplacement ensemble) et relance une proposition. */
    @POST
    @Path("/paths/{pathId}/adjustments/{adjustmentId}/cancel")
    @Consumes(MediaType.APPLICATION_JSON)
    public AdjustmentCancelled cancelAdjustment(@PathParam("pathId") UUID pathId,
                                                @PathParam("adjustmentId") UUID adjustmentId) {
        UUID callerId = actor.id();
        PathRow path = readable(pathId);
        Viewer viewer = access.viewer(callerId, path.learnerId());
        viewer.require(LearnerAccess.Decision.ADJUSTMENT_CANCEL);
        if (!viewer.educator()) throw HttpError.forbidden("Le professeur référent ou l’administration annule une modification.");
        List<AdjustmentRow> cancelled = adjustments.cancel(pathId, adjustmentId, callerId);
        PathRow current = paths.byId(pathId);
        boolean replan = cancelled.stream().anyMatch(row -> !"note".equals(row.kind()));
        return new AdjustmentCancelled(replan
                ? reproposal(current, viewer, paths.availability(pathId), catalogue(callerId), CAUSE_ADJUSTMENT)
                : currentProposal(current, viewer));
    }

    /** Lignes à enregistrer et événement à émettre pour une demande de modification. */
    private record AdjustmentPlan(List<AdjustmentStore.NewAdjustment> rows, AdjustmentStore.Announce announce) {}

    private static AdjustmentPlan dayAdjustment(PathRow path, AdjustmentRequest request, LocalDate today) {
        LocalDate date = date(request.date());
        AdjustmentRules.checkDate(date, today, path.targetDate());
        AdjustmentRules.DayValue value = AdjustmentRules.checkDay(request.sessions(), request.minutes());
        return new AdjustmentPlan(List.of(new AdjustmentStore.NewAdjustment(null, "day", date, value.sessions(),
                value.minutes(), null, null, null, null, null)),
                new AdjustmentStore.Announce("day", date, null, null, null));
    }

    /** « Changer la date » : le jour de la séance perd un créneau, le jour choisi en gagne un de la même durée. */
    private AdjustmentPlan moveAdjustment(PathRow path, AdjustmentRequest request, LocalDate today, List<StepRow> steps,
                                          List<AdjustmentRow> active, List<Day> days) {
        UUID sessionId = parseId(request.sessionId(), "Séance introuvable.");
        LocalDate toDate = date(request.toDate());
        AdjustmentRules.checkDate(toDate, today, path.targetDate());
        StepRow step = activeStep(steps);
        CourseStore.SessionRow session = courses.session(sessionId);
        if (session == null || step == null || !session.enrollmentId().equals(step.enrollmentId()) || session.superseded()) {
            throw HttpError.notFound("Séance introuvable dans le niveau en cours.");
        }
        if (session.summary().startedAt() != null || session.summary().completedAt() != null) {
            throw HttpError.conflict("Cette séance est commencée : seuls l’ajout et la note sont possibles.");
        }
        LocalDate fromDate = java.time.OffsetDateTime.parse(session.summary().dueAt())
                .atZoneSameInstant(CourseRules.PILOT_ZONE).toLocalDate();
        if (fromDate.isBefore(today)) throw HttpError.conflict("Cette séance est passée.");
        List<AdjustmentRules.DayRow> dayRows = dayRows(active);
        AdjustmentRules.Move move = AdjustmentRules.move(fromDate, toDate,
                AdjustmentRules.effective(fromDate, dayRows, days), AdjustmentRules.effective(toDate, dayRows, days));
        return new AdjustmentPlan(List.of(
                new AdjustmentStore.NewAdjustment(null, "day", fromDate, move.from().sessions(), move.slotMinutes(), -1,
                        null, null, null, null),
                new AdjustmentStore.NewAdjustment(null, "day", toDate, move.to().sessions(), move.slotMinutes(), 1,
                        null, null, null, null)),
                new AdjustmentStore.Announce("move_session", fromDate, toDate, null, null));
    }

    /** Retrait d'une activité non commencée du niveau en cours (ni le bilan, ni l'examen ; 20 au plus par niveau). */
    private AdjustmentPlan skipAdjustment(AdjustmentRequest request, List<StepRow> steps, Catalogue catalogue,
                                          List<AdditionRow> additions, List<AdjustmentRow> active) {
        String activityId = request.activityId();
        if (!AdjustmentRules.slug(activityId)) throw HttpError.badRequest("Indiquez l’activité à retirer.");
        if (AdjustmentRules.milestone(activityId)) {
            throw HttpError.conflict("Le bilan intermédiaire et l’examen blanc ne se retirent pas.");
        }
        StepRow step = requireActive(steps);
        PathPlanner.Level level = levelOf(steps, step, catalogue, additions, active);
        if (PathPlanner.indexOf(PathPlanner.levelItems(level), activityId) < 0) {
            if (level.skipped().contains(activityId)) throw HttpError.conflict("Cette activité est déjà retirée.");
            if (level.completed().contains(activityId)) throw HttpError.conflict("Cette activité est déjà terminée.");
            throw HttpError.notFound("Activité introuvable dans le niveau en cours.");
        }
        if (courses.progress(step.enrollmentId()).containsKey(activityId)) {
            throw HttpError.conflict("Cette activité est déjà commencée : elle ne se retire plus.");
        }
        return new AdjustmentPlan(List.of(new AdjustmentStore.NewAdjustment(step.id(), "skip", null, null, null, null,
                activityId, null, null, null)), new AdjustmentStore.Announce("skip", null, null, activityId, null));
    }

    /**
     * Nouvel ordre dans le niveau en cours : l'activité, ou le module entier avec sa révision, placé juste avant
     * beforeActivityId (en tête si null). Refusé si une activité passerait avant un module prérequis non acquis, si
     * l'une des deux activités est terminée, ou pour le bilan et l'examen.
     */
    private AdjustmentPlan orderAdjustment(AdjustmentRequest request, List<StepRow> steps, Catalogue catalogue,
                                           List<AdditionRow> additions, List<AdjustmentRow> active) {
        boolean byActivity = request.activityId() != null;
        if (byActivity == (request.moduleId() != null)) {
            throw HttpError.badRequest("Indiquez l’activité ou le module à déplacer.");
        }
        String target = byActivity ? request.activityId() : request.moduleId();
        String before = request.beforeActivityId();
        if (!AdjustmentRules.slug(target) || before != null && !AdjustmentRules.slug(before) || target.equals(before)) {
            throw HttpError.badRequest("Indiquez l’activité ou le module à déplacer et l’activité de référence.");
        }
        if (byActivity && AdjustmentRules.milestone(target)) {
            throw HttpError.conflict("Le bilan intermédiaire et l’examen blanc gardent leur place.");
        }
        StepRow step = requireActive(steps);
        // L'ordre précédent du même élément est remplacé : il n'entre pas dans le contrôle.
        List<AdjustmentRow> others = active.stream().filter(row -> !("order".equals(row.kind())
                && target.equals(row.activityId() != null ? row.activityId() : row.moduleId()))).toList();
        PathPlanner.Level level = levelOf(steps, step, catalogue, additions, others);
        List<Planner.Item> items = PathPlanner.levelItems(level);
        Map<String, String> titles = PathPlanner.activityTitles(level);
        boolean present = byActivity ? PathPlanner.indexOf(items, target) >= 0
                : items.stream().anyMatch(item -> target.equals(item.moduleId()) && item.additionId() == null);
        if (!present) {
            boolean known = byActivity ? titles.containsKey(target)
                    : level.modules().stream().anyMatch(module -> module.id().equals(target));
            if (known) throw HttpError.conflict(byActivity ? "Cette activité est déjà terminée ou retirée."
                    : "Ce module est déjà terminé ou acquis.");
            throw HttpError.notFound(byActivity ? "Activité introuvable dans le niveau en cours."
                    : "Module introuvable dans le niveau en cours.");
        }
        if (before != null) {
            int index = PathPlanner.indexOf(items, before);
            if (index < 0) {
                if (titles.containsKey(before)) throw HttpError.conflict("L’activité de référence est déjà terminée ou retirée.");
                throw HttpError.notFound("Activité de référence introuvable dans le niveau en cours.");
            }
            if (!byActivity && target.equals(items.get(index).moduleId()) && items.get(index).additionId() == null) {
                throw HttpError.badRequest("Choisissez une activité de référence hors du module déplacé.");
            }
        }
        List<PathPlanner.Order> orders = new ArrayList<>(level.orders());
        orders.add(new PathPlanner.Order(byActivity ? target : null, byActivity ? null : target, before));
        PathPlanner.Level changed = new PathPlanner.Level(level.position(), level.levelCode(), level.status(),
                level.modules(), level.acquired(), level.completed(), level.reviewMinutes(), level.midtermMinutes(),
                level.finalMinutes(), level.additions(), level.skipped(), List.copyOf(orders));
        Map<String, String> moduleTitles = new HashMap<>();
        level.modules().forEach(module -> moduleTitles.put(module.id(), module.title()));
        String refusal = AdjustmentRules.orderRefusal(PathPlanner.prerequisiteBreaks(level, items),
                PathPlanner.prerequisiteBreaks(changed, PathPlanner.levelItems(changed)), moduleTitles);
        if (refusal != null) throw HttpError.conflict(refusal);
        return new AdjustmentPlan(List.of(new AdjustmentStore.NewAdjustment(step.id(), "order", null, null, null, null,
                byActivity ? target : null, byActivity ? null : target, before, null)),
                new AdjustmentStore.Announce("order", null, null, byActivity ? target : null, byActivity ? null : target));
    }

    /** Note pour l'élève sur une activité du niveau en cours ou d'un niveau à venir (une note active par activité). */
    private AdjustmentPlan noteAdjustment(AdjustmentRequest request, List<StepRow> steps, Catalogue catalogue,
                                          List<AdditionRow> additions, List<AdjustmentRow> active) {
        String activityId = request.activityId();
        if (!AdjustmentRules.slug(activityId)) throw HttpError.badRequest("Indiquez l’activité qui porte la note.");
        String note = AdjustmentRules.checkNote(request.note());
        StepRow found = null;
        List<StepRow> open = new ArrayList<>(steps.stream().filter(step -> "active".equals(step.status())).toList());
        open.addAll(steps.stream().filter(step -> "planned".equals(step.status())).toList());
        for (StepRow step : open) {
            if (PathPlanner.activityTitles(levelOf(steps, step, catalogue, additions, active)).containsKey(activityId)) {
                found = step;
                break;
            }
        }
        if (found == null) throw HttpError.notFound("Activité introuvable dans les niveaux à venir ou en cours.");
        return new AdjustmentPlan(List.of(new AdjustmentStore.NewAdjustment(found.id(), "note", null, null, null, null,
                activityId, null, null, note)), new AdjustmentStore.Announce("note", null, null, activityId, null));
    }

    private static StepRow requireActive(List<StepRow> steps) {
        StepRow step = activeStep(steps);
        if (step == null || step.enrollmentId() == null) {
            throw HttpError.conflict("Aucun niveau n’est en cours : seules les notes et les ajouts en fin de niveau sont possibles.");
        }
        return step;
    }

    /** Contenu d'un niveau du parcours pour le planificateur, avec ses ajouts et ses modifications. */
    private PathPlanner.Level levelOf(List<StepRow> steps, StepRow step, Catalogue catalogue, List<AdditionRow> additions,
                                      List<AdjustmentRow> active) {
        List<Slot> all = slots(steps);
        int index = steps.indexOf(step);
        return levels(List.of(all.get(index)), catalogue, additions, active, Goal.of(paths.byId(step.pathId()))).get(0);
    }

    static List<AdjustmentRules.DayRow> dayRows(List<AdjustmentRow> rows) {
        return rows.stream().filter(row -> "day".equals(row.kind()) && row.active()).map(AdjustmentRow::dayRow).toList();
    }

    /**
     * Vues des modifications : valeur d'un jour après rejeu (à jour après une annulation), titre de l'activité ou du
     * module, nom de l'auteur tel que l'appelant peut le lire.
     */
    private List<PathAdjustment> adjustmentViews(PathRow path, Viewer viewer, List<AdjustmentRow> rows,
                                                 Catalogue catalogue) {
        if (rows.isEmpty()) return List.of();
        Map<UUID, AdjustmentRules.DayValue> values = AdjustmentRules.resulting(dayRows(adjustments.active(path.id())),
                paths.availability(path.id()));
        Map<String, String> titles = new HashMap<>();
        boolean needTitles = rows.stream().anyMatch(row -> !"day".equals(row.kind()));
        if (needTitles) {
            List<StepRow> steps = paths.steps(path.id());
            List<AdditionRow> additions = paths.additions(path.id());
            for (StepRow step : steps) {
                if (!"active".equals(step.status()) && !"planned".equals(step.status())
                        && rows.stream().noneMatch(row -> step.id().equals(row.stepId()))) {
                    continue;
                }
                PathPlanner.Level level = levelOf(steps, step, catalogue, additions, List.of());
                PathPlanner.activityTitles(level).forEach(titles::putIfAbsent);
                level.modules().forEach(module -> titles.putIfAbsent("module:" + module.id(), module.title()));
            }
        }
        StaffNames.Resolver resolver = names.resolver(viewer);
        List<PathAdjustment> views = new ArrayList<>();
        for (AdjustmentRow row : rows) {
            Integer sessions = row.sessions();
            Integer minutes = row.minutes();
            AdjustmentRules.DayValue value = row.active() ? values.get(row.id()) : null;
            if (value != null) {
                sessions = value.sessions();
                minutes = value.minutes();
            }
            String title = row.activityId() != null ? titles.get(row.activityId())
                    : row.moduleId() != null ? titles.get("module:" + row.moduleId()) : null;
            String move = row.delta() == null ? null : row.delta() < 0 ? "from" : "to";
            views.add(new PathAdjustment(row.id(), row.kind(), row.day() == null ? null : row.day().toString(), sessions,
                    minutes, row.activityId(), row.moduleId(), row.beforeActivityId(), title, row.note(), row.groupId(),
                    move, new Author(row.createdBy(), resolver.name(row.createdBy())), row.createdAt().toString(),
                    row.cancelledAt() == null ? null : row.cancelledAt().toString()));
        }
        return views;
    }

    // --- Actions partagées avec les routes historiques et les contrats ---------------------------------------

    /** Parcours d'une inscription, ou null pour une inscription antérieure aux parcours. */
    PathRow pathOfEnrollment(UUID enrollmentId) {
        return paths.ofEnrollment(enrollmentId);
    }

    PathProposal changeAvailability(PathRow path, Viewer viewer, List<Day> requested, LocalDate target) {
        viewer.require(LearnerAccess.Decision.AVAILABILITY);
        PathRules.Permissions permissions = permissions(path, viewer);
        if (!permissions.canEditAvailability()) {
            if (!path.open()) throw HttpError.conflict("Ce parcours n’est plus actif.");
            throw HttpError.forbidden("Vous ne pouvez pas modifier les jours de ce parcours.");
        }
        List<Day> days = GoalRules.checkAvailability(requested);
        Catalogue catalogue = catalogue(viewer.callerId());
        if ("draft".equals(path.status())) {
            LocalDate newTarget = target == null ? path.targetDate() : target;
            PathRules.checkTarget(path.startDate(), newTarget);
            if (target != null) {
                int required = PathPlanner.requiredMinutes(levels(slots(paths.steps(path.id())), catalogue, List.of(),
                        List.of(), Goal.of(path)));
                PathRules.checkObjective(PathRules.difficulty(required, path.startDate(), newTarget).code());
            }
            paths.confirmDraftAvailability(path.id(), days, target);
            PathRow updated = paths.byId(path.id());
            propose(updated, viewer.callerId(), days, updated.startDate(), updated.targetDate(), catalogue);
            return currentProposal(paths.byId(path.id()), viewer);
        }
        if (target != null && !target.equals(path.targetDate())) {
            throw HttpError.conflict("La date cible d’un parcours démarré se modifie par un avenant au contrat.");
        }
        return reproposal(path, viewer, days, catalogue);
    }

    /** Proposition en attente, sinon la dernière révision validée ; null si aucune. */
    PathProposal currentProposal(PathRow path, Viewer viewer) {
        RevisionRow revision = paths.proposal(path.id());
        if (revision == null) return null;
        return proposalView(path, revision, viewer, paths.steps(path.id()), engagement(path.id()));
    }

    void validateProposal(PathRow path, Viewer viewer, int number) {
        viewer.require(LearnerAccess.Decision.PATH_VALIDATION);
        if ("draft".equals(path.status())) {
            if (!viewer.learner()) throw HttpError.forbidden("L’élève valide lui-même son planning pour démarrer son parcours.");
            paths.start(path.id(), number, viewer.accompanied(), prerequisites(paths.steps(path.id()), viewer.callerId()));
            return;
        }
        if (!"active".equals(path.status())) throw HttpError.conflict("Ce parcours n’est plus actif.");
        RevisionRow revision = paths.revision(path.id(), number);
        if (revision == null) throw HttpError.notFound("Proposition introuvable.");
        List<StepRow> steps = paths.steps(path.id());
        StepRow active = activeStep(steps);
        if (active != null && !active.prerequisiteMet()) {
            throw HttpError.conflict("Le prérequis du niveau doit être validé ou confirmé par le diagnostic.");
        }
        String reason = PathRules.blockingReason(viewer.caller(), path.status(), path.targetLevel(),
                proposalState(path, revision, steps), engagement(path.id()));
        if (reason != null) throw blocked(reason);
        // Proposition née d'une modification de l'équipe (EVO-014) : plan_validated porte cause « adjustment ».
        String cause = CAUSE_ADJUSTMENT.equals(revision.plan().path("cause").asText("")) ? CAUSE_ADJUSTMENT : null;
        paths.validate(path.id(), number, viewer.callerId(), cause);
    }

    void pausePath(PathRow path, Viewer viewer) {
        viewer.require(LearnerAccess.Decision.PAUSE);
        if (viewer.learner() && viewer.accompanied()) {
            throw HttpError.forbidden("Votre professeur référent organise la pause et la reprise de votre parcours.");
        }
        if (!viewer.learner() && !viewer.educator()) throw HttpError.forbidden("Vous ne pouvez pas mettre ce parcours en pause.");
        paths.pause(path.id());
    }

    PathProposal resumePath(PathRow path, Viewer viewer, LocalDate resumeDate, LocalDate target) {
        viewer.require(LearnerAccess.Decision.RESUME);
        if (viewer.learner() && viewer.accompanied()) {
            throw HttpError.forbidden("Votre professeur référent organise la pause et la reprise de votre parcours.");
        }
        if (!viewer.learner() && !viewer.educator()) throw HttpError.forbidden("Vous ne pouvez pas reprendre ce parcours.");
        if (!"active".equals(path.status()) || path.pausedAt() == null) throw HttpError.conflict("Ce parcours n’est pas en pause.");
        if (target != null && !target.equals(path.targetDate())) {
            throw HttpError.conflict("La date cible d’un parcours démarré se modifie par un avenant au contrat.");
        }
        LocalDate today = today();
        if (resumeDate.isBefore(today) || resumeDate.isAfter(today.plusYears(1)) || !path.targetDate().isAfter(resumeDate)) {
            throw HttpError.badRequest("La reprise doit être comprise entre aujourd’hui et la date cible du parcours.");
        }
        paths.planResume(path.id(), resumeDate);
        PathRow updated = paths.byId(path.id());
        Catalogue catalogue = catalogue(viewer.callerId());
        propose(updated, viewer.callerId(), paths.availability(path.id()), resumeDate, updated.targetDate(), catalogue);
        return currentProposal(paths.byId(path.id()), viewer);
    }

    /** Nouvelle proposition à partir du planning en vigueur (point de départ confirmé, diagnostic, ajout…). */
    PathProposal repropose(PathRow path, Viewer viewer) {
        return reproposal(path, viewer, paths.availability(path.id()), catalogue(viewer.callerId()));
    }

    /**
     * Après l'application de conditions (contrat) : nouvelle proposition jusqu'à la date du contrat, validée
     * automatiquement si elle tient et respecte l'engagement ; sinon elle reste en attente.
     */
    void reproposeAndValidate(UUID pathId, UUID by, List<Day> days) {
        reproposeAndValidate(pathId, by, days, null);
    }

    /** {@code cause} : origine portée par learning.plan_validated (« contract » après une décision sur un contrat). */
    void reproposeAndValidate(UUID pathId, UUID by, List<Day> days, String cause) {
        PathRow path = paths.byId(pathId);
        if (path == null || !"active".equals(path.status())) return;
        Catalogue catalogue = catalogue(by);
        int number = propose(path, by, days == null || days.isEmpty() ? paths.availability(pathId) : days,
                from(path), path.targetDate(), catalogue);
        autoValidate(pathId, number, by, cause);
    }

    /** Lien avec Évaluations, règle de l'examen du cours (remise : niveau suivant). */
    void onExamEvent(UUID enrollmentId, String kind, String event, String decision, UUID callerId) {
        onExamEvent(enrollmentId, kind, event, decision, PathRules.RULE_COURSE, callerId);
    }

    /**
     * Lien avec Évaluations : la remise de l'examen blanc du niveau actif ouvre le niveau suivant ; sa validation sur
     * le dernier niveau termine le parcours. Examen de passage (rule « passage », Q11) : seule la réussite ouvre le
     * niveau suivant ou termine le parcours. Un niveau déjà terminé (reprise « à consolider ») ne change rien.
     */
    void onExamEvent(UUID enrollmentId, String kind, String event, String decision, String rule, UUID callerId) {
        PathRow path = paths.ofEnrollment(enrollmentId);
        if (path == null || !"active".equals(path.status())) return;
        List<StepRow> steps = paths.steps(path.id());
        StepRow step = steps.stream().filter(row -> enrollmentId.equals(row.enrollmentId())).findFirst().orElse(null);
        if (step == null) return;
        switch (PathRules.examFollowUp(step.status(), nextStep(steps, step) != null, kind, event, decision, rule)) {
            case ACTIVATE_NEXT -> {
                if (paths.activateNext(path.id(), step.id(), callerId, today(), prerequisites(steps, callerId)) != null) {
                    afterActivation(path.id(), callerId);
                }
            }
            case COMPLETE_PATH -> paths.complete(enrollmentId);
            case NONE -> { }
        }
    }

    /**
     * Attribution historique par le professeur (POST /learning/enrollments) : parcours d'un niveau (origine
     * « assignment »), proposition n°1 à valider comme avant, contrat n°1 accepté d'office. Renvoie l'inscription.
     */
    UUID assign(UUID learnerId, JsonNode track, UUID assignedBy, String role, String startLevel, LocalDate start,
                LocalDate target, String template, String prerequisite, boolean prerequisiteMet, List<Day> days) {
        String levelCode = track.path("levelCode").asText();
        String languageId = track.hasNonNull("languageId") ? track.path("languageId").asText() : "de";
        LevelChoice level = new LevelChoice(PathRules.rank(levelCode), levelCode,
                UUID.fromString(track.path("versionId").asText()), track.path("number").asInt());
        UUID[] created = paths.createAssigned(learnerId, languageId, level, assignedBy, startLevel, start, target, template,
                prerequisite, prerequisiteMet, days);
        PathRow path = paths.byId(created[0]);
        Catalogue catalogue = catalogue(assignedBy);
        catalogue.tracks.put(level.trackVersionId(), track);
        int number = propose(path, assignedBy, days, from(path), target, catalogue);
        RevisionRow revision = paths.revision(path.id(), number);
        int weekly = PathRules.commitment(PathRules.requiredWeeklyMinutes(revision.requiredMinutes(),
                revision.startDate(), revision.targetDate()), days);
        paths.acceptInitialContract(path.id(), "admin".equals(role) ? "admin" : "teacher", assignedBy,
                new ContractStore.Terms(startLevel, levelCode, start, target, weekly, days, revision.requiredMinutes(),
                        revision.difficulty()));
        return created[1];
    }

    // --- Calcul d'une proposition ---------------------------------------------------------------------------

    /** Proposition calculée à partir du planning en vigueur, depuis aujourd'hui (ou la reprise) jusqu'à la date cible. */
    private PathProposal reproposal(PathRow path, Viewer viewer, List<Day> days, Catalogue catalogue) {
        return reproposal(path, viewer, days, catalogue, null);
    }

    /** {@code cause} : origine gardée dans la proposition (« adjustment » après une action de l'équipe), ou null. */
    private PathProposal reproposal(PathRow path, Viewer viewer, List<Day> days, Catalogue catalogue, String cause) {
        propose(path, viewer.callerId(), days, from(path), path.targetDate(), catalogue, cause);
        return currentProposal(paths.byId(path.id()), viewer);
    }

    /** Calcule et enregistre une proposition du planning global ; renvoie son numéro. */
    int propose(PathRow path, UUID by, List<Day> days, LocalDate from, LocalDate target, Catalogue catalogue) {
        return propose(path, by, days, from, target, catalogue, null);
    }

    int propose(PathRow path, UUID by, List<Day> days, LocalDate from, LocalDate target, Catalogue catalogue,
                String cause) {
        List<StepRow> steps = paths.steps(path.id());
        // Modifications du professeur (EVO-014) : retraits et ordres par niveau, exceptions de jour à partir de « from ».
        List<AdjustmentRow> adjusted = "active".equals(path.status()) ? adjustments.active(path.id()) : List.of();
        // Date de session passée (EVO-021) : effacée à cette proposition, l'objectif « certificat » reste.
        if (path.certificateExamDate() != null && CertificateRules.liveExamDate(path.certificateExamDate(), today()) == null) {
            paths.clearPastExamDate(path.id(), today());
        }
        List<PathPlanner.Level> levels = levels(slots(steps), catalogue, paths.additions(path.id()), adjusted,
                Goal.of(path));
        PathPlanner.Result result = PathPlanner.plan(from, target, days, levels, !"draft".equals(path.status()),
                AdjustmentRules.exceptions(dayRows(adjusted), days, from));
        Planner.Plan plan = result.plan();
        JsonNode stored = mapper.valueToTree(new PlanJson(result.sessions(), plan.overflow(), plan.weeks(),
                result.suggestions(), result.levels(), cause));
        PathRules.Difficulty difficulty = PathRules.difficulty(plan.requiredMinutes(), from, target);
        return paths.saveProposal(path.id(), from, target, days, stored, plan.capacityMinutes(), plan.requiredMinutes(),
                plan.overflow().size(), difficulty.code(), by);
    }

    /** Validation automatique d'une proposition qui tient ; un refus laisse la proposition en attente. */
    private void autoValidate(UUID pathId, int number, UUID by, String cause) {
        PathRow path = paths.byId(pathId);
        RevisionRow revision = paths.revision(pathId, number);
        if (path == null || revision == null) return;
        PathRules.Caller system = new PathRules.Caller(false, false, true, false);
        if (PathRules.blockingReason(system, path.status(), path.targetLevel(),
                proposalState(path, revision, paths.steps(pathId)), engagement(pathId)) != null) {
            return;
        }
        try {
            paths.validate(pathId, number, by, cause);
        } catch (WebApplicationException refused) {
            LOG.infof("Automatic plan validation left pending (HTTP %d)", refused.getResponse().getStatus());
        }
    }

    /** Après l'ouverture d'un niveau : proposition depuis aujourd'hui jusqu'à la date du contrat, validée si elle tient. */
    private void afterActivation(UUID pathId, UUID by) {
        try {
            reproposeAndValidate(pathId, by, null);
        } catch (WebApplicationException error) {
            LOG.warnf("Plan proposal after level activation failed (HTTP %d)", error.getResponse().getStatus());
        }
    }

    private LocalDate from(PathRow path) {
        if (path.resumeDate() != null) return path.resumeDate();
        return "draft".equals(path.status()) ? path.startDate() : later(today(), path.startDate());
    }

    /** Niveau d'un parcours, réel ou envisagé (estimation, avenant). */
    record Slot(int rank, String levelCode, UUID versionId, int versionNumber, String status, UUID stepId,
                UUID enrollmentId, List<String> acquired) {}

    private static List<Slot> slots(List<StepRow> steps) {
        return steps.stream().map(step -> new Slot(step.rank(), step.levelCode(), step.trackVersionId(),
                step.trackVersionNumber(), step.status(), step.id(), step.enrollmentId(), step.acquiredModules())).toList();
    }

    /** Niveaux d'un nouveau parcours : ]départ, visé], tous publiés et consécutifs. */
    private static List<Slot> freshSlots(String startLevel, String targetLevel, Map<String, Track> published,
                                         List<String> allowed) {
        if (!allowed.contains(targetLevel)) {
            throw HttpError.conflict(PathRules.rank(targetLevel) <= PathRules.rank(startLevel)
                    ? "Le niveau visé doit dépasser le niveau de départ."
                    : "Ce niveau n’est pas encore proposé : choisissez un niveau publié à la suite de votre niveau de départ.");
        }
        List<Slot> slots = new ArrayList<>();
        for (String level : PathRules.levelsBetween(startLevel, targetLevel)) {
            Track track = published.get(level);
            slots.add(new Slot(PathRules.rank(level), level, track.versionId(), track.number(), "planned", null, null, List.of()));
        }
        return slots;
    }

    /**
     * Niveaux d'un parcours démarré pour un niveau visé : les niveaux ouverts ou terminés restent, les niveaux prévus
     * au-delà de la cible sortent, les niveaux manquants sont pris dans les versions publiées.
     */
    List<Slot> slotsFor(PathRow path, List<StepRow> steps, String targetLevel, Catalogue catalogue) {
        StepRow active = activeStep(steps);
        int targetRank = PathRules.rank(targetLevel);
        int floor = steps.stream().filter(step -> !"planned".equals(step.status())).mapToInt(StepRow::rank).max().orElse(0);
        if (active != null && targetRank < active.rank() || targetRank < floor) {
            throw HttpError.conflict("Le niveau visé ne peut pas être inférieur au niveau en cours.");
        }
        List<Slot> slots = new ArrayList<>();
        int highest = PathRules.rank(path.startLevel());
        for (Slot slot : slots(steps)) {
            if ("planned".equals(slot.status()) && slot.rank() > targetRank) continue;
            slots.add(slot);
            highest = Math.max(highest, slot.rank());
        }
        Map<String, Track> published = null;
        for (int rank = highest + 1; rank <= targetRank; rank++) {
            if (published == null) published = catalogue.published(path.languageId());
            String level = PathRules.levelOfRank(rank);
            Track track = published.get(level);
            if (track == null) {
                throw HttpError.conflict("Le niveau " + level + " n’est pas encore proposé : choisissez un niveau publié.");
            }
            slots.add(new Slot(rank, level, track.versionId(), track.number(), "planned", null, null, List.of()));
        }
        return slots;
    }

    /**
     * Prérequis du niveau de chaque version, lu dans le catalogue (planning.prerequisiteLevelCode) et non déduit du
     * rang : les versions des niveaux prévus sont lues avant la transaction qui ouvre un niveau, qui ne fait alors que
     * consulter ce cache (une version inattendue est lue à la demande).
     */
    Function<UUID, String> prerequisites(List<StepRow> steps, UUID callerId) {
        Catalogue catalogue = catalogue(callerId);
        steps.stream().filter(step -> "planned".equals(step.status())).findFirst()
                .ifPresent(step -> catalogue.track(step.trackVersionId()));
        return versionId -> PathRules.prerequisiteOf(catalogue.track(versionId));
    }

    /** Niveaux prévus à enregistrer pour une liste de niveaux (les niveaux ouverts ou terminés sont conservés). */
    static List<LevelChoice> choices(List<Slot> slots) {
        return slots.stream().filter(slot -> "planned".equals(slot.status()))
                .map(slot -> new LevelChoice(slot.rank(), slot.levelCode(), slot.versionId(), slot.versionNumber())).toList();
    }

    /** Contenu de chaque niveau pour le planificateur : version, acquis, activités terminées et ajouts actifs. */
    List<PathPlanner.Level> levels(List<Slot> slots, Catalogue catalogue, List<AdditionRow> additions) {
        return levels(slots, catalogue, additions, List.of());
    }

    /**
     * Même contenu avec les modifications actives du professeur (activités retirées, nouveaux ordres dans l'ordre de
     * création). Le créneau de l'examen prend la durée des épreuves écrites de la banque d'examens de passage quand
     * le niveau en a une (EVO-017), sinon la durée de l'examen du cours.
     */
    List<PathPlanner.Level> levels(List<Slot> slots, Catalogue catalogue, List<AdditionRow> additions,
                                   List<AdjustmentRow> adjusted) {
        return levels(slots, catalogue, additions, adjusted, Goal.NONE);
    }

    /**
     * Même contenu avec l'objectif « certificat » (EVO-021, §6.5) : le niveau du certificat visé (le dernier) porte deux
     * examens blancs au format si un sujet de sa famille, ou qui la prépare, est publié à ce niveau ; avec une session
     * à venir, le second tombe au plus tard une semaine avant. Le créneau final s'appelle « Examen de passage » quand
     * le niveau a une banque d'examens de passage publiée (décision 11), sinon « Examen de fin de niveau ».
     */
    List<PathPlanner.Level> levels(List<Slot> slots, Catalogue catalogue, List<AdditionRow> additions,
                                   List<AdjustmentRow> adjusted, Goal goal) {
        Goal objective = goal == null ? Goal.NONE : goal;
        List<PathPlanner.Level> levels = new ArrayList<>();
        int position = 0;
        for (Slot slot : slots) {
            position++;
            JsonNode track = catalogue.track(slot.versionId());
            JsonNode planning = track.path("planning");
            boolean open = slot.enrollmentId() != null;
            Set<String> completed = open ? goals.completedActivities(slot.enrollmentId()) : Set.of();
            List<PathPlanner.Addition> added = new ArrayList<>();
            for (AdditionRow row : additions) {
                if (row.removedAt() != null || slot.stepId() == null || !slot.stepId().equals(row.stepId())) continue;
                added.add(addition(row, catalogue));
            }
            Set<String> skipped = new HashSet<>();
            List<PathPlanner.Order> orders = new ArrayList<>();
            for (AdjustmentRow row : adjusted) {
                if (!row.active() || slot.stepId() == null || !slot.stepId().equals(row.stepId())) continue;
                if ("skip".equals(row.kind())) skipped.add(row.activityId());
                else if ("order".equals(row.kind())) {
                    orders.add(new PathPlanner.Order(row.activityId(), row.moduleId(), row.beforeActivityId()));
                }
            }
            String language = track.hasNonNull("languageId") ? track.path("languageId").asText() : "de";
            int finalMinutes = catalogue.examMinutes(language, slot.levelCode(), planning.path("finalMinutes").asInt(60));
            String finalTitle = catalogue.passageBank(language, slot.levelCode()) ? Planner.PASSAGE_TITLE : null;
            PathPlanner.Mocks mocks = null;
            CertificateRules.TargetCertificate certificate = objective.certificate();
            if (certificate != null && certificate.format() != null && slot.levelCode().equals(certificate.levelCode())) {
                CertificateRules.MockOffer offer = catalogue.mockOffer(language, slot.levelCode(), certificate.format());
                if (offer != null) {
                    mocks = new PathPlanner.Mocks(certificate.format(), offer.minutes(),
                            CertificateRules.secondMockDeadline(objective.examDate(), today()));
                }
            }
            levels.add(new PathPlanner.Level(position, slot.levelCode(), slot.status(), modules(track),
                    open ? Set.copyOf(slot.acquired()) : Set.of(), completed, planning.path("reviewMinutes").asInt(10),
                    planning.path("midtermMinutes").asInt(30), finalMinutes, List.copyOf(added), Set.copyOf(skipped),
                    List.copyOf(orders), mocks, finalTitle));
        }
        return levels;
    }

    private static PathPlanner.Addition addition(AdditionRow row, Catalogue catalogue) {
        if (row.resource()) {
            // Ressource du professeur : une seule activité de genre « resource », sans version source.
            return new PathPlanner.Addition(row.id().toString(), row.placement(), null, null, row.title(),
                    List.of(new PathPlanner.SourceActivity(PathPlanner.RESOURCE_ACTIVITY, PathPlanner.RESOURCE,
                            row.title(), row.minutes())), row.beforeActivityId(), row.resourceId().toString());
        }
        JsonNode source = catalogue.track(row.sourceVersionId());
        String moduleTitle = row.title();
        List<PathPlanner.SourceActivity> activities = new ArrayList<>();
        for (JsonNode module : source.path("modules")) {
            if (!row.moduleId().equals(module.path("id").asText())) continue;
            moduleTitle = module.path("title").asText(row.title());
            for (JsonNode activity : module.path("activities")) {
                if (row.activityId() != null && !row.activityId().equals(activity.path("id").asText())) continue;
                activities.add(new PathPlanner.SourceActivity(activity.path("id").asText(), activity.path("kind").asText(),
                        activity.path("title").asText(), activity.path("estimatedMinutes").asInt()));
            }
        }
        return new PathPlanner.Addition(row.id().toString(), row.placement(), row.sourceVersionId().toString(),
                row.moduleId(), moduleTitle, List.copyOf(activities), row.beforeActivityId(), null);
    }

    private static List<Planner.ModuleContent> modules(JsonNode track) {
        List<Planner.ModuleContent> modules = new ArrayList<>();
        for (JsonNode module : track.path("modules")) {
            List<Planner.Item> activities = new ArrayList<>();
            for (JsonNode activity : module.path("activities")) {
                activities.add(new Planner.Item(activity.path("id").asText(), activity.path("kind").asText(),
                        activity.path("title").asText(), activity.path("estimatedMinutes").asInt(), module.path("id").asText()));
            }
            List<String> prerequisites = new ArrayList<>();
            module.path("prerequisites").forEach(item -> prerequisites.add(item.asText()));
            modules.add(new Planner.ModuleContent(module.path("id").asText(), module.path("position").asInt(),
                    module.path("title").asText(), prerequisites, activities));
        }
        return modules;
    }

    // --- Vues ------------------------------------------------------------------------------------------------

    PathView view(PathRow path, Viewer viewer) {
        Catalogue catalogue = catalogue(viewer.callerId());
        List<StepRow> steps = paths.steps(path.id());
        RevisionRow proposal = paths.proposal(path.id());
        RevisionRow validated = proposal != null && "validated".equals(proposal.status()) ? proposal : paths.validated(path.id());
        boolean draft = "draft".equals(path.status());
        RevisionRow projection = draft ? proposal : validated;
        StepRow active = activeStep(steps);
        String defaultLevel = active != null ? active.levelCode() : steps.isEmpty() ? null : steps.get(0).levelCode();
        List<PathPlanner.PlannedSession> projected = projection == null ? List.of()
                : PathPlanner.parseSessions(projection.plan().path("sessions"), defaultLevel);

        List<PathStepView> stepViews = new ArrayList<>();
        List<PathPlanner.PathSession> sessions = new ArrayList<>();
        List<AdjustmentRow> adjusted = draft ? List.of() : adjustments.active(path.id());
        int position = 0;
        for (StepRow step : steps) {
            position++;
            List<PathPlanner.PathSession> own;
            if (step.enrollmentId() != null) {
                int stepPosition = position;
                own = courses.sessions(step.enrollmentId()).current().stream()
                        .map(session -> PathPlanner.actual(session, step.enrollmentId(), stepPosition, step.levelCode()))
                        .toList();
            } else {
                // Niveau à venir : une séance projetée est « modifiée » par une exception de son jour ou une note.
                own = PathPlanner.locked(projected, step.levelCode(), position).stream()
                        .map(session -> session.withModified(touchesProjected(session, step, adjusted))).toList();
            }
            if (!draft) sessions.addAll(own);
            int minutes = own.stream().mapToInt(PathPlanner.PathSession::estimatedMinutes).sum();
            String finalDecision = "validated".equals(step.goalStatus()) || "to_consolidate".equals(step.goalStatus())
                    ? step.goalStatus() : null;
            stepViews.add(new PathStepView(step.id(), position, step.levelCode(),
                    catalogue.track(step.trackVersionId()).path("levelTitle").asText(step.levelCode()), step.trackVersionId(),
                    step.trackVersionNumber(), step.status(), step.enrollmentId(), step.goalStatus(), minutes,
                    own.isEmpty() ? null : own.get(0).date(), own.isEmpty() ? null : own.get(own.size() - 1).date(),
                    own.size(), (int) own.stream().filter(session -> "completed".equals(session.status())).count(),
                    finalDecision));
        }

        List<ContractStore.ContractRow> all = contracts.list(path.id());
        ContractStore.ContractRow current = all.stream().filter(row -> ContractRules.ACCEPTED.equals(row.status()))
                .findFirst().orElse(null);
        ContractStore.ContractRow pending = all.stream().filter(row -> ContractRules.PENDING.contains(row.status()))
                .findFirst().orElse(null);
        boolean pathActive = "active".equals(path.status());
        PathRules.Engagement engagement = current == null ? null : new PathRules.Engagement(current.terms().targetLevel(),
                current.terms().targetDate(), current.terms().weeklyMinutes());

        String blocking = null;
        ProposalBrief brief = null;
        if (proposal != null) {
            blocking = PathRules.blockingReason(viewer.caller(), path.status(), path.targetLevel(),
                    proposalState(path, proposal, steps), engagement);
            brief = new ProposalBrief(proposal.number(), proposal.status(), proposal.overflowCount(),
                    "proposed".equals(proposal.status()) && blocking == null, proposal.createdAt().toString());
        }
        PathRules.PathState state = new PathRules.PathState(path.status(), path.pausedAt() != null,
                active != null && nextStep(steps, active) != null, active == null ? null : active.goalStatus(),
                pending == null ? null : pending.status(), current != null, active == null ? null : active.finalRule());
        PathRules.Permissions permissions = PathRules.permissions(viewer.caller(), state, blocking,
                proposal != null && "proposed".equals(proposal.status()));
        LocalDate liveFrom = draft ? path.startDate() : later(today(), path.startDate());
        PathRules.Difficulty difficulty = liveFrom.isBefore(path.targetDate())
                ? PathRules.difficulty(path.requiredMinutes(), liveFrom, path.targetDate())
                : PathRules.of(path.difficulty(), path.requiredMinutes());
        if (!path.open()) difficulty = PathRules.of(path.difficulty(),
                PathRules.requiredWeeklyMinutes(path.requiredMinutes(), path.startDate(), path.targetDate()));
        return new PathView(path.id(), path.learnerId(), path.languageId(), path.status(), viewer.accompanied(),
                path.origin(), path.startLevel(), path.targetLevel(), path.startDate().toString(),
                path.targetDate().toString(), path.initialTargetDate().toString(), path.weeklyMinutes(),
                path.requiredMinutes(), difficulty, path.placementAttemptId(), path.pausedAt() != null,
                path.pausedAt() == null ? null : path.pausedAt().toString(),
                path.resumeDate() == null ? null : path.resumeDate().toString(), path.validatedRevision(), stepViews,
                paths.availability(path.id()), brief, sessions,
                new ContractBlock(current == null ? null : ContractResource.view(current, viewer.party(), pathActive),
                        pending == null ? null : ContractResource.view(pending, viewer.party(), pathActive), current != null),
                permissions, path.targetCertificate() == null ? null
                        : certificateView(path.targetCertificate(), language(viewer.callerId(), path.languageId())),
                text(path.certificateExamDate()));
    }

    /**
     * Certificat visé tel que servi (EVO-021) ; {@code language} : langue du catalogue pour signaler une équivalence
     * qui n'est plus proposée (retired), null si le catalogue ne répond pas (retired absent).
     */
    static CertificateView certificateView(CertificateRules.TargetCertificate certificate, JsonNode language) {
        if (certificate == null) return null;
        return new CertificateView(certificate.name(), certificate.issuer(), certificate.format(), certificate.levelCode(),
                language == null ? null : CertificateRules.retired(certificate, language));
    }

    private static String text(LocalDate date) {
        return date == null ? null : date.toString();
    }

    /** Séance projetée d'un niveau à venir touchée par une modification active : exception de son jour, note, ordre. */
    private static boolean touchesProjected(PathPlanner.PathSession session, StepRow step, List<AdjustmentRow> adjusted) {
        for (AdjustmentRow row : adjusted) {
            if ("day".equals(row.kind())) {
                if (row.day() != null && row.day().toString().equals(session.date())) return true;
                continue;
            }
            if (!step.id().equals(row.stepId()) || "skip".equals(row.kind())) continue;
            for (PathPlanner.SessionActivity activity : session.activities()) {
                if (activity.id().equals(row.activityId())) return true;
            }
        }
        return false;
    }

    PathProposal proposalView(PathRow path, RevisionRow revision, Viewer viewer, List<StepRow> steps,
                              PathRules.Engagement engagement) {
        StepRow active = activeStep(steps);
        String defaultLevel = active != null ? active.levelCode() : steps.isEmpty() ? null : steps.get(0).levelCode();
        List<PathPlanner.PlannedSession> sessions = PathPlanner.parseSessions(revision.plan().path("sessions"), defaultLevel);
        List<PathPlanner.Span> spans = PathPlanner.parseSpans(revision.plan().path("levels"));
        if (spans.isEmpty()) {
            Map<String, Integer> positions = new LinkedHashMap<>();
            for (int index = 0; index < steps.size(); index++) positions.put(steps.get(index).levelCode(), index + 1);
            spans = PathPlanner.spans(sessions, positions);
        }
        JsonNode weeks = revision.plan().path("weeks").isArray() ? revision.plan().path("weeks") : mapper.createArrayNode();
        String reason = PathRules.blockingReason(viewer.caller(), path.status(), path.targetLevel(),
                proposalState(path, revision, steps), engagement);
        PathRules.Difficulty difficulty = PathRules.of(revision.difficulty(), PathRules.requiredWeeklyMinutes(
                revision.requiredMinutes(), revision.startDate(), revision.targetDate()));
        return new PathProposal(revision.number(), revision.baseRevision(), revision.status(),
                revision.startDate().toString(), revision.targetDate().toString(),
                mapper.valueToTree(PathPlanner.parseDays(revision.availability())), revision.capacityMinutes(),
                revision.requiredMinutes(), revision.overflowCount(), revision.createdAt().toString(),
                mapper.valueToTree(sessions), mapper.valueToTree(PathPlanner.parseItems(revision.plan().path("overflow"),
                defaultLevel)), weeks, mapper.valueToTree(PathPlanner.parseSuggestions(revision.plan().path("suggestions"))),
                "proposed".equals(revision.status()) && reason == null, path.id(), difficulty,
                PathRules.feasibility(revision.requiredMinutes(), revision.capacityMinutes()), mapper.valueToTree(spans),
                reason);
    }

    /** Résumé d'une proposition pour la vue historique d'une inscription. */
    GoalResource.ProposalSummary proposalSummary(PathRow path, Viewer viewer) {
        PathProposal proposal = currentProposal(path, viewer);
        if (proposal == null) return null;
        return new GoalResource.ProposalSummary(proposal.number(), proposal.status(), proposal.capacityMinutes(),
                proposal.requiredMinutes(), proposal.overflowCount(), proposal.createdAt(), proposal.validatable());
    }

    PathRules.Permissions permissions(PathRow path, Viewer viewer) {
        List<StepRow> steps = paths.steps(path.id());
        StepRow active = activeStep(steps);
        List<ContractStore.ContractRow> all = contracts.list(path.id());
        ContractStore.ContractRow pending = all.stream().filter(row -> ContractRules.PENDING.contains(row.status()))
                .findFirst().orElse(null);
        boolean engaged = all.stream().anyMatch(row -> ContractRules.ACCEPTED.equals(row.status()));
        RevisionRow proposal = paths.proposal(path.id());
        String blocking = proposal == null ? null : PathRules.blockingReason(viewer.caller(), path.status(),
                path.targetLevel(), proposalState(path, proposal, steps), engagement(path.id()));
        return PathRules.permissions(viewer.caller(), new PathRules.PathState(path.status(), path.pausedAt() != null,
                        active != null && nextStep(steps, active) != null, active == null ? null : active.goalStatus(),
                        pending == null ? null : pending.status(), engaged, active == null ? null : active.finalRule()),
                blocking,
                proposal != null && "proposed".equals(proposal.status()));
    }

    PathRules.Engagement engagement(UUID pathId) {
        return contracts.list(pathId).stream().filter(row -> ContractRules.ACCEPTED.equals(row.status())).findFirst()
                .map(row -> new PathRules.Engagement(row.terms().targetLevel(), row.terms().targetDate(),
                        row.terms().weeklyMinutes()))
                .orElse(null);
    }

    /** État d'une proposition, avec le prérequis du niveau actif (attribution d'un niveau à prérequis non confirmé). */
    private static PathRules.ProposalState proposalState(PathRow path, RevisionRow revision, List<StepRow> steps) {
        StepRow active = activeStep(steps);
        return new PathRules.ProposalState(revision.status(), revision.baseRevision(), path.validatedRevision(),
                revision.overflowCount(), revision.targetDate(), PathPlanner.parseDays(revision.availability()),
                active == null || active.prerequisiteMet());
    }

    private AdditionView additionView(AdditionRow row, Catalogue catalogue,
                                      Map<UUID, Map<String, CourseStore.ProgressRow>> cache) {
        String status = "planned";
        if (row.stepEnrollmentId() != null) {
            Map<String, CourseStore.ProgressRow> progress =
                    cache.computeIfAbsent(row.stepEnrollmentId(), id -> courses.progress(id));
            List<String> ids = addition(row, catalogue).activities().stream()
                    .map(activity -> PathPlanner.additionItemId(row.id().toString(), activity.id())).toList();
            long done = ids.stream().filter(id -> progress.containsKey(id) && progress.get(id).completedAt() != null).count();
            boolean started = ids.stream().anyMatch(progress::containsKey);
            status = !ids.isEmpty() && done == ids.size() ? "completed" : started ? "in_progress" : "planned";
        }
        return new AdditionView(row.id(), row.pathId(), row.stepLevel(), row.sourceVersionId(), row.sourceLevelCode(),
                row.moduleId(), row.activityId(), row.title(), row.minutes(), row.placement(), row.note(), row.addedBy(),
                row.addedAt().toString(), row.removedAt() == null ? null : row.removedAt().toString(), status,
                row.resourceId(), row.beforeActivityId());
    }

    private static WebApplicationException blocked(String reason) {
        return switch (reason) {
            case "not_allowed" -> HttpError.forbidden("Vous ne pouvez pas valider ce planning.");
            case "stale" -> HttpError.conflict("Le planning a changé depuis cette proposition : actualisez-la avant de la valider.");
            case "overflow" -> HttpError.conflict("Le programme dépasse la capacité : appliquez un ajustement avant de valider.");
            case "objective_locked" -> HttpError.conflict(
                    "Le niveau visé et la date cible sont fixés par le contrat : proposez un avenant pour les changer.");
            default -> HttpError.conflict("Le temps prévu chaque semaine doit rester au moins égal à l’engagement du contrat.");
        };
    }

    // --- Outils ----------------------------------------------------------------------------------------------

    private PathRow readable(UUID pathId) {
        PathRow path = paths.byId(pathId);
        if (path == null) throw HttpError.notFound("Parcours introuvable.");
        return path;
    }

    static StepRow activeStep(List<StepRow> steps) {
        return steps.stream().filter(step -> "active".equals(step.status())).findFirst().orElse(null);
    }

    static StepRow nextStep(List<StepRow> steps, StepRow step) {
        return steps.stream().filter(other -> "planned".equals(other.status()) && other.rank() > step.rank())
                .findFirst().orElse(null);
    }

    /** Version publiée d'un niveau. */
    record Track(UUID versionId, int number, String levelTitle) {}

    Catalogue catalogue(UUID callerId) {
        return new Catalogue(callerId);
    }

    /** Lectures du catalogue mises en cache pour la durée d'un appel. */
    final class Catalogue {
        private final UUID callerId;
        final Map<UUID, JsonNode> tracks = new HashMap<>();
        private final Map<String, Map<String, Track>> published = new HashMap<>();
        private final Map<String, Integer> examMinutes = new HashMap<>();
        private final Map<String, JsonNode> mockListings = new HashMap<>();

        private Catalogue(UUID callerId) {
            this.callerId = callerId;
        }

        /** Le niveau a une banque d'examens de passage publiée (règle « passage », EVO-017). */
        boolean passageBank(String languageId, String levelCode) {
            return examMinutes(languageId, levelCode, 0) > 0;
        }

        /**
         * Examens blancs au format publiés qui valent pour une famille à ce niveau (GET /v1/internal/mock-exams, EVO-018),
         * null si aucun ou si le catalogue ne répond pas (aucun élément planifié).
         */
        CertificateRules.MockOffer mockOffer(String languageId, String levelCode, String family) {
            if (levelCode == null || !levelCode.matches("[ABC][12]") || languageId == null || !languageId.matches("[a-z]{2}")) {
                return null;
            }
            JsonNode listing = mockListings.computeIfAbsent(languageId + "/" + levelCode,
                    key -> mockListing(languageId, levelCode));
            return CertificateRules.offer(listing, family);
        }

        private JsonNode mockListing(String languageId, String levelCode) {
            try {
                var result = services.exchange(catalogueUrl, "/v1/internal/mock-exams?languageId=" + languageId + "&level="
                        + levelCode, "GET", callerId, null, "", "", false, "");
                return result.status() == 200 ? result.body() : NullNode.getInstance();
            } catch (WebApplicationException unavailable) {
                LOG.warn("Mock exam catalogue unavailable: no format mock exam planned");
                return NullNode.getInstance();
            }
        }

        /**
         * Durée du créneau de l'examen de fin de niveau : épreuves écrites (writtenMinutes) de la banque d'examens de
         * passage publiée du niveau (GET /v1/internal/exams, EVO-017), sinon {@code fallback} (examen du cours). Un
         * catalogue qui ne répond pas laisse la durée du cours.
         */
        int examMinutes(String languageId, String levelCode, int fallback) {
            if (levelCode == null || !levelCode.matches("[ABC][12]") || languageId == null || !languageId.matches("[a-z]{2}")) {
                return fallback;
            }
            int minutes = examMinutes.computeIfAbsent(languageId + "/" + levelCode, key -> bankMinutes(languageId, levelCode));
            return minutes > 0 ? minutes : fallback;
        }

        private int bankMinutes(String languageId, String levelCode) {
            try {
                var result = services.exchange(catalogueUrl, "/v1/internal/exams?languageId=" + languageId + "&level="
                        + levelCode, "GET", callerId, null, "", "", false, "");
                if (result.status() != 200) return 0;
                int minutes = 0;
                for (JsonNode variant : result.body().path("variants")) {
                    minutes = Math.max(minutes, variant.path("writtenMinutes").asInt());
                }
                return Math.min(minutes, 600);
            } catch (WebApplicationException unavailable) {
                LOG.warn("Exam bank unavailable: course exam slot kept");
                return 0;
            }
        }

        JsonNode track(UUID versionId) {
            return tracks.computeIfAbsent(versionId, id ->
                    services.request(catalogueUrl, "/v1/internal/tracks/" + id, "GET", callerId, null));
        }

        /** Versions publiées de la langue, par niveau (le pilote en allemand : une version sans langue vaut « de »). */
        Map<String, Track> published(String languageId) {
            return published.computeIfAbsent(languageId, language -> {
                Map<String, Track> levels = new LinkedHashMap<>();
                for (JsonNode track : services.request(catalogueUrl, "/v1/tracks", "GET", callerId, null)) {
                    String trackLanguage = track.hasNonNull("languageId") ? track.path("languageId").asText() : "de";
                    if (!language.equals(trackLanguage)) continue;
                    levels.put(track.path("levelCode").asText(), new Track(UUID.fromString(track.path("versionId").asText()),
                            track.path("number").asInt(), track.path("levelTitle").asText()));
                }
                return levels;
            });
        }
    }

    /** Langue du catalogue (statut, test de niveau disponible), ou null si le catalogue ne la décrit pas. */
    private JsonNode language(UUID callerId, String languageId) {
        return languages(callerId).get(languageId);
    }

    /** Langues du catalogue par identifiant ; vide si le catalogue ne répond pas (l'accueil n'est alors pas bloqué). */
    Map<String, JsonNode> languages(UUID callerId) {
        Map<String, JsonNode> languages = new HashMap<>();
        try {
            for (JsonNode language : services.request(catalogueUrl, "/v1/languages", "GET", callerId, null)) {
                languages.put(language.path("id").asText(), language);
            }
        } catch (WebApplicationException unavailable) {
            LOG.warn("Catalogue languages unavailable for onboarding");
        }
        return languages;
    }

    private String teacherName(UUID callerId) {
        try {
            JsonNode card = services.request(identityUrl, "/v1/me/teacher", "GET", callerId, null);
            return card == null || card.isNull() ? "" : card.path("displayName").asText("");
        } catch (WebApplicationException unavailable) {
            return "";
        }
    }

    /** Tentatives de test de niveau de l'élève (résumés, sans questions), demandées à Évaluations. */
    private JsonNode placements(UUID callerId, UUID learnerId) {
        String path = "/v1/assessments/placements" + (callerId.equals(learnerId) ? "" : "?learnerId=" + learnerId);
        return services.request(assessmentUrl, path, "GET", callerId, null);
    }

    private JsonNode placement(UUID callerId, UUID learnerId, UUID attemptId) {
        for (JsonNode attempt : placements(callerId, learnerId)) {
            if (attemptId.toString().equals(attempt.path("id").asText())) return attempt;
        }
        throw HttpError.notFound("Test de niveau introuvable.");
    }

    /** Dernière tentative (en cours ou terminée) de la langue, ou null (aussi si Évaluations ne répond pas). */
    JsonNode latestPlacement(UUID callerId, UUID learnerId, String languageId) {
        try {
            JsonNode latest = null;
            for (JsonNode attempt : placements(callerId, learnerId)) {
                if ("abandoned".equals(attempt.path("status").asText())) continue;
                if (languageId != null && !languageId.equals(attempt.path("languageId").asText(languageId))) continue;
                if (latest == null || attempt.path("startedAt").asText().compareTo(latest.path("startedAt").asText()) > 0) {
                    latest = attempt;
                }
            }
            return latest;
        } catch (WebApplicationException unavailable) {
            LOG.warn("Placement attempts unavailable");
            return null;
        }
    }

    /** Niveau de départ par défaut : le dernier résultat du test de niveau, sinon débutant. */
    private String placedLevel(UUID callerId, UUID learnerId, String languageId) {
        JsonNode latest = latestPlacement(callerId, learnerId, languageId);
        String level = latest == null || !"completed".equals(latest.path("status").asText()) ? null
                : text(latest.path("placedLevel"));
        return level == null ? "A0" : level;
    }

    static LocalDate today() {
        return LocalDate.now(CourseRules.PILOT_ZONE);
    }

    private static LocalDate later(LocalDate first, LocalDate second) {
        return first.isAfter(second) ? first : second;
    }

    static LocalDate date(String value) {
        try {
            return LocalDate.parse(value);
        } catch (DateTimeParseException | NullPointerException error) {
            throw HttpError.badRequest("Utilisez des dates au format AAAA-MM-JJ.");
        }
    }

    private static UUID parseId(String value, String notFound) {
        try {
            UUID id = UUID.fromString(value);
            if (id.toString().equalsIgnoreCase(value)) return id;
        } catch (IllegalArgumentException | NullPointerException ignored) {
            // Même réponse pour toutes les formes invalides.
        }
        throw HttpError.badRequest(notFound);
    }

    private static String text(JsonNode node) {
        return node == null || node.isNull() || node.isMissingNode() || node.asText().isEmpty() ? null : node.asText();
    }

    // --- Formes JSON (linguacap-react/src/integration/v2.ts) ---------------------------------------------------

    public record EstimateRequest(String learnerId, String pathId, String startLevel, String targetLevel, String startDate,
                                  String targetDate, TargetCertificateRequest targetCertificate, String examDate) {}

    /** Certificat choisi par l'interface : intitulé et organisme d'une équivalence du catalogue (EVO-021). */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record TargetCertificateRequest(String name, String issuer) {}

    /**
     * Certificat visé : copie de l'équivalence du catalogue ; retired : l'équivalence n'est plus proposée (absent si le
     * catalogue n'a pas pu être lu).
     */
    public record CertificateView(String name, String issuer, String format, String levelCode,
                                  @JsonInclude(JsonInclude.Include.NON_NULL) Boolean retired) {}

    /** Examen blanc au format planifié dans le dernier niveau : famille et durée. */
    public record MockItem(String family, int minutes) {}

    /** Objectif « certificat » qui pèse sur le planning (EVO-021) : certificat visé et date de sa session. */
    record Goal(CertificateRules.TargetCertificate certificate, LocalDate examDate) {
        static final Goal NONE = new Goal(null, null);

        static Goal of(PathRow path) {
            return path == null ? NONE : new Goal(path.targetCertificate(), path.certificateExamDate());
        }
    }

    public record EstimateLevel(String levelCode, String trackVersionId, int plannedMinutes) {}

    public record DailyMinutes(int fiveDays, int sevenDays) {}

    public record Estimate(String languageId, String startLevel, String targetLevel, String startDate, String targetDate,
                           double weeks, int requiredMinutes, List<EstimateLevel> levels, int requiredWeeklyMinutes,
                           DailyMinutes requiredDailyMinutes, PathRules.Difficulty difficulty,
                           List<PathRules.BandView> bands, List<String> allowedTargets, String minTargetDate,
                           String maxTargetDate, List<Day> suggestedAvailability, List<MockItem> mockItems,
                           String examDateWarning) {}

    public record OnboardingStep(String id, String status) {}

    public record OnboardingTeacher(String id, String displayName) {}

    public record OnboardingPlacement(String attemptId, String status, String placedLevel, String completedAt) {}

    public record OnboardingPath(String id, String status, int validatedRevision) {}

    /** reachedLevel (EVO-118) : plus haut niveau atteint par un parcours terminé, départ possible d'un nouveau contrat. */
    public record OnboardingState(boolean accompanied, String languageId, boolean languageLocked, OnboardingTeacher teacher,
                                  OnboardingPlacement placement, OnboardingPath path, List<OnboardingStep> steps,
                                  boolean completed, String blockedReason, String reachedLevel) {}

    public record PathCreateRequest(String placementAttemptId, String targetLevel, String startDate, String targetDate,
                                    String startLevel, TargetCertificateRequest targetCertificate, String examDate) {}

    public record ObjectiveRequest(String targetLevel, String startDate, String targetDate, String startLevel,
                                   TargetCertificateRequest targetCertificate, String examDate) {}

    public record AvailabilityRequest(List<Day> days, String targetDate) {}

    /**
     * Ajout de cours : module ou activité d'une version (trackVersionId, moduleId, activityId) ou ressource du
     * professeur (resourceId) ; placement next, end_of_level ou before (avec beforeActivityId).
     */
    public record AdditionRequest(String stepLevel, String trackVersionId, String moduleId, String activityId,
                                  String placement, String note, String beforeActivityId, String resourceId) {}

    /** Demande de modification d'une séance (EVO-014) ; seuls les champs du genre sont lus. */
    public record AdjustmentRequest(String kind, String date, Integer sessions, Integer minutes, String sessionId,
                                    String toDate, String activityId, String moduleId, String beforeActivityId,
                                    String note) {}

    public record Author(UUID id, String name) {}

    /**
     * Modification du professeur. Exception de jour : date, nombre et durée des séances de ce jour (après rejeu des
     * modifications actives) ; move : « from » (jour quitté) ou « to » (jour choisi) pour les deux moitiés d'un
     * déplacement, null sinon ; title : activité ou module concerné.
     */
    public record PathAdjustment(UUID id, String kind, String date, Integer sessions, Integer minutes, String activityId,
                                 String moduleId, String beforeActivityId, String title, String note, UUID groupId,
                                 String move, Author createdBy, String createdAt, String cancelledAt) {}

    public record AdjustmentCreated(List<PathAdjustment> adjustments, PathProposal proposal) {}

    public record AdjustmentList(List<PathAdjustment> adjustments) {}

    public record AdjustmentCancelled(PathProposal proposal) {}

    /** cause : origine de la proposition (« adjustment » après une action de l'équipe, EVO-014), ou null. */
    record PlanJson(List<PathPlanner.PlannedSession> sessions, List<Planner.Item> overflow, List<Planner.Week> weeks,
                    List<PathPlanner.Suggestion> suggestions, List<PathPlanner.Span> levels, String cause) {}

    /** Sur-ensemble de l'ancienne proposition (GoalResource.ProposalView), mêmes noms de champs. */
    public record PathProposal(int number, int baseRevision, String status, String startDate, String targetDate,
                               JsonNode availability, int capacityMinutes, int requiredMinutes, int overflowCount,
                               String createdAt, JsonNode sessions, JsonNode overflow, JsonNode weeks,
                               JsonNode suggestions, boolean validatable, UUID pathId, PathRules.Difficulty difficulty,
                               PathRules.Feasibility feasibility, JsonNode levels, String blockingReason) {}

    public record PathStepView(UUID id, int position, String levelCode, String levelTitle, UUID trackVersionId,
                               int trackVersionNumber, String status, UUID enrollmentId, String goalStatus,
                               int plannedMinutes, String firstDate, String lastDate, int sessionsTotal,
                               int sessionsCompleted, String finalDecision) {}

    public record ProposalBrief(int number, String status, int overflowCount, boolean validatable, String createdAt) {}

    public record ContractBlock(ContractResource.Contract current, ContractResource.Contract pending, boolean engaged) {}

    public record PathView(UUID id, UUID learnerId, String languageId, String status, boolean accompanied, String origin,
                           String startLevel, String targetLevel, String startDate, String targetDate,
                           String initialTargetDate, int weeklyMinutes, int requiredMinutes,
                           PathRules.Difficulty difficulty, UUID placementAttemptId, boolean paused, String pausedAt,
                           String resumeDate, int validatedRevision, List<PathStepView> steps, List<Day> availability,
                           ProposalBrief proposal, List<PathPlanner.PathSession> sessions, ContractBlock contract,
                           PathRules.Permissions permissions, CertificateView targetCertificate, String examDate) {}

    /** resourceId : ressource du professeur (sans version source) ; beforeActivityId : placement « before ». */
    public record AdditionView(UUID id, UUID pathId, String stepLevel, UUID sourceTrackVersionId, String sourceLevelCode,
                               String moduleId, String activityId, String title, int minutes, String placement,
                               String note, UUID addedBy, String addedAt, String removedAt, String status,
                               UUID resourceId, String beforeActivityId) {}

    public record AdditionCreated(AdditionView addition, PathProposal proposal) {}

    public record AdditionRemoved(PathProposal proposal) {}
}
