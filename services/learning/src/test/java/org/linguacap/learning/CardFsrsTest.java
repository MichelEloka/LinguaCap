package org.linguacap.learning;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.ws.rs.WebApplicationException;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.learning.CardFsrs.LogStep;
import org.linguacap.learning.CardFsrs.Memory;
import org.linguacap.learning.CardRules.CardRow;
import org.linguacap.learning.CardRules.FsrsReview;
import org.linguacap.learning.CardRules.Settings;

/**
 * FSRS-4.5 des cartes (EVO-124) : formules figées sur des vecteurs de référence calculés indépendamment
 * (.travail/fsrs-reference.py du lot B), monotonie des intervalles, bornes, déterminisme, rejeu du journal égal à la
 * révision pas à pas, conversion sans changement d'échéance ; réglages personnels, séance minutée et ordre de la file.
 */
class CardFsrsTest {
    private static final UUID CARD = UUID.fromString("3f2a1c4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b");
    private static final Instant NOW = Instant.parse("2026-11-25T09:00:00Z");
    private static final double EPSILON = 1e-9;

    private static CardRow card(String state, int step, int interval, int reps, OffsetDateTime last, Memory memory) {
        return new CardRow(CARD, "de", "lexicon", "A1/a1-hallo/hallo", "meaning", state, null, step, interval, 250, reps,
                0, CardRules.NEW.equals(state) ? null : CardRules.utc(NOW), last, CardRules.utc(NOW.minus(Duration.ofDays(30))),
                memory == null ? null : memory.stability(), memory == null ? null : memory.difficulty(),
                memory == null ? CardRules.SM2 : CardRules.FSRS);
    }

    private static CardRow fresh() {
        return card(CardRules.NEW, 0, 0, 0, null, null);
    }

    @Test
    void laProbabiliteVautNeufDixiemesAuBoutDeLaStabiliteEtLIntervalleEnDecoule() {
        for (double stability : new double[] {1, 3.7, 50}) {
            assertEquals(0.9, CardFsrs.retrievability(stability, stability), EPSILON);
            assertEquals(stability, CardFsrs.interval(0.9, stability), 1e-9);
        }
        assertEquals(23.98026315789473, CardFsrs.interval(0.8, 10), 1e-9);
        assertEquals(24, CardFsrs.days(0.8, 10));
        assertEquals(1, CardFsrs.retrievability(0, 5), EPSILON, "aussitôt après la note");
    }

    @Test
    void premiereNoteEtRevisionsSuiventLesValeursDeReference() {
        assertEquals(new Memory(0.4872, 7.621), CardFsrs.initial(1));
        assertEquals(new Memory(1.4003, 6.392), CardFsrs.initial(2));
        assertEquals(new Memory(3.7145, 5.162), CardFsrs.initial(3));
        assertEquals(new Memory(13.8206, 3.932), CardFsrs.initial(4));
        Memory good = CardFsrs.initial(3);
        assertEquals(new Memory(1.4332, 6.901), CardFsrs.review(good, 1, 4));
        assertEquals(new Memory(6.2349, 6.032), CardFsrs.review(good, 2, 4));
        assertEquals(new Memory(14.8077, 5.162), CardFsrs.review(good, 3, 4), "S = 3,7 et D = 5,16 : environ 15 jours");
        assertEquals(new Memory(35.6131, 4.292), CardFsrs.review(good, 4, 4));
        Memory sequence = CardFsrs.review(CardFsrs.review(CardFsrs.review(good, 3, 4), 2, 15), 1, 11);
        assertEquals(new Memory(3.5615, 7.744), sequence);
        assertEquals(15, CardFsrs.days(0.9, 14.8077));
        assertEquals(9, CardFsrs.days(0.8, 3.7145), "exigence légère : plus long");
        assertEquals(2, CardFsrs.days(0.95, 3.7145), "exigence forte : plus court");
    }

    @Test
    void lOubliNeDepassePasLaStabiliteEtLaDifficulteResteBornee() {
        Memory memory = CardFsrs.initial(3);
        for (int index = 0; index < 40; index++) {
            Memory lapsed = CardFsrs.review(memory, 1, index % 7);
            assertTrue(lapsed.stability() <= memory.stability() + EPSILON, "oubli ≤ S");
            assertTrue(lapsed.difficulty() >= 1 && lapsed.difficulty() <= 10);
            memory = lapsed;
        }
        assertEquals(10, memory.difficulty(), 0.05, "oublis répétés : difficulté au plafond");
        Memory easy = CardFsrs.initial(4);
        for (int index = 0; index < 40; index++) easy = CardFsrs.review(easy, 4, 1);
        assertEquals(1, easy.difficulty(), 0.05, "« Facile » répété : difficulté au plancher");
        assertTrue(easy.stability() <= CardFsrs.MAX_STABILITY);
    }

    @Test
    void uneCarteNouvelleGardeSesEtapesPuisSortAvecQuatreJours() {
        FsrsReview first = CardRules.fsrsReview(fresh(), null, "good", NOW, 0.9);
        assertEquals(CardRules.LEARNING, first.schedule().state());
        assertEquals(1, first.schedule().step());
        assertEquals(CardRules.utc(NOW.plus(Duration.ofMinutes(10))), first.schedule().dueAt());
        assertEquals(CardFsrs.initial(3), first.memory());
        CardRow stepped = card(CardRules.LEARNING, 1, 0, 1, CardRules.utc(NOW), first.memory());
        FsrsReview graduated = CardRules.fsrsReview(stepped, first.memory(), "good", NOW.plus(Duration.ofMinutes(11)), 0.9);
        assertEquals(CardRules.REVIEW, graduated.schedule().state());
        assertEquals(4, graduated.schedule().intervalDays(), "« Bien » sur une carte nouvelle : environ 4 jours");
        assertEquals(first.memory(), graduated.memory(), "notes du même jour : S et D inchangés");
        FsrsReview easy = CardRules.fsrsReview(fresh(), null, "easy", NOW, 0.9);
        assertEquals(14, easy.schedule().intervalDays());
        assertEquals(CardFsrs.initial(4), easy.memory());
        FsrsReview again = CardRules.fsrsReview(fresh(), null, "again", NOW, 0.9);
        assertEquals(CardRules.utc(NOW.plus(Duration.ofMinutes(1))), again.schedule().dueAt());
        assertEquals(5, CardRules.fsrsReview(stepped, first.memory(), "easy", NOW, 0.9).schedule().intervalDays(),
                "« Facile » en étape : un jour de plus que « Bien »");
    }

    @Test
    void enRevisionLesIntervallesSontOrdonnesEtBornes() {
        Memory memory = CardFsrs.initial(3);
        CardRow due = card(CardRules.REVIEW, 0, 4, 2, CardRules.utc(NOW.minus(Duration.ofDays(4))), memory);
        int hard = CardRules.fsrsReview(due, memory, "hard", NOW, 0.9).schedule().intervalDays();
        int good = CardRules.fsrsReview(due, memory, "good", NOW, 0.9).schedule().intervalDays();
        int easy = CardRules.fsrsReview(due, memory, "easy", NOW, 0.9).schedule().intervalDays();
        // Valeurs de référence 6, 15 et 36 jours, dispersées comme SM-2 (±5 %, sans effet sous 10 jours).
        assertEquals(6, hard);
        assertEquals(CardRules.spread(15, 1, CARD, 3), good);
        assertEquals(CardRules.spread(36, 1, CARD, 3), easy);
        assertTrue(hard <= good - 1 && easy >= good + 1, "Difficile ≤ Bien − 1, Facile ≥ Bien + 1");
        FsrsReview again = CardRules.fsrsReview(due, memory, "again", NOW, 0.9);
        assertEquals(CardRules.RELEARNING, again.schedule().state());
        assertEquals(1, again.schedule().lapses());
        assertEquals(0.893, again.retrievability(), 1e-9);
        assertTrue(again.memory().stability() <= memory.stability());
        Memory strong = new Memory(900, 2);
        CardRow old = card(CardRules.REVIEW, 0, 300, 9, CardRules.utc(NOW.minus(Duration.ofDays(300))), strong);
        for (String grade : List.of("hard", "good", "easy")) {
            assertEquals(365, CardRules.fsrsReview(old, strong, grade, NOW, 0.9).schedule().intervalDays(), grade);
        }
        assertEquals(List.of(3, 4, 5), List.of(CardRules.ordered(3, 3, 3)[0], CardRules.ordered(3, 3, 3)[1],
                CardRules.ordered(3, 3, 3)[2]));
        FsrsReview once = CardRules.fsrsReview(due, memory, "good", NOW, 0.9);
        FsrsReview twice = CardRules.fsrsReview(due, memory, "good", NOW, 0.9);
        assertEquals(once, twice, "déterministe");
    }

    @Test
    void leRejeuDuJournalEgaleLaRevisionPasAPas() {
        String[] grades = {"good", "good", "good", "hard", "again", "good", "easy", "good"};
        long[] gaps = {0, 1, 4 * 24 * 60, 15 * 24 * 60, 11 * 24 * 60, 15, 3 * 24 * 60, 9 * 24 * 60};
        CardRow current = fresh();
        Memory memory = null;
        Instant at = NOW;
        List<LogStep> logs = new ArrayList<>();
        for (int index = 0; index < grades.length; index++) {
            at = at.plus(Duration.ofMinutes(gaps[index]));
            FsrsReview reviewed = CardRules.fsrsReview(current, memory, grades[index], at, 0.9);
            logs.add(new LogStep(grades[index], current.state(), CardRules.utc(at)));
            memory = reviewed.memory();
            current = current.with(reviewed.schedule(), CardRules.utc(at), memory, CardRules.FSRS);
        }
        assertEquals(memory, CardFsrs.replay(logs));
        assertEquals(memory, current.memory());
        assertNull(CardFsrs.replay(List.of()));
    }

    @Test
    void laConversionNeChangePasLEcheanceEtSeRejoueALIdentique() {
        CardRow sm2 = new CardRow(CARD, "de", "lexicon", "A1/a1-hallo/hallo", "meaning", CardRules.REVIEW, null, 0, 20, 250,
                6, 1, CardRules.dayStart(LocalDate.of(2026, 12, 3)), CardRules.utc(NOW), CardRules.utc(NOW));
        Memory estimated = CardRules.convert(sm2, List.of());
        assertEquals(new Memory(20, 5.184), estimated, "S = intervalle, D = 9 − 3,18·(facilité − 1,30)");
        CardRow converted = sm2.converted(estimated);
        assertEquals(sm2.dueAt(), converted.dueAt(), "échéance inchangée");
        assertEquals(sm2.intervalDays(), converted.intervalDays());
        assertEquals(CardRules.FSRS, converted.scheduler());
        assertEquals(estimated, converted.memory());
        assertEquals(converted, converted.converted(converted.memory()), "conversion idempotente");
        CardRow learning = new CardRow(CARD, "de", "lexicon", "A1/a1-hallo/hallo", "meaning", CardRules.LEARNING, null, 1, 0,
                250, 1, 0, CardRules.utc(NOW), CardRules.utc(NOW), CardRules.utc(NOW));
        assertEquals(CardFsrs.initial(3), CardRules.convert(learning, List.of()));
        assertNull(CardRules.convert(fresh(), List.of()), "carte nouvelle : rien à convertir");
        List<LogStep> logs = List.of(new LogStep("good", CardRules.NEW, CardRules.utc(NOW)),
                new LogStep("good", CardRules.LEARNING, CardRules.utc(NOW.plusSeconds(600))),
                new LogStep("good", CardRules.REVIEW, CardRules.utc(NOW.plus(Duration.ofDays(4)))));
        assertEquals(new Memory(14.8077, 5.162), CardRules.convert(sm2, logs), "journal rejoué plutôt qu'estimé");
        assertEquals(1, CardFsrs.estimate(CardRules.REVIEW, 0, 130, 3).stability(), EPSILON, "au moins un jour");
        assertEquals(10, CardFsrs.estimate(CardRules.REVIEW, 5, 0, 3).difficulty(), EPSILON, "D bornée");
    }

    @Test
    void lAperçuDesNotesSuitFsrsEtSonExigence() {
        Memory memory = CardFsrs.initial(3);
        CardRow due = card(CardRules.REVIEW, 0, 4, 2, CardRules.utc(NOW.minus(Duration.ofDays(4))), memory);
        CardResource.CardOutcomes fsrs = CardDeck.outcomes(due, NOW, CardRules.FSRS, 0.9);
        int good = CardRules.spread(15, 1, CARD, 3);
        assertEquals(good, fsrs.good().intervalDays());
        assertTrue(CardDeck.outcomes(due, NOW, CardRules.FSRS, 0.95).good().intervalDays() < good, "exigeante : plus tôt");
        assertEquals(CardDeck.outcomes(due, NOW).good().intervalDays(),
                CardRules.review(due.schedule(), "good", CARD, NOW).intervalDays(), "SM-2 : règles d'avant");
    }

    // --- Réglages personnels, séance minutée, ordre de la file -----------------------------------------------------

    private static final ObjectMapper JSON = new ObjectMapper();

    private static Settings update(Settings current, String body) throws Exception {
        return CardRules.update(current, JSON.readTree(body));
    }

    private static int status(org.junit.jupiter.api.function.Executable action) {
        return assertThrows(WebApplicationException.class, action).getResponse().getStatus();
    }

    @Test
    void lesReglagesAjoutesSontFacultatifsEtValides() throws Exception {
        Settings base = new Settings(10, 80, List.of("meaning", "gender"));
        assertEquals(base, update(base, "{}"), "rien d'envoyé : rien ne change");
        Settings changed = update(base, "{\"sessionMinutes\":15,\"reviewOrder\":\"level\",\"newPosition\":\"mixed\","
                + "\"newOrder\":\"random\",\"retention\":0.95,\"reminderEnabled\":false,\"reminderHour\":7,"
                + "\"autoplayAudio\":false,\"showExamples\":false}");
        assertEquals(new Settings(10, 80, List.of("meaning", "gender"), 15, "level", "mixed", "random", 0.95, false, 7,
                false, false), changed);
        assertNull(update(changed, "{\"sessionMinutes\":null}").sessionMinutes(), "null : sans limite");
        assertEquals(15, update(changed, "{\"newPerDay\":12}").sessionMinutes(), "champ absent gardé");
        for (String refused : List.of("{\"sessionMinutes\":4}", "{\"sessionMinutes\":61}", "{\"reviewOrder\":\"oldest\"}",
                "{\"newPosition\":\"middle\"}", "{\"newOrder\":\"alpha\"}", "{\"retention\":0.7}", "{\"retention\":\"0.9\"}",
                "{\"reminderHour\":6}", "{\"reminderHour\":22}", "{\"reminderEnabled\":\"oui\"}", "{\"color\":\"red\"}",
                "{\"newPerDay\":31}", "{\"facets\":[]}")) {
            assertEquals(400, status(() -> update(base, refused)), refused);
        }
    }

    @Test
    void laSeanceMinuteeDonneLeNombreDeCartes() {
        assertNull(CardRules.session(null, List.of(4000)));
        assertEquals(new CardRules.SessionPlan(10, 50), CardRules.session(10, List.of()), "12 s par carte, 50 au plus");
        assertEquals(new CardRules.SessionPlan(5, 30), CardRules.session(5, List.of(9000, 10000, 11000)));
        assertEquals(new CardRules.SessionPlan(5, 5), CardRules.session(5, List.of(120_000)), "5 cartes au moins");
        assertEquals(new CardRules.SessionPlan(5, 25), CardRules.session(5, List.of(10000, 14000)), "médiane paire");
    }

    @Test
    void laPlaceDesNouvellesCartesEtLOrdreDesRevisionsSontAppliques() {
        List<CardRow> cards = new ArrayList<>();
        for (int index = 0; index < 4; index++) {
            cards.add(new CardRow(new UUID(1, index), "de", "lexicon", (index % 2 == 0 ? "A2" : "A1") + "/m/r" + index,
                    "meaning", CardRules.REVIEW, null, 0, 3, 250, 3, 0, CardRules.utc(NOW.minus(Duration.ofHours(4 - index))),
                    CardRules.utc(NOW.minus(Duration.ofDays(3))), CardRules.utc(NOW)));
            cards.add(new CardRow(new UUID(2, index), "de", "lexicon", "A1/m/n" + index, "meaning", CardRules.NEW, null, 0,
                    0, 250, 0, 0, null, null, CardRules.utc(NOW)));
        }
        Settings after = new Settings(10, 80, CardRules.FACETS);
        List<CardRow> plain = CardRules.plan(cards, Map.of(), List.of(), after, NOW, null).cards();
        assertEquals(CardRules.REVIEW, plain.get(0).state());
        assertEquals(CardRules.NEW, plain.get(7).state());
        Settings before = new Settings(10, 80, CardRules.FACETS, null, "due", "before", "course", 0.9, true, 18, true, true);
        assertEquals(CardRules.NEW, CardRules.plan(cards, Map.of(), List.of(), before, NOW, null).cards().get(0).state());
        Settings mixed = new Settings(10, 80, CardRules.FACETS, null, "due", "mixed", "course", 0.9, true, 18, true, true);
        List<String> states = CardRules.plan(cards, Map.of(), List.of(), mixed, NOW, null).cards().stream()
                .map(CardRow::state).toList();
        assertEquals(List.of("review", "new", "review", "new", "review", "new", "review", "new"), states);
        Settings level = new Settings(10, 80, CardRules.FACETS, null, "level", "after", "course", 0.9, true, 18, true, true);
        List<CardRow> byLevel = CardRules.plan(cards, Map.of(), List.of(), level, NOW, null).cards();
        assertEquals("A1", CardRules.levelOf(byLevel.get(0).sourceKind(), byLevel.get(0).sourceRef()));
        Settings random = new Settings(10, 80, CardRules.FACETS, null, "random", "after", "random", 0.9, true, 18, true, true);
        assertEquals(CardRules.plan(cards, Map.of(), List.of(), random, NOW, null).cards(),
                CardRules.plan(cards, Map.of(), List.of(), random, NOW.plusSeconds(60), null).cards(), "même ordre le même jour");
    }
}
