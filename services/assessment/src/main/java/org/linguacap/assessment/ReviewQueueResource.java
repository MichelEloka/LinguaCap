package org.linguacap.assessment;

import com.fasterxml.jackson.databind.JsonNode;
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
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;
import org.linguacap.common.IdentityClient;
import org.linguacap.common.ServiceClient;

/**
 * File du professeur (EVO-043, EVO-044) : missions remises et répétitions orales enregistrées qui attendent un
 * retour, pour les élèves que l'appelant est habilité à corriger (professeur référent, correcteur désigné,
 * administration). Un enregistrement d'élève autonome sans correcteur n'apparaît que chez l'administration.
 */
@Path("/v1/assessments/reviews")
@Produces(MediaType.APPLICATION_JSON)
public class ReviewQueueResource {
    private static final int GRADER_BATCH = 200;
    private static final Pattern PRACTICE_LESSON = Pattern.compile("[a-c][12]-[xc][0-9]+-");

    @Inject Actor actor;
    @Inject IdentityClient identities;
    @Inject ServiceClient services;
    @Inject MissionStore missions;
    @Inject SpeechStore speeches;
    @Inject ExerciseKeys keys;

    @ConfigProperty(name = "lingua.services.identity") String identityUrl;
    @ConfigProperty(name = "lingua.services.catalogue") String catalogueUrl;

    @GET
    public List<ReviewItem> reviews() {
        UUID callerId = actor.id();
        if ("learner".equals(identities.current(callerId).path("role").asText())) {
            throw HttpError.forbidden("La file des corrections est réservée aux professeurs, aux correcteurs et à l’administration.");
        }
        List<MissionStore.Mission> waitingMissions = missions.awaitingReview();
        List<SpeechStore.Speech> waitingSpeech = speeches.pending();
        if (waitingMissions.isEmpty() && waitingSpeech.isEmpty()) return List.of();
        List<UUID> learnerIds = new ArrayList<>();
        waitingMissions.forEach(mission -> learnerIds.add(mission.learnerId()));
        waitingSpeech.forEach(speech -> learnerIds.add(speech.learnerId()));
        Map<UUID, JsonNode> rights = rights(services, identityUrl, callerId, learnerIds);
        List<MissionStore.Mission> missionsToReview = missions(waitingMissions, rights, false);
        Map<UUID, Boolean> practiceVersions = new HashMap<>();
        List<ReviewItem> items = new ArrayList<>();
        for (MissionStore.Mission mission : missionsToReview) {
            JsonNode right = rights.get(mission.learnerId());
            boolean practice = practiceLesson(mission.lessonId())
                    || practiceVersions.computeIfAbsent(mission.trackVersionId(), id -> practiceVersion(id, callerId));
            items.add(new ReviewItem("mission", mission.id(), mission.learnerId(), right.path("displayName").asText(""),
                    mission.definition().path("title").asText("Mission"), mission.levelCode(),
                    practice ? "practice" : mission.sessionId() == null ? "library" : "session", text(mission.submittedAt())));
        }
        for (SpeechStore.Speech speech : speeches(waitingSpeech, rights, false)) {
            JsonNode right = rights.get(speech.learnerId());
            JsonNode key = quietKey(speech.lessonId(), callerId);
            JsonNode question = key == null ? null : AnswerRules.questions(key).get(speech.questionId());
            String sentence = question == null ? "" : AnswerRules.speakText(question);
            items.add(new ReviewItem("speech", speech.id(), speech.learnerId(), right.path("displayName").asText(""),
                    sentence.isBlank() ? "Prononciation" : "Prononciation : « " + sentence + " »",
                    key == null ? null : keys.levelCode(key.path("versionId").asText(null), callerId),
                    practiceLesson(speech.lessonId()) ? "practice" : speech.sessionId() == null ? "library" : "session",
                    text(speech.createdAt())));
        }
        items.sort(Comparator.comparing(ReviewItem::submittedAt, Comparator.nullsLast(Comparator.naturalOrder())));
        return items;
    }

    /**
     * Personne qui traite les remises d'un élève : droit de correction chez Identités (référent, correcteur désigné,
     * administration). {@code bellOfAdmin} : compte de la cloche de l'administration, réduit aux élèves sans professeur
     * référent ni correcteur désigné (Q3 : les autres remises ont leur titulaire). Règle partagée par les files
     * /assessments/grading et /assessments/reviews et par la route interne d'attention.
     */
    static boolean handles(JsonNode right, boolean bellOfAdmin) {
        if (right == null || !right.path("canGrade").asBoolean()) return false;
        return !bellOfAdmin || !right.hasNonNull("teacherId") && !right.hasNonNull("reviewerId");
    }

    static List<MissionStore.Mission> missions(List<MissionStore.Mission> waiting, Map<UUID, JsonNode> rights,
                                                boolean bellOfAdmin) {
        return waiting.stream().filter(mission -> handles(rights.get(mission.learnerId()), bellOfAdmin)).toList();
    }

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

    /** Professeur référent, correcteur désigné disposant de la permission Correction, ou administration. */
    static boolean canGrade(ServiceClient services, String identityUrl, UUID callerId, UUID learnerId) {
        JsonNode right = rights(services, identityUrl, callerId, List.of(learnerId)).get(learnerId);
        return right != null && right.path("canGrade").asBoolean();
    }

    private static String text(OffsetDateTime value) {
        return value == null ? null : value.toString();
    }

    /**
     * kind : mission ou speech ; context : séance (session), bibliothèque (library) ou espace exercices (practice :
     * remise d'une version d'entraînement ou de certification, étiquette « Entraînement »).
     */
    public record ReviewItem(String kind, UUID id, UUID learnerId, String learnerName, String title, String levelCode,
                             String context, String submittedAt) {}
}
