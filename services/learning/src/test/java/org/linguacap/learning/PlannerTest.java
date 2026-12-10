package org.linguacap.learning;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;
import org.linguacap.learning.Planner.Day;
import org.linguacap.learning.Planner.Item;
import org.linguacap.learning.Planner.ModuleContent;
import org.linguacap.learning.Planner.Plan;

class PlannerTest {
    private static final LocalDate MONDAY = LocalDate.of(2026, 11, 23);

    private static List<Day> everyDay(int sessions, int minutes) {
        return IntStream.rangeClosed(1, 7).mapToObj(day -> new Day(day, sessions, minutes)).toList();
    }

    private static List<Item> activities(int count, int minutes) {
        return IntStream.rangeClosed(1, count)
                .mapToObj(index -> new Item("activite-" + index, "lesson", "Activité " + index, minutes, "m")).toList();
    }

    private static List<String> order(Plan plan) {
        return plan.sessions().stream().flatMap(session -> session.items().stream()).map(Item::id).toList();
    }

    @Test
    void deuxSeancesDe45MinutesSeptJoursSurSeptDonnent10h30ParSemaine() {
        Plan plan = Planner.plan(MONDAY, MONDAY.plusDays(6), everyDay(2, 45), activities(3, 30));
        assertEquals(630, plan.capacityMinutes());
        assertEquals(1, plan.weeks().size());
        assertEquals(630, plan.weeks().get(0).availableMinutes());
        assertEquals(90, plan.weeks().get(0).plannedMinutes());
        assertTrue(plan.fits());
    }

    @Test
    void plusieursSeancesLeMemeJourOntChacuneLeurCreneau() {
        Plan plan = Planner.plan(MONDAY, MONDAY.plusDays(6), everyDay(2, 45), activities(4, 30));
        assertEquals(MONDAY, plan.sessions().get(0).date());
        assertEquals(1, plan.sessions().get(0).slot());
        assertEquals(MONDAY, plan.sessions().get(1).date());
        assertEquals(2, plan.sessions().get(1).slot());
        assertEquals(MONDAY.plusDays(1), plan.sessions().get(2).date());
        assertTrue(plan.sessions().stream().allMatch(session -> session.minutes() <= session.capacity()));
    }

    @Test
    void lOrdreDesActivitesEstToujoursConserve() {
        List<Item> items = new ArrayList<>(activities(6, 20));
        items.add(2, new Item("longue", "lesson", "Longue", 40, "m"));
        Plan plan = Planner.plan(MONDAY, MONDAY.plusDays(13), everyDay(1, 45), items);
        assertEquals(items.stream().map(Item::id).toList(), order(plan));
    }

    @Test
    void uneActivitePlusLongueQuUneSeanceOccupeUneSeanceEntiere() {
        Plan plan = Planner.plan(MONDAY, MONDAY.plusDays(6), everyDay(1, 30),
                List.of(new Item("courte", "lesson", "Courte", 10, "m"), new Item("longue", "lesson", "Longue", 50, "m")));
        assertTrue(plan.fits());
        assertEquals(List.of("courte"), plan.sessions().get(0).items().stream().map(Item::id).toList());
        assertEquals(List.of("longue"), plan.sessions().get(1).items().stream().map(Item::id).toList());
    }

    @Test
    void desCreneauxInsuffisantsSignalentLeDebordementEtDesAjustementsQuiTiennent() {
        List<Day> availability = List.of(new Day(1, 1, 30), new Day(3, 1, 30));
        LocalDate target = MONDAY.plusDays(6);
        List<Item> items = activities(6, 30);
        Plan plan = Planner.plan(MONDAY, target, availability, items);
        assertFalse(plan.fits());
        assertEquals(60, plan.capacityMinutes());
        assertEquals(180, plan.requiredMinutes());
        assertEquals(List.of("activite-3", "activite-4", "activite-5", "activite-6"),
                plan.overflow().stream().map(Item::id).toList());
        assertEquals(Set.of("minutes", "sessions", "days", "target_date"),
                Set.copyOf(plan.suggestions().stream().map(Planner.Suggestion::kind).toList()));
        for (Planner.Suggestion suggestion : plan.suggestions()) {
            assertTrue(Planner.plan(MONDAY, suggestion.targetDate(), suggestion.availability(), items).fits(),
                    "L’ajustement « " + suggestion.label() + " » fait tenir le programme");
        }
    }

    @Test
    void sansDisponibiliteToutDebordeEtUneCadenceEstProposee() {
        Plan plan = Planner.plan(MONDAY, MONDAY.plusDays(27), List.of(), activities(2, 20));
        assertEquals(0, plan.capacityMinutes());
        assertEquals(2, plan.overflow().size());
        assertEquals("days", plan.suggestions().get(0).kind());
    }

    @Test
    void lesElementsSuiventLesPrerequisEtExcluentCeQuiEstAcquisOuTermine() {
        List<ModuleContent> modules = List.of(
                new ModuleContent("courses", 1, "Faire ses courses", List.of("au-cafe"),
                        List.of(new Item("lecon-courses", "lesson", "Courses", 10, "courses"))),
                new ModuleContent("au-cafe", 2, "Au café", List.of(),
                        List.of(new Item("lecon-cafe", "lesson", "Café", 10, "au-cafe"),
                                new Item("quiz-cafe", "exercise", "Quiz café", 5, "au-cafe"))),
                new ModuleContent("saluer", 3, "Saluer", List.of(),
                        List.of(new Item("lecon-saluer", "lesson", "Saluer", 10, "saluer"))));

        List<String> all = Planner.items(modules, Set.of(), Set.of(), 10, 30, 60).stream().map(Item::id).toList();
        assertEquals(List.of("lecon-cafe", "quiz-cafe", "revision-au-cafe", "lecon-courses", "revision-courses",
                Planner.MIDTERM, "lecon-saluer", "revision-saluer", Planner.FINAL), all);

        List<String> resumed = Planner.items(modules, Set.of("saluer"), Set.of("lecon-cafe"), 10, 30, 60)
                .stream().map(Item::id).toList();
        assertEquals(List.of("quiz-cafe", "revision-au-cafe", Planner.MIDTERM, "lecon-courses", "revision-courses",
                Planner.FINAL), resumed);
    }

    @Test
    void leConstructeurHistoriqueLaisseLeNiveauEtLaSourceVides() {
        Item item = new Item("lecon", "lesson", "Leçon", 10, "m");
        assertEquals(null, item.levelCode());
        assertEquals(null, item.sourceVersionId());
        assertEquals(null, item.sourceActivityId());
        assertEquals(null, item.additionId());
        assertEquals("A2", item.withLevel("A2").levelCode());
        assertEquals("lecon", item.withLevel("A2").id());
    }

    @Test
    void unChangementDeNiveauPasseAuCreneauSuivant() {
        List<Item> items = List.of(
                new Item("a1-fin", "lesson", "Fin A1", 10, "m").withLevel("A1"),
                new Item("a2-debut", "lesson", "Début A2", 10, "m").withLevel("A2"),
                new Item("a2-suite", "lesson", "Suite A2", 10, "m").withLevel("A2"));
        Plan plan = Planner.plan(MONDAY, MONDAY.plusDays(6), everyDay(2, 45), items);
        assertTrue(plan.fits());
        assertEquals(2, plan.sessions().size());
        assertEquals(List.of("a1-fin"), plan.sessions().get(0).items().stream().map(Item::id).toList());
        assertEquals(List.of("a2-debut", "a2-suite"), plan.sessions().get(1).items().stream().map(Item::id).toList());
        // Le créneau suivant peut être la deuxième séance du même jour.
        assertEquals(MONDAY, plan.sessions().get(1).date());
        assertEquals(2, plan.sessions().get(1).slot());
    }

    @Test
    void unHorizonPlusLongPermetDePlanifierAuDelaDeTreizeMois() {
        LocalDate target = MONDAY.plusDays(800);
        List<Item> items = activities(700, 30);
        assertFalse(Planner.plan(MONDAY, target, List.of(new Day(1, 1, 30), new Day(4, 1, 30)), items).fits());
        assertTrue(Planner.plan(MONDAY, target, everyDay(1, 30), items, 900).fits());
    }

    // --- Exceptions de jour (EVO-014) ------------------------------------------------------------------------------

    @Test
    void uneExceptionRemplaceLeJourDeLaSemaineSansChangerLOrdre() {
        List<Day> weekdays = IntStream.rangeClosed(1, 5).mapToObj(day -> new Day(day, 1, 30)).toList();
        List<Item> items = activities(4, 30);
        // Mardi sans séance, samedi avec une séance de 30 minutes.
        Map<LocalDate, Day> exceptions = Map.of(MONDAY.plusDays(1), new Day(2, 0, 30), MONDAY.plusDays(5), new Day(6, 1, 30));
        Plan plan = Planner.plan(MONDAY, MONDAY.plusDays(6), weekdays, items, Planner.MAX_DAYS, exceptions);
        List<LocalDate> dates = plan.sessions().stream().map(Planner.Session::date).toList();
        assertEquals(List.of(MONDAY, MONDAY.plusDays(2), MONDAY.plusDays(3), MONDAY.plusDays(4)), dates);
        assertEquals(items.stream().map(Item::id).toList(), order(plan));
        // Capacité : 4 jours de semaine (mardi retiré) + le samedi.
        assertEquals(5 * 30, plan.capacityMinutes());
    }

    @Test
    void uneExceptionPeutDonnerPlusieursCreneauxDUneAutreDuree() {
        List<Day> mondays = List.of(new Day(1, 1, 30));
        Map<LocalDate, Day> exceptions = Map.of(MONDAY.plusDays(2), new Day(3, 2, 45));
        Plan plan = Planner.plan(MONDAY, MONDAY.plusDays(6), mondays, activities(3, 30), Planner.MAX_DAYS, exceptions);
        assertTrue(plan.fits());
        assertEquals(MONDAY, plan.sessions().get(0).date());
        assertEquals(MONDAY.plusDays(2), plan.sessions().get(1).date());
        assertEquals(45, plan.sessions().get(1).capacity());
        assertEquals(2, plan.sessions().get(2).slot());
        assertEquals(30 + 90, plan.capacityMinutes());
    }

    @Test
    void sansExceptionLeCalculEstInchange() {
        List<Item> items = activities(5, 20);
        Plan before = Planner.plan(MONDAY, MONDAY.plusDays(13), everyDay(1, 45), items);
        Plan after = Planner.plan(MONDAY, MONDAY.plusDays(13), everyDay(1, 45), items, Planner.MAX_DAYS, Map.of());
        assertEquals(before.sessions(), after.sessions());
        assertEquals(before.capacityMinutes(), after.capacityMinutes());
    }

    @Test
    void lesAjustementsProposesTiennentCompteDesExceptions() {
        List<Day> mondays = List.of(new Day(1, 1, 30));
        // Le seul lundi de la période est retiré : tout déborde, la proposition de cadence garde l'exception.
        Map<LocalDate, Day> exceptions = Map.of(MONDAY, new Day(1, 0, 30));
        Plan plan = Planner.plan(MONDAY, MONDAY.plusDays(6), mondays, activities(2, 30), Planner.MAX_DAYS, exceptions);
        assertFalse(plan.fits());
        assertEquals(2, plan.overflow().size());
        assertFalse(plan.suggestions().isEmpty());
    }
    // ----- Examens blancs au format du certificat visé (EVO-021, §6.5) -----

    private static final PathPlanner.Mocks TELC = new PathPlanner.Mocks("telc", 90, null);

    /** Dernier niveau B1 : trois modules d'une activité de 20 minutes, révisions 10, bilan 30, examen 60. */
    private static PathPlanner.Level b1(Set<String> completed, PathPlanner.Mocks mocks, String finalTitle) {
        List<ModuleContent> modules = new ArrayList<>();
        for (int index = 1; index <= 3; index++) {
            String id = "b1-m" + index;
            modules.add(new ModuleContent(id, index, "Module " + index, List.of(),
                    List.of(new Item(id + "-lecon", "lesson", "Leçon " + index, 20, id))));
        }
        return new PathPlanner.Level(2, "B1", "planned", modules, Set.of(), completed, 10, 30, 60, List.of(), Set.of(),
                List.of(), mocks, finalTitle);
    }

    private static List<String> ids(List<Item> items) {
        return items.stream().map(Item::id).toList();
    }

    @Test
    void sansCertificat_leNiveauNeChangePas_etLeCreneauFinalSAppelleExamenDeFinDeNiveau() {
        List<Item> items = PathPlanner.levelItems(b1(Set.of(), null, null));
        assertEquals(List.of("b1-m1-lecon", "revision-b1-m1", "b1-m2-lecon", "revision-b1-m2", Planner.MIDTERM,
                "b1-m3-lecon", "revision-b1-m3", Planner.FINAL), ids(items));
        assertTrue(items.stream().noneMatch(item -> CertificateRules.MOCK.equals(item.kind())));
        assertEquals("Examen de fin de niveau", items.get(items.size() - 1).title());
        Item passage = PathPlanner.levelItems(b1(Set.of(), null, Planner.PASSAGE_TITLE)).get(items.size() - 1);
        assertEquals(Planner.FINAL, passage.id());
        assertEquals("Examen de passage", passage.title());
    }

    @Test
    void deuxExamensBlancs_lePremierApresLeBilan_leSecondJusteAvantLExamenDeFinDeNiveau() {
        List<Item> items = PathPlanner.levelItems(b1(Set.of(), TELC, Planner.PASSAGE_TITLE));
        assertEquals(List.of("b1-m1-lecon", "revision-b1-m1", "b1-m2-lecon", "revision-b1-m2", Planner.MIDTERM,
                CertificateRules.FIRST_MOCK, "b1-m3-lecon", "revision-b1-m3", CertificateRules.SECOND_MOCK, Planner.FINAL),
                ids(items));
        Item first = items.get(5);
        assertEquals(CertificateRules.MOCK, first.kind());
        assertEquals("telc", first.mockFamily());
        assertEquals(90, first.minutes());
        assertEquals("B1", first.levelCode());
        assertEquals("1er examen blanc au format telc B1", first.title());
        assertEquals("2e examen blanc au format telc B1", items.get(8).title());
        assertNull(items.get(0).mockFamily());
        // Les examens blancs comptent dans la charge du niveau.
        int without = PathPlanner.levelMinutes(b1(Set.of(), null, null));
        assertEquals(without + 180, PathPlanner.levelMinutes(b1(Set.of(), TELC, null)));
    }

    @Test
    void bilanDejaFait_lePremierExamenBlancPasseEnTete_etUnExamenBlancFaitNEstPlusPlanifie() {
        List<Item> items = PathPlanner.levelItems(b1(Set.of("b1-m1-lecon", "revision-b1-m1", "b1-m2-lecon",
                "revision-b1-m2", Planner.MIDTERM), TELC, null));
        assertEquals(List.of(CertificateRules.FIRST_MOCK, "b1-m3-lecon", "revision-b1-m3", CertificateRules.SECOND_MOCK,
                Planner.FINAL), ids(items));
        List<Item> second = PathPlanner.levelItems(b1(Set.of(CertificateRules.FIRST_MOCK), TELC, null));
        assertFalse(ids(second).contains(CertificateRules.FIRST_MOCK));
        assertEquals(CertificateRules.SECOND_MOCK, second.get(second.size() - 2).id());
        List<Item> none = PathPlanner.levelItems(b1(Set.of(CertificateRules.FIRST_MOCK, CertificateRules.SECOND_MOCK),
                TELC, null));
        assertTrue(none.stream().noneMatch(item -> CertificateRules.MOCK.equals(item.kind())));
    }

    @Test
    void leSecondExamenBlancPasseApresLesAjoutsDeFinDeNiveau() {
        PathPlanner.Addition end = new PathPlanner.Addition("3f9a2c71-0000-4000-8000-000000000009", "end_of_level",
                "11111111-1111-4111-8111-111111111111", "b1-extra", "Extra",
                List.of(new PathPlanner.SourceActivity("b1-extra-quiz", "exercise", "Quiz", 15)));
        PathPlanner.Level base = b1(Set.of(), TELC, null);
        PathPlanner.Level level = new PathPlanner.Level(base.position(), base.levelCode(), base.status(), base.modules(),
                base.acquired(), base.completed(), 10, 30, 60, List.of(end), Set.of(), List.of(), TELC, null);
        List<String> ids = ids(PathPlanner.levelItems(level));
        int added = ids.indexOf(PathPlanner.additionItemId(end.id(), "b1-extra-quiz"));
        assertTrue(added >= 0);
        assertEquals(added + 1, ids.indexOf(CertificateRules.SECOND_MOCK));
        assertEquals(ids.indexOf(CertificateRules.SECOND_MOCK) + 1, ids.indexOf(Planner.FINAL));
    }

    @Test
    void sansBilan_lePremierExamenBlancSePlaceAuMilieuDuNiveau() {
        PathPlanner.Level base = b1(Set.of(), TELC, null);
        PathPlanner.Level level = new PathPlanner.Level(base.position(), base.levelCode(), base.status(), base.modules(),
                base.acquired(), base.completed(), 10, 0, 60, List.of(), Set.of(), List.of(), TELC, null);
        List<String> ids = ids(PathPlanner.levelItems(level));
        assertEquals(List.of("b1-m1-lecon", "revision-b1-m1", "b1-m2-lecon", "revision-b1-m2", CertificateRules.FIRST_MOCK,
                "b1-m3-lecon", "revision-b1-m3", CertificateRules.SECOND_MOCK, Planner.FINAL), ids);
    }

    @Test
    void avecUneSession_leSecondExamenBlancTombeAuPlusTardUneSemaineAvant() {
        // Une séance de 60 minutes par jour : sans session, le second examen blanc tombe au 5e jour (MONDAY + 4).
        List<Day> days = everyDay(1, 60);
        LocalDate target = MONDAY.plusDays(30);
        List<PathPlanner.Level> free = List.of(b1(Set.of(), TELC, null));
        PathPlanner.Result plain = PathPlanner.plan(MONDAY, target, days, free, false);
        LocalDate unconstrained = dateOf(plain, CertificateRules.SECOND_MOCK);
        // Session 10 jours après le début : le second examen blanc doit tomber au plus tard à MONDAY + 3.
        LocalDate exam = MONDAY.plusDays(10);
        PathPlanner.Mocks dated = new PathPlanner.Mocks("telc", 90, CertificateRules.secondMockDeadline(exam, MONDAY));
        assertEquals(MONDAY.plusDays(3), dated.deadline());
        PathPlanner.Result result = PathPlanner.plan(MONDAY, target, days, List.of(b1(Set.of(), dated, null)), false);
        LocalDate moved = dateOf(result, CertificateRules.SECOND_MOCK);
        assertEquals(MONDAY.plusDays(4), unconstrained);
        assertEquals(MONDAY.plusDays(3), moved);
        assertTrue(result.plan().fits());
        List<String> order = result.sessions().stream().flatMap(session -> session.items().stream()).map(Item::id).toList();
        assertTrue(order.indexOf(CertificateRules.FIRST_MOCK) < order.indexOf(CertificateRules.SECOND_MOCK));
        assertEquals(order.size() - 1, order.indexOf(Planner.FINAL));
        // Une session lointaine ne change rien à l'ordre.
        PathPlanner.Mocks far = new PathPlanner.Mocks("telc", 90, MONDAY.plusDays(60));
        PathPlanner.Result relaxed = PathPlanner.plan(MONDAY, target, days, List.of(b1(Set.of(), far, null)), false);
        assertEquals(unconstrained, dateOf(relaxed, CertificateRules.SECOND_MOCK));
    }

    @Test
    void lesElementsMockSontSerialisesEtRelusAvecLeurFamille() throws Exception {
        var mapper = new com.fasterxml.jackson.databind.ObjectMapper();
        Item mock = PathPlanner.mockItem(CertificateRules.SECOND_MOCK, TELC, "B1");
        var parsed = PathPlanner.parseItems(mapper.valueToTree(List.of(mock)), null);
        assertEquals(List.of(mock), parsed);
        assertEquals("telc", mapper.valueToTree(mock).path("mockFamily").asText());
    }

    private static LocalDate dateOf(PathPlanner.Result result, String id) {
        for (PathPlanner.PlannedSession session : result.sessions()) {
            if (session.items().stream().anyMatch(item -> id.equals(item.id()))) return session.date();
        }
        return null;
    }
}
