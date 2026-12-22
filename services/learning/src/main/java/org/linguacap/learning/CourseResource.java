package org.linguacap.learning;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.inject.Inject;
import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;
import org.linguacap.common.ServiceClient;

/**
 * Séances et progression (DEV-028 à DEV-031, DEV-043) ; une activité ajoutée se lit dans sa version source.
 * Les questions sont servies en vues élève typées, sans corrigé ; une mission se termine avec sa remise, vérifiée
 * auprès d'Évaluations ; la séance porte le lexique de son module. EVO-014 : note du professeur au-dessus d'une
 * activité, activité ajoutée signalée, ressource du professeur servie avec l'adresse signée de son fichier.
 */
@Path("/v1/learning")
@Produces(MediaType.APPLICATION_JSON)
public class CourseResource {
    private static final Logger LOG = Logger.getLogger(CourseResource.class);
    private static final String ACTIVITY_ID = "[a-z0-9]+(-[a-z0-9]+)*";
    private static final String REVISION = "revision-";

    @Inject Actor actor;
    @Inject LearnerAccess access;
    @Inject ServiceClient services;
    @Inject CourseStore store;
    @Inject LexiconContent lexicons;
    @Inject ObjectMapper mapper;
    @Inject AdjustmentStore adjustments;
    @Inject StaffNames names;
    @Inject ResourceResource resources;
    @Inject PathStore paths;

    @ConfigProperty(name = "lingua.services.catalogue")
    String catalogueUrl;
    @ConfigProperty(name = "lingua.services.assessment")
    String assessmentUrl;

    /** Séance avec le contenu de ses activités, livré après vérification de l'inscription. */
    @GET
    @Path("/sessions/{id}")
    public SessionDetail session(@PathParam("id") UUID sessionId) {
        UUID callerId = actor.id();
        CourseStore.SessionRow session = readable(callerId, sessionId);
        boolean staff = !callerId.equals(session.learnerId());
        Map<String, CourseStore.ProgressRow> progress = store.progress(session.enrollmentId());
        Map<String, TeacherNote> notes = teacherNotes(callerId, session);
        Map<UUID, ResourceResource.TeacherResourceView> placed = resources.views(callerId, session.resources().values(), true);
        // Contenus des activités au catalogue, lus en parallèle plutôt que l'un après l'autre.
        List<String> contentPaths = session.summary().activities().stream()
                .filter(summary -> !CourseRules.isResource(summary.kind()) && !CourseRules.isMock(summary.kind())
                        && !isPlanned(summary))
                .map(summary -> contentPath(session, summary)).distinct().toList();
        List<JsonNode> fetched = services.requestAll(catalogueUrl, contentPaths, callerId);
        Map<String, JsonNode> contents = new LinkedHashMap<>();
        for (int index = 0; index < contentPaths.size(); index++) contents.put(contentPaths.get(index), fetched.get(index));

        List<ActivityDetail> activities = new ArrayList<>();
        for (ActivitySummary summary : session.summary().activities()) {
            CourseStore.ProgressRow row = progress.get(summary.id());
            boolean completed = row != null && row.completedAt() != null;
            JsonNode state = row == null ? mapper.createObjectNode() : row.state();
            String attemptId = row == null || row.attemptId() == null ? null : row.attemptId().toString();
            TeacherNote note = notes.get(summary.id());
            if (CourseRules.isResource(summary.kind())) {
                // Ressource du professeur : aucun contenu au catalogue ; « Ressource retirée » si elle a été effacée.
                ResourceResource.TeacherResourceView resource = placed.get(session.resources().get(summary.id()));
                activities.add(new ActivityDetail(summary.id(), summary.position(), summary.kind(), summary.title(),
                        summary.estimatedMinutes(), List.of(), summary.status(), state, summary.completedAt(), attemptId,
                        new LessonView(null, summary.title(), resource == null ? "" : resource.instructions()), null,
                        mapper.createArrayNode(), List.of(), null, null, null, null, true, note, resource));
                continue;
            }
            if (CourseRules.isMock(summary.kind())) {
                // Examen blanc au format (EVO-021) : le sujet se choisit et se passe dans l'espace exercices.
                activities.add(new ActivityDetail(summary.id(), summary.position(), summary.kind(), summary.title(),
                        summary.estimatedMinutes(), List.of(), summary.status(), state, summary.completedAt(), attemptId,
                        new LessonView(null, summary.title(), CourseRules.mockDescription(summary.title())), null,
                        mapper.createArrayNode(), List.of(), null, null, null, null, summary.added(), note, null,
                        summary.mockFamily()));
                continue;
            }
            if (isPlanned(summary)) {
                List<ReviewItem> reviewItems = summary.id().startsWith(REVISION)
                        ? reviewItems(callerId, session, summary.id().substring(REVISION.length()), staff) : null;
                activities.add(new ActivityDetail(summary.id(), summary.position(), summary.kind(), summary.title(),
                        summary.estimatedMinutes(), List.of(), summary.status(), state, summary.completedAt(), attemptId,
                        new LessonView(null, summary.title(), plannedDescription(summary)), null,
                        mapper.createArrayNode(), List.of(), null, null, null, reviewItems, summary.added(), note, null));
                continue;
            }
            // Une activité ajoutée par le professeur se lit dans sa version source, sous son identifiant d'origine.
            CourseStore.Source source = session.sources().get(summary.id());
            UUID contentVersion = source == null ? session.trackVersionId() : source.versionId();
            String contentActivity = source == null ? summary.id() : source.activityId();
            JsonNode content = contents.get(contentPath(session, summary));
            List<PlacementView> placements = new ArrayList<>();
            boolean transcriptAllowed = false;
            for (JsonNode placement : content.path("placements")) {
                boolean available = CourseRules.transcriptAvailable(
                        placement.path("transcriptVisibility").asText(), completed, staff);
                transcriptAllowed |= available && "audio".equals(placement.path("usage").asText());
                placements.add(new PlacementView(placement.path("position").asInt(), placement.path("assetId").asText(),
                        placement.path("assetVersion").asInt(), placement.path("usage").asText(),
                        nullable(placement.path("alt")), nullable(placement.path("caption")), available,
                        placement.path("decorative").asBoolean(false), nullable(placement.path("questionId")),
                        nullable(placement.path("optionId")), null, null));
            }
            JsonNode lesson = content.path("lesson");
            activities.add(new ActivityDetail(summary.id(), summary.position(), summary.kind(), summary.title(),
                    summary.estimatedMinutes(), mapper.convertValue(content.path("activity").path("competences"), List.class),
                    summary.status(), state, summary.completedAt(), attemptId,
                    lesson.isObject() ? new LessonView(lesson.path("id").asText(), lesson.path("title").asText(),
                            lesson.path("description").asText(), CourseRules.german(lesson.path("descriptionDe"))) : null,
                    transcriptAllowed && lesson.isObject() ? nullable(lesson.path("transcript")) : null,
                    CourseRules.publicQuestions(content.path("questions")), placements,
                    CourseRules.missionDefinition(content), contentVersion, contentActivity, null, summary.added(), note,
                    null, null, CourseRules.german(content.path("activity").path("titleDe"))));
        }
        JsonNode vocabulary = vocabulary(callerId, session);
        Map<String, Map<String, Object>> wanted = new LinkedHashMap<>();
        for (ActivityDetail activity : activities) {
            for (PlacementView placement : activity.placements()) {
                wanted.put(placement.assetId() + "@" + placement.assetVersion(),
                        Map.of("assetId", placement.assetId(), "version", placement.assetVersion()));
            }
        }
        wanted.putAll(LexiconContent.audioRefs(vocabulary));
        // Adresses temporaires des supports et du son de lexique, en une demande à Médias.
        Map<String, JsonNode> files = lexicons.files(callerId, wanted);
        List<ActivityDetail> withFiles = activities.stream().map(activity -> activity.withPlacements(activity.placements()
                .stream().map(placement -> placement.withFile(files.get(placement.assetId() + "@" + placement.assetVersion())))
                .toList())).toList();
        LexiconContent.Lexicon lexicon = vocabulary == null ? null : LexiconContent.lexicon(vocabulary, files);
        return new SessionDetail(session.summary(), session.enrollmentId(), session.trackVersionId(), session.levelCode(),
                withFiles, lexicon == null || lexicon.entries().isEmpty() ? null : lexicon);
    }

    /**
     * Notes actives du professeur sur les activités du niveau de la séance, avec le nom de leur auteur tel que
     * l'appelant peut le lire. Une note suit son activité où qu'elle soit replanifiée.
     */
    private Map<String, TeacherNote> teacherNotes(UUID callerId, CourseStore.SessionRow session) {
        Map<String, AdjustmentStore.NoteRow> rows = adjustments.notes(session.enrollmentId());
        Map<String, TeacherNote> notes = new LinkedHashMap<>();
        if (rows.isEmpty()) return notes;
        boolean concerned = session.summary().activities().stream().anyMatch(activity -> rows.containsKey(activity.id()));
        if (!concerned) return notes;
        StaffNames.Resolver resolver = names.resolver(access.viewer(callerId, session.learnerId()));
        for (ActivitySummary activity : session.summary().activities()) {
            AdjustmentStore.NoteRow row = rows.get(activity.id());
            if (row == null) continue;
            notes.put(activity.id(), new TeacherNote(row.text(), resolver.name(row.createdBy()), row.createdAt().toString()));
        }
        return notes;
    }

    /**
     * Vocabulaire du module de la séance (version du parcours, puis version source d'un cours ajouté). Un module
     * absent du catalogue (404) ou un catalogue indisponible donnent une séance sans lexique.
     */
    private JsonNode vocabulary(UUID callerId, CourseStore.SessionRow session) {
        String moduleId = session.summary().moduleId();
        if (moduleId == null || !moduleId.matches(ACTIVITY_ID) || moduleId.length() > 64) return null;
        List<UUID> versions = new ArrayList<>();
        versions.add(session.trackVersionId());
        session.sources().values().forEach(source -> {
            if (!versions.contains(source.versionId())) versions.add(source.versionId());
        });
        try {
            for (UUID versionId : versions) {
                JsonNode vocabulary = lexicons.vocabulary(callerId, versionId, moduleId);
                if (vocabulary != null) return vocabulary;
            }
        } catch (WebApplicationException error) {
            LOG.warnf("Module vocabulary unavailable (HTTP %d)", error.getResponse().getStatus());
        }
        return null;
    }

    /**
     * Révision d'un module : exercices à reprendre, d'après les derniers résultats de l'élève. Si le catalogue ou
     * Évaluations sont indisponibles, la révision reste lisible sans liste.
     */
    private List<ReviewItem> reviewItems(UUID callerId, CourseStore.SessionRow session, String moduleId, boolean staff) {
        try {
            JsonNode track = services.request(catalogueUrl, "/v1/internal/tracks/" + session.trackVersionId(), "GET",
                    callerId, null);
            JsonNode grades = services.request(assessmentUrl, "/v1/assessments/results"
                    + (staff ? "?learnerId=" + session.learnerId() : ""), "GET", callerId, null);
            return CourseRules.reviewItems(track, moduleId, grades);
        } catch (WebApplicationException error) {
            LOG.warnf("Review items unavailable (HTTP %d)", error.getResponse().getStatus());
            return List.of();
        }
    }

    /**
     * Sauvegarde l'état d'une activité (reprise après fermeture) et, si demandé, sa fin horodatée.
     * Une activité notée se termine avec la tentative qui la corrige, une mission avec sa remise.
     * Rejouer la requête ne compte rien deux fois.
     */
    @PUT
    @Path("/sessions/{id}/activities/{activityId}/progress")
    @Consumes(MediaType.APPLICATION_JSON)
    public SessionSummary progress(@PathParam("id") UUID sessionId, @PathParam("activityId") String activityId,
                                   ProgressRequest request) {
        UUID learnerId = actor.id();
        if (request == null || !activityId.matches(ACTIVITY_ID) || activityId.length() > 80) {
            throw HttpError.badRequest("Progression invalide.");
        }
        CourseStore.SessionRow session = store.session(sessionId);
        if (session == null || !learnerId.equals(session.learnerId())) {
            throw HttpError.notFound("Séance introuvable.");
        }
        if (!"active".equals(session.enrollmentStatus())) {
            throw HttpError.conflict("Ce parcours n’est plus actif.");
        }
        if ("paused".equals(session.goalStatus())) {
            throw HttpError.conflict("Votre parcours est en pause : il reprendra à la date convenue.");
        }
        if (session.superseded()) {
            throw HttpError.conflict("Cette séance a été replanifiée : retrouvez ses activités dans votre nouveau calendrier.");
        }
        ActivitySummary activity = session.summary().activities().stream()
                .filter(item -> item.id().equals(activityId)).findFirst()
                .orElseThrow(() -> HttpError.notFound("Activité introuvable dans cette séance."));
        if (request.state() != null && (!request.state().isObject()
                || request.state().toString().getBytes(StandardCharsets.UTF_8).length > CourseRules.MAX_STATE_BYTES)) {
            throw HttpError.badRequest("L’état sauvegardé doit être un objet JSON de 8 Ko au plus.");
        }
        boolean complete = Boolean.TRUE.equals(request.completed());
        UUID attemptId = null;
        if (complete && !"completed".equals(activity.status()) && CourseRules.requiresAttempt(activity.kind())) {
            if (isPlanned(activity)) {
                throw HttpError.conflict("Ce créneau d’évaluation s’ouvrira avec le bilan ou l’examen blanc.");
            }
            if (CourseRules.isMock(activity.kind())) {
                attemptId = verifiedMock(learnerId, session, activity,
                        request.mockAttemptId() != null ? request.mockAttemptId() : request.attemptId());
            } else {
                attemptId = "mission".equals(activity.kind())
                        ? verifiedMission(learnerId, sessionId, activityId, request.attemptId())
                        : verifiedAttempt(learnerId, sessionId, activityId, request.attemptId());
            }
        }
        return store.record(sessionId, session.enrollmentId(), activityId, learnerId, request.state(), complete, attemptId);
    }

    /** Contenu d'une activité au catalogue ; une activité ajoutée par le professeur se lit dans sa version source. */
    private static String contentPath(CourseStore.SessionRow session, ActivitySummary summary) {
        CourseStore.Source source = session.sources().get(summary.id());
        UUID contentVersion = source == null ? session.trackVersionId() : source.versionId();
        String contentActivity = source == null ? summary.id() : source.activityId();
        return "/v1/internal/tracks/" + contentVersion + "/activities/" + contentActivity;
    }

    /** Révisions et créneaux d'évaluation réservés par le planning : ils n'ont pas de contenu dans le catalogue. */
    private static boolean isPlanned(ActivitySummary activity) {
        return activity.id().startsWith(REVISION) || Planner.MIDTERM.equals(activity.id())
                || Planner.FINAL.equals(activity.id());
    }

    private static String plannedDescription(ActivitySummary activity) {
        if ("review".equals(activity.kind())) {
            return "Relisez les leçons du module, réécoutez ses enregistrements et refaites ses exercices, "
                    + "puis indiquez que la révision est terminée.";
        }
        return Planner.MIDTERM.equals(activity.id())
                ? "Bilan intermédiaire : il vérifie vos acquis sur les modules déjà travaillés, compétence par compétence."
                : Planner.PASSAGE_TITLE.equals(activity.title())
                ? "Examen de passage : lecture, écoute, écrit et oral ; sa réussite valide le niveau."
                : "Examen de fin de niveau : lecture, écoute, écrit et oral, corrigés avec la grille publiée avec votre parcours.";
    }

    /**
     * Examen blanc au format (EVO-021) : la tentative est lue chez Évaluations (route interne
     * /v1/internal/assessments/mock-exams/{id}/check) ; elle doit être de l'élève, du niveau de la séance, d'une famille
     * qui vaut pour l'objectif (celle du certificat visé ou une famille qui la prépare, d'après le catalogue) et remise.
     */
    private UUID verifiedMock(UUID learnerId, CourseStore.SessionRow session, ActivitySummary activity, String attemptId) {
        if (attemptId == null) throw HttpError.badRequest("Remettez votre examen blanc avant de le terminer.");
        UUID id;
        try {
            id = UUID.fromString(attemptId);
        } catch (IllegalArgumentException error) {
            throw HttpError.badRequest("Identifiant de tentative invalide.");
        }
        var result = services.exchange(assessmentUrl, "/v1/internal/assessments/mock-exams/" + id + "/check?learnerId="
                + learnerId, "GET", learnerId, null, "", "", false, actor.requestId());
        if (result.status() >= 500) {
            throw HttpError.unavailable("L’examen blanc ne peut pas être vérifié : réessayez dans un instant.");
        }
        String family = activity.mockFamily();
        if (result.status() != 200 || family == null || !CertificateRules.attemptCompletes(result.body(),
                learnerId.toString(), session.levelCode(), mockFamilies(learnerId, session, family))) {
            throw HttpError.conflict("Cette tentative ne correspond pas à l’examen blanc prévu.");
        }
        return id;
    }

    /** Familles d'examens blancs qui valent pour l'élément : la sienne et celles qui la préparent (catalogue). */
    private java.util.Set<String> mockFamilies(UUID learnerId, CourseStore.SessionRow session, String family) {
        PathStore.PathRow path = paths.ofEnrollment(session.enrollmentId());
        String languageId = path == null ? "de" : path.languageId();
        String level = session.levelCode();
        if (languageId == null || !languageId.matches("[a-z]{2}") || level == null || !level.matches("[ABC][12]")) {
            return java.util.Set.of(family);
        }
        try {
            var listing = services.exchange(catalogueUrl, "/v1/internal/mock-exams?languageId=" + languageId + "&level="
                    + level, "GET", learnerId, null, "", "", false, actor.requestId());
            CertificateRules.MockOffer offer = listing.status() == 200 ? CertificateRules.offer(listing.body(), family) : null;
            return offer == null ? java.util.Set.of(family) : offer.families();
        } catch (WebApplicationException unavailable) {
            LOG.warn("Mock exam catalogue unavailable: only the planned family is accepted");
            return java.util.Set.of(family);
        }
    }

    /** La tentative doit appartenir à l'élève et avoir été remise pour cette séance et cette activité. */
    private UUID verifiedAttempt(UUID learnerId, UUID sessionId, String activityId, String attemptId) {
        if (attemptId == null) {
            throw HttpError.badRequest("Remettez l’exercice avant de le terminer.");
        }
        JsonNode results = services.request(assessmentUrl, "/v1/assessments/results", "GET", learnerId, null);
        for (JsonNode grade : results) {
            if (attemptId.equals(grade.path("id").asText())
                    && sessionId.toString().equals(grade.path("sessionId").asText())
                    && activityId.equals(grade.path("activityId").asText())) {
                return UUID.fromString(attemptId);
            }
        }
        throw HttpError.conflict("Cette remise ne correspond pas à l’exercice de la séance.");
    }

    /**
     * La mission (son identifiant tient lieu de tentative) est lue dans Évaluations : elle doit être remise par l'élève,
     * depuis cette séance et pour cette activité de la séance.
     */
    private UUID verifiedMission(UUID learnerId, UUID sessionId, String activityId, String missionId) {
        if (missionId == null) {
            throw HttpError.badRequest("Remettez la mission avant de la terminer.");
        }
        UUID id;
        try {
            id = UUID.fromString(missionId);
        } catch (IllegalArgumentException error) {
            throw HttpError.badRequest("Identifiant de mission invalide.");
        }
        var result = services.exchange(assessmentUrl, "/v1/assessments/missions/" + id, "GET", learnerId, null,
                actor.token(), "", false, actor.requestId());
        if (result.status() >= 500) {
            throw HttpError.unavailable("La remise de la mission ne peut pas être vérifiée : réessayez dans un instant.");
        }
        if (result.status() != 200 || !CourseRules.missionCompletes(result.body(), learnerId, sessionId, activityId)) {
            throw HttpError.conflict("Cette remise ne correspond pas à la mission de la séance.");
        }
        return id;
    }

    private CourseStore.SessionRow readable(UUID callerId, UUID sessionId) {
        CourseStore.SessionRow session = store.session(sessionId);
        if (session == null) throw HttpError.notFound("Séance introuvable.");
        if (!callerId.equals(session.learnerId())) {
            access.resolve(callerId, session.learnerId().toString());
        }
        return session;
    }

    private static String nullable(JsonNode node) {
        return node == null || node.isNull() || node.isMissingNode() ? null : node.asText();
    }

    /**
     * attemptId : tentative qui corrige un exercice, ou identifiant de la mission remise ; mockAttemptId : tentative
     * d'examen blanc qui termine un élément « mock » (attemptId accepté à sa place).
     */
    public record ProgressRequest(JsonNode state, Boolean completed, String attemptId, String mockAttemptId) {}

    /**
     * added : activité ajoutée par le professeur (cours du catalogue ou ressource) ; mockFamily : famille d'examens
     * blancs d'un élément « mock » (EVO-021), null sinon.
     */
    public record ActivitySummary(String id, int position, String kind, String title, int estimatedMinutes,
                                  String status, String completedAt, boolean added, String mockFamily) {
        public ActivitySummary(String id, int position, String kind, String title, int estimatedMinutes, String status,
                               String completedAt) {
            this(id, position, kind, title, estimatedMinutes, status, completedAt, PathPlanner.isAddition(id), null);
        }

        public ActivitySummary(String id, int position, String kind, String title, int estimatedMinutes, String status,
                               String completedAt, boolean added) {
            this(id, position, kind, title, estimatedMinutes, status, completedAt, added, null);
        }
    }

    /**
     * modified : une modification active du professeur touche la séance (jour, note, ordre, ajout dans la séance).
     * position : numéro affiché de la séance, continu dans l'inscription (EVO-131, {@link CourseRules#displayNumbers}),
     * et non le numéro enregistré en base, qui saute ceux des séances écartées par une replanification.
     */
    public record SessionSummary(UUID id, int position, String moduleId, String title, String dueAt, String status,
                                 String startedAt, String completedAt, int estimatedMinutes, int slot,
                                 List<ActivitySummary> activities, boolean modified) {
        public SessionSummary(UUID id, int position, String moduleId, String title, String dueAt, String status,
                              String startedAt, String completedAt, int estimatedMinutes, int slot,
                              List<ActivitySummary> activities) {
            this(id, position, moduleId, title, dueAt, status, startedAt, completedAt, estimatedMinutes, slot, activities,
                    false);
        }
    }

    /** Note du professeur affichée à l'élève au-dessus d'une activité. */
    public record TeacherNote(String text, String authorName, String createdAt) {}

    public record EnrollmentSessions(List<SessionSummary> current, int superseded) {}

    /** descriptionDe (EVO-128) : paragraphes de tête de la description en allemand (consigne), absent sinon. */
    public record LessonView(String id, String title, String description, @JsonInclude(JsonInclude.Include.NON_NULL) String descriptionDe) {
        public LessonView(String id, String title, String description) {
            this(id, title, description, null);
        }
    }

    /** Support d'une activité, d'une question (questionId) ou d'un choix (optionId), avec son adresse temporaire. */
    public record PlacementView(int position, String assetId, int assetVersion, String usage, String alt,
                                String caption, boolean transcriptAvailable, boolean decorative, String questionId,
                                String optionId, String url, String mimeType) {
        PlacementView withFile(JsonNode file) {
            if (file == null) return this;
            return new PlacementView(position, assetId, assetVersion, usage, alt, caption, transcriptAvailable,
                    decorative, questionId, optionId, file.path("url").asText(null), file.path("mimeType").asText(null));
        }
    }

    /**
     * Définition d'une mission : situation et consigne (description de la leçon), partie orale et/ou écrite, liste
     * de vérification à cocher avant l'envoi et grille de critères du correcteur (criteria, [] sans grille), montrée
     * à l'élève avant la remise.
     */
    public record MissionDefinition(String description, MissionOral oral, MissionWritten written, List<String> checklist,
                                    List<MissionCriterion> criteria, @JsonInclude(JsonInclude.Include.NON_NULL) String descriptionDe) {
        /** Mission sans consigne allemande (EVO-128). */
        public MissionDefinition(String description, MissionOral oral, MissionWritten written, List<String> checklist,
                                 List<MissionCriterion> criteria) {
            this(description, oral, written, checklist, criteria, null);
        }
    }

    /** Critère de la grille d'une mission, noté de 0 à maxPoints par le correcteur. */
    public record MissionCriterion(String id, String label, int maxPoints) {}

    /** Enregistrement de maxSeconds secondes au plus (arrêt automatique côté navigateur). */
    public record MissionOral(String prompt, int maxSeconds, @JsonInclude(JsonInclude.Include.NON_NULL) String promptDe) {
        public MissionOral(String prompt, int maxSeconds) {
            this(prompt, maxSeconds, null);
        }
    }

    /** Texte de maxChars caractères au plus et de minWords mots au moins. */
    public record MissionWritten(String prompt, int maxChars, int minWords, @JsonInclude(JsonInclude.Include.NON_NULL) String promptDe) {
        public MissionWritten(String prompt, int maxChars, int minWords) {
            this(prompt, maxChars, minWords, null);
        }
    }

    /** Exercice à reprendre lors d'une révision de module, avec ses questions à revoir et son dernier score. */
    public record ReviewItem(String activityId, String title, UUID trackVersionId, List<String> flagged,
                             ReviewScore lastResult) {}

    public record ReviewScore(int correct, int total) {}

    /**
     * Activité d'une séance. questions : vues élève typées, sans corrigé ; mission : définition d'une activité
     * « mission » (null sinon) ; contentVersionId et contentActivityId : version et activité où le contenu est lu
     * (version source d'un cours ajouté par le professeur ; null pour une révision ou un créneau d'évaluation) ;
     * reviewItems : exercices à reprendre, pour une révision de module seulement (null sinon). EVO-014 : added
     * (ajoutée par le professeur), teacherNote (note du professeur, ou null), resource (ressource du professeur pour
     * une activité de genre « resource », null sinon ou si elle a été effacée).
     */
    public record ActivityDetail(String id, int position, String kind, String title, int estimatedMinutes,
                                 List<?> competences, String status, JsonNode state, String completedAt,
                                 String attemptId, LessonView lesson, String transcript, JsonNode questions,
                                 List<PlacementView> placements, MissionDefinition mission, UUID contentVersionId,
                                 String contentActivityId, List<ReviewItem> reviewItems, boolean added,
                                 TeacherNote teacherNote, ResourceResource.TeacherResourceView resource,
                                 String mockFamily, @JsonInclude(JsonInclude.Include.NON_NULL) String titleDe) {
        /** Activité sans titre allemand (EVO-128). */
        public ActivityDetail(String id, int position, String kind, String title, int estimatedMinutes,
                              List<?> competences, String status, JsonNode state, String completedAt, String attemptId,
                              LessonView lesson, String transcript, JsonNode questions, List<PlacementView> placements,
                              MissionDefinition mission, UUID contentVersionId, String contentActivityId,
                              List<ReviewItem> reviewItems, boolean added, TeacherNote teacherNote,
                              ResourceResource.TeacherResourceView resource, String mockFamily) {
            this(id, position, kind, title, estimatedMinutes, competences, status, state, completedAt, attemptId, lesson,
                    transcript, questions, placements, mission, contentVersionId, contentActivityId, reviewItems, added,
                    teacherNote, resource, mockFamily, null);
        }

        /** Activité qui n'est pas un examen blanc au format (forme d'avant EVO-021). */
        public ActivityDetail(String id, int position, String kind, String title, int estimatedMinutes,
                              List<?> competences, String status, JsonNode state, String completedAt, String attemptId,
                              LessonView lesson, String transcript, JsonNode questions, List<PlacementView> placements,
                              MissionDefinition mission, UUID contentVersionId, String contentActivityId,
                              List<ReviewItem> reviewItems, boolean added, TeacherNote teacherNote,
                              ResourceResource.TeacherResourceView resource) {
            this(id, position, kind, title, estimatedMinutes, competences, status, state, completedAt, attemptId, lesson,
                    transcript, questions, placements, mission, contentVersionId, contentActivityId, reviewItems, added,
                    teacherNote, resource, null);
        }

        /** Activité sans ajout, note ni ressource (forme d'avant EVO-014). */
        public ActivityDetail(String id, int position, String kind, String title, int estimatedMinutes,
                              List<?> competences, String status, JsonNode state, String completedAt, String attemptId,
                              LessonView lesson, String transcript, JsonNode questions, List<PlacementView> placements,
                              MissionDefinition mission, UUID contentVersionId, String contentActivityId,
                              List<ReviewItem> reviewItems) {
            this(id, position, kind, title, estimatedMinutes, competences, status, state, completedAt, attemptId, lesson,
                    transcript, questions, placements, mission, contentVersionId, contentActivityId, reviewItems,
                    false, null, null);
        }

        ActivityDetail withPlacements(List<PlacementView> files) {
            return new ActivityDetail(id, position, kind, title, estimatedMinutes, competences, status, state,
                    completedAt, attemptId, lesson, transcript, questions, files, mission, contentVersionId,
                    contentActivityId, reviewItems, added, teacherNote, resource, mockFamily, titleDe);
        }
    }

    /** lexicon : vocabulaire du module de la séance (null si le module n'en a pas). */
    public record SessionDetail(SessionSummary session, UUID enrollmentId, UUID trackVersionId, String levelCode,
                                List<ActivityDetail> activities, LexiconContent.Lexicon lexicon) {}
}
