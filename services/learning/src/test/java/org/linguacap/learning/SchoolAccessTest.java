package org.linguacap.learning;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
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
import jakarta.ws.rs.core.Response;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.function.Executable;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;
import org.linguacap.common.IdentityClient;
import org.linguacap.learning.LearnerAccess.Decision;
import org.linguacap.learning.LearnerAccess.Viewer;

/**
 * Écoles (EVO-098, plan §2) : un professeur de l'école de l'élève (accès accordé par Identités sans être le référent)
 * lit tout et conseille, mais seules les décisions du référent (et de l'administration) changent le plan de l'élève.
 * Les ressources sont montées avec des faux (Identités, appelant, magasins) : le refus tombe avant toute écriture.
 */
class SchoolAccessTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final UUID LEARNER = UUID.fromString("10000000-0000-4000-8000-000000000001");
    private static final UUID REFERENT = UUID.fromString("20000000-0000-4000-8000-000000000002");
    private static final UUID COLLEAGUE = UUID.fromString("30000000-0000-4000-8000-000000000003");
    private static final UUID OUTSIDER = UUID.fromString("40000000-0000-4000-8000-000000000004");
    private static final UUID ADMIN = UUID.fromString("50000000-0000-4000-8000-000000000005");
    private static final UUID REVIEWER = UUID.fromString("60000000-0000-4000-8000-000000000006");
    private static final UUID PATH = UUID.fromString("70000000-0000-4000-8000-000000000007");
    private static final UUID ENROLLMENT = UUID.fromString("80000000-0000-4000-8000-000000000008");

    /**
     * Identités factice, règle élargie d'EVO-098 : l'élève, son référent, un professeur de la même école active et
     * l'administration passent GET /v1/learners/{id} ; teacherId reste le référent.
     */
    static final class FakeIdentities extends IdentityClient {
        final Map<UUID, String> roles = new HashMap<>();
        final Set<UUID> schoolTeachers = new HashSet<>();

        @Override
        public JsonNode current(UUID actor) {
            return JSON.createObjectNode().put("id", actor.toString()).put("role", roles.getOrDefault(actor, "learner"));
        }

        @Override
        public JsonNode learner(UUID actor, UUID learner) {
            boolean allowed = actor.equals(learner) || "admin".equals(roles.get(actor)) || REFERENT.equals(actor)
                    || schoolTeachers.contains(actor);
            if (!allowed) throw HttpError.forbidden("Tu ne peux pas consulter cet élève.");
            return JSON.createObjectNode().put("id", learner.toString()).put("role", "learner")
                    .put("teacherId", REFERENT.toString()).put("languageId", "de").put("schoolId", UUID.randomUUID().toString());
        }

        @Override
        public JsonNode learners(UUID actor) {
            return JSON.createArrayNode();
        }
    }

    private FakeIdentities identities;
    private LearnerAccess access;

    @BeforeEach
    void setUp() {
        identities = new FakeIdentities();
        identities.roles.put(LEARNER, "learner");
        identities.roles.put(REFERENT, "teacher");
        identities.roles.put(COLLEAGUE, "teacher");
        identities.roles.put(OUTSIDER, "teacher");
        identities.roles.put(ADMIN, "admin");
        identities.schoolTeachers.add(COLLEAGUE);
        access = new LearnerAccess();
        access.identities = identities;
    }

    private static Actor caller(UUID id) {
        return new Actor() {
            @Override
            public UUID id() {
                return id;
            }
        };
    }

    private static String message(WebApplicationException error) {
        return String.valueOf(((Map<?, ?>) error.getResponse().getEntity()).get("message"));
    }

    /** 403 avec le message de la décision refusée. */
    private static void refused(Decision decision, Executable action) {
        WebApplicationException error = assertThrows(WebApplicationException.class, action);
        assertEquals(403, error.getResponse().getStatus());
        assertEquals(decision.refusal, message(error));
    }

    private static PathStore.PathRow path(String status) {
        return new PathStore.PathRow(PATH, LEARNER, "de", status, "A2", "B1", LocalDate.of(2026, 12, 1),
                LocalDate.of(2027, 6, 1), LocalDate.of(2027, 6, 1), 120, 3000, "moderate", null, "onboarding", 1,
                OffsetDateTime.now(), null, null, LEARNER, OffsetDateTime.now(), null, null, null);
    }

    private static GoalStore.EnrollmentRow enrollment() {
        return new GoalStore.EnrollmentRow(ENROLLMENT, LEARNER, "B1", UUID.randomUUID(), 1, REFERENT, OffsetDateTime.now(),
                "active", "A2", LocalDate.of(2026, 12, 1), LocalDate.of(2027, 6, 1), LocalDate.of(2027, 6, 1), "standard",
                "active", null, null, null, true, List.of(), null, List.of(), null, null, 1);
    }

    /** Magasin des parcours factice : le parcours actif de l'élève (null pour une inscription sans parcours). */
    private static PathStore paths(PathStore.PathRow row) {
        return new PathStore() {
            @Override
            PathRow byId(UUID pathId) {
                return row;
            }

            @Override
            PathRow ofEnrollment(UUID enrollmentId) {
                return row;
            }
        };
    }

    private PathResource pathResource(UUID callerId, PathStore.PathRow row) {
        PathResource resource = new PathResource();
        resource.actor = caller(callerId);
        resource.access = access;
        resource.identities = identities;
        resource.paths = paths(row);
        return resource;
    }

    private ContractResource contractResource(UUID callerId) {
        ContractResource resource = new ContractResource();
        resource.actor = caller(callerId);
        resource.access = access;
        resource.identities = identities;
        resource.paths = paths(path("active"));
        return resource;
    }

    private GoalResource goalResource(UUID callerId, PathStore.PathRow row) {
        GoalResource resource = new GoalResource();
        resource.actor = caller(callerId);
        resource.access = access;
        resource.identities = identities;
        resource.goals = new GoalStore() {
            @Override
            EnrollmentRow byId(UUID enrollmentId) {
                return enrollment();
            }
        };
        resource.pathResource = pathResource(callerId, row);
        return resource;
    }

    // --- Qui est qui -----------------------------------------------------------------------------------------

    @Test
    void identitesAccordeLAccesEtApprentissageDistingueLeReferentDuProfesseurDeLEcole() {
        Viewer referent = access.viewer(REFERENT, LEARNER);
        Viewer colleague = access.viewer(COLLEAGUE, LEARNER);
        Viewer admin = access.viewer(ADMIN, LEARNER);
        Viewer learner = access.viewer(LEARNER, LEARNER);

        assertTrue(referent.referent());
        assertFalse(referent.schoolTeacher());
        assertTrue(referent.educator());
        assertTrue(referent.staff());
        assertSame(ContractRules.Party.EDUCATOR, referent.party());

        assertFalse(colleague.referent());
        assertTrue(colleague.schoolTeacher());
        assertTrue(colleague.teacher(), "un professeur de l'école reste un professeur de l'élève");
        assertFalse(colleague.educator(), "il ne décide pas du plan");
        assertTrue(colleague.staff(), "il lit, conseille et recommande");
        assertNull(colleague.party(), "il n'est pas partie au contrat");
        assertEquals(new PathRules.Caller(false, false, false, true), colleague.caller());

        assertTrue(admin.educator());
        assertFalse(admin.schoolTeacher());
        assertTrue(learner.learner());
        assertFalse(learner.schoolTeacher());
        assertSame(ContractRules.Party.LEARNER, learner.party());

        // Lecture : la résolution de l'élève passe pour le professeur de l'école, pas pour un professeur tiers.
        assertEquals(LEARNER, access.resolve(COLLEAGUE, LEARNER.toString()));
        assertEquals(403, assertThrows(WebApplicationException.class,
                () -> access.viewer(OUTSIDER, LEARNER)).getResponse().getStatus());
    }

    @Test
    void chaqueDecisionEstRefuseeAuProfesseurDeLEcoleAvecSonMessageEtLaisseLeReferentLAdministrationEtLEleve() {
        Viewer colleague = access.viewer(COLLEAGUE, LEARNER);
        for (Decision decision : Decision.values()) {
            refused(decision, () -> colleague.require(decision));
            assertTrue(decision.refusal.startsWith("Seul le professeur référent de l’élève "), decision.name());
            assertDoesNotThrow(() -> access.viewer(REFERENT, LEARNER).require(decision));
            assertDoesNotThrow(() -> access.viewer(ADMIN, LEARNER).require(decision));
            assertDoesNotThrow(() -> access.viewer(LEARNER, LEARNER).require(decision));
        }
    }

    @Test
    void lesDroitsAffichesDuParcoursSontTousFauxPourLeProfesseurDeLEcole() {
        PathRules.PathState state = new PathRules.PathState("active", false, true, "active",
                ContractRules.PENDING_TEACHER, true);
        PathRules.Permissions colleague = PathRules.permissions(access.viewer(COLLEAGUE, LEARNER).caller(), state, null,
                true);
        assertFalse(colleague.canEditAvailability());
        assertFalse(colleague.canProposeContract());
        assertFalse(colleague.canDecideContract());
        assertFalse(colleague.canPause());
        assertFalse(colleague.canAddCourses());
        assertFalse(colleague.canAdvance());
        PathRules.Permissions referent = PathRules.permissions(access.viewer(REFERENT, LEARNER).caller(), state, null,
                true);
        assertTrue(referent.canEditAvailability());
        assertTrue(referent.canDecideContract());
        assertTrue(referent.canAddCourses());
        assertTrue(referent.canAdvance());

        PathRules.ProposalState proposal = new PathRules.ProposalState("proposed", 1, 1, 0, LocalDate.of(2027, 6, 1),
                List.of());
        assertEquals("not_allowed", PathRules.blockingReason(access.viewer(COLLEAGUE, LEARNER).caller(), "active", "B1",
                proposal, null));
        assertNull(PathRules.blockingReason(access.viewer(REFERENT, LEARNER).caller(), "active", "B1", proposal, null));
        assertFalse(ContractRules.canDecide(access.viewer(COLLEAGUE, LEARNER).party(), ContractRules.PENDING_TEACHER));
    }

    // --- Routes du parcours ---------------------------------------------------------------------------------

    @Test
    void routesDuParcoursReserveesAuReferent() {
        PathResource colleague = pathResource(COLLEAGUE, path("active"));
        refused(Decision.AVAILABILITY, () -> colleague.availability(PATH, new PathResource.AvailabilityRequest(List.of(), null)));
        refused(Decision.PATH_VALIDATION, () -> colleague.validate(PATH, new GoalResource.ValidationRequest(2)));
        refused(Decision.PAUSE, () -> colleague.pause(PATH));
        refused(Decision.RESUME, () -> colleague.resume(PATH, new GoalResource.ResumeRequest("2027-01-10", null)));
        refused(Decision.ADVANCE, () -> colleague.advance(PATH));
        refused(Decision.ADDITION, () -> colleague.addCourse(PATH, null));
        refused(Decision.ADDITION_REMOVAL, () -> colleague.removeCourse(PATH, UUID.randomUUID()));
        refused(Decision.ADJUSTMENT, () -> colleague.adjust(PATH, null));
        refused(Decision.ADJUSTMENT_CANCEL, () -> colleague.cancelAdjustment(PATH, UUID.randomUUID()));
    }

    @Test
    void contratReserveAuReferent() {
        ContractResource colleague = contractResource(COLLEAGUE);
        refused(Decision.CONTRACT_PROPOSAL, () -> colleague.propose(PATH, null));
        refused(Decision.CONTRACT_DECISION, () -> colleague.accept(PATH, 2, null));
        refused(Decision.CONTRACT_DECISION, () -> colleague.reject(PATH, 2, null));
    }

    @Test
    void contratsEnAttenteDuProfesseurLimitesAuxElevesDontIlEstLeReferent() {
        UUID own = UUID.randomUUID();
        UUID schoolmate = UUID.randomUUID();
        UUID autonomous = UUID.randomUUID();
        List<JsonNode> learners = List.of(
                learnerCard(own, COLLEAGUE), learnerCard(schoolmate, REFERENT), learnerCard(autonomous, null));
        ContractResource.EducatorScope teacher = ContractResource.scope(COLLEAGUE, "teacher", false, learners);
        assertEquals(List.of(own), List.copyOf(teacher.learnerIds()));
        assertEquals(3, teacher.names().size(), "les noms restent lisibles pour tous les élèves de la liste");
        assertNull(ContractResource.scope(ADMIN, "admin", false, learners).learnerIds());
        assertEquals(List.of(autonomous), List.copyOf(ContractResource.scope(ADMIN, "admin", true, learners).learnerIds()));
    }

    private static JsonNode learnerCard(UUID id, UUID teacherId) {
        ObjectNode card = JSON.createObjectNode().put("id", id.toString()).put("displayName", "Élève");
        if (teacherId == null) card.putNull("teacherId");
        else card.put("teacherId", teacherId.toString());
        return card;
    }

    // --- Routes historiques des inscriptions ----------------------------------------------------------------

    @Test
    void attributionEtRoutesHistoriquesReserveesAuReferent() {
        refused(Decision.ASSIGNMENT, () -> access.requireEducatorOf(COLLEAGUE, LEARNER));
        assertDoesNotThrow(() -> access.requireEducatorOf(REFERENT, LEARNER));
        assertDoesNotThrow(() -> access.requireEducatorOf(ADMIN, LEARNER));
        refused(Decision.ASSIGNMENT, () -> goalResource(COLLEAGUE, null).create(new GoalResource.GoalRequest(
                LEARNER.toString(), UUID.randomUUID(), "A2", null, null, null)));

        // Inscription sans parcours (historique).
        GoalResource legacy = goalResource(COLLEAGUE, null);
        refused(Decision.AVAILABILITY, () -> legacy.availability(ENROLLMENT, new GoalResource.AvailabilityRequest(List.of(), null)));
        refused(Decision.PATH_VALIDATION, () -> legacy.validate(ENROLLMENT, new GoalResource.ValidationRequest(2)));
        refused(Decision.PAUSE, () -> legacy.pause(ENROLLMENT));
        refused(Decision.RESUME, () -> legacy.resume(ENROLLMENT, new GoalResource.ResumeRequest("2027-01-10", null)));
        refused(Decision.STARTING_POINT, () -> legacy.startingPoint(ENROLLMENT,
                new GoalResource.StartingPointRequest(List.of(), false)));

        // Inscription d'un parcours : les routes historiques délèguent au parcours, même refus.
        GoalResource withPath = goalResource(COLLEAGUE, path("active"));
        refused(Decision.AVAILABILITY, () -> withPath.availability(ENROLLMENT, new GoalResource.AvailabilityRequest(List.of(), null)));
        refused(Decision.PATH_VALIDATION, () -> withPath.validate(ENROLLMENT, new GoalResource.ValidationRequest(2)));
        refused(Decision.PAUSE, () -> withPath.pause(ENROLLMENT));
        refused(Decision.RESUME, () -> withPath.resume(ENROLLMENT, new GoalResource.ResumeRequest("2027-01-10", null)));
    }

    // --- Conseils ouverts à tous les professeurs de l'élève --------------------------------------------------

    @Test
    void leProfesseurDeLEcoleProposeUnCoursHorsPlanning() {
        List<String> roles = new ArrayList<>();
        RecommendationResource resource = new RecommendationResource();
        resource.actor = caller(COLLEAGUE);
        resource.access = access;
        resource.resources = new ResourceResource() {
            @Override
            ResourceStore.ResourceRow row(UUID id) {
                return new ResourceStore.ResourceRow(id, COLLEAGUE, "de", "B1", "link", "Podcast du jour", null,
                        "https://exemple.fr/podcast", null, 15, OffsetDateTime.now(), OffsetDateTime.now(), null);
            }

            @Override
            Map<UUID, TeacherResourceView> views(UUID callerId, Collection<UUID> ids, boolean signFiles) {
                return Map.of();
            }
        };
        resource.teaching = new TeachingLevels() {
            @Override
            TeachingRules.Teaching teaching(UUID teacherId) {
                return TeachingRules.Teaching.NONE;
            }
        };
        resource.store = new RecommendationStore() {
            @Override
            RecommendationRow create(UUID learnerId, Target target, UUID by, String role, String note) {
                roles.add(role);
                return new RecommendationRow(UUID.randomUUID(), learnerId, target.levelCode(), null, null, null,
                        target.resourceId(), target.title(), by, role, note, OffsetDateTime.now(), null, null);
            }
        };
        Response created = resource.recommend(new RecommendationResource.RecommendationRequest(LEARNER.toString(), null,
                null, null, UUID.randomUUID().toString(), "À écouter avant jeudi"));
        assertEquals(201, created.getStatus());
        assertEquals(List.of("teacher"), roles);
        assertEquals(COLLEAGUE, ((RecommendationResource.CourseRecommendation) created.getEntity()).recommendedBy());

        resource.actor = caller(OUTSIDER);
        assertEquals(403, assertThrows(WebApplicationException.class, () -> resource.recommend(
                new RecommendationResource.RecommendationRequest(LEARNER.toString(), null, null, null,
                        UUID.randomUUID().toString(), ""))).getResponse().getStatus());
    }

    @Test
    void placeDansLEquipeLueDansLesDroitsDeCorrection() {
        ObjectNode right = JSON.createObjectNode().put("learnerId", LEARNER.toString()).put("canGrade", true)
                .put("teacherId", REFERENT.toString()).put("reviewerId", REVIEWER.toString());
        assertSame(LearnerAccess.Staff.REFERENT, LearnerAccess.staff(REFERENT, false, right));
        assertSame(LearnerAccess.Staff.REVIEWER, LearnerAccess.staff(REVIEWER, false, right));
        assertSame(LearnerAccess.Staff.SCHOOL_TEACHER, LearnerAccess.staff(COLLEAGUE, false, right));
        assertSame(LearnerAccess.Staff.ADMIN, LearnerAccess.staff(ADMIN, true, right));
        assertNull(LearnerAccess.staff(OUTSIDER, false, right.deepCopy().put("canGrade", false)));
        assertNull(LearnerAccess.staff(OUTSIDER, false, null));

        assertEquals("teacher", LearnerAccess.Staff.SCHOOL_TEACHER.role, "série ou séquence proposée par un professeur");
        assertEquals("reviewer", LearnerAccess.Staff.REVIEWER.role);
        assertTrue(LearnerAccess.Staff.SCHOOL_TEACHER.readsLearnerProfile());
        assertFalse(LearnerAccess.Staff.REVIEWER.readsLearnerProfile());
    }
}
