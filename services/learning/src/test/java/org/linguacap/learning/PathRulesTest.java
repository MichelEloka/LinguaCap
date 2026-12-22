package org.linguacap.learning;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.ws.rs.WebApplicationException;
import java.time.LocalDate;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.linguacap.learning.PathRules.Caller;
import org.linguacap.learning.PathRules.Engagement;
import org.linguacap.learning.PathRules.PathState;
import org.linguacap.learning.PathRules.Permissions;
import org.linguacap.learning.PathRules.ProposalState;
import org.linguacap.learning.Planner.Day;

class PathRulesTest {
    private static final LocalDate MONDAY = LocalDate.of(2026, 11, 23);
    private static final Caller AUTONOMOUS = new Caller(true, false, false, false);
    private static final Caller ACCOMPANIED = new Caller(true, false, false, true);
    private static final Caller TEACHER = new Caller(false, true, false, true);
    private static final Caller ADMIN = new Caller(false, false, true, true);

    private static JsonNode json(String text) {
        try {
            return new ObjectMapper().readTree(text.replace('\'', '"'));
        } catch (Exception error) {
            throw new IllegalArgumentException(error);
        }
    }

    private static int status(org.junit.jupiter.api.function.Executable rule) {
        return assertThrows(WebApplicationException.class, rule).getResponse().getStatus();
    }

    @Test
    void lesRangsSuiventLeCadreEuropeen() {
        assertEquals(0, PathRules.rank("A0"));
        assertEquals(1, PathRules.rank("A1"));
        assertEquals(6, PathRules.rank("C2"));
        assertEquals(-1, PathRules.rank("Z9"));
        assertEquals(List.of("A1", "A2"), PathRules.levelsBetween("A0", "A2"));
        assertEquals(List.of("A2", "B1"), PathRules.levelsBetween("A1", "B1"));
        assertEquals(List.of(), PathRules.levelsBetween("A2", "A2"));
    }

    @Test
    void lePrerequisDUneEtapeEstLuDansLeCatalogueEtNonDeduitDuRang() {
        JsonNode b1 = json("{'levelCode': 'B1', 'planning': {'prerequisiteLevelCode': 'A2'}}");
        assertEquals("A2", PathRules.prerequisiteOf(b1));
        // Le catalogue décide : un B1 dont le prérequis a été changé en A1 n'exige plus A2 (le rang dirait A2).
        JsonNode changed = json("{'levelCode': 'B1', 'planning': {'prerequisiteLevelCode': 'A1'}}");
        assertEquals("A1", PathRules.prerequisiteOf(changed));
        // Un niveau sans prérequis au catalogue (C1 de démonstration, premier niveau) n'en a pas, quel que soit son rang.
        assertNull(PathRules.prerequisiteOf(json("{'levelCode': 'C1', 'planning': {'prerequisiteLevelCode': null}}")));
        assertNull(PathRules.prerequisiteOf(json("{'levelCode': 'A1', 'planning': {}}")));
        assertNull(PathRules.prerequisiteOf(json("{'levelCode': 'B1', 'planning': {'prerequisiteLevelCode': 'b1'}}")),
                "un code hors de l'échelle est ignoré");
        assertNull(PathRules.prerequisiteOf(null));
    }

    @Test
    void lesCiblesAutoriseesSontLesNiveauxPubliesConsecutifsAuDessusDuDepart() {
        assertEquals(List.of("A2", "B1"), PathRules.allowedTargets("A1", Set.of("A1", "A2", "B1")), "B1 publié : proposé");
        assertEquals(List.of("A2", "B1"), PathRules.allowedTargets("A1", Set.of("A1", "A2", "B1", "C1")),
                "l'enchaînement s'arrête au premier niveau non publié (B2)");
        assertEquals(List.of("A1", "A2"), PathRules.allowedTargets("A0", Set.of("A1", "A2")));
        assertEquals(List.of("A2"), PathRules.allowedTargets("A1", Set.of("A1", "A2", "B2")));
        assertEquals(List.of(), PathRules.allowedTargets("A2", Set.of("A1", "A2")));
        assertEquals(List.of(), PathRules.allowedTargets("A0", Set.of("A2")));
    }

    @Test
    void leDepartNePeutPasDepasserLeResultatDuTest() {
        PathRules.checkStartNotAbovePlacement("A0", "A1");
        PathRules.checkStartNotAbovePlacement("A1", "A1");
        assertEquals(409, status(() -> PathRules.checkStartNotAbovePlacement("A2", "A1")));
        assertEquals(400, status(() -> PathRules.checkStartLevel("C2")));
        assertEquals(400, status(() -> PathRules.checkTargetLevel("A0")));
    }

    @Test
    void unNouveauContratPartDuNiveauAtteintSansRepasserLeTest() {
        // EVO-118 : test passé en débutant, parcours A1 puis A2 terminés : départ possible jusqu'à A2.
        assertEquals("A2", PathRules.startCeiling("A0", java.util.List.of("A1", "A2")));
        assertEquals("B1", PathRules.startCeiling("B1", java.util.List.of("A2")), "Le test reste la limite s'il est plus haut");
        assertEquals("A1", PathRules.startCeiling("A1", java.util.List.of()));
        assertEquals("A1", PathRules.startCeiling("A1", null));
        assertEquals("A2", PathRules.startCeiling(null, java.util.List.of("A2")));
        PathRules.checkStartNotAbovePlacement("A2", PathRules.startCeiling("A0", java.util.List.of("A2")));
        assertEquals(409, status(() -> PathRules.checkStartNotAbovePlacement("B1",
                PathRules.startCeiling("A0", java.util.List.of("A2")))));
    }

    @Test
    void laDifficulteSuitLeBaremeHebdomadaire() {
        // 1 286 minutes (A1) en 13 semaines : 99 min par semaine, léger.
        assertEquals("light", PathRules.difficulty(1286, MONDAY, MONDAY.plusWeeks(13)).code());
        assertEquals(99, PathRules.difficulty(1286, MONDAY, MONDAY.plusWeeks(13)).requiredWeeklyMinutes());
        assertEquals("moderate", PathRules.difficulty(300, MONDAY, MONDAY.plusWeeks(1)).code());
        assertEquals("sustained", PathRules.difficulty(301, MONDAY, MONDAY.plusWeeks(1)).code());
        assertEquals("intensive", PathRules.difficulty(630, MONDAY, MONDAY.plusWeeks(1)).code());
        assertEquals("very_intensive", PathRules.difficulty(840, MONDAY, MONDAY.plusWeeks(1)).code());
        assertEquals("unrealistic", PathRules.difficulty(841, MONDAY, MONDAY.plusWeeks(1)).code());
        assertEquals("Irréaliste", PathRules.difficulty(841, MONDAY, MONDAY.plusWeeks(1)).label());
        // Moins d'une semaine est toujours irréaliste, même pour une charge minime.
        assertEquals("unrealistic", PathRules.difficulty(10, MONDAY, MONDAY.plusDays(6)).code());
        assertEquals(409, status(() -> PathRules.checkObjective("unrealistic")));
        PathRules.checkObjective("very_intensive");
    }

    @Test
    void chaqueBandeIndiqueLaPremiereDateCibleQuiLaRespecte() {
        List<PathRules.BandView> bands = PathRules.bands(2605, MONDAY);
        assertEquals(6, bands.size());
        assertNull(bands.get(5).earliestTargetDate());
        for (PathRules.BandView band : bands.subList(0, 5)) {
            LocalDate earliest = LocalDate.parse(band.earliestTargetDate());
            assertTrue(PathRules.requiredWeeklyMinutes(2605, MONDAY, earliest) <= band.maxWeeklyMinutes(), band.code());
            assertTrue(PathRules.requiredWeeklyMinutes(2605, MONDAY, earliest.minusDays(1)) > band.maxWeeklyMinutes(),
                    band.code() + " : la veille dépasse la bande");
        }
        // Une charge nulle reste au moins une semaine.
        assertEquals(MONDAY.plusDays(7).toString(), PathRules.bands(0, MONDAY).get(0).earliestTargetDate());
    }

    @Test
    void lesDisponibilitesProposeesCouvrentLaChargeAvecUneMarge() {
        List<Day> light = PathRules.suggestedAvailability(100);
        assertEquals(5, light.size());
        assertEquals(new Day(1, 1, 25), light.get(0));
        assertEquals(new Day(5, 1, 15), PathRules.suggestedAvailability(20).get(4));
        List<Day> sustained = PathRules.suggestedAvailability(400);
        assertEquals(2, sustained.get(0).sessions());
        assertTrue(PathRules.weeklyCapacity(sustained) >= 400 * 1.15);
        List<Day> heavy = PathRules.suggestedAvailability(1200);
        assertEquals(7, heavy.size());
        assertTrue(PathRules.weeklyCapacity(heavy) >= 1200);
        for (int weekly : List.of(0, 60, 150, 300, 450, 630, 840, 2000, 5040)) {
            for (Day day : PathRules.suggestedAvailability(weekly)) {
                GoalRules.checkAvailability(List.of(day));
            }
        }
    }

    @Test
    void laFaisabiliteCompareLaChargeEtLaCapacite() {
        assertEquals("comfortable", PathRules.feasibility(85, 100).code());
        assertEquals("tight", PathRules.feasibility(100, 100).code());
        assertEquals("insufficient", PathRules.feasibility(101, 100).code());
        assertEquals(999, PathRules.feasibility(10, 0).loadPercent());
        assertEquals(0, PathRules.feasibility(0, 0).loadPercent());
    }

    @Test
    void lEngagementEstLaChargeNecessaireBorneeParLesJoursChoisis() {
        List<Day> week = List.of(new Day(1, 1, 30), new Day(3, 1, 30));
        assertEquals(60, PathRules.weeklyCapacity(week));
        assertEquals(45, PathRules.commitment(45, week));
        assertEquals(60, PathRules.commitment(120, week));
        assertTrue(PathRules.respectsCommitment(week, 60));
        assertFalse(PathRules.respectsCommitment(week, 61));
    }

    @Test
    void uneDateCibleTropLointaineOuAnterieureEstRefusee() {
        PathRules.checkDates(MONDAY, MONDAY.plusYears(2), MONDAY);
        assertEquals(400, status(() -> PathRules.checkDates(MONDAY, MONDAY, MONDAY)));
        assertEquals(400, status(() -> PathRules.checkDates(MONDAY, MONDAY.plusDays(PathRules.MAX_PATH_DAYS + 1), MONDAY)));
        assertEquals(400, status(() -> PathRules.checkDates(MONDAY.minusDays(1), MONDAY.plusMonths(3), MONDAY)));
    }

    @Test
    void uneValidationEstBloqueeParLaRaisonLaPlusUtile() {
        List<Day> days = List.of(new Day(1, 1, 60), new Day(2, 1, 60));
        LocalDate target = MONDAY.plusMonths(3);
        ProposalState fresh = new ProposalState("proposed", 2, 2, 0, target, days);
        assertNull(PathRules.blockingReason(ACCOMPANIED, "active", "A2", fresh, null));
        assertNull(PathRules.blockingReason(TEACHER, "active", "A2", fresh, null));
        assertEquals("stale", PathRules.blockingReason(TEACHER, "active", "A2",
                new ProposalState("proposed", 1, 2, 0, target, days), null));
        assertEquals("overflow", PathRules.blockingReason(TEACHER, "active", "A2",
                new ProposalState("proposed", 2, 2, 3, target, days), null));
        Engagement engagement = new Engagement("A2", target, 120);
        assertNull(PathRules.blockingReason(TEACHER, "active", "A2", fresh, engagement));
        assertEquals("objective_locked", PathRules.blockingReason(TEACHER, "active", "A2",
                new ProposalState("proposed", 2, 2, 0, target.plusDays(7), days), engagement));
        assertEquals("objective_locked", PathRules.blockingReason(TEACHER, "active", "B1", fresh, engagement));
        assertEquals("commitment", PathRules.blockingReason(ACCOMPANIED, "active", "A2",
                new ProposalState("proposed", 2, 2, 0, target, List.of(new Day(1, 1, 60))), engagement));
        // Des jours sous l'engagement débordent souvent : l'engagement est signalé en premier.
        assertEquals("commitment", PathRules.blockingReason(ACCOMPANIED, "active", "A2",
                new ProposalState("proposed", 2, 2, 4, target, List.of(new Day(1, 1, 60))), engagement));
        assertEquals("overflow", PathRules.blockingReason(ACCOMPANIED, "active", "A2",
                new ProposalState("proposed", 2, 2, 4, target, days), engagement));
        // Brouillon : seul l'élève démarre son parcours.
        ProposalState draft = new ProposalState("proposed", 0, 0, 0, target, days);
        assertNull(PathRules.blockingReason(AUTONOMOUS, "draft", "A2", draft, null));
        assertEquals("not_allowed", PathRules.blockingReason(TEACHER, "draft", "A2", draft, null));
        assertNull(PathRules.blockingReason(TEACHER, "active", "A2",
                new ProposalState("validated", 2, 2, 0, target, days), null));
    }

    @Test
    void laRemiseDeLExamenBlancOuvreLeNiveauSuivantEtSaValidationTermineLeParcours() {
        assertEquals(PathRules.ExamFollowUp.ACTIVATE_NEXT,
                PathRules.examFollowUp("active", true, "final", "submitted", null));
        assertEquals(PathRules.ExamFollowUp.NONE, PathRules.examFollowUp("active", false, "final", "submitted", null));
        assertEquals(PathRules.ExamFollowUp.NONE, PathRules.examFollowUp("active", true, "midterm", "submitted", null));
        assertEquals(PathRules.ExamFollowUp.COMPLETE_PATH,
                PathRules.examFollowUp("active", false, "final", "graded", "validated"));
        assertEquals(PathRules.ExamFollowUp.NONE,
                PathRules.examFollowUp("active", false, "final", "graded", "to_consolidate"));
        // Le niveau suivant a déjà été ouvert à la remise : la correction ne change rien.
        assertEquals(PathRules.ExamFollowUp.NONE, PathRules.examFollowUp("active", true, "final", "graded", "validated"));
    }

    @Test
    void laRepriseDeLExamenDUnNiveauTermineNeReactiveJamaisLeNiveauSuivant() {
        // Niveau terminé « à consolider » : remise puis correction de la nouvelle tentative (lot A3).
        for (String event : List.of("submitted", "graded")) {
            for (String decision : new String[] {null, "validated", "to_consolidate"}) {
                assertEquals(PathRules.ExamFollowUp.NONE, PathRules.examFollowUp("completed", true, "final", event, decision));
                assertEquals(PathRules.ExamFollowUp.NONE, PathRules.examFollowUp("completed", false, "final", event, decision));
            }
        }
        assertEquals(PathRules.ExamFollowUp.NONE, PathRules.examFollowUp(null, true, "final", "submitted", null));
    }

    @Test
    void examenDePassageLeNiveauSuivantAttendLaReussite() {
        String passage = PathRules.RULE_PASSAGE;
        // La remise n'ouvre plus rien (Q11), quel que soit le niveau.
        assertEquals(PathRules.ExamFollowUp.NONE, PathRules.examFollowUp("active", true, "final", "submitted", null, passage));
        assertEquals(PathRules.ExamFollowUp.NONE, PathRules.examFollowUp("active", false, "final", "submitted", null, passage));
        // La réussite ouvre le niveau suivant, ou termine le parcours au dernier niveau.
        assertEquals(PathRules.ExamFollowUp.ACTIVATE_NEXT,
                PathRules.examFollowUp("active", true, "final", "graded", "validated", passage));
        assertEquals(PathRules.ExamFollowUp.COMPLETE_PATH,
                PathRules.examFollowUp("active", false, "final", "graded", "validated", passage));
        // Un échec laisse le niveau en cours.
        assertEquals(PathRules.ExamFollowUp.NONE,
                PathRules.examFollowUp("active", true, "final", "graded", "to_consolidate", passage));
        assertEquals(PathRules.ExamFollowUp.NONE,
                PathRules.examFollowUp("active", false, "final", "graded", "to_consolidate", passage));
        // Bilan intermédiaire et niveau déjà terminé : rien.
        assertEquals(PathRules.ExamFollowUp.NONE,
                PathRules.examFollowUp("active", true, "midterm", "graded", "validated", passage));
        assertEquals(PathRules.ExamFollowUp.NONE,
                PathRules.examFollowUp("completed", true, "final", "graded", "validated", passage));
        // Règle absente ou inconnue : examen du cours, comportement inchangé.
        assertEquals(PathRules.ExamFollowUp.ACTIVATE_NEXT,
                PathRules.examFollowUp("active", true, "final", "submitted", null, null));
        assertEquals(PathRules.ExamFollowUp.ACTIVATE_NEXT,
                PathRules.examFollowUp("active", true, "final", "submitted", null, "autre"));
        assertEquals("course", PathRules.examRule(null));
        assertEquals("passage", PathRules.examRule("passage"));
    }

    @Test
    void examenDePassageLEleveNAvanceSeulQuApresLaReussiteLeProfesseurForce() {
        assertFalse(PathRules.learnerMayAdvance("awaiting_grading", PathRules.RULE_PASSAGE));
        assertFalse(PathRules.learnerMayAdvance("to_consolidate", PathRules.RULE_PASSAGE));
        assertTrue(PathRules.learnerMayAdvance("validated", PathRules.RULE_PASSAGE));
        assertTrue(PathRules.learnerMayAdvance("awaiting_grading", PathRules.RULE_COURSE));
        assertTrue(PathRules.learnerMayAdvance("to_consolidate", null));
        assertFalse(PathRules.learnerMayAdvance("active", null));
        assertFalse(PathRules.learnerMayAdvance(null, PathRules.RULE_PASSAGE));

        PathState failed = new PathState("active", false, true, "to_consolidate", null, true, PathRules.RULE_PASSAGE);
        assertFalse(PathRules.permissions(ACCOMPANIED, failed, null, false).canAdvance());
        assertFalse(PathRules.permissions(AUTONOMOUS, failed, null, false).canAdvance());
        assertTrue(PathRules.permissions(TEACHER, failed, null, false).canAdvance());
        assertTrue(PathRules.permissions(ADMIN, failed, null, false).canAdvance());
        PathState waiting = new PathState("active", false, true, "awaiting_grading", null, true, PathRules.RULE_PASSAGE);
        assertFalse(PathRules.permissions(AUTONOMOUS, waiting, null, false).canAdvance());
        PathState passed = new PathState("active", false, true, "validated", null, true, PathRules.RULE_PASSAGE);
        assertTrue(PathRules.permissions(AUTONOMOUS, passed, null, false).canAdvance());
        // Examen du cours (repli) : la remise suffit, comme avant.
        PathState course = new PathState("active", false, true, "awaiting_grading", null, true, PathRules.RULE_COURSE);
        assertTrue(PathRules.permissions(AUTONOMOUS, course, null, false).canAdvance());
    }

    @Test
    void unPrerequisNonConfirmeEmpecheLaValidationAvantMemeLeDebordement() {
        List<Day> days = List.of(new Day(1, 1, 60), new Day(2, 1, 60));
        LocalDate target = MONDAY.plusMonths(3);
        // Attribution historique d'A2 sans A1 validé : personne ne valide avant le diagnostic ou la confirmation.
        ProposalState waiting = new ProposalState("proposed", 0, 0, 0, target, days, false);
        for (Caller caller : List.of(TEACHER, ADMIN, ACCOMPANIED, AUTONOMOUS)) {
            assertEquals("not_allowed", PathRules.blockingReason(caller, "active", "A2", waiting, null));
        }
        assertEquals("not_allowed", PathRules.blockingReason(TEACHER, "active", "A2",
                new ProposalState("proposed", 0, 0, 5, target, days, false), null));
        assertEquals("stale", PathRules.blockingReason(TEACHER, "active", "A2",
                new ProposalState("proposed", 0, 1, 0, target, days, false), null));
        assertNull(PathRules.blockingReason(TEACHER, "active", "A2",
                new ProposalState("proposed", 0, 0, 0, target, days, true), null));
        // validatable et canValidate suivent la raison bloquante.
        PathState active = new PathState("active", false, false, "preparing", null, true);
        String reason = PathRules.blockingReason(TEACHER, "active", "A2", waiting, null);
        assertFalse(PathRules.permissions(TEACHER, active, reason, true).canValidate());
    }

    @Test
    void lesDroitsCalculesSuiventLeRoleEtLEtatDuParcours() {
        PathState draft = new PathState("draft", false, true, null, null, false);
        Permissions learnerDraft = PathRules.permissions(AUTONOMOUS, draft, null, true);
        assertTrue(learnerDraft.canEditAvailability());
        assertTrue(learnerDraft.canValidate());
        assertTrue(learnerDraft.canChangeObjective());
        assertFalse(learnerDraft.canProposeContract());
        assertFalse(learnerDraft.canAdvance());
        Permissions teacherDraft = PathRules.permissions(TEACHER, draft, "not_allowed", true);
        assertFalse(teacherDraft.canEditAvailability());
        assertFalse(teacherDraft.canValidate());
        assertFalse(teacherDraft.canChangeObjective());

        PathState active = new PathState("active", false, true, "active", "pending_teacher", false);
        Permissions accompanied = PathRules.permissions(ACCOMPANIED, active, null, false);
        assertTrue(accompanied.canEditAvailability());
        assertFalse(accompanied.canValidate());
        assertFalse(accompanied.canChangeObjective());
        assertTrue(accompanied.canProposeContract());
        assertFalse(accompanied.canDecideContract());
        assertFalse(accompanied.canPause());
        assertFalse(accompanied.canAddCourses());
        assertFalse(accompanied.canAdvance());
        Permissions teacher = PathRules.permissions(TEACHER, active, null, true);
        assertTrue(teacher.canDecideContract());
        assertTrue(teacher.canPause());
        assertTrue(teacher.canAddCourses());
        assertTrue(teacher.canAdvance());
        assertTrue(teacher.canValidate());
        assertTrue(PathRules.permissions(ADMIN, active, null, false).canAddCourses());
        assertTrue(PathRules.permissions(AUTONOMOUS, active, null, false).canPause());

        PathState waitingLearner = new PathState("active", false, true, "awaiting_grading", "pending_learner", true);
        assertTrue(PathRules.permissions(ACCOMPANIED, waitingLearner, null, false).canDecideContract());
        assertTrue(PathRules.permissions(ACCOMPANIED, waitingLearner, null, false).canAdvance());
        assertFalse(PathRules.permissions(TEACHER, waitingLearner, null, false).canDecideContract());
        PathState lastLevel = new PathState("active", true, false, "awaiting_grading", null, true);
        assertFalse(PathRules.permissions(TEACHER, lastLevel, null, false).canAdvance());
        assertFalse(PathRules.permissions(TEACHER, lastLevel, null, false).canPause());
        PathState completed = new PathState("completed", false, false, "validated", null, true);
        Permissions done = PathRules.permissions(TEACHER, completed, null, false);
        assertFalse(done.canEditAvailability() || done.canProposeContract() || done.canAddCourses() || done.canAdvance());
    }
    // ----- Objectif « certificat » et date de session (EVO-021, décision Q7) -----

    private static final JsonNode GERMAN = json("""
            {"id": "de", "levels": [
              {"code": "A2", "published": true, "certificates": [
                {"name": "Goethe-Zertifikat A2", "issuer": "Goethe-Institut", "coverage": "exact", "format": "goethe"}]},
              {"code": "B1", "published": true, "certificates": [
                {"name": "telc Deutsch B1", "issuer": "telc", "coverage": "exact", "format": "telc"},
                {"name": "Zertifikat B1", "issuer": "ÖSD", "coverage": "exact", "format": "osd"},
                {"name": "Ancien diplôme B1", "issuer": "Institut", "coverage": "exact"}]},
              {"code": "B2", "published": false, "certificates": [
                {"name": "TestDaF", "issuer": "TestDaF-Institut", "coverage": "range", "format": "testdaf"}]}]}
            """);
    private static final JsonNode MOCKS = json("""
            {"mock": {"versionId": "11111111-1111-4111-8111-111111111111", "subjects": [
               {"number": 1, "key": "b1-m1", "format": {"family": "telc", "prepares": ["telc"]},
                "totalMinutes": 185, "writtenMinutes": 155},
               {"number": 2, "key": "b1-m2", "format": {"family": "goethe", "prepares": ["goethe", "osd"]},
                "totalMinutes": 200, "writtenMinutes": 165},
               {"number": 3, "key": "b1-m3", "format": {"family": "telc", "prepares": ["telc"]},
                "totalMinutes": 190, "writtenMinutes": 160},
               {"number": 4, "key": "b1-m4", "format": {"family": "osd", "prepares": ["osd"]},
                "totalMinutes": 170, "writtenMinutes": 140}]},
             "models": {"subjects": [
               {"model": 1, "key": "b1-c1", "format": {"family": "linguacap", "prepares": ["testdaf"]},
                "totalMinutes": 120}]}}
            """);

    @Test
    void leCertificatChoisiEstCopieDuCatalogueEtFixeLeNiveauVise() {
        CertificateRules.TargetCertificate telc = CertificateRules.resolve(
                new CertificateRules.CertificateChoice("  telc  deutsch b1 ", "TELC"), GERMAN, null);
        assertEquals(new CertificateRules.TargetCertificate("telc Deutsch B1", "telc", "telc", "B1"), telc);
        assertEquals("B1", CertificateRules.targetLevel(null, telc));
        assertEquals("B1", CertificateRules.targetLevel("B1", telc));
        assertEquals(400, status(() -> CertificateRules.targetLevel("B2", telc)));
        assertEquals("A2", CertificateRules.targetLevel("A2", null));
        // Équivalence sans format : objectif gardé, aucun examen blanc au format.
        assertNull(CertificateRules.resolve(new CertificateRules.CertificateChoice("Ancien diplôme B1", "Institut"),
                GERMAN, null).format());
        assertNull(CertificateRules.resolve(null, GERMAN, telc));
    }

    @Test
    void unCertificatInconnu_dUnNiveauNonPublie_ouIncompletEstRefuse() {
        assertEquals(409, status(() -> CertificateRules.resolve(
                new CertificateRules.CertificateChoice("TestDaF", "TestDaF-Institut"), GERMAN, null)));
        assertEquals(409, status(() -> CertificateRules.resolve(
                new CertificateRules.CertificateChoice("DELF B1", "France Éducation"), GERMAN, null)));
        assertEquals(409, status(() -> CertificateRules.resolve(
                new CertificateRules.CertificateChoice("telc Deutsch B1", "telc"), null, null)));
        assertEquals(400, status(() -> CertificateRules.resolve(
                new CertificateRules.CertificateChoice("telc Deutsch B1", ""), GERMAN, null)));
        assertEquals(400, status(() -> CertificateRules.resolve(
                new CertificateRules.CertificateChoice("x".repeat(81), "telc"), GERMAN, null)));
    }

    @Test
    void unCertificatRetireDuCatalogueResteLObjectifDejaChoisi() {
        CertificateRules.TargetCertificate old = new CertificateRules.TargetCertificate("Zertifikat Deutsch", "telc",
                "telc", "B1");
        assertEquals(old, CertificateRules.resolve(new CertificateRules.CertificateChoice("Zertifikat Deutsch", "telc"),
                GERMAN, old));
        assertTrue(CertificateRules.retired(old, GERMAN));
        assertFalse(CertificateRules.retired(new CertificateRules.TargetCertificate("telc Deutsch B1", "telc", "telc",
                "B1"), GERMAN));
        assertFalse(CertificateRules.retired(old, null));
    }

    @Test
    void laDateDeSessionAccompagneUnCertificat_estAVenir_etLaDateCibleNeLaDepassePas() {
        CertificateRules.TargetCertificate telc = new CertificateRules.TargetCertificate("telc Deutsch B1", "telc", "telc",
                "B1");
        LocalDate today = LocalDate.of(2026, 12, 10);
        assertNull(CertificateRules.checkExamDate(null, telc, today.plusMonths(2), today));
        assertNull(CertificateRules.checkExamDate(" ", null, today.plusMonths(2), today));
        assertEquals(LocalDate.of(2027, 3, 14), CertificateRules.checkExamDate("2027-03-14", telc,
                LocalDate.of(2027, 3, 1), today));
        assertEquals(400, status(() -> CertificateRules.checkExamDate("2027-03-14", null, null, today)));
        assertEquals(400, status(() -> CertificateRules.checkExamDate("2026-12-10", telc, null, today)));
        assertEquals(400, status(() -> CertificateRules.checkExamDate("2030-01-01", telc, null, today)));
        assertEquals(400, status(() -> CertificateRules.checkExamDate("14/03/2027", telc, null, today)));
        WebApplicationException late = assertThrows(WebApplicationException.class,
                () -> CertificateRules.checkExamDate("2027-03-14", telc, LocalDate.of(2027, 3, 20), today));
        assertEquals(409, late.getResponse().getStatus());
        assertTrue(String.valueOf(late.getResponse().getEntity()).contains("14 mars 2027"));
        // Le jour même de la session est accepté (avec un avertissement).
        assertEquals(LocalDate.of(2027, 3, 14), CertificateRules.checkExamDate("2027-03-14", telc,
                LocalDate.of(2027, 3, 14), today));
    }

    @Test
    void moinsDeDeuxSemainesDeMargeDonnentUnAvertissement_etUneSessionPasseeNePeseRien() {
        LocalDate exam = LocalDate.of(2027, 3, 14);
        assertNull(CertificateRules.examDateWarning(exam.minusDays(14), exam));
        assertNull(CertificateRules.examDateWarning(exam.minusDays(30), null));
        assertTrue(CertificateRules.examDateWarning(exam.minusDays(13), exam).contains("13 jours avant la session du 14 mars 2027"));
        assertTrue(CertificateRules.examDateWarning(exam.minusDays(1), exam).contains("la veille"));
        assertTrue(CertificateRules.examDateWarning(exam, exam).contains("le jour même"));
        LocalDate today = LocalDate.of(2027, 1, 4);
        assertEquals(LocalDate.of(2027, 3, 7), CertificateRules.secondMockDeadline(exam, today));
        assertNull(CertificateRules.secondMockDeadline(null, today));
        assertNull(CertificateRules.secondMockDeadline(today, today), "session passée : ignorée");
        assertNull(CertificateRules.liveExamDate(today.minusDays(1), today));
    }

    @Test
    void lesConditionsDUnContratPortentLeCertificat_etJamaisUneDateSansCertificat() {
        CertificateRules.TargetCertificate telc = new CertificateRules.TargetCertificate("telc Deutsch B1", "telc", "telc",
                "B1");
        LocalDate exam = LocalDate.of(2027, 3, 14);
        ContractStore.Terms terms = new ContractStore.Terms("A2", "B1", MONDAY, MONDAY.plusMonths(3), 120, List.of(), 3000,
                "comfortable", telc, exam);
        assertEquals(telc, terms.targetCertificate());
        assertEquals(exam, terms.examDate());
        assertNull(new ContractStore.Terms("A2", "B1", MONDAY, MONDAY.plusMonths(3), 120, List.of(), 3000, "comfortable",
                null, exam).examDate());
        ContractStore.Terms level = new ContractStore.Terms("A2", "B1", MONDAY, MONDAY.plusMonths(3), 120, List.of(), 3000,
                "comfortable");
        assertNull(level.targetCertificate());
        assertNull(level.examDate());
    }

    @Test
    void lesExamensBlancsDuFormatViennentDeSaFamille_sinonDesFamillesQuiLaPreparent() {
        CertificateRules.MockOffer telc = CertificateRules.offer(MOCKS, "telc");
        assertEquals(new CertificateRules.MockOffer("telc", 160, Set.of("telc"), true), telc);
        // Sujet ÖSD de 140 minutes et sujet Goethe qui prépare l'ÖSD de 165 : le créneau prend le plus long.
        CertificateRules.MockOffer osd = CertificateRules.offer(MOCKS, "osd");
        assertEquals(165, osd.minutes());
        assertEquals(Set.of("osd", "goethe"), osd.families());
        assertTrue(osd.exact());
        CertificateRules.MockOffer goethe = CertificateRules.offer(MOCKS, "goethe");
        assertEquals(165, goethe.minutes());
        assertEquals(Set.of("goethe"), goethe.families());
        // Modèle LinguaKarl qui prépare le TestDaF : durée totale à défaut de durée écrite.
        CertificateRules.MockOffer testdaf = CertificateRules.offer(MOCKS, "testdaf");
        assertEquals(120, testdaf.minutes());
        assertEquals(Set.of("testdaf", "linguacap"), testdaf.families());
        assertNull(CertificateRules.offer(MOCKS, "ecl"), "aucun sujet : examens blancs au format bientôt");
        assertNull(CertificateRules.offer(json("{\"mock\": null, \"models\": null}"), "telc"));
        assertNull(CertificateRules.offer(null, "telc"));
        assertNull(CertificateRules.offer(MOCKS, "TELC"));
        assertEquals(CertificateRules.MAX_MOCK_MINUTES, CertificateRules.offer(json("""
                {"mock": {"subjects": [{"format": {"family": "telc"}, "writtenMinutes": 900}]}}
                """), "telc").minutes());
    }

    @Test
    void uneTentativeTermineLExamenBlancSiElleEstDeLEleve_duNiveau_dUneFamilleQuiVaut_etRemise() {
        String learner = "22222222-2222-4222-8222-222222222222";
        Set<String> families = Set.of("osd", "goethe");
        assertTrue(CertificateRules.attemptCompletes(json("""
                {"learnerId": "22222222-2222-4222-8222-222222222222", "levelCode": "b1", "family": "goethe",
                 "status": "submitted"}
                """), learner, "B1", families));
        assertTrue(CertificateRules.attemptCompletes(json("""
                {"learnerId": "22222222-2222-4222-8222-222222222222", "levelCode": "B1", "family": "osd", "status": "graded"}
                """), learner, "B1", families));
        assertFalse(CertificateRules.attemptCompletes(json("""
                {"learnerId": "22222222-2222-4222-8222-222222222222", "levelCode": "B1", "family": "osd",
                 "status": "in_progress"}
                """), learner, "B1", families), "tentative non remise");
        assertFalse(CertificateRules.attemptCompletes(json("""
                {"learnerId": "33333333-3333-4333-8333-333333333333", "levelCode": "B1", "family": "osd", "status": "graded"}
                """), learner, "B1", families), "autre élève");
        assertFalse(CertificateRules.attemptCompletes(json("""
                {"learnerId": "22222222-2222-4222-8222-222222222222", "levelCode": "A2", "family": "osd", "status": "graded"}
                """), learner, "B1", families), "autre niveau");
        assertFalse(CertificateRules.attemptCompletes(json("""
                {"learnerId": "22222222-2222-4222-8222-222222222222", "levelCode": "B1", "family": "telc", "status": "graded"}
                """), learner, "B1", families), "famille qui ne vaut pas");
        assertFalse(CertificateRules.attemptCompletes(null, learner, "B1", families));
    }

    @Test
    void lExamenBlancDuFormatPasseEnTeteDesRecommandationsDuDernierNiveau() {
        CertificateRules.TargetCertificate telc = new CertificateRules.TargetCertificate("telc Deutsch B1", "telc", "telc",
                "B1");
        List<PracticeRules.Recommendation> base = List.of(
                new PracticeRules.Recommendation("review", "lesen", "b1-x1-lesen", "Lesen", "À revoir"),
                new PracticeRules.Recommendation("weak", "hoeren", "b1-x2-hoeren", "Hören", "Faible"),
                new PracticeRules.Recommendation("start", "schreiben", "b1-x3-schreiben", "Schreiben", "Commencer"));
        List<PracticeRules.Recommendation> withMock = PracticeRules.withCertificate(base, telc, "B1", "B1", true);
        assertEquals(PracticeRules.MAX_RECOMMENDATIONS, withMock.size());
        assertEquals("certificate", withMock.get(0).reason());
        assertEquals("mock:telc", withMock.get(0).activityId());
        assertNull(withMock.get(0).skill());
        assertEquals("Examen blanc au format telc B1", withMock.get(0).title());
        assertEquals(List.of("review", "weak"), withMock.subList(1, 3).stream().map(PracticeRules.Recommendation::reason).toList());
        assertEquals(base, PracticeRules.withCertificate(base, telc, "B1", "A2", true), "pas encore au dernier niveau");
        assertEquals(base, PracticeRules.withCertificate(base, telc, "A2", "A2", true), "autre niveau affiché");
        assertEquals(base, PracticeRules.withCertificate(base, telc, "B1", "B1", false), "aucun sujet publié");
        assertEquals(base, PracticeRules.withCertificate(base, null, "B1", "B1", true));
    }
}
