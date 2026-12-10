package org.linguacap.assessment;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.inject.Inject;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.linguacap.common.Actor;
import org.linguacap.common.IdentityClient;
import org.linguacap.common.ServiceClient;

/**
 * « À traiter » d'Évaluations pour la cloche (EVO-011), route interne appelée par Suivi pour le compte de l'appelant
 * (non exposée par la passerelle) : remises qui attendent sa correction, comptées en direct à chaque lecture avec les
 * règles des files /assessments/grading (copies d'examen) et /assessments/reviews (missions, répétitions orales), sans
 * la recherche des titres. L'administration ne compte que les remises des élèves sans professeur référent ni correcteur
 * désigné (Q3) ; un élève ou un suiveur reçoit 0. Les examens blancs à noter (EVO-018) comptent dans les copies ; les
 * productions d'entraînement remises sous réglage d'auto-évaluation (décision Q8) ne comptent pas (leçons d'une banque
 * d'exercices reconnues à leur préfixe, sans appel au catalogue).
 */
@Path("/v1/internal/assessments/attention")
@Produces(MediaType.APPLICATION_JSON)
public class AttentionResource {
    @Inject Actor actor;
    @Inject IdentityClient identities;
    @Inject ServiceClient services;
    @Inject ExamStore exams;
    @Inject MissionStore missions;
    @Inject SpeechStore speeches;
    @Inject MockStore mocks;

    @ConfigProperty(name = "lingua.services.identity") String identityUrl;

    @GET
    public Attention attention() {
        UUID callerId = actor.id();
        String role = identities.current(callerId).path("role").asText();
        if (ReviewQueueResource.NOT_STAFF.contains(role)) return new Attention(0, 0, 0);
        boolean admin = "admin".equals(role);
        List<ExamStore.Attempt> copies = exams.awaitingGrading();
        List<MockStore.Attempt> mockCopies = mocks.awaitingGrading();
        List<MissionStore.Mission> submitted = missions.awaitingReview();
        List<SpeechStore.Speech> recorded = speeches.pending();
        if (copies.isEmpty() && mockCopies.isEmpty() && submitted.isEmpty() && recorded.isEmpty()) {
            return new Attention(0, 0, 0);
        }
        List<UUID> learnerIds = new ArrayList<>();
        copies.forEach(attempt -> learnerIds.add(attempt.learnerId()));
        mockCopies.forEach(attempt -> learnerIds.add(attempt.learnerId()));
        submitted.forEach(mission -> learnerIds.add(mission.learnerId()));
        recorded.forEach(speech -> learnerIds.add(speech.learnerId()));
        Map<UUID, JsonNode> rights = ReviewQueueResource.rights(services, identityUrl, callerId, learnerIds);
        Map<UUID, MockStore.Setting> settings = mocks.settings(new java.util.LinkedHashSet<>(learnerIds));
        long missionCount = ReviewQueueResource.missions(submitted, rights, admin).stream()
                .filter(mission -> !(ReviewQueueResource.practiceLesson(mission.lessonId())
                        && ReviewQueueResource.selfAssessed(settings, mission.learnerId(), mission.submittedAt())))
                .count();
        long oralCount = ReviewQueueResource.speeches(recorded, rights, admin).stream()
                .filter(speech -> !(ReviewQueueResource.practiceLesson(speech.lessonId())
                        && ReviewQueueResource.selfAssessed(settings, speech.learnerId(), speech.createdAt())))
                .count();
        return new Attention(ExamResource.gradable(copies, rights, admin).size()
                + ReviewQueueResource.mockExams(mockCopies, rights, admin).size(), (int) missionCount, (int) oralCount);
    }

    /**
     * copies : copies d'examen et examens blancs à corriger ; missions : missions remises ; oral : répétitions orales
     * enregistrées.
     */
    public record Attention(int copies, int missions, int oral) {}
}
