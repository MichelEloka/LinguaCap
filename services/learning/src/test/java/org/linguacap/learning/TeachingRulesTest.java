package org.linguacap.learning;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.ws.rs.WebApplicationException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.common.ServiceClient;
import org.linguacap.learning.PathStore.StepRow;
import org.linguacap.learning.TeachingRules.Teaching;

/**
 * Niveaux enseignables des professeurs certifiés LinguaKlar (EVO-109) et routes internes du parcours de l'élève
 * (EVO-110) : règles pures, sans base ni Identités.
 */
class TeachingRulesTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final UUID TEACHER = UUID.fromString("20000000-0000-4000-8000-000000000002");
    private static final String B1_MESSAGE = "Votre certificat B1 vous permet d’enseigner jusqu’au niveau A2.";
    /** Professeur certifié B1 : A1 et A2 seulement. */
    private static final Teaching B1 = new Teaching(true, List.of("A1", "A2"), B1_MESSAGE);

    // --- Comparaison des niveaux ---------------------------------------------------------------------------

    @Test
    void lEchelleVaDuPremierAuDernierNiveauInclus() {
        assertEquals(List.of("A1", "A2", "B1"), TeachingRules.span("A1", "B1"));
        assertEquals(List.of("B2"), TeachingRules.span("B2", "B2"));
        assertEquals(List.of("B1", "B2", "C1", "C2"), TeachingRules.span("B1", "C2"));
        assertEquals(List.of("B1"), TeachingRules.span(null, "B1"), "sans premier niveau : le dernier seul");
        assertEquals(List.of("A2"), TeachingRules.span("B2", "A2"), "premier niveau au-dessus du dernier : le dernier seul");
        assertEquals(List.of("A2"), TeachingRules.span("A0", "A2"), "A0 n'est pas un niveau de l'échelle");
        assertEquals(List.of(), TeachingRules.span("A1", "Z9"));
        assertEquals(List.of(), TeachingRules.span("A1", null));
    }

    @Test
    void unParcoursFaitEtudierDuNiveauOuvertOuDuNiveauQuiSuitLeDepartJusquAuNiveauVise() {
        assertEquals(List.of("A1", "A2", "B1"), TeachingRules.pathLevels("A0", null, "B1"), "débutant : dès A1");
        assertEquals(List.of("B1", "B2"), TeachingRules.pathLevels("A2", null, "B2"), "A2 acquis : B1 et B2");
        assertEquals(List.of("B2"), TeachingRules.pathLevels("A2", "B2", "B2"), "niveau ouvert : B1 déjà fait");
        assertEquals(List.of("B1", "B2", "C1"), TeachingRules.pathLevels("A0", "B1", "C1"));
        assertEquals(List.of("C2"), TeachingRules.pathLevels("C2", null, "C2"), "après C2, le niveau visé seul");
        assertEquals(List.of("A2"), TeachingRules.pathLevels(null, "inconnu", "A2"));
    }

    @Test
    void lesNiveauxDUneActionGardentLOrdreSansDoublonNiValeurInconnue() {
        assertEquals(List.of("A2", "A1"), TeachingRules.levels("A2", null, "A1", "A2", "A0", "X1"));
        assertEquals(List.of(), TeachingRules.levels((String) null));
        assertEquals(List.of(), TeachingRules.levels());
    }

    // --- Qualification lue chez Identités ------------------------------------------------------------------

    @Test
    void laReponseDIdentitesDonneLaLimiteLesNiveauxEtLeMessage() {
        ObjectNode body = JSON.createObjectNode().put("teacherId", TEACHER.toString()).put("role", "teacher")
                .put("level", "B1").put("source", "linguaklar").put("status", "qualified").put("restricted", true)
                .put("acceptsNewLearners", true).put("levelMessage", "  " + B1_MESSAGE + " ");
        body.putArray("teachableLevels").add("A1").add("A2").add("A2").add("Z9").add(3);
        Teaching teaching = TeachingRules.parse(body);
        assertTrue(teaching.restricted());
        assertEquals(List.of("A1", "A2"), teaching.teachableLevels(), "doublons et valeurs inconnues ignorés");
        assertEquals(B1_MESSAGE, teaching.levelMessage());

        ObjectNode pending = JSON.createObjectNode().put("role", "teacher").put("status", "pending")
                .put("restricted", false).putNull("levelMessage");
        pending.putArray("teachableLevels");
        Teaching delay = TeachingRules.parse(pending);
        assertFalse(delay.restricted(), "délai de 30 jours : aucune limite");
        assertNull(delay.levelMessage());

        assertFalse(TeachingRules.parse(JSON.createObjectNode().put("role", "learner")).restricted(),
                "champ restricted absent : aucune limite");
        assertSame(Teaching.NONE, TeachingRules.parse(null));
        assertSame(Teaching.NONE, TeachingRules.parse(JSON.createArrayNode()));
    }

    // --- Forme du refus ------------------------------------------------------------------------------------

    @Test
    void unProfesseurCertifieB1NEnseigneQueA1EtA2() {
        assertNull(TeachingRules.firstRefused(B1, List.of("A1", "A2")));
        assertEquals("B1", TeachingRules.firstRefused(B1, List.of("A2", "B1", "B2")));
        assertDoesNotThrow(() -> TeachingRules.check(B1, TeachingRules.pathLevels("A0", null, "A2")));

        WebApplicationException refused = assertThrows(WebApplicationException.class,
                () -> TeachingRules.check(B1, TeachingRules.pathLevels("A0", null, "B1")));
        assertEquals(409, refused.getResponse().getStatus());
        assertEquals(B1_MESSAGE, message(refused), "message d'Identités tel quel");
    }

    @Test
    void unProfesseurNonLimiteNEstJamaisRefuse() {
        Teaching delay = new Teaching(false, List.of(), null);
        assertNull(TeachingRules.firstRefused(delay, List.of("C2")));
        assertDoesNotThrow(() -> TeachingRules.check(delay, List.of("B2", "C1", "C2")));
        assertDoesNotThrow(() -> TeachingRules.check(Teaching.NONE, List.of("C2")));
        assertNull(TeachingRules.firstRefused(null, List.of("C2")));
    }

    @Test
    void sansMessageDIdentitesLeRefusNommeLeNiveauLePlusHaut() {
        Teaching c1 = new Teaching(true, List.of("B2", "A1", "B1", "A2"), null);
        assertEquals("Votre certificat de langue vous permet d’enseigner jusqu’au niveau B2.", TeachingRules.message(c1));
        assertEquals(TeachingRules.NOT_TEACHABLE, TeachingRules.message(new Teaching(true, List.of(), null)));
        WebApplicationException refused = assertThrows(WebApplicationException.class,
                () -> TeachingRules.check(c1, List.of("C1")));
        assertEquals(409, refused.getResponse().getStatus());
        assertEquals("Votre certificat de langue vous permet d’enseigner jusqu’au niveau B2.", message(refused));
    }

    // --- Appel à Identités : un seul, pour un professeur seulement -----------------------------------------

    @Test
    void seulUnProfesseurEstVerifieEtIdentitesNEstAppeleQuUneFois() {
        List<String> calls = new ArrayList<>();
        TeachingLevels levels = levels(calls, 200, JSON.createObjectNode().put("restricted", true)
                .put("levelMessage", B1_MESSAGE).set("teachableLevels", JSON.createArrayNode().add("A1").add("A2")));

        levels.require(TEACHER, "admin", List.of("C2"));
        levels.require(TEACHER, "learner", List.of("C2"));
        levels.require(TEACHER, "teacher", List.of());
        assertEquals(List.of(), calls, "administration, élève et action sans niveau : aucun appel");

        levels.require(TEACHER, "teacher", List.of("A1", "A2"));
        assertEquals(List.of("GET /v1/internal/identity/teachers/" + TEACHER + "/teaching"), calls);

        WebApplicationException refused = assertThrows(WebApplicationException.class,
                () -> levels.require(TEACHER, "teacher", List.of("A2", "B1")));
        assertEquals(409, refused.getResponse().getStatus());
        assertEquals(B1_MESSAGE, message(refused));
        assertEquals(2, calls.size(), "un appel par action");
    }

    @Test
    void identitesIndisponibleRefuseEn503EtUneRouteAbsenteNeLimiteRien() {
        WebApplicationException unavailable = assertThrows(WebApplicationException.class,
                () -> levels(new ArrayList<>(), 500, null).require(TEACHER, "teacher", List.of("A1")));
        assertEquals(503, unavailable.getResponse().getStatus());
        assertEquals(TeachingLevels.UNAVAILABLE, message(unavailable));
        assertEquals(503, assertThrows(WebApplicationException.class, () -> levels(new ArrayList<>(), 200,
                JSON.createArrayNode()).require(TEACHER, "teacher", List.of("A1"))).getResponse().getStatus());

        assertDoesNotThrow(() -> levels(new ArrayList<>(), 404, null).require(TEACHER, "teacher", List.of("C2")),
                "Identités antérieur aux certificats (déploiement) : aucune limite");
    }

    // --- Routes internes du parcours de l'élève -----------------------------------------------------------

    @Test
    void leNiveauEnCoursEstCeluiDeLEtapeActiveSinonLePremierNiveauPrevu() {
        assertEquals("B1", LearnerPathsResource.currentLevel(List.of(step(1, "A2", "completed"), step(2, "B1", "active"),
                step(3, "B2", "planned"))));
        assertEquals("A2", LearnerPathsResource.currentLevel(List.of(step(3, "B1", "planned"), step(2, "A2", "planned"))),
                "brouillon : premier niveau prévu");
        assertNull(LearnerPathsResource.currentLevel(List.of(step(1, "A1", "completed"))));
        assertNull(LearnerPathsResource.currentLevel(List.of()));
    }

    @Test
    void laClotureNAccepteQueLeMotifBecameTeacher() {
        assertEquals("became_teacher", LearnerPathsResource.reason(new LearnerPathsResource.CloseRequest("became_teacher")));
        for (LearnerPathsResource.CloseRequest request : new LearnerPathsResource.CloseRequest[] {null,
                new LearnerPathsResource.CloseRequest(null), new LearnerPathsResource.CloseRequest("left")}) {
            assertEquals(400, assertThrows(WebApplicationException.class, () -> LearnerPathsResource.reason(request))
                    .getResponse().getStatus());
        }
    }

    private static TeachingLevels levels(List<String> calls, int status, com.fasterxml.jackson.databind.JsonNode body) {
        TeachingLevels levels = new TeachingLevels();
        levels.identityUrl = "http://identity.local";
        levels.services = new ServiceClient() {
            @Override
            public Result exchange(String baseUrl, String path, String method, UUID actor, Object request, String token,
                                   String email, boolean emailVerified, String requestId) {
                calls.add(method + " " + path);
                return new Result(status, body);
            }
        };
        return levels;
    }

    private static StepRow step(int rank, String level, String status) {
        return new StepRow(UUID.randomUUID(), UUID.randomUUID(), rank, level, UUID.randomUUID(), 1, status,
                "planned".equals(status) ? null : UUID.randomUUID(), null, null, null, List.of(), true);
    }

    private static String message(WebApplicationException error) {
        return String.valueOf(((Map<?, ?>) error.getResponse().getEntity()).get("message"));
    }
}
