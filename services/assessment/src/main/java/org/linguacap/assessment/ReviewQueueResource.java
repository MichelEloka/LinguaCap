package org.linguacap.assessment;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.inject.Inject;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.MediaType;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;
import org.linguacap.common.IdentityClient;
import org.linguacap.common.ServiceClient;

/**
 * File du professeur (EVO-043, EVO-044) : missions remises et répétitions orales enregistrées qui attendent un
 * retour, pour les élèves que l'appelant est habilité à corriger (professeur référent, correcteur désigné,
 * administration ; EVO-098 : aussi les élèves de son école, Identités lui donnant canGrade, sans autre changement ici
 * puisque la file part de toutes les remises en attente filtrées par canGrade). Un enregistrement d'élève autonome sans
 * correcteur n'apparaît que chez l'administration.
 * Examens blancs (EVO-018) : productions à noter d'une tentative remise (genre mock, contexte practice, titre « Examen
 * blanc · telc B1 · Sujet 1 »). Réglage d'auto-évaluation actif (décision Q8) : les productions d'entraînement de
 * l'élève remises depuis qu'il est posé n'entrent plus dans la file (celles qui y étaient restent ; un examen blanc
 * auto-évalué n'y entre jamais). Un élève ou un suiveur n'a pas de file (403).
 */
@Path("/v1/assessments/reviews")
@Produces(MediaType.APPLICATION_JSON)
public class ReviewQueueResource {
    private static final int GRADER_BATCH = 200;
    private static final Pattern PRACTICE_LESSON = Pattern.compile("[a-c][12]-[xc][0-9]+-");
    private static final Logger LOG = Logger.getLogger(ReviewQueueResource.class);
    /** Rôles qui n'ont jamais de file : l'élève et le suiveur (jamais du personnel, EVO-022). */
    static final java.util.Set<String> NOT_STAFF = java.util.Set.of("learner", "follower");

    @Inject Actor actor;
    @Inject IdentityClient identities;
    @Inject ServiceClient services;
    @Inject MissionStore missions;
    @Inject SpeechStore speeches;
    @Inject ExerciseKeys keys;
    @Inject MockStore mocks;
    @Inject ObjectMapper mapper;

    @ConfigProperty(name = "lingua.services.identity") String identityUrl;
    @ConfigProperty(name = "lingua.services.catalogue") String catalogueUrl;

    @GET
    public List<ReviewItem> reviews() {
        UUID callerId = actor.id();
        if (NOT_STAFF.contains(identities.current(callerId).path("role").asText())) {
            throw HttpError.forbidden("La file des corrections est réservée aux professeurs, aux correcteurs et à l’administration.");
        }
        // Examens blancs abandonnés en cours d'épreuve : leurs épreuves échues se ferment et les productions arrivent ici.
        for (MockStore.Attempt stale : mocks.stale()) {
            try {
                MockExamResource.refreshed(mocks, mapper, services, identityUrl, stale, callerId);
            } catch (jakarta.ws.rs.WebApplicationException unavailable) {
                LOG.warn("Stale mock attempt not refreshed");
            }
        }
        List<MissionStore.Mission> waitingMissions = missions.awaitingReview();
        List<SpeechStore.Speech> waitingSpeech = speeches.pending();
        List<MockStore.Attempt> waitingMocks = mocks.awaitingGrading();
        if (waitingMissions.isEmpty() && waitingSpeech.isEmpty() && waitingMocks.isEmpty()) return List.of();
        List<UUID> learnerIds = new ArrayList<>();
        waitingMissions.forEach(mission -> learnerIds.add(mission.learnerId()));
        waitingSpeech.forEach(speech -> learnerIds.add(speech.learnerId()));
        waitingMocks.forEach(attempt -> learnerIds.add(attempt.learnerId()));
        Map<UUID, JsonNode> rights = rights(services, identityUrl, callerId, learnerIds);
        Map<UUID, MockStore.Setting> settings = mocks.settings(new LinkedHashSet<>(learnerIds));
        List<MissionStore.Mission> missionsToReview = missions(waitingMissions, rights, false);
        Map<UUID, Boolean> practiceVersions = new HashMap<>();
        List<ReviewItem> items = new ArrayList<>();
        for (MissionStore.Mission mission : missionsToReview) {
            JsonNode right = rights.get(mission.learnerId());
            boolean practice = practiceLesson(mission.lessonId())
                    || practiceVersions.computeIfAbsent(mission.trackVersionId(), id -> practiceVersion(id, callerId));
            if (practice && selfAssessed(settings, mission.learnerId(), mission.submittedAt())) continue;
            items.add(new ReviewItem("mission", mission.id(), mission.learnerId(), right.path("displayName").asText(""),
                    mission.definition().path("title").asText("Mission"), mission.levelCode(),
                    practice ? "practice" : mission.sessionId() == null ? "library" : "session", text(mission.submittedAt())));
        }
        for (SpeechStore.Speech speech : speeches(waitingSpeech, rights, false)) {
            if (practiceLesson(speech.lessonId()) && selfAssessed(settings, speech.learnerId(), speech.createdAt())) continue;
            JsonNode right = rights.get(speech.learnerId());
            JsonNode key = quietKey(speech.lessonId(), callerId);
            JsonNode question = key == null ? null : AnswerRules.questions(key).get(speech.questionId());
            String sentence = question == null ? "" : AnswerRules.speakText(question);
            String levelCode = key == null ? null : keys.levelCode(key.path("versionId").asText(null), callerId);
            // Niveau connu hors des niveaux enseignables du professeur (EVO-111) : la répétition n'est pas pour lui.
            if (!CertificationRules.levelAllowed(right, levelCode)) continue;
            items.add(new ReviewItem("speech", speech.id(), speech.learnerId(), right.path("displayName").asText(""),
                    sentence.isBlank() ? "Prononciation" : "Prononciation : « " + sentence + " »", levelCode,
                    practiceLesson(speech.lessonId()) ? "practice" : speech.sessionId() == null ? "library" : "session",
                    text(speech.createdAt())));
        }
        for (MockStore.Attempt attempt : mockExams(waitingMocks, rights, false)) {
            JsonNode right = rights.get(attempt.learnerId());
            items.add(new ReviewItem("mock", attempt.id(), attempt.learnerId(), right.path("displayName").asText(""),
                    MockRules.queueTitle(attempt.family(), attempt.levelCode(), attempt.definition()), attempt.levelCode(),
                    "practice", text(attempt.submittedAt())));
        }
        items.sort(Comparator.comparing(ReviewItem::submittedAt, Comparator.nullsLast(Comparator.naturalOrder())));
        return items;
    }

    /**
     * Production d'entraînement remise pendant que le réglage d'auto-évaluation de l'élève est actif (depuis qu'il est
     * posé) : hors de la file et du compte de la cloche (décision Q8).
     */
    static boolean selfAssessed(Map<UUID, MockStore.Setting> settings, UUID learnerId, OffsetDateTime submittedAt) {
        MockStore.Setting setting = settings.get(learnerId);
        return setting != null && setting.selfAssess() && submittedAt != null && !submittedAt.isBefore(setting.setAt());
    }

    /**
     * Examens blancs dont les productions attendent l'appelant (même règle que les copies d'examen), dans les niveaux
     * que son certificat lui permet de corriger (EVO-111).
     */
    static List<MockStore.Attempt> mockExams(List<MockStore.Attempt> waiting, Map<UUID, JsonNode> rights,
                                             boolean bellOfAdmin) {
        return waiting.stream().filter(attempt -> handles(rights.get(attempt.learnerId()), bellOfAdmin)
                && CertificationRules.levelAllowed(rights.get(attempt.learnerId()), attempt.levelCode())).toList();
    }

    /**
     * Personne qui traite les remises d'un élève : droit de correction chez Identités (référent, professeur de l'école
     * de l'élève, correcteur désigné, administration). {@code bellOfAdmin} : compte de la cloche de l'administration, réduit aux élèves sans professeur
     * référent ni correcteur désigné (Q3 : les autres remises ont leur titulaire). Règle partagée par les files
     * /assessments/grading et /assessments/reviews et par la route interne d'attention.
     */
    static boolean handles(JsonNode right, boolean bellOfAdmin) {
        if (right == null || !right.path("canGrade").asBoolean()) return false;
        return !bellOfAdmin || !right.hasNonNull("teacherId") && !right.hasNonNull("reviewerId");
    }

    /** Missions qui attendent l'appelant, dans les niveaux que son certificat lui permet de corriger (EVO-111). */
    static List<MissionStore.Mission> missions(List<MissionStore.Mission> waiting, Map<UUID, JsonNode> rights,
                                                boolean bellOfAdmin) {
        return waiting.stream().filter(mission -> handles(rights.get(mission.learnerId()), bellOfAdmin)
                && CertificationRules.levelAllowed(rights.get(mission.learnerId()), mission.levelCode())).toList();
    }

    /**
     * Répétitions orales qui attendent l'appelant ; leur niveau, lu au catalogue, n'est connu que dans la file
     * (/assessments/reviews), qui écarte celles hors des niveaux enseignables (EVO-111).
     */
    static List<SpeechStore.Speech> speeches(List<SpeechStore.Speech> waiting, Map<UUID, JsonNode> rights,
                                             boolean bellOfAdmin) {
        return waiting.stream().filter(speech -> handles(rights.get(speech.learnerId()), bellOfAdmin)).toList();
    }

    /**
     * Leçon d'une banque d'exercices (EVO-045) : préfixe {@code <niveau>-x<n>-} (entraînement) ou {@code <niveau>-c<n>-}
     * (certification), les cours gardant {@code -v<n>-}.
     */
    static boolean practiceLesson(String lessonId) {
        return lessonId != null && PRACTICE_LESSON.matcher(lessonId).lookingAt();
    }

    /**
     * Version d'entraînement ou de certification, lue au catalogue (genre {@code kind} de la version, s'il est servi) ;
     * un catalogue indisponible ou un genre absent laissent le contexte habituel.
     */
    private boolean practiceVersion(UUID versionId, UUID callerId) {
        if (versionId == null) return false;
        try {
            var result = services.exchange(catalogueUrl, "/v1/internal/tracks/" + versionId, "GET", callerId, null, "", "",
                    false, actor.requestId());
            String kind = result.status() == 200 ? result.body().path("kind").asText("course") : "course";
            return "practice".equals(kind) || "certification".equals(kind);
        } catch (WebApplicationException error) {
            return false;
        }
    }

    /** Clé de l'exercice pour titrer une répétition ; un catalogue indisponible ne bloque pas la file. */
    private JsonNode quietKey(String lessonId, UUID callerId) {
        try {
            return keys.key(lessonId, callerId);
        } catch (WebApplicationException error) {
            return null;
        }
    }

    /**
     * Droits de correction chez Identités (DEV-065, DEV-068), par lots de 200 élèves : learnerId → {displayName,
     * teacherId, reviewerId, canGrade}.
     */
    static Map<UUID, JsonNode> rights(ServiceClient services, String identityUrl, UUID callerId, Collection<UUID> learnerIds) {
        List<UUID> ids = List.copyOf(new LinkedHashSet<>(learnerIds));
        Map<UUID, JsonNode> rights = new HashMap<>();
        for (int from = 0; from < ids.size(); from += GRADER_BATCH) {
            JsonNode list = services.request(identityUrl, "/v1/internal/identity/graders", "POST", callerId,
                    Map.of("learnerIds", ids.subList(from, Math.min(ids.size(), from + GRADER_BATCH))));
            for (JsonNode right : list) rights.put(UUID.fromString(right.path("learnerId").asText()), right);
        }
        return rights;
    }

    /**
     * Place de l'appelant vis-à-vis d'un élève d'après la réponse d'Identités (canGrade, teacherId, reviewerId) :
     * professeur référent, correcteur désigné, administration, ou professeur de l'école de l'élève (EVO-098 : Identités
     * lui donne canGrade sans qu'il soit ni le référent ni le correcteur). null : aucun droit de correction.
     */
    enum Grader { REFERENT, REVIEWER, ADMIN, SCHOOL_TEACHER }

    /** Ordre des règles antérieures : référent, puis correcteur désigné, puis administration, enfin école. */
    static Grader grader(UUID callerId, boolean admin, JsonNode right) {
        if (right == null || !right.path("canGrade").asBoolean()) return null;
        if (callerId.toString().equals(right.path("teacherId").asText())) return Grader.REFERENT;
        if (callerId.toString().equals(right.path("reviewerId").asText())) return Grader.REVIEWER;
        return admin ? Grader.ADMIN : Grader.SCHOOL_TEACHER;
    }

    /**
     * Professeur référent, professeur de l'école de l'élève (EVO-098), correcteur désigné disposant de la permission
     * Correction, ou administration : canGrade d'Identités, seule source du droit de corriger.
     */
    static boolean canGrade(ServiceClient services, String identityUrl, UUID callerId, UUID learnerId) {
        JsonNode right = right(services, identityUrl, callerId, learnerId);
        return right != null && right.path("canGrade").asBoolean();
    }

    /** Droit de l'appelant sur un élève (ligne d'Identités), ou null : élève inconnu, en attente ou supprimé. */
    static JsonNode right(ServiceClient services, String identityUrl, UUID callerId, UUID learnerId) {
        return rights(services, identityUrl, callerId, List.of(learnerId)).get(learnerId);
    }

    /**
     * Correction d'une production par l'appelant (mission, répétition, examen blanc) : canGrade d'Identités (403 avec
     * {@code refusal} sinon), puis niveau enseignable (EVO-111 : 403 avec le message d'Identités). Renvoie le droit.
     */
    static JsonNode checkReview(ServiceClient services, String identityUrl, UUID callerId, UUID learnerId,
                                String levelCode, String refusal) {
        JsonNode right = right(services, identityUrl, callerId, learnerId);
        if (right == null || !right.path("canGrade").asBoolean()) throw HttpError.forbidden(refusal);
        CertificationRules.checkLevel(right, levelCode);
        return right;
    }

    private static String text(OffsetDateTime value) {
        return value == null ? null : value.toString();
    }

    /**
     * kind : mission, speech ou mock (productions d'un examen blanc, 1.16.0) ; context : séance (session), bibliothèque
     * (library) ou espace exercices (practice : remise d'une version d'entraînement ou de certification, étiquette
     * « Entraînement », ou examen blanc).
     */
    public record ReviewItem(String kind, UUID id, UUID learnerId, String learnerName, String title, String levelCode,
                             String context, String submittedAt) {}
}
