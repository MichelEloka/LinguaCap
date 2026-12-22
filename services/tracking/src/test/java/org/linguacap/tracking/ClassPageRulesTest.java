package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import jakarta.ws.rs.WebApplicationException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.function.Executable;
import org.linguacap.tracking.ClassPageRules.Classmate;
import org.linguacap.tracking.ClassPageRules.Learner;
import org.linguacap.tracking.ClassPageRules.View;
import org.linguacap.tracking.ClassStore.ClassMemberRow;
import org.linguacap.tracking.ClassStore.ClassRow;
import org.linguacap.tracking.ExchangeRules.Caller;
import org.linguacap.tracking.SchoolRules.MemberRow;
import org.linguacap.tracking.SchoolRules.RankRow;
import org.linguacap.tracking.SchoolRules.SchoolRow;

/**
 * Pages d'une classe dans Suivi (EVO-120, plan §2.3), sans base : accès (membres, principal et professeurs de l'école,
 * administration, école suspendue, classe archivée), camarades vus par un élève ou par le personnel (retirés du
 * classement), classement sans filtre de niveau (ex æquo, période), assemblage des niveaux.
 */
class ClassPageRulesTest {
    private static final UUID SCHOOL = UUID.fromString("a0000000-0000-4000-8000-000000000001");
    private static final UUID CLASS = UUID.fromString("c1a55000-0000-4000-8000-000000000001");
    private static final UUID LEA = UUID.fromString("c0000000-0000-4000-8000-000000000001");
    private static final UUID NORA = UUID.fromString("c0000000-0000-4000-8000-000000000002");
    private static final UUID HUGO = UUID.fromString("c0000000-0000-4000-8000-000000000003");
    private static final UUID TEACHER = UUID.fromString("b0000000-0000-4000-8000-000000000001");
    private static final OffsetDateTime T0 = OffsetDateTime.parse("2026-12-28T09:00:00Z");

    static int status(Executable action) {
        return assertThrows(WebApplicationException.class, action).getResponse().getStatus();
    }

    static ClassRow clazz(UUID school, String status) {
        return new ClassRow(CLASS, "B1 · objectif", school, TEACHER, "target", "B1", status);
    }

    static Caller caller(UUID id, String role) {
        return new Caller(id, role, false);
    }

    static SchoolRow school(String status, boolean ranking) {
        return new SchoolRow(SCHOOL, "École des Tilleuls", status, TEACHER, true, true, ranking);
    }

    @Test
    void accesALaClasse() {
        ClassRow active = clazz(SCHOOL, "active");
        assertEquals("learner", ClassPageRules.view(caller(LEA, "learner"), active,
                new ClassMemberRow(CLASS, LEA, "learner", T0), null, school("active", true)).role());
        assertEquals("principal", ClassPageRules.view(caller(TEACHER, "teacher"), active, null,
                new MemberRow(SCHOOL, TEACHER, "principal", "active"), school("active", true)).role());
        assertEquals("school_teacher", ClassPageRules.view(caller(NORA, "teacher"), active, null,
                new MemberRow(SCHOOL, NORA, "teacher", "active"), school("active", true)).role());
        assertEquals(403, status(() -> ClassPageRules.view(caller(HUGO, "learner"), active, null,
                new MemberRow(SCHOOL, HUGO, "learner", "active"), school("active", true))), "élève de l'école hors de la classe");
        assertEquals(403, status(() -> ClassPageRules.view(caller(HUGO, "teacher"), clazz(null, "active"), null,
                new MemberRow(SCHOOL, HUGO, "principal", "active"), null)), "classe personnelle : ses membres seulement");
        assertEquals(404, status(() -> ClassPageRules.view(caller(LEA, "learner"), clazz(SCHOOL, "archived"),
                new ClassMemberRow(CLASS, LEA, "learner", T0), null, null)));
        assertEquals(404, status(() -> ClassPageRules.view(caller(LEA, "learner"), null, null, null, null)));
        assertEquals(409, status(() -> ClassPageRules.view(caller(LEA, "learner"), active,
                new ClassMemberRow(CLASS, LEA, "learner", T0), null, school("suspended", true))));
        assertEquals("admin", ClassPageRules.view(caller(HUGO, "admin"), active, null, null, null).role());
        View learner = new View(active, "learner");
        assertEquals(409, status(() -> ClassPageRules.requireRanking(learner, school("active", false))),
                "classement coupé par l'école");
        ClassPageRules.requireRanking(new View(clazz(null, "active"), "learner"), null);
    }

    static List<Learner> learners() {
        return List.of(new Learner(LEA, "Léa Dubois", null, "A2", "B1", 40, 8, 20, 30, false),
                new Learner(NORA, "Nora Lefèvre", null, "A2", "B1", 40, 8, 20, 12, true),
                new Learner(HUGO, "Hugo Petit", null, null, null, null, 0, 0, 30, false));
    }

    @Test
    void camaradesVusParUnEleveEtParLePersonnel() {
        View learner = new View(clazz(SCHOOL, "active"), "learner");
        List<Classmate> seen = ClassPageRules.classmates(learner, learners(), LEA);
        assertEquals(List.of("Hugo P.", "Léa Dubois"), seen.stream().map(Classmate::name).toList(),
                "Nora s'est retirée du classement : absente pour les autres élèves ; soi en nom complet");
        assertTrue(seen.stream().filter(Classmate::me).findFirst().orElseThrow().learnerId().equals(LEA));
        assertFalse(seen.stream().anyMatch(Classmate::hidden), "un élève ne voit jamais la marque");
        List<Classmate> byNora = ClassPageRules.classmates(learner, learners(), NORA);
        assertTrue(byNora.stream().anyMatch(mate -> mate.learnerId().equals(NORA)), "elle se voit toujours");
        View teacher = new View(clazz(SCHOOL, "active"), "teacher");
        List<Classmate> staff = ClassPageRules.classmates(teacher, learners(), TEACHER);
        assertEquals(3, staff.size());
        assertTrue(staff.stream().filter(mate -> mate.learnerId().equals(NORA)).findFirst().orElseThrow().hidden(),
                "le professeur voit l'élève retiré, marqué");
        assertEquals("Nora Lefèvre", staff.stream().filter(mate -> mate.learnerId().equals(NORA)).findFirst().orElseThrow().name());
    }

    @Test
    void classementSansFiltreDeNiveau() {
        List<RankRow> week = ClassPageRules.ranking(learners(), LEA, "week");
        assertEquals(List.of(1, 1), week.stream().map(RankRow::rank).toList(), "Léa et Hugo ex æquo, Nora absente");
        assertEquals(List.of("Hugo P.", "Léa D."), week.stream().map(RankRow::name).toList());
        List<RankRow> progress = ClassPageRules.ranking(learners(), NORA, "progress");
        assertEquals(List.of(LEA, NORA), progress.stream().map(RankRow::learnerId).toList(),
                "sans parcours, Hugo est écarté ; Nora se voit même retirée");
        assertTrue(progress.get(1).me());
    }

    @Test
    void assemblageDesNiveauxEtDuTravailDeLaSemaine() {
        LearningProgress.Progress lea = new LearningProgress.Progress(LEA, "B1", "A1", 8, 20, 40, "A2");
        List<Learner> learners = ClassPagesResource.assemble(List.of(LEA, HUGO), Map.of(LEA, "Léa Dubois"), Map.of(),
                Map.of(LEA, lea), Map.of(LEA, new SchoolRules.Week(2, 1, 0, 2)), Set.of(HUGO));
        assertEquals(new Learner(LEA, "Léa Dubois", null, "A2", "B1", 40, 8, 20, 27, false), learners.get(0));
        assertEquals(new Learner(HUGO, "", null, null, null, null, 0, 0, 0, true), learners.get(1));
    }

    @Test
    void niveauEnCoursLuChezApprentissage() {
        var body = new com.fasterxml.jackson.databind.ObjectMapper().createArrayNode();
        body.addObject().put("learnerId", LEA.toString()).put("targetLevel", "B1").put("startLevel", "A1")
                .put("currentLevel", "A2").put("sessionsDone", 3).put("sessionsPlanned", 9).put("progressPercent", 33);
        body.addObject().put("learnerId", NORA.toString()).put("targetLevel", "B1").put("currentLevel", "Z9");
        Map<UUID, LearningProgress.Progress> parsed = LearningProgress.parse(body);
        assertEquals("A2", parsed.get(LEA).currentLevel());
        assertEquals(null, parsed.get(NORA).currentLevel(), "niveau illisible écarté");
    }
}
