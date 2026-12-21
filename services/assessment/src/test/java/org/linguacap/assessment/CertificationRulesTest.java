package org.linguacap.assessment;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.ws.rs.WebApplicationException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/**
 * Certificats LinguaKlar et professeurs certifiés (EVO-108 à EVO-111) côté Évaluations : correcteur indépendant de
 * l'examen de passage, comptes de la cloche, limite de niveau des professeurs et demande de certificat à Identités.
 */
class CertificationRulesTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final OffsetDateTime NOW = OffsetDateTime.parse("2026-12-21T10:00:00Z");
    private static final UUID LEARNER = UUID.fromString("10000000-0000-4000-8000-000000000001");
    private static final UUID OTHER_LEARNER = UUID.fromString("10000000-0000-4000-8000-000000000002");
    private static final UUID REFERENT = UUID.fromString("20000000-0000-4000-8000-000000000002");
    private static final UUID REVIEWER = UUID.fromString("60000000-0000-4000-8000-000000000006");

    /**
     * Ligne d'Identités (POST /v1/internal/identity/graders) : canGrade habituel, canGradeCertification (correcteur
     * indépendant), correcteur désigné indépendant, niveaux corrigeables de l'appelant (null : aucune limite).
     */
    private static ObjectNode right(UUID learnerId, boolean canGrade, boolean certification, UUID certificationReviewer,
                                    List<String> levels) {
        ObjectNode right = JSON.createObjectNode().put("learnerId", learnerId.toString()).put("displayName", "Léa M.")
                .put("canGrade", canGrade).put("canGradeCertification", certification).put("teacherId", REFERENT.toString());
        if (certificationReviewer == null) right.putNull("certificationReviewerId");
        else right.put("certificationReviewerId", certificationReviewer.toString());
        if (levels == null) {
            right.putNull("gradableLevels");
            right.putNull("levelMessage");
        } else {
            ArrayNode list = right.putArray("gradableLevels");
            levels.forEach(list::add);
            right.put("levelMessage", "Votre certificat B1 vous permet d’enseigner jusqu’au niveau A2.");
        }
        return right;
    }

    private static ObjectNode definition(String levelCode) {
        ObjectNode definition = JSON.createObjectNode().put("title", "Examen").put("levelId", "b1");
        if (levelCode != null) definition.put("levelCode", levelCode);
        return definition;
    }

    private static ArrayNode sections(int lesen, int hoeren, int schreiben, int sprechen) {
        ArrayNode sections = JSON.createArrayNode();
        sections.addObject().put("section", "lesen").put("percent", lesen).put("passed", lesen >= 60);
        sections.addObject().put("section", "hoeren").put("percent", hoeren).put("passed", hoeren >= 60);
        sections.addObject().put("section", "schreiben").put("percent", schreiben).put("passed", schreiben >= 60);
        sections.addObject().put("section", "sprechen").put("percent", sprechen).put("passed", sprechen >= 60);
        return sections;
    }

    private static ExamStore.Attempt attempt(UUID learnerId, boolean passage, String status, String decision,
                                             JsonNode definition, JsonNode sections) {
        return new ExamStore.Attempt(UUID.randomUUID(), learnerId, UUID.randomUUID(), UUID.randomUUID(), "final", 1,
                status, definition, 60, JSON.createObjectNode(), JSON.createObjectNode(), JSON.createObjectNode(), null,
                NOW, NOW, null, null, null, null, null, null, decision, null, null, null, passage ? "passage" : "course",
                passage ? UUID.randomUUID() : null, passage ? "b1-1" : null, sections, null);
    }

    private static int status(WebApplicationException error) {
        return error.getResponse().getStatus();
    }

    private static String message(WebApplicationException error) {
        return String.valueOf(((Map<?, ?>) error.getResponse().getEntity()).get("message"));
    }

    @Test
    void lExamenDePassageNEstCorrigeQueParUnCorrecteurIndependant() {
        ObjectNode referent = right(LEARNER, true, false, null, null);
        WebApplicationException refused = assertThrows(WebApplicationException.class,
                () -> CertificationRules.checkGrade(true, referent, "B1"));
        assertEquals(403, status(refused));
        assertEquals(CertificationRules.INDEPENDENT_ONLY, message(refused));
        assertFalse(CertificationRules.mayGrade(true, referent, "B1"), "le référent lit la copie sans la corriger");
        assertTrue(CertificationRules.canRead(referent));

        ObjectNode independent = right(LEARNER, true, true, REVIEWER, null);
        assertDoesNotThrow(() -> CertificationRules.checkGrade(true, independent, "B1"));
        assertTrue(CertificationRules.mayGrade(true, independent, "B1"));
        // Administration qui a « certificates.grade » sans canGrade habituel : elle lit et corrige le passage.
        ObjectNode admin = right(LEARNER, false, true, null, null);
        assertTrue(CertificationRules.canRead(admin));
        assertTrue(CertificationRules.mayGrade(true, admin, "B1"));
        assertFalse(CertificationRules.canRead(right(LEARNER, false, false, null, null)));
        assertFalse(CertificationRules.canRead(null));
    }

    @Test
    void lesAutresCopiesGardentLeursCorrecteursDansLesNiveauxEnseignables() {
        ObjectNode b1Teacher = right(LEARNER, true, false, null, List.of("A1", "A2"));
        assertTrue(CertificationRules.mayGrade(false, b1Teacher, "A2"));
        assertTrue(CertificationRules.mayGrade(false, b1Teacher, "a1"), "niveau comparé en majuscules");
        assertFalse(CertificationRules.mayGrade(false, b1Teacher, "B1"));
        WebApplicationException refused = assertThrows(WebApplicationException.class,
                () -> CertificationRules.checkGrade(false, b1Teacher, "B1"));
        assertEquals(403, status(refused));
        assertEquals("Votre certificat B1 vous permet d’enseigner jusqu’au niveau A2.", message(refused));

        WebApplicationException outsider = assertThrows(WebApplicationException.class,
                () -> CertificationRules.checkGrade(false, right(LEARNER, false, true, null, null), "A1"));
        assertEquals(403, status(outsider), "le correcteur indépendant ne corrige que l'examen de passage");
        assertTrue(CertificationRules.mayGrade(false, right(LEARNER, true, false, null, null), "C1"), "aucune limite");
    }

    @Test
    void limiteDeNiveauDuProfesseur() {
        assertTrue(CertificationRules.levelAllowed(null, "B2"));
        assertTrue(CertificationRules.levelAllowed(right(LEARNER, true, false, null, null), "B2"), "gradableLevels null");
        ObjectNode b2Teacher = right(LEARNER, true, false, null, List.of("A1", "A2", "B1"));
        assertTrue(CertificationRules.levelAllowed(b2Teacher, " b1 "));
        assertFalse(CertificationRules.levelAllowed(b2Teacher, "B2"));
        assertTrue(CertificationRules.levelAllowed(b2Teacher, null), "niveau inconnu : pas de refus");
        assertTrue(CertificationRules.levelAllowed(b2Teacher, "zz"), "niveau illisible : pas de refus");
        assertFalse(CertificationRules.levelAllowed(right(LEARNER, true, false, null, List.of()), "A1"),
                "professeur sans niveau enseignable");

        ObjectNode silent = right(LEARNER, true, false, null, List.of("A1"));
        silent.putNull("levelMessage");
        WebApplicationException refused = assertThrows(WebApplicationException.class,
                () -> CertificationRules.checkLevel(silent, "A2"));
        assertEquals(CertificationRules.LEVEL_REFUSED, message(refused));
        assertDoesNotThrow(() -> CertificationRules.checkLevel(silent, "A1"));
    }

    @Test
    void fileEtClocheDesCopiesDePassage() {
        ExamStore.Attempt passage = attempt(LEARNER, true, "submitted", null, definition("B1"), sections(0, 0, 0, 0));
        ExamStore.Attempt course = attempt(OTHER_LEARNER, false, "submitted", null, definition("B1"), JSON.createArrayNode());
        List<ExamStore.Attempt> waiting = List.of(passage, course);

        // Référent : la copie hors passage, jamais celle du passage.
        Map<UUID, JsonNode> referent = Map.of(LEARNER, right(LEARNER, true, false, null, null),
                OTHER_LEARNER, right(OTHER_LEARNER, true, false, null, null));
        assertEquals(List.of(course), ExamResource.gradable(waiting, referent, false));
        assertTrue(ExamResource.certificationCopies(waiting, referent, false).isEmpty());
        assertFalse(ExamResource.queued(passage, referent.get(LEARNER), false));

        // Correcteur désigné indépendant : la copie de passage de son élève, comptée dans « certification ».
        Map<UUID, JsonNode> reviewer = Map.of(LEARNER, right(LEARNER, true, true, REVIEWER, null));
        assertEquals(List.of(passage), ExamResource.certificationCopies(waiting, reviewer, false));
        assertTrue(ExamResource.gradable(waiting, reviewer, false).isEmpty(), "le passage ne compte plus dans copies");

        // Administration (certificates.grade) : file complète ; cloche réduite aux élèves sans correcteur indépendant.
        Map<UUID, JsonNode> admin = Map.of(LEARNER, right(LEARNER, true, true, REVIEWER, null));
        assertEquals(List.of(passage), ExamResource.certificationCopies(waiting, admin, false));
        assertTrue(ExamResource.certificationCopies(waiting, admin, true).isEmpty());
        Map<UUID, JsonNode> adminAlone = Map.of(LEARNER, right(LEARNER, true, true, null, null));
        assertEquals(List.of(passage), ExamResource.certificationCopies(waiting, adminAlone, true));

        // Professeur certifié B1 : la copie B1 hors passage sort de sa file.
        Map<UUID, JsonNode> limited = Map.of(OTHER_LEARNER, right(OTHER_LEARNER, true, false, null, List.of("A1", "A2")));
        assertTrue(ExamResource.gradable(waiting, limited, false).isEmpty());
        assertEquals("B1", ExamResource.level(course));
        assertEquals("B1", ExamResource.level(attempt(LEARNER, false, "submitted", null, definition(null), null)),
                "repli sur l'identifiant du niveau");
    }

    @Test
    void competencesDuCertificatDansLOrdreDuCertificat() {
        ArrayNode sections = JSON.createArrayNode();
        sections.addObject().put("section", "sprechen").put("percent", 81);
        sections.addObject().put("section", "lesen").put("percent", 104);
        sections.addObject().put("section", "hoeren").put("percent", -3);
        sections.addObject().put("section", "schreiben");
        sections.addObject().put("section", "inconnue").put("percent", 50);
        JsonNode skills = CertificationRules.skills(JSON, sections);
        assertEquals("[{\"skill\":\"lecture\",\"score\":100},{\"skill\":\"ecoute\",\"score\":0},"
                + "{\"skill\":\"oral\",\"score\":81}]", skills.toString());
        assertEquals("[]", CertificationRules.skills(JSON, null).toString());
    }

    @Test
    void demandeDeCertificatSeulementPourUnPassageValideDeA1aB2() {
        ExamStore.Attempt validated = attempt(LEARNER, true, "graded", "validated", definition("B1"), sections(86, 78, 74, 81));
        JsonNode body = CertificationRules.request(JSON, validated);
        assertEquals(LEARNER.toString(), body.path("learnerId").asText());
        assertEquals("B1", body.path("levelCode").asText());
        assertEquals(validated.id().toString(), body.path("examAttemptId").asText());
        assertEquals("Examen de passage B1", body.path("examTitle").asText());
        assertEquals("[{\"skill\":\"lecture\",\"score\":86},{\"skill\":\"ecoute\",\"score\":78},"
                + "{\"skill\":\"ecrit\",\"score\":74},{\"skill\":\"oral\",\"score\":81}]", body.path("skills").toString());

        assertNull(CertificationRules.request(JSON, attempt(LEARNER, true, "graded", "to_consolidate", definition("B1"),
                sections(86, 40, 74, 81))));
        assertNull(CertificationRules.request(JSON, attempt(LEARNER, true, "submitted", null, definition("B1"),
                sections(0, 0, 0, 0))));
        assertNull(CertificationRules.request(JSON, attempt(LEARNER, false, "graded", "validated", definition("B1"),
                JSON.createArrayNode())), "examen blanc du cours : aucun certificat");
        ExamStore.Attempt c1 = attempt(LEARNER, true, "graded", "validated", definition("C1"), sections(90, 90, 90, 90));
        assertTrue(CertificationRules.issues(c1));
        assertNull(CertificationRules.certifiedLevel(c1.definition()), "LinguaKlar certifie de A1 à B2");
        assertNull(CertificationRules.request(JSON, c1));
        assertEquals("A2", CertificationRules.certifiedLevel(JSON.createObjectNode().put("levelId", "a2")));
    }

    @Test
    void codeRenvoyeParIdentites() {
        assertEquals("LK-B1-7KQ4-M2XA", CertificationRules.code(JSON.createObjectNode().put("code", "LK-B1-7KQ4-M2XA")));
        assertNull(CertificationRules.code(JSON.createObjectNode().put("code", "LK-B1-7KQ4-M2X0")), "0 hors alphabet");
        assertNull(CertificationRules.code(JSON.createObjectNode().put("code", "LK-C1-7KQ4-M2XA")));
        assertNull(CertificationRules.code(JSON.createObjectNode()));
        assertNull(CertificationRules.code(null));
    }
}
