package org.linguacap.learning;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;
import org.linguacap.learning.PathPlanner.Addition;
import org.linguacap.learning.PathPlanner.Level;
import org.linguacap.learning.PathPlanner.Order;
import org.linguacap.learning.PathPlanner.PathSession;
import org.linguacap.learning.PathPlanner.PlannedSession;
import org.linguacap.learning.PathPlanner.Result;
import org.linguacap.learning.PathPlanner.SourceActivity;
import org.linguacap.learning.Planner.Day;
import org.linguacap.learning.Planner.Item;
import org.linguacap.learning.Planner.ModuleContent;

class PathPlannerTest {
    private static final LocalDate MONDAY = LocalDate.of(2026, 11, 23);
    private static final String ADDITION = "3f9a2c71-0000-4000-8000-000000000001";

    private static List<Day> weekdays(int sessions, int minutes) {
        return IntStream.rangeClosed(1, 5).mapToObj(day -> new Day(day, sessions, minutes)).toList();
    }

    /** Niveau de deux modules de deux activités de 20 minutes, révisions 10, bilan 30, examen blanc 60. */
    private static Level level(int position, String code, String status, Set<String> completed, List<Addition> additions) {
        String prefix = code.toLowerCase();
        List<ModuleContent> modules = List.of(
                new ModuleContent(prefix + "-saluer", 1, "Saluer " + code, List.of(), List.of(
                        new Item(prefix + "-saluer-lecon", "lesson", "Leçon", 20, prefix + "-saluer"),
                        new Item(prefix + "-saluer-quiz", "exercise", "Quiz", 20, prefix + "-saluer"))),
                new ModuleContent(prefix + "-cafe", 2, "Au café " + code, List.of(), List.of(
                        new Item(prefix + "-cafe-lecon", "lesson", "Leçon", 20, prefix + "-cafe"),
                        new Item(prefix + "-cafe-quiz", "exercise", "Quiz", 20, prefix + "-cafe"))));
        return new Level(position, code, status, modules, Set.of(), completed, 10, 30, 60, additions);
    }

    private static Addition module(String placement) {
        return new Addition(ADDITION, placement, "11111111-1111-4111-8111-111111111111", "au-cafe", "Au café (A2)",
                List.of(new SourceActivity("a2-cafe-dialog", "lesson", "Dialogue", 15),
                        new SourceActivity("a2-cafe-quiz", "exercise", "Quiz du café", 10)));
    }

    @Test
    void uneSeanceNeMelangeJamaisDeuxNiveaux() {
        List<Level> levels = List.of(level(1, "A1", "active", Set.of(), List.of()), level(2, "A2", "planned", Set.of(), List.of()));
        Result result = PathPlanner.plan(MONDAY, MONDAY.plusWeeks(20), weekdays(1, 45), levels, true);
        assertTrue(result.plan().fits());
        for (PlannedSession session : result.sessions()) {
            assertTrue(session.items().stream().allMatch(item -> session.levelCode().equals(item.levelCode())),
                    "La séance du " + session.date() + " ne contient qu'un niveau");
        }
        assertTrue(result.sessions().stream().anyMatch(session -> "A1".equals(session.levelCode())));
        assertTrue(result.sessions().stream().anyMatch(session -> "A2".equals(session.levelCode())));
        // Tous les éléments d'A1 passent avant ceux d'A2.
        List<String> order = result.sessions().stream().map(PlannedSession::levelCode).distinct().toList();
        assertEquals(List.of("A1", "A2"), order);
    }

    @Test
    void lesNiveauxTerminesSontExclusEtLesActivitesTermineesDuNiveauEnCoursAussi() {
        List<Level> levels = List.of(level(1, "A1", "completed", Set.of(), List.of()),
                level(2, "A2", "active", Set.of("a2-saluer-lecon"), List.of()));
        List<String> ids = PathPlanner.items(levels).stream().map(Item::id).toList();
        assertFalse(ids.stream().anyMatch(id -> id.startsWith("a1-")));
        assertFalse(ids.contains("a2-saluer-lecon"));
        assertEquals("a2-saluer-quiz", ids.get(0));
        assertEquals(Planner.FINAL, ids.get(ids.size() - 1));
        // 3 activités restantes + 2 révisions + bilan + examen blanc.
        assertEquals(60 + 20 + 30 + 60, PathPlanner.requiredMinutes(levels));
    }

    @Test
    void unAjoutNextPasseEnTeteDuNiveauEtUnAjoutDeFinJusteAvantLExamenBlanc() {
        String dialog = PathPlanner.additionItemId(ADDITION, "a2-cafe-dialog");
        assertEquals("ajout-3f9a2c-a2-cafe-dialog", dialog);
        assertTrue(dialog.length() <= 53);

        List<Item> next = PathPlanner.levelItems(level(1, "A1", "active", Set.of(), List.of(module("next"))));
        assertEquals(dialog, next.get(0).id());
        assertEquals("ajout-3f9a2c-a2-cafe-quiz", next.get(1).id());
        assertEquals("11111111-1111-4111-8111-111111111111", next.get(0).sourceVersionId());
        assertEquals("a2-cafe-dialog", next.get(0).sourceActivityId());
        assertEquals(ADDITION, next.get(0).additionId());
        assertEquals("A1", next.get(0).levelCode());

        List<Item> end = PathPlanner.levelItems(level(1, "A1", "active", Set.of(), List.of(module("end_of_level"))));
        int finalIndex = end.size() - 1;
        assertEquals(Planner.FINAL, end.get(finalIndex).id());
        assertEquals("ajout-3f9a2c-a2-cafe-quiz", end.get(finalIndex - 1).id());
        assertEquals(dialog, end.get(finalIndex - 2).id());

        // Une activité ajoutée déjà terminée n'est plus planifiée.
        List<Item> resumed = PathPlanner.levelItems(level(1, "A1", "active", Set.of(dialog), List.of(module("next"))));
        assertEquals("ajout-3f9a2c-a2-cafe-quiz", resumed.get(0).id());
    }

    @Test
    void lesSeancesAjouteesPortentLeTitreDuModuleSource() {
        List<Level> levels = List.of(level(1, "A1", "active", Set.of(), List.of(module("next"))));
        Result result = PathPlanner.plan(MONDAY, MONDAY.plusWeeks(10), weekdays(1, 30), levels, true);
        assertEquals("Au café (A2)", result.sessions().get(0).title());
        assertEquals("au-cafe", result.sessions().get(0).moduleId());
        assertEquals("Saluer A1", result.sessions().get(1).title());
    }

    @Test
    void lEtendueDeChaqueNiveauEtSonEcheanceSontCalculees() {
        List<Level> levels = List.of(level(1, "A1", "active", Set.of(), List.of()), level(2, "A2", "planned", Set.of(), List.of()));
        Result result = PathPlanner.plan(MONDAY, MONDAY.plusWeeks(20), weekdays(1, 60), levels, true);
        assertEquals(2, result.levels().size());
        PathPlanner.Span a1 = result.levels().get(0);
        assertEquals("A1", a1.levelCode());
        assertEquals(1, a1.stepPosition());
        assertEquals(PathPlanner.levelMinutes(levels.get(0)), a1.minutes());
        assertEquals(MONDAY.toString(), a1.firstDate());
        LocalDate end = PathPlanner.levelEnd(result.sessions(), "A1");
        assertEquals(a1.lastDate(), end.toString());
        assertTrue(LocalDate.parse(result.levels().get(1).firstDate()).isAfter(end));
        assertNull(PathPlanner.levelEnd(result.sessions(), "B1"));
    }

    @Test
    void unPlanningQuiDebordePeutProposerUnReportQuiDemandeUnAvenant() {
        List<Level> levels = List.of(level(1, "A1", "active", Set.of(), List.of()), level(2, "A2", "planned", Set.of(), List.of()));
        Result started = PathPlanner.plan(MONDAY, MONDAY.plusWeeks(1), List.of(new Day(1, 1, 30)), levels, true);
        assertFalse(started.plan().fits());
        PathPlanner.Suggestion later = started.suggestions().stream()
                .filter(suggestion -> "target_date".equals(suggestion.kind())).findFirst().orElseThrow();
        assertTrue(later.requiresAmendment());
        assertTrue(started.suggestions().stream().filter(suggestion -> !"target_date".equals(suggestion.kind()))
                .noneMatch(PathPlanner.Suggestion::requiresAmendment));
        Result draft = PathPlanner.plan(MONDAY, MONDAY.plusWeeks(1), List.of(new Day(1, 1, 30)), levels, false);
        assertTrue(draft.suggestions().stream().noneMatch(PathPlanner.Suggestion::requiresAmendment));
        // Le report proposé fait tenir tout le parcours.
        assertTrue(PathPlanner.plan(MONDAY, LocalDate.parse(later.targetDate()), List.of(new Day(1, 1, 30)), levels, true)
                .plan().fits());
    }

    @Test
    void lesNiveauxFutursSontProjetesSansIdentifiantEtVerrouilles() {
        List<Level> levels = List.of(level(1, "A1", "active", Set.of(), List.of()), level(2, "A2", "planned", Set.of(), List.of()));
        Result result = PathPlanner.plan(MONDAY, MONDAY.plusWeeks(20), weekdays(1, 45), levels, true);
        List<PathSession> locked = PathPlanner.locked(result.sessions(), "A2", 2);
        assertFalse(locked.isEmpty());
        for (PathSession session : locked) {
            assertNull(session.id());
            assertNull(session.enrollmentId());
            assertTrue(session.locked());
            assertEquals("locked", session.status());
            assertEquals("A2", session.levelCode());
            assertEquals(2, session.stepPosition());
            assertTrue(session.activities().stream().allMatch(activity -> "todo".equals(activity.status())));
        }
        assertEquals(1, locked.get(0).position());
    }

    @Test
    void uneSeanceReelleGardeSonIdentifiantEtSignaleLesActivitesAjoutees() {
        UUID sessionId = UUID.randomUUID();
        UUID enrollmentId = UUID.randomUUID();
        var summary = new CourseResource.SessionSummary(sessionId, 3, "au-cafe", "Au café", "2026-11-23T20:00+01:00",
                "planned", null, null, 25, 1, List.of(
                new CourseResource.ActivitySummary("ajout-3f9a2c-a2-cafe-dialog", 1, "lesson", "Dialogue", 15, "todo", null),
                new CourseResource.ActivitySummary("a1-cafe-quiz", 2, "exercise", "Quiz", 10, "completed",
                        "2026-11-22T10:00+01:00")));
        PathSession session = PathPlanner.actual(summary, enrollmentId, 1, "A1");
        assertEquals(sessionId, session.id());
        assertFalse(session.locked());
        assertEquals("2026-11-23", session.date());
        assertTrue(session.activities().get(0).added());
        assertFalse(session.activities().get(1).added());
    }

    @Test
    void uneRevisionRepriseDeLAncienPlanningEstCompleteeALaLecture() throws Exception {
        JsonNode legacy = new ObjectMapper().readTree("""
                [{"date":"2026-11-23","slot":1,"dueAt":"2026-11-23T20:00+01:00","title":"Saluer","moduleId":"saluer",
                  "minutes":20,"capacity":30,"items":[{"id":"lecon","kind":"lesson","title":"Leçon","minutes":20,
                  "moduleId":"saluer"}]}]
                """);
        List<PlannedSession> sessions = PathPlanner.parseSessions(legacy, "A1");
        assertEquals("A1", sessions.get(0).levelCode());
        Item item = sessions.get(0).items().get(0);
        assertEquals("A1", item.levelCode());
        assertNull(item.sourceVersionId());
        assertNull(item.additionId());
        assertEquals(1, PathPlanner.spans(sessions, java.util.Map.of("A1", 1)).get(0).sessionCount());
    }
    // --- Modifications du professeur (EVO-014) --------------------------------------------------------------------

    private static Level adjusted(Set<String> skipped, List<Order> orders, List<Addition> additions) {
        Level base = level(1, "A1", "active", Set.of(), additions);
        return new Level(base.position(), base.levelCode(), base.status(), base.modules(), base.acquired(),
                base.completed(), base.reviewMinutes(), base.midtermMinutes(), base.finalMinutes(), base.additions(),
                skipped, orders);
    }

    private static List<String> ids(Level level) {
        return PathPlanner.levelItems(level).stream().map(Item::id).toList();
    }

    private static final List<String> BASE = List.of("a1-saluer-lecon", "a1-saluer-quiz", "revision-a1-saluer",
            Planner.MIDTERM, "a1-cafe-lecon", "a1-cafe-quiz", "revision-a1-cafe", Planner.FINAL);

    @Test
    void sansModificationLaListeDuNiveauEstInchangee() {
        assertEquals(BASE, ids(adjusted(Set.of(), List.of(), List.of())));
        assertEquals(ids(level(1, "A1", "active", Set.of(), List.of())), BASE);
    }

    @Test
    void uneActiviteRetireeSortDuNiveauCommeUneActiviteTerminee() {
        Level level = adjusted(Set.of("a1-saluer-quiz"), List.of(), List.of());
        assertFalse(ids(level).contains("a1-saluer-quiz"));
        assertEquals(PathPlanner.levelMinutes(adjusted(Set.of(), List.of(), List.of())) - 20, PathPlanner.levelMinutes(level));
        // Un module dont toutes les activités sont retirées n'a plus de révision.
        Level empty = adjusted(Set.of("a1-cafe-lecon", "a1-cafe-quiz"), List.of(), List.of());
        assertFalse(ids(empty).contains("revision-a1-cafe"));
        assertEquals(Planner.FINAL, ids(empty).get(ids(empty).size() - 1));
    }

    @Test
    void unNouvelOrdrePlaceLActiviteJusteAvantLaReferenceOuEnTete() {
        List<String> before = ids(adjusted(Set.of(), List.of(new Order("a1-cafe-quiz", null, "a1-saluer-quiz")), List.of()));
        assertEquals(List.of("a1-saluer-lecon", "a1-cafe-quiz", "a1-saluer-quiz", "revision-a1-saluer", Planner.MIDTERM,
                "a1-cafe-lecon", "revision-a1-cafe", Planner.FINAL), before);
        List<String> head = ids(adjusted(Set.of(), List.of(new Order("a1-cafe-lecon", null, null)), List.of()));
        assertEquals("a1-cafe-lecon", head.get(0));
        assertEquals(BASE.size(), head.size());
        // Référence terminée ou retirée : en tête des éléments restants.
        List<String> gone = ids(adjusted(Set.of("a1-saluer-lecon"),
                List.of(new Order("a1-cafe-quiz", null, "a1-saluer-lecon")), List.of()));
        assertEquals("a1-cafe-quiz", gone.get(0));
        // Les ordres s'appliquent dans l'ordre où ils ont été décidés.
        List<String> twice = ids(adjusted(Set.of(), List.of(new Order("a1-cafe-quiz", null, null),
                new Order("a1-cafe-lecon", null, null)), List.of()));
        assertEquals(List.of("a1-cafe-lecon", "a1-cafe-quiz"), twice.subList(0, 2));
    }

    @Test
    void unModuleEntierSeDeplaceAvecSaRevisionMaisJamaisLeBilanNiLExamen() {
        List<String> moved = ids(adjusted(Set.of(), List.of(new Order(null, "a1-cafe", "a1-saluer-lecon")), List.of()));
        assertEquals(List.of("a1-cafe-lecon", "a1-cafe-quiz", "revision-a1-cafe", "a1-saluer-lecon", "a1-saluer-quiz",
                "revision-a1-saluer", Planner.MIDTERM, Planner.FINAL), moved);
        assertEquals(BASE, ids(adjusted(Set.of(), List.of(new Order(Planner.FINAL, null, null),
                new Order(Planner.MIDTERM, null, "a1-saluer-lecon")), List.of())));
        // Un ordre dont l'élément n'est plus à planifier ne change rien.
        assertEquals(BASE.subList(1, BASE.size()), ids(adjusted(Set.of("a1-saluer-lecon"),
                List.of(new Order("a1-saluer-lecon", null, "a1-cafe-quiz")), List.of())));
    }

    @Test
    void unAjoutDansUneSeancePasseJusteAvantSonActiviteSinonEnTete() {
        Addition before = new Addition(ADDITION, "before", "11111111-1111-4111-8111-111111111111", "au-cafe",
                "Au café (A2)", List.of(new SourceActivity("a2-cafe-dialog", "lesson", "Dialogue", 15)), "a1-cafe-lecon",
                null);
        String dialog = PathPlanner.additionItemId(ADDITION, "a2-cafe-dialog");
        List<String> placed = ids(adjusted(Set.of(), List.of(), List.of(before)));
        assertEquals(placed.indexOf("a1-cafe-lecon") - 1, placed.indexOf(dialog));
        assertEquals(BASE.size() + 1, placed.size());
        // Activité de référence terminée : l'ajout passe en tête, après les ajouts « next ».
        Level done = new Level(1, "A1", "active", adjusted(Set.of(), List.of(), List.of()).modules(), Set.of(),
                Set.of("a1-cafe-lecon"), 10, 30, 60, List.of(module("next"), before));
        List<String> fallback = ids(done);
        assertEquals(PathPlanner.additionItemId(ADDITION, "a2-cafe-quiz"), fallback.get(1));
        assertEquals(dialog, fallback.get(0));
        // Un nouvel ordre peut ensuite déplacer l'activité ajoutée.
        List<String> reordered = ids(adjusted(Set.of(), List.of(new Order(dialog, null, null)), List.of(before)));
        assertEquals(dialog, reordered.get(0));
    }

    @Test
    void uneRessourceDuProfesseurEstUneActiviteDeGenreRessource() {
        String resourceId = "22222222-2222-4222-8222-222222222222";
        Addition resource = new Addition(ADDITION, "before", null, null, "Fiche de vocabulaire",
                List.of(new SourceActivity(PathPlanner.RESOURCE_ACTIVITY, PathPlanner.RESOURCE, "Fiche de vocabulaire", 15)),
                "a1-saluer-lecon", resourceId);
        Level level = adjusted(Set.of(), List.of(), List.of(resource));
        Item item = PathPlanner.levelItems(level).get(0);
        assertEquals("ajout-3f9a2c-ressource", item.id());
        assertEquals(PathPlanner.RESOURCE, item.kind());
        assertEquals(resourceId, item.resourceId());
        assertNull(item.sourceVersionId());
        assertNull(item.moduleId());
        assertEquals("Fiche de vocabulaire", PathPlanner.activityTitles(level).get("ajout-3f9a2c-ressource"));
        // La ressource ne donne ni son titre ni son module à la séance ; seule, la séance prend le module « ressource ».
        Result result = PathPlanner.plan(MONDAY, MONDAY.plusWeeks(10), weekdays(1, 40), List.of(level), true);
        assertEquals("Saluer A1", result.sessions().get(0).title());
        assertEquals("a1-saluer", result.sessions().get(0).moduleId());
        Result alone = PathPlanner.plan(MONDAY, MONDAY.plusWeeks(10), weekdays(1, 15), List.of(level), true);
        assertEquals(PathPlanner.RESOURCE_ACTIVITY, alone.sessions().get(0).moduleId());
        assertEquals("Fiche de vocabulaire", alone.sessions().get(0).title());
        // La ressource survit à la sauvegarde du planning (éléments relus depuis le plan JSON).
        JsonNode stored = new ObjectMapper().valueToTree(alone.sessions().get(0).items());
        assertEquals(resourceId, PathPlanner.parseItems(stored, "A1").get(0).resourceId());
    }

    @Test
    void unOrdreQuiPasseAvantUnPrerequisNonAcquisEstDetecte() {
        List<ModuleContent> modules = List.of(
                new ModuleContent("a1-saluer", 1, "Saluer", List.of(), List.of(
                        new Item("a1-saluer-lecon", "lesson", "Leçon", 20, "a1-saluer"))),
                new ModuleContent("a1-cafe", 2, "Au café", List.of("a1-saluer"), List.of(
                        new Item("a1-cafe-lecon", "lesson", "Leçon", 20, "a1-cafe"))));
        Level level = new Level(1, "A1", "active", modules, Set.of(), Set.of(), 10, 30, 60, List.of());
        List<Item> items = PathPlanner.levelItems(level);
        assertTrue(PathPlanner.prerequisiteBreaks(level, items).isEmpty());
        Level changed = new Level(1, "A1", "active", modules, Set.of(), Set.of(), 10, 30, 60, List.of(), Set.of(),
                List.of(new Order("a1-cafe-lecon", null, null)));
        Set<String> breaks = PathPlanner.prerequisiteBreaks(changed, PathPlanner.levelItems(changed));
        assertEquals(Set.of("a1-cafe<a1-saluer"), breaks);
        String refusal = AdjustmentRules.orderRefusal(Set.of(), breaks, Map.of("a1-cafe", "Au café", "a1-saluer", "Saluer"));
        assertTrue(refusal.contains("« Au café » s’appuie sur « Saluer »"));
        // Prérequis acquis : l'ordre est libre.
        Level acquired = new Level(1, "A1", "active", modules, Set.of("a1-saluer"), Set.of(), 10, 30, 60, List.of(),
                Set.of(), List.of(new Order("a1-cafe-lecon", null, null)));
        assertTrue(PathPlanner.prerequisiteBreaks(acquired, PathPlanner.levelItems(acquired)).isEmpty());
    }

    @Test
    void lePlanningDuParcoursSuitLesExceptionsDeJour() {
        List<Level> levels = List.of(level(1, "A1", "active", Set.of(), List.of()));
        List<Day> mondayTuesday = List.of(new Day(1, 1, 60), new Day(2, 1, 60));
        Result plain = PathPlanner.plan(MONDAY, MONDAY.plusWeeks(10), mondayTuesday, levels, true);
        assertEquals(MONDAY, plain.sessions().get(0).date());
        // La séance du lundi passe au samedi (déplacement : lundi sans séance, samedi avec une séance de 60 minutes).
        Map<LocalDate, Day> moved = Map.of(MONDAY, new Day(1, 0, 60), MONDAY.plusDays(5), new Day(6, 1, 60));
        Result result = PathPlanner.plan(MONDAY, MONDAY.plusWeeks(10), mondayTuesday, levels, true, moved);
        assertEquals(MONDAY.plusDays(1), result.sessions().get(0).date());
        assertEquals(MONDAY.plusDays(5), result.sessions().get(1).date());
        assertEquals(plain.sessions().size(), result.sessions().size());
        // L'ordre des contenus est conservé (Q5).
        assertEquals(plain.sessions().stream().flatMap(session -> session.items().stream()).map(Item::id).toList(),
                result.sessions().stream().flatMap(session -> session.items().stream()).map(Item::id).toList());
    }

    @Test
    void uneSeanceReelleModifieeLeReste() {
        var summary = new CourseResource.SessionSummary(UUID.randomUUID(), 1, "a1-cafe", "Au café", "2026-11-23T20:00+01:00",
                "planned", null, null, 20, 1, List.of(new CourseResource.ActivitySummary("a1-cafe-lecon", 1, "lesson",
                "Leçon", 20, "todo", null, false)), true);
        PathSession session = PathPlanner.actual(summary, UUID.randomUUID(), 1, "A1");
        assertTrue(session.modified());
        assertFalse(session.withModified(false).modified());
        List<PathSession> locked = PathPlanner.locked(PathPlanner.plan(MONDAY, MONDAY.plusWeeks(10), weekdays(1, 60),
                List.of(level(1, "A1", "planned", Set.of(), List.of())), true).sessions(), "A1", 1);
        assertFalse(locked.get(0).modified());
    }
}
