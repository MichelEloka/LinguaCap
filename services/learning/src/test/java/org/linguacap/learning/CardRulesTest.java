package org.linguacap.learning;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import jakarta.ws.rs.WebApplicationException;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Predicate;
import org.junit.jupiter.api.Test;
import org.linguacap.learning.CardRules.Access;
import org.linguacap.learning.CardRules.AudioRef;
import org.linguacap.learning.CardRules.CardRow;
import org.linguacap.learning.CardRules.Content;
import org.linguacap.learning.CardRules.Plan;
import org.linguacap.learning.CardRules.Reconciliation;
import org.linguacap.learning.CardRules.Schedule;
import org.linguacap.learning.CardRules.Settings;
import org.linguacap.learning.CardRules.Sources;
import org.linguacap.learning.CardRules.Summary;
import org.linguacap.learning.CardRules.TodayLog;

class CardRulesTest {
    /** 25 novembre 2026, 10 h à Paris (UTC+1). */
    private static final Instant NOW = Instant.parse("2026-11-25T09:00:00Z");
    private static final UUID CARD = UUID.fromString("3f2a1c4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b");
    private static final Settings DEFAULTS = new Settings(10, 80, CardRules.FACETS);

    private static Schedule fresh() {
        return new Schedule(CardRules.NEW, 0, 0, CardRules.EASE_START, 0, 0, null);
    }

    private static Schedule inReview(int interval, int ease) {
        return new Schedule(CardRules.REVIEW, 0, interval, ease, 5, 0, CardRules.dayStart(LocalDate.of(2026, 11, 25)));
    }

    private static int status(Runnable action) {
        return assertThrows(WebApplicationException.class, action::run).getResponse().getStatus();
    }

    // --- Chaque note -------------------------------------------------------------------------------------------

    @Test
    void nouvelleCarteChaqueNote() {
        Schedule again = CardRules.review(fresh(), "again", CARD, NOW);
        assertEquals(CardRules.LEARNING, again.state());
        assertEquals(0, again.step());
        assertEquals(NOW.plus(Duration.ofMinutes(1)), again.dueAt().toInstant(), "À revoir : première étape, 1 min");
        assertEquals(1, again.reps());

        Schedule hard = CardRules.review(fresh(), "hard", CARD, NOW);
        assertEquals(CardRules.LEARNING, hard.state());
        assertEquals(0, hard.step());
        assertEquals(NOW.plus(Duration.ofMinutes(1)), hard.dueAt().toInstant(), "Difficile : l'étape est refaite");

        Schedule good = CardRules.review(fresh(), "good", CARD, NOW);
        assertEquals(CardRules.LEARNING, good.state());
        assertEquals(1, good.step(), "Bien : étape suivante");
        assertEquals(NOW.plus(Duration.ofMinutes(10)), good.dueAt().toInstant());
        assertEquals(0, good.intervalDays());

        Schedule easy = CardRules.review(fresh(), "easy", CARD, NOW);
        assertEquals(CardRules.REVIEW, easy.state());
        assertEquals(4, easy.intervalDays(), "Facile : 4 jours");
        assertEquals(OffsetDateTime.parse("2026-11-28T23:00Z"), easy.dueAt(), "minuit à Paris le 29 novembre");
        assertEquals(CardRules.EASE_START, easy.ease());
    }

    @Test
    void carteEnEtapeChaqueNote() {
        Schedule step1 = CardRules.review(fresh(), "good", CARD, NOW);
        Instant later = NOW.plus(Duration.ofMinutes(11));
        Schedule graduated = CardRules.review(step1, "good", CARD, later);
        assertEquals(CardRules.REVIEW, graduated.state());
        assertEquals(1, graduated.intervalDays(), "Bien à la dernière étape : 1 jour");
        assertEquals(OffsetDateTime.parse("2026-11-25T23:00Z"), graduated.dueAt(), "minuit à Paris le lendemain");
        assertEquals(2, graduated.reps());

        Schedule back = CardRules.review(step1, "again", CARD, later);
        assertEquals(CardRules.LEARNING, back.state());
        assertEquals(0, back.step());
        assertEquals(later.plus(Duration.ofMinutes(1)), back.dueAt().toInstant());

        Schedule stay = CardRules.review(step1, "hard", CARD, later);
        assertEquals(1, stay.step());
        assertEquals(later.plus(Duration.ofMinutes(10)), stay.dueAt().toInstant());

        Schedule easy = CardRules.review(step1, "easy", CARD, later);
        assertEquals(4, easy.intervalDays());
    }

    @Test
    void carteEnRevisionChaqueNote() {
        Schedule card = inReview(10, 250);
        Schedule again = CardRules.review(card, "again", CARD, NOW);
        assertEquals(CardRules.RELEARNING, again.state());
        assertEquals(230, again.ease(), "facilité − 0,20");
        assertEquals(1, again.lapses());
        assertEquals(3, again.intervalDays(), "intervalle × 0,3");
        assertEquals(NOW.plus(Duration.ofMinutes(10)), again.dueAt().toInstant(), "étape de 10 min");

        Schedule hard = CardRules.review(card, "hard", CARD, NOW);
        assertEquals(CardRules.REVIEW, hard.state());
        assertEquals(235, hard.ease(), "facilité − 0,15");
        assertEquals(CardRules.spread(12, 11, CARD, 6), hard.intervalDays());
        assertTrue(hard.intervalDays() >= 11 && hard.intervalDays() <= 13, "× 1,2 dispersé");

        Schedule good = CardRules.review(card, "good", CARD, NOW);
        assertEquals(250, good.ease());
        assertEquals(CardRules.spread(25, 11, CARD, 6), good.intervalDays());
        assertTrue(good.intervalDays() >= 24 && good.intervalDays() <= 26, "× facilité dispersé");
        assertEquals(CardRules.dayStart(LocalDate.of(2026, 11, 25).plusDays(good.intervalDays())), good.dueAt());

        Schedule easy = CardRules.review(card, "easy", CARD, NOW);
        assertEquals(265, easy.ease(), "facilité + 0,15");
        assertEquals(CardRules.spread(33, 11, CARD, 6), easy.intervalDays());
        assertTrue(easy.intervalDays() >= 31 && easy.intervalDays() <= 35, "× facilité × 1,3 dispersé");
    }

    @Test
    void carteOublieeRevientASonIntervalleReduit() {
        Schedule lapsed = CardRules.review(inReview(20, 250), "again", CARD, NOW);
        assertEquals(6, lapsed.intervalDays());
        Instant later = NOW.plus(Duration.ofMinutes(12));
        Schedule good = CardRules.review(lapsed, "good", CARD, later);
        assertEquals(CardRules.REVIEW, good.state());
        assertEquals(6, good.intervalDays());
        assertEquals(230, good.ease(), "la facilité n'est pas retouchée après l'oubli");
        assertEquals(1, good.lapses());
        Schedule easy = CardRules.review(lapsed, "easy", CARD, later);
        assertEquals(7, easy.intervalDays());
        Schedule again = CardRules.review(lapsed, "again", CARD, later);
        assertEquals(CardRules.RELEARNING, again.state());
        assertEquals(1, again.lapses(), "un seul oubli compté");
        assertEquals(later.plus(Duration.ofMinutes(10)), again.dueAt().toInstant());
        assertEquals(1, CardRules.review(inReview(1, 250), "again", CARD, NOW).intervalDays(), "au moins 1 jour");
    }

    @Test
    void facilitéBornéeEtIntervallePlafonné() {
        assertEquals(CardRules.EASE_MIN, CardRules.review(inReview(10, 140), "again", CARD, NOW).ease());
        assertEquals(CardRules.EASE_MIN, CardRules.review(inReview(10, 135), "hard", CARD, NOW).ease());
        assertEquals(CardRules.EASE_MAX, CardRules.review(inReview(10, 345), "easy", CARD, NOW).ease());
        assertEquals(365, CardRules.review(inReview(300, 250), "good", CARD, NOW).intervalDays());
        assertEquals(365, CardRules.review(inReview(365, 130), "hard", CARD, NOW).intervalDays());
        Schedule tiny = CardRules.review(inReview(1, 130), "good", CARD, NOW);
        assertEquals(2, tiny.intervalDays(), "au moins un jour de plus");
    }

    @Test
    void noteInvalideOuCarteSuspendue() {
        assertEquals(400, status(() -> CardRules.review(fresh(), "parfait", CARD, NOW)));
        Schedule suspended = new Schedule(CardRules.SUSPENDED, 0, 5, 250, 3, 0, null);
        assertEquals(409, status(() -> CardRules.review(suspended, "good", CARD, NOW)));
    }

    // --- Dispersion -------------------------------------------------------------------------------------------

    @Test
    void dispersionDeterministeEtBornee() {
        assertEquals(CardRules.fuzz(CARD, 4), CardRules.fuzz(CARD, 4), "même carte, même nombre de révisions");
        assertFalse(CardRules.fuzz(CARD, 4) == CardRules.fuzz(CARD, 5), "varie avec le nombre de révisions");
        Set<Integer> intervals = new HashSet<>();
        int below = 0;
        int above = 0;
        for (int i = 0; i < 500; i++) {
            UUID card = new UUID(0x5eedL * (i + 1), 0xC0FFEEL + i * 7919L);
            double fuzz = CardRules.fuzz(card, 3);
            assertTrue(fuzz >= -CardRules.FUZZ && fuzz < CardRules.FUZZ, "±5 %");
            int interval = CardRules.spread(100, 2, card, 3);
            assertTrue(interval >= 95 && interval <= 105, "100 jours ± 5 % : " + interval);
            intervals.add(interval);
            if (interval < 100) below++;
            if (interval > 100) above++;
        }
        assertTrue(intervals.size() >= 9, "les cartes apprises ensemble se répartissent sur plusieurs jours");
        assertTrue(below > 150 && above > 150, "dispersion des deux côtés : " + below + " / " + above);
        assertEquals(4, CardRules.spread(4, 1, CARD, 1), "sans effet sur un petit intervalle");
        assertEquals(11, CardRules.spread(10, 11, CARD, 1), "jamais sous le minimum");
        assertEquals(365, CardRules.spread(380, 2, CARD, 1), "jamais au-delà de 365 jours");
    }

    // --- Jour de Paris ------------------------------------------------------------------------------------------

    @Test
    void jourDuPiloteAParis() {
        assertEquals(LocalDate.of(2026, 11, 26), CardRules.day(Instant.parse("2026-11-25T23:30:00Z")), "hiver : UTC+1");
        assertEquals(LocalDate.of(2026, 11, 25), CardRules.day(Instant.parse("2026-11-25T22:59:59Z")));
        assertEquals(LocalDate.of(2026, 7, 2), CardRules.day(Instant.parse("2026-07-01T22:30:00Z")), "été : UTC+2");
        assertEquals(OffsetDateTime.parse("2026-03-28T23:00Z"), CardRules.dayStart(LocalDate.of(2026, 3, 29)),
                "minuit avant le passage à l'heure d'été");
        assertEquals(OffsetDateTime.parse("2026-03-29T22:00Z"), CardRules.dayStart(LocalDate.of(2026, 3, 30)),
                "minuit après le passage à l'heure d'été");
        assertEquals(OffsetDateTime.parse("2026-10-24T22:00Z"), CardRules.dayStart(LocalDate.of(2026, 10, 25)));
        assertEquals(OffsetDateTime.parse("2026-10-25T23:00Z"), CardRules.dayStart(LocalDate.of(2026, 10, 26)));
    }

    @Test
    void echeanceEnJoursDuPiloteMemeApresMinuitUtc() {
        // 0 h 30 à Paris le 26 novembre (23 h 30 UTC le 25) : « Facile » donne le 30 novembre à minuit, heure de Paris.
        Schedule easy = CardRules.review(fresh(), "easy", CARD, Instant.parse("2026-11-25T23:30:00Z"));
        assertEquals(OffsetDateTime.parse("2026-11-29T23:00Z"), easy.dueAt());
        // 23 h 30 à Paris le 25 novembre : « Bien » à la dernière étape donne le 26 à minuit.
        Schedule step1 = new Schedule(CardRules.LEARNING, 1, 0, 250, 1, 0, OffsetDateTime.parse("2026-11-25T22:20Z"));
        assertEquals(OffsetDateTime.parse("2026-11-25T23:00Z"),
                CardRules.review(step1, "good", CARD, Instant.parse("2026-11-25T22:30:00Z")).dueAt());
        // Passage à l'heure d'été : 4 jours après le 27 mars, minuit du 31 mars à Paris (22 h UTC).
        Schedule spring = CardRules.review(fresh(), "easy", CARD, Instant.parse("2026-03-27T12:00:00Z"));
        assertEquals(OffsetDateTime.parse("2026-03-30T22:00Z"), spring.dueAt());
    }

    // --- File du jour et plafonds --------------------------------------------------------------------------------

    private static int counter = 0;

    private static CardRow card(String ref, String facet, String state, OffsetDateTime dueAt, int interval) {
        counter++;
        UUID id = new UUID(0x1000L + counter, 0x2000L + counter);
        return new CardRow(id, "de", CardRules.LEXICON, ref, facet, state, null, 0, interval, 250,
                CardRules.NEW.equals(state) ? 0 : 3, 0, dueAt, null, OffsetDateTime.parse("2026-11-01T10:00Z"));
    }

    private static CardRow newCard(String ref, String facet) {
        return card(ref, facet, CardRules.NEW, null, 0);
    }

    private static CardRow due(String ref, String facet, String dueAt, int interval) {
        return card(ref, facet, CardRules.REVIEW, OffsetDateTime.parse(dueAt), interval);
    }

    private static Map<String, Long> order(List<CardRow> cards) {
        Map<String, Long> order = new HashMap<>();
        for (int i = 0; i < cards.size(); i++) order.putIfAbsent(cards.get(i).sourceKey(), (long) i);
        return order;
    }

    @Test
    void plafondDeNouvellesCartes() {
        List<CardRow> cards = new ArrayList<>();
        for (int i = 0; i < 30; i++) cards.add(newCard("A1/hallo/mot-" + (100 + i), CardRules.MEANING));
        Plan plan = CardRules.plan(cards, order(cards), List.of(), DEFAULTS, NOW, null);
        assertEquals(10, plan.cards().size(), "10 nouvelles cartes par défaut");
        assertEquals(10, plan.newAvailable());
        assertEquals(cards.subList(0, 10), plan.cards(), "dans l'ordre d'introduction");

        List<TodayLog> today = new ArrayList<>();
        for (int i = 0; i < 4; i++) today.add(new TodayLog(UUID.randomUUID(), "lexicon|A1/autre/x-" + i, CardRules.NEW));
        assertEquals(6, CardRules.plan(cards, order(cards), today, DEFAULTS, NOW, null).newAvailable(),
                "les nouvelles cartes du jour sont décomptées");
        assertEquals(0, CardRules.plan(cards, order(cards), List.of(), new Settings(0, 80, CardRules.FACETS), NOW, null)
                .newAvailable(), "0 nouvelle carte par jour");
        assertEquals(30, CardRules.plan(cards, order(cards), List.of(), new Settings(30, 80, CardRules.FACETS), NOW, null)
                .newAvailable());
    }

    @Test
    void plafondDeRevisionsEtCartesEnEtapeToujoursServies() {
        List<CardRow> cards = new ArrayList<>();
        for (int i = 0; i < 100; i++) {
            cards.add(due("A1/zahlen/z-" + (100 + i), CardRules.MEANING,
                    "2026-11-" + (10 + i % 15) + "T23:00Z", 5));
        }
        CardRow step = card("A1/zahlen/step", CardRules.MEANING, CardRules.LEARNING,
                OffsetDateTime.parse("2026-11-25T08:55Z"), 0);
        cards.add(step);
        Plan plan = CardRules.plan(cards, order(cards), List.of(), DEFAULTS, NOW, null);
        assertEquals(81, plan.due(), "80 révisions au plus, plus la carte en étape");
        assertEquals(step, plan.cards().get(0), "cartes en étape échues d'abord");
        assertEquals(OffsetDateTime.parse("2026-11-10T23:00Z"), plan.cards().get(1).dueAt(), "les plus en retard d'abord");

        List<TodayLog> today = new ArrayList<>();
        for (int i = 0; i < 75; i++) today.add(new TodayLog(UUID.randomUUID(), "lexicon|A2/x/y-" + i, CardRules.REVIEW));
        today.add(new TodayLog(UUID.randomUUID(), "lexicon|A2/x/learning", CardRules.LEARNING));
        Plan rest = CardRules.plan(cards, order(cards), today, DEFAULTS, NOW, null);
        assertEquals(6, rest.due(), "80 − 75 révisions déjà faites, plus la carte en étape");
        Plan capped = CardRules.plan(cards, order(cards), List.of(), new Settings(10, 20, CardRules.FACETS), NOW, null);
        assertEquals(21, capped.due());
    }

    @Test
    void ordreDePresentation() {
        CardRow newOne = newCard("A1/hallo/neu", CardRules.MEANING);
        CardRow reviewLate = due("A1/hallo/alt", CardRules.MEANING, "2026-11-20T23:00Z", 4);
        CardRow reviewRecent = due("A1/hallo/jung", CardRules.MEANING, "2026-11-24T23:00Z", 4);
        CardRow stepDue = card("A1/hallo/jetzt", CardRules.MEANING, CardRules.RELEARNING,
                OffsetDateTime.parse("2026-11-25T08:59Z"), 3);
        CardRow stepAhead = card("A1/hallo/bald", CardRules.MEANING, CardRules.LEARNING,
                OffsetDateTime.parse("2026-11-25T09:15Z"), 0);
        CardRow stepLater = card("A1/hallo/spaeter", CardRules.MEANING, CardRules.LEARNING,
                OffsetDateTime.parse("2026-11-25T09:45Z"), 0);
        CardRow notDue = due("A1/hallo/morgen", CardRules.MEANING, "2026-11-25T23:00Z", 4);
        List<CardRow> cards = List.of(newOne, reviewLate, reviewRecent, stepDue, stepAhead, stepLater, notDue);
        Plan plan = CardRules.plan(cards, order(cards), List.of(), DEFAULTS, NOW, null);
        assertEquals(List.of(stepDue, reviewLate, reviewRecent, newOne, stepAhead), plan.cards(),
                "étapes échues, révisions (les plus en retard d'abord), nouvelles, étapes des 20 prochaines minutes");
        assertEquals(3, plan.due());
    }

    @Test
    void uneSeuleFaceDUnMemeMotParJour() {
        CardRow meaning = newCard("A1/hallo/tisch", CardRules.MEANING);
        CardRow gender = newCard("A1/hallo/tisch", CardRules.GENDER);
        CardRow other = newCard("A1/hallo/stuhl", CardRules.MEANING);
        List<CardRow> cards = List.of(meaning, gender, other);
        Plan plan = CardRules.plan(cards, order(cards), List.of(), DEFAULTS, NOW, null);
        assertEquals(List.of(meaning, other), plan.cards(), "le genre de « Tisch » attend le lendemain");

        // Le sens a été vu hier et revient aujourd'hui : le genre (nouveau) attend encore.
        CardRow meaningDue = due("A1/hallo/tisch", CardRules.MEANING, "2026-11-24T23:00Z", 1);
        Plan next = CardRules.plan(List.of(meaningDue, gender), Map.of(), List.of(), DEFAULTS, NOW, null);
        assertEquals(List.of(meaningDue), next.cards());

        // Une face notée aujourd'hui écarte les autres faces du même mot, mais reste servie elle-même en étape.
        CardRow meaningStep = card("A1/hallo/tisch", CardRules.MEANING, CardRules.LEARNING,
                OffsetDateTime.parse("2026-11-25T08:58Z"), 0);
        List<TodayLog> today = List.of(new TodayLog(meaningStep.id(), meaningStep.sourceKey(), CardRules.NEW));
        Plan later = CardRules.plan(List.of(meaningStep, gender), Map.of(), today, DEFAULTS, NOW, null);
        assertEquals(List.of(meaningStep), later.cards());

        // Une révision échue d'une face déjà notée aujourd'hui (autre face) est décalée au lendemain.
        CardRow genderDue = due("A1/hallo/tisch", CardRules.GENDER, "2026-11-24T23:00Z", 3);
        List<TodayLog> seen = List.of(new TodayLog(UUID.randomUUID(), genderDue.sourceKey(), CardRules.REVIEW));
        assertEquals(0, CardRules.plan(List.of(genderDue), Map.of(), seen, DEFAULTS, NOW, null).due());
    }

    @Test
    void revisionDeModuleDAbordSesCartesEtSeulementSesNouvelles() {
        CardRow otherDue = due("A1/zahlen/eins", CardRules.MEANING, "2026-11-20T23:00Z", 4);
        CardRow moduleDue = due("A1/hallo/hallo", CardRules.MEANING, "2026-11-24T23:00Z", 4);
        CardRow moduleNew = newCard("A1/hallo/tschuess", CardRules.MEANING);
        CardRow otherNew = newCard("A1/zahlen/zwei", CardRules.MEANING);
        List<CardRow> cards = List.of(otherDue, moduleDue, moduleNew, otherNew);
        Predicate<CardRow> focus = card -> card.sourceRef().startsWith(CardRules.modulePrefix("A1", "hallo"));
        Plan session = CardRules.plan(cards, order(cards), List.of(), DEFAULTS, NOW, focus);
        assertEquals(List.of(moduleDue, moduleNew, otherDue), session.cards(),
                "cartes du module d'abord, nouvelles cartes de ce module seulement, puis les autres cartes dues");
        Plan deck = CardRules.plan(cards, order(cards), List.of(), DEFAULTS, NOW, null);
        assertEquals(List.of(otherDue, moduleDue, moduleNew, otherNew), deck.cards(),
                "page « Mes cartes » : révisions les plus en retard d'abord, nouvelles dans l'ordre des modules");
    }

    @Test
    void resumeDuJeu() {
        CardRow learned = due("A1/hallo/a", CardRules.MEANING, "2026-12-30T23:00Z", 30);
        CardRow young = due("A1/hallo/b", CardRules.MEANING, "2026-11-24T23:00Z", 5);
        CardRow step = card("A1/hallo/c", CardRules.MEANING, CardRules.LEARNING, OffsetDateTime.parse("2026-11-25T08:00Z"), 0);
        CardRow fresh = newCard("A1/hallo/d", CardRules.MEANING);
        List<CardRow> cards = List.of(learned, young, step, fresh);
        List<TodayLog> today = List.of(new TodayLog(step.id(), step.sourceKey(), CardRules.NEW),
                new TodayLog(step.id(), step.sourceKey(), CardRules.LEARNING));
        Plan plan = CardRules.plan(cards, order(cards), today, DEFAULTS, NOW, null);
        Summary summary = CardRules.summary(cards, plan, today, 3);
        assertEquals(new Summary(2, 1, 1, 1, 4, 2, 1, 3), summary);
    }

    @Test
    void serieDeJours() {
        LocalDate today = LocalDate.of(2026, 11, 25);
        assertEquals(3, CardRules.streak(List.of(today, today.minusDays(1), today.minusDays(2), today.minusDays(4)), today));
        assertEquals(2, CardRules.streak(List.of(today.minusDays(1), today.minusDays(2)), today), "pas encore révisé aujourd'hui");
        assertEquals(0, CardRules.streak(List.of(today.minusDays(2)), today));
        assertEquals(0, CardRules.streak(List.of(), today));
    }

    @Test
    void cartesParNiveauEtTauxDeReussite() {
        CardRow word = new CardRow(UUID.randomUUID(), "de", CardRules.WORD, UUID.randomUUID().toString(),
                CardRules.MEANING, CardRules.REVIEW, null, 0, 40, 250, 6, 0, OffsetDateTime.parse("2027-01-01T23:00Z"),
                null, null);
        List<CardRow> cards = List.of(due("B1/arbeit/a", CardRules.MEANING, "2026-12-30T23:00Z", 25),
                newCard("A2/reisen/b", CardRules.MEANING), due("A2/reisen/c", CardRules.GENDER, "2026-11-30T23:00Z", 21),
                word);
        assertEquals(List.of(new CardRules.LevelCount("A2", 2, 1), new CardRules.LevelCount("B1", 1, 1),
                new CardRules.LevelCount(null, 1, 1)), CardRules.byLevel(cards));
        assertNull(CardRules.retention(0, 0));
        assertEquals(0.75, CardRules.retention(3, 4));
        assertEquals(0.667, CardRules.retention(2, 3));
    }

    // --- Réconciliation du jeu ----------------------------------------------------------------------------------

    private static Content lexicon(String ref, String article, boolean audio, long order) {
        String[] parts = ref.split("/");
        return new Content(CardRules.LEXICON, ref, parts[0], parts[1], "Module", parts[2], null, "Tisch", article,
                null, "noun", "la table", null, audio ? new AudioRef("a1-lexique", 1, 0.5, 1.5) : null, order);
    }

    private static Map<String, Content> contents(Content... contents) {
        Map<String, Content> map = new HashMap<>();
        for (Content content : contents) map.put(content.key(), content);
        return map;
    }

    @Test
    void reconciliationCreeLesFacesActivesManquantes() {
        Content tisch = lexicon("A1/wohnen/tisch", "der", true, 2);
        Content leute = lexicon("A1/wohnen/leute", null, false, 1);
        CardRow existing = newCard("A1/wohnen/tisch", CardRules.MEANING);
        Sources sources = new Sources(contents(tisch, leute), Set.of(tisch.key(), leute.key()));
        Reconciliation changes = CardRules.reconcile(List.of(existing), sources,
                List.of(CardRules.MEANING, CardRules.GENDER, CardRules.PRONUNCIATION), 1);
        assertEquals(List.of(new CardRules.NewCard(CardRules.LEXICON, "A1/wohnen/leute", CardRules.MEANING),
                new CardRules.NewCard(CardRules.LEXICON, "A1/wohnen/tisch", CardRules.GENDER),
                new CardRules.NewCard(CardRules.LEXICON, "A1/wohnen/tisch", CardRules.PRONUNCIATION)), changes.create(),
                "sans article ni son, « Leute » n'a que le sens ; « recall » n'est pas actif");
        assertTrue(changes.suspend().isEmpty());
        assertTrue(CardRules.reconcile(List.of(), sources, CardRules.FACETS, CardRules.MAX_CARDS).create().isEmpty(),
                "9 000 cartes au plus");
        assertEquals(1, CardRules.reconcile(List.of(), sources, CardRules.FACETS, CardRules.MAX_CARDS - 1).create().size());
        assertTrue(CardRules.reconcile(List.of(), new Sources(contents(tisch), Set.of()), CardRules.FACETS, 0)
                .create().isEmpty(), "une source connue mais pas à créer (module non commencé) n'ajoute rien");
    }

    @Test
    void reconciliationSuspendEtReactiveSelonLaSource() {
        Content tisch = lexicon("A1/wohnen/tisch", "der", false, 1);
        CardRow meaning = newCard("A1/wohnen/tisch", CardRules.MEANING);
        CardRow gone = due("A1/wohnen/schrank", CardRules.MEANING, "2026-11-20T23:00Z", 3);
        CardRow sound = newCard("A1/wohnen/tisch", CardRules.PRONUNCIATION);
        CardRow removed = new CardRow(UUID.randomUUID(), "de", CardRules.LEXICON, "A1/wohnen/tisch", CardRules.GENDER,
                CardRules.SUSPENDED, CardRules.REMOVED, 0, 3, 250, 2, 0, OffsetDateTime.parse("2026-11-20T23:00Z"), null, null);
        CardRow byLearner = new CardRow(UUID.randomUUID(), "de", CardRules.LEXICON, "A1/wohnen/tisch", CardRules.RECALL,
                CardRules.SUSPENDED, CardRules.BY_LEARNER, 0, 0, 250, 0, 0, null, null, null);
        Reconciliation changes = CardRules.reconcile(List.of(meaning, gone, sound, removed, byLearner),
                new Sources(contents(tisch), Set.of(tisch.key())), CardRules.FACETS, 5);
        assertEquals(Set.of(gone.id(), sound.id()), Set.copyOf(changes.suspend()),
                "entrée retirée du cours, face devenue impossible (plus de son)");
        assertEquals(List.of(removed.id()), changes.reactivate(), "la source est revenue ; la suspension de l'élève reste");
        assertTrue(changes.create().isEmpty(), "aucun doublon d'une face existante, même suspendue");
    }

    // --- Réglages, requêtes, droits -----------------------------------------------------------------------------

    @Test
    void reglagesDeLEleve() {
        assertEquals(new Settings(0, 20, List.of(CardRules.MEANING, CardRules.GENDER)),
                CardRules.settings(0, 20, List.of("gender", "meaning", "gender")));
        assertEquals(new Settings(30, 200, CardRules.FACETS), CardRules.settings(30, 200, CardRules.FACETS));
        assertEquals(400, status(() -> CardRules.settings(31, 80, CardRules.FACETS)));
        assertEquals(400, status(() -> CardRules.settings(-1, 80, CardRules.FACETS)));
        assertEquals(400, status(() -> CardRules.settings(10, 19, CardRules.FACETS)));
        assertEquals(400, status(() -> CardRules.settings(10, 201, CardRules.FACETS)));
        assertEquals(400, status(() -> CardRules.settings(10, 80, List.of())));
        assertEquals(400, status(() -> CardRules.settings(10, 80, List.of("plural"))));
        assertEquals(400, status(() -> CardRules.settings(null, 80, CardRules.FACETS)));
        assertEquals(new Settings(10, 80, List.of("meaning", "gender", "pronunciation")), CardRules.defaultSettings(1),
                "A1 : pas de français → allemand par défaut");
        assertEquals(CardRules.FACETS, CardRules.defaultSettings(2).facets(), "à partir de A2");
    }

    @Test
    void parametresDesRequetes() {
        assertEquals(20, CardRules.limit(null, false));
        assertEquals(15, CardRules.limit(null, true));
        assertEquals(15, CardRules.limit("40", true), "15 au plus dans la révision d'un module");
        assertEquals(50, CardRules.limit("50", false));
        assertEquals(400, status(() -> CardRules.limit("0", false)));
        assertEquals(400, status(() -> CardRules.limit("51", false)));
        assertEquals(400, status(() -> CardRules.limit("dix", false)));
        assertEquals("deck", CardRules.context(null));
        assertEquals("session", CardRules.context("session"));
        assertEquals(400, status(() -> CardRules.context("module")));
        assertEquals(400, status(() -> CardRules.duration(600_001)));
        assertEquals(400, status(() -> CardRules.duration(-1)));
        assertNull(CardRules.duration(null));
    }

    @Test
    void droits() {
        assertEquals(Access.OWNER, CardRules.cardAction(true, "learner"));
        assertEquals(Access.NOT_FOUND, CardRules.cardAction(false, "learner"), "carte d'un autre élève : 404");
        assertEquals(Access.FORBIDDEN, CardRules.cardAction(false, "teacher"), "le référent ne révise pas : 403");
        assertEquals(Access.FORBIDDEN, CardRules.cardAction(false, "admin"));
        assertEquals(Access.OWNER, CardRules.summaryReader(true, "learner", null));
        assertEquals(Access.FORBIDDEN, CardRules.summaryReader(true, "teacher", null), "un professeur sans élève choisi");
        assertEquals(Access.STAFF_READ, CardRules.summaryReader(false, null, true), "référent, correcteur, administration");
        assertEquals(Access.FORBIDDEN, CardRules.summaryReader(false, null, false), "un autre professeur");
        assertEquals(Access.NOT_FOUND, CardRules.summaryReader(false, null, null), "élève inconnu");
    }
}
