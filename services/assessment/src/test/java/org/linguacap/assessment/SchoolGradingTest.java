package org.linguacap.assessment;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.ws.rs.WebApplicationException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.assessment.ReviewQueueResource.Grader;
import org.linguacap.common.Actor;
import org.linguacap.common.IdentityClient;
import org.linguacap.common.ServiceClient;

/**
 * Écoles (EVO-098, plan §2) : tous les professeurs de l'école de l'élève corrigent (Identités leur donne canGrade sans
 * qu'ils soient le référent) ; le correcteur désigné garde ses règles ; le réglage d'auto-évaluation reste au référent
 * et à l'administration.
 */
class SchoolGradingTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final UUID LEARNER = UUID.fromString("10000000-0000-4000-8000-000000000001");
    private static final UUID REFERENT = UUID.fromString("20000000-0000-4000-8000-000000000002");
    private static final UUID COLLEAGUE = UUID.fromString("30000000-0000-4000-8000-000000000003");
    private static final UUID OUTSIDER = UUID.fromString("40000000-0000-4000-8000-000000000004");
    private static final UUID ADMIN = UUID.fromString("50000000-0000-4000-8000-000000000005");
    private static final UUID REVIEWER = UUID.fromString("60000000-0000-4000-8000-000000000006");

    /** Réponse d'Identités POST /v1/internal/identity/graders pour cet appelant (règle élargie d'EVO-098). */
    private static ObjectNode right(UUID callerId, UUID teacherId, UUID reviewerId) {
        boolean canGrade = !OUTSIDER.equals(callerId);
        ObjectNode right = JSON.createObjectNode().put("learnerId", LEARNER.toString()).put("displayName", "Léa M.")
                .put("canGrade", canGrade);
        if (teacherId == null) right.putNull("teacherId");
        else right.put("teacherId", teacherId.toString());
        if (reviewerId == null) right.putNull("reviewerId");
        else right.put("reviewerId", reviewerId.toString());
        return right;
    }

    @Test
    void placeDeLAppelantLueDansLesDroitsDeCorrection() {
        assertSame(Grader.REFERENT, ReviewQueueResource.grader(REFERENT, false, right(REFERENT, REFERENT, REVIEWER)));
        assertSame(Grader.REVIEWER, ReviewQueueResource.grader(REVIEWER, false, right(REVIEWER, REFERENT, REVIEWER)));
        assertSame(Grader.SCHOOL_TEACHER, ReviewQueueResource.grader(COLLEAGUE, false, right(COLLEAGUE, REFERENT, null)));
        assertSame(Grader.ADMIN, ReviewQueueResource.grader(ADMIN, true, right(ADMIN, REFERENT, null)));
        assertNull(ReviewQueueResource.grader(OUTSIDER, false, right(OUTSIDER, REFERENT, null)));
        assertNull(ReviewQueueResource.grader(COLLEAGUE, false, null));
    }

    @Test
    void lesFilesDeCorrectionComptentLesElevesDeLEcole() {
        // Les files partent de toutes les remises en attente, filtrées par canGrade : rien d'autre à élargir.
        assertTrue(ReviewQueueResource.handles(right(COLLEAGUE, REFERENT, null), false));
        assertFalse(ReviewQueueResource.handles(right(OUTSIDER, REFERENT, null), false));
        // Cloche de l'administration inchangée : seulement les élèves sans référent ni correcteur (Q3).
        assertFalse(ReviewQueueResource.handles(right(ADMIN, REFERENT, null), true));
        assertTrue(ReviewQueueResource.handles(right(ADMIN, null, null), true));
    }

    @Test
    void leProfesseurDeLEcoleCorrigeEnTantQueProfesseur() {
        assertEquals("teacher", MockExamResource.graderRole(COLLEAGUE, false, right(COLLEAGUE, REFERENT, null)),
                "et non plus « admin » parce qu'il n'est ni référent ni correcteur");
        assertEquals("teacher", MockExamResource.graderRole(REFERENT, false, right(REFERENT, REFERENT, REVIEWER)));
        assertEquals("reviewer", MockExamResource.graderRole(REVIEWER, false, right(REVIEWER, REFERENT, REVIEWER)));
        assertEquals("admin", MockExamResource.graderRole(ADMIN, true, right(ADMIN, REFERENT, null)));
    }

    @Test
    void rouvrirUneEpreuveOuvertAuxProfesseursDeLElevePasAuCorrecteurDesigne() {
        assertTrue(ExamResource.mayReopen(REFERENT, false, right(REFERENT, REFERENT, null)));
        assertTrue(ExamResource.mayReopen(COLLEAGUE, false, right(COLLEAGUE, REFERENT, null)));
        assertTrue(ExamResource.mayReopen(ADMIN, true, null));
        assertFalse(ExamResource.mayReopen(REVIEWER, false, right(REVIEWER, REFERENT, REVIEWER)), "inchangé");
        assertFalse(ExamResource.mayReopen(OUTSIDER, false, right(OUTSIDER, REFERENT, null)));
        assertFalse(ExamResource.mayReopen(COLLEAGUE, false, null));
    }

    @Test
    void reglageDAutoEvaluationReserveAuReferentEtALAdministration() {
        assertEquals("teacher", GradingSettingsResource.setterRole(REFERENT, false, right(REFERENT, REFERENT, null)));
        assertNull(GradingSettingsResource.setterRole(COLLEAGUE, false, right(COLLEAGUE, REFERENT, null)));
        assertEquals("admin", GradingSettingsResource.setterRole(ADMIN, true, right(ADMIN, REFERENT, null)));
        // Correcteur désigné : inchangé (élève autonome seulement).
        assertEquals("reviewer", GradingSettingsResource.setterRole(REVIEWER, false, right(REVIEWER, null, REVIEWER)));
        assertNull(GradingSettingsResource.setterRole(REVIEWER, false, right(REVIEWER, REFERENT, REVIEWER)));
    }

    /** Ressource du réglage montée avec des faux : Identités (droits et rôle), appelant, magasin. */
    private static GradingSettingsResource settings(UUID callerId, String role, List<String> saved) {
        GradingSettingsResource resource = new GradingSettingsResource();
        resource.actor = new Actor() {
            @Override
            public UUID id() {
                return callerId;
            }
        };
        resource.services = new ServiceClient() {
            @Override
            public JsonNode request(String baseUrl, String path, String method, UUID actor, Object body) {
                return JSON.createArrayNode().add(right(callerId, REFERENT, null));
            }
        };
        resource.identities = new IdentityClient() {
            @Override
            public JsonNode current(UUID actor) {
                return JSON.createObjectNode().put("role", role);
            }
        };
        resource.store = new MockStore() {
            @Override
            Setting setting(UUID learnerId) {
                return null;
            }

            @Override
            Setting saveSetting(UUID learnerId, boolean selfAssess, UUID setBy, String setByRole) {
                saved.add(setByRole);
                return new Setting(learnerId, selfAssess, setBy, setByRole, OffsetDateTime.now());
            }
        };
        return resource;
    }

    @Test
    void leProfesseurDeLEcoleLitLeReglageMaisNeLePosePas() {
        List<String> saved = new ArrayList<>();
        assertFalse(settings(COLLEAGUE, "teacher", saved).read(LEARNER).selfAssessPractice(), "lecture permise");
        WebApplicationException refused = assertThrows(WebApplicationException.class, () -> settings(COLLEAGUE, "teacher",
                saved).write(LEARNER, new GradingSettingsResource.GradingSettingsRequest(true)));
        assertEquals(403, refused.getResponse().getStatus());
        assertEquals("Seul le professeur référent de l’élève règle son auto-évaluation.",
                ((Map<?, ?>) refused.getResponse().getEntity()).get("message"));
        assertTrue(saved.isEmpty());

        GradingSettingsResource.GradingSettings set = settings(REFERENT, "teacher", saved)
                .write(LEARNER, new GradingSettingsResource.GradingSettingsRequest(true));
        assertEquals("teacher", set.setByRole());
        assertEquals(List.of("teacher"), saved);
    }
}
