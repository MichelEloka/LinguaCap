package org.linguacap.learning;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import jakarta.ws.rs.WebApplicationException;
import java.time.LocalDate;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.learning.MysteryRules.Candidate;

/** Mot mystère du jour (EVO-123) : tirage déterministe, réserve à 50 %, retour lettre par lettre avec doublons, essais. */
class MysteryRulesTest {
    private static final UUID SCHOOL = UUID.fromString("5d1e2f3a-4b5c-4d6e-8f70-8192a3b4c5d6");

    private static List<String> statuses(String guess, String solution) {
        return MysteryRules.feedback(guess, solution).stream().map(MysteryRules.Letter::status).toList();
    }

    @Test
    void leMotEstUnSeulMotDeQuatreAHuitLettres() {
        assertEquals("haus", MysteryRules.candidateWord("das Haus"));
        assertEquals("straße", MysteryRules.candidateWord("Straße"));
        assertEquals("mädchen", MysteryRules.candidateWord("Mädchen"));
        assertNull(MysteryRules.candidateWord("Zug"), "3 lettres");
        assertNull(MysteryRules.candidateWord("Entschuldigung"), "plus de 8 lettres");
        assertNull(MysteryRules.candidateWord("guten Tag"), "deux mots");
        assertNull(MysteryRules.candidateWord("E-Mail"));
    }

    @Test
    void leTirageEstLeMemePourUneEcoleEtUnJourEtChangeLeLendemain() {
        List<Candidate> pool = List.of(new Candidate("A1/m/haus", "Haus", "das", "maison"),
                new Candidate("A1/m/katze", "Katze", "die", "chat"), new Candidate("A1/m/hund", "Hund", "der", "chien"),
                new Candidate("A1/m/tisch", "Tisch", "der", "table"), new Candidate("A1/m/buch", "Buch", "das", "livre"));
        LocalDate day = LocalDate.of(2026, 12, 22);
        Candidate first = MysteryRules.pick(pool, SCHOOL, day);
        assertEquals(first, MysteryRules.pick(List.of(pool.get(4), pool.get(2), pool.get(0), pool.get(3), pool.get(1)), SCHOOL, day),
                "l'ordre de lecture ne change rien");
        Set<String> words = new HashSet<>();
        for (int offset = 0; offset < 20; offset++) words.add(MysteryRules.pick(pool, SCHOOL, day.plusDays(offset)).word());
        assertTrue(words.size() > 1, "le mot change d'un jour à l'autre");
        assertNull(MysteryRules.pick(List.of(new Candidate("A1/m/zug", "Zug", "der", "train")), SCHOOL, day));
        assertNotNull(MysteryRules.pick(MysteryRules.FALLBACK, SCHOOL, day), "repli fixe");
        assertEquals("haus", MysteryRules.distinct(List.of(new Candidate("b", "haus", null, null),
                new Candidate("a", "Haus", "das", "maison"))).get(0).word());
    }

    @Test
    void laReserveDUneEcoleGardeLesMotsVusParLaMoitieDesEleves() {
        Map<String, Integer> counts = Map.of("A1/m/haus", 5, "A1/m/katze", 4, "A1/m/hund", 3, "A1/m/tisch", 1);
        assertEquals(List.of("A1/m/haus", "A1/m/katze"), MysteryRules.schoolPool(counts, 8));
        assertEquals(List.of("A1/m/haus", "A1/m/hund", "A1/m/katze"), MysteryRules.schoolPool(counts, 6));
        assertEquals(List.of(), MysteryRules.schoolPool(counts, 0));
    }

    @Test
    void leRetourLettreParLettreTientCompteDesDoublons() {
        assertEquals(List.of("correct", "correct", "correct", "correct"), statuses("haus", "haus"));
        assertEquals(List.of("present", "correct", "absent", "present", "absent"), statuses("tafel", "katze"));
        // « hallo » contre « halte » : h, a, l bien placés ; le second l n'existe qu'une fois → absent ; o absent.
        assertEquals(List.of("correct", "correct", "correct", "absent", "absent"), statuses("hallo", "halte"));
        // « essen » contre « messe » : le s du milieu bien placé, les autres e et s présents, n absent.
        assertEquals(List.of("present", "present", "correct", "present", "absent"), statuses("essen", "messe"));
        // Lettre en double dans l'essai, une fois dans le mot et bien placée ailleurs : la place juste l'emporte.
        assertEquals(List.of("absent", "correct", "absent", "absent"), statuses("aaxy", "bacd"));
        assertEquals(List.of("correct", "absent", "absent", "absent", "absent", "correct"), statuses("straße", "schule"));
        assertEquals("ß", MysteryRules.feedback("straße", "straße").get(4).letter());
    }

    @Test
    void lesEssaisSontValidesEtNotes() {
        assertEquals("haus", MysteryRules.guess(" HAUS ", 4));
        assertEquals(400, assertThrows(WebApplicationException.class, () -> MysteryRules.guess("hau", 4)).getResponse().getStatus());
        assertEquals(400, assertThrows(WebApplicationException.class, () -> MysteryRules.guess("ha1s", 4)).getResponse().getStatus());
        assertEquals(400, assertThrows(WebApplicationException.class, () -> MysteryRules.guess("hä s", 4)).getResponse().getStatus());
        assertEquals("türen", MysteryRules.guess("Türen", 5));
        assertEquals(600, MysteryRules.score(1, true));
        assertEquals(100, MysteryRules.score(6, true));
        assertEquals(0, MysteryRules.score(6, false));
    }

    // ---------------------------------------------------------------------------------------------------------------
    // EVO-147

    private static Candidate entry(String word, String article, String part) {
        return new Candidate("lexicon:A1/m/" + word.toLowerCase(java.util.Locale.GERMAN), word, article, "traduction", part);
    }

    @Test
    void leMotDuJourEstUnMotSurDesCours() {
        assertTrue(MysteryRules.safe(entry("Haus", "das", "noun")));
        assertTrue(MysteryRules.safe(entry("kommen", null, "verb")));
        assertTrue(MysteryRules.safe(entry("schön", null, "adjective")));
        assertTrue(MysteryRules.safe(entry("danke", null, "expression")), "formule d'un mot");
        assertTrue(MysteryRules.safe(new Candidate("builtin/haus", "haus", "das", "la maison")), "liste fixe sans nature");
        assertFalse(MysteryRules.safe(entry("oder", null, "conjunction")), "mot-outil");
        assertFalse(MysteryRules.safe(entry("zwischen", null, "preposition")));
        assertFalse(MysteryRules.safe(entry("mein", null, "pronoun")));
        assertFalse(MysteryRules.safe(entry("Berlin", null, null)), "nom propre : majuscule sans article");
        assertFalse(MysteryRules.safe(entry("Eltern", null, "noun")), "nom sans singulier");
        assertFalse(MysteryRules.safe(entry("Morgen", "der", "noun")), "morgen veut aussi dire demain");
        assertFalse(MysteryRules.safe(entry("Essen", "das", "noun")));
        assertFalse(MysteryRules.safe(new Candidate("lexicon:A1/m/x", "Kaffee", "der", " ", "noun")), "sans traduction");
        assertFalse(MysteryRules.safe(entry("Entschuldigung", "die", "noun")), "trop long");
        assertTrue(MysteryRules.FALLBACK.stream().allMatch(MysteryRules::safe), "liste fixe : que des mots sûrs");
        // EVO-147 : chaque mot de la liste fixe a sa traduction anglaise (indice et fiche dans l'interface anglaise).
        for (Candidate fixed : MysteryRules.FALLBACK) {
            String english = MysteryRules.fallbackEnglish(fixed.sourceRef());
            assertNotNull(english, fixed.sourceRef());
            assertTrue(english.startsWith("the "), english);
        }
        assertEquals(MysteryRules.FALLBACK.size(), MysteryRules.FALLBACK_EN.size());
        assertNull(MysteryRules.fallbackEnglish("lexicon:A1/m/haus"));
        assertNull(MysteryRules.fallbackEnglish(null));
        assertEquals("Haus", MysteryRules.display("haus", "das"));
        assertEquals("Straße", MysteryRules.display("straße", "die"));
        assertEquals("kommen", MysteryRules.display("kommen", null));
        assertEquals("Haus", MysteryRules.bare("das Haus"));
    }

    @Test
    void leTirageEcarteLesMotsAmbigusDuLexique() {
        Lexicon.Word morgenNoun = word("Morgen", "der", "noun", List.of("Morgen"), true);
        Lexicon.Word morgenAdverb = word("morgen", null, "adverb", List.of("morgen"), true);
        Lexicon.Word reise = word("Reise", "die", "noun", List.of("Reise", "Reisen"), true);
        Lexicon.Word reisen = word("reisen", null, "verb", List.of("reisen", "reist"), true);
        Lexicon.Word leaderNoun = word("Leiter", "der", "noun", List.of("Leiter"), true);
        Lexicon.Word ladderNoun = word("Leiter", "die", "noun", List.of("Leiter", "Leitern"), true);
        Lexicon.Word hidden = word("Tafel", "die", "noun", List.of("Tafel", "Tafeln"), false);
        Lexicon.Word haus = word("Haus", "das", "noun", List.of("Haus", "Häuser"), true);
        MysteryRules.Dictionary dictionary = MysteryRules.dictionary(List.of(morgenNoun, morgenAdverb, reise, reisen, leaderNoun,
                ladderNoun, hidden, haus));
        assertTrue(dictionary.unsafe().containsAll(Set.of("morgen", "reisen", "leiter", "tafel")), dictionary.unsafe().toString());
        assertFalse(dictionary.unsafe().contains("haus"));
        assertTrue(dictionary.accepts("häuser"), "forme donnée par le cours");
        assertTrue(dictionary.accepts("reist"));
        assertFalse(dictionary.accepts("tafel"), "mot masqué par l'équipe");
        assertFalse(dictionary.accepts("qqqq"));
        List<Candidate> pool = List.of(entry("Leiter", "der", "noun"), entry("Tafel", "die", "noun"), entry("Haus", "das", "noun"));
        for (int offset = 0; offset < 10; offset++) {
            assertEquals("haus", MysteryRules.pick(pool, SCHOOL, LocalDate.of(2026, 12, 1).plusDays(offset), dictionary.unsafe()).word());
        }
    }

    private static Lexicon.Word word(String word, String article, String part, List<String> forms, boolean active) {
        return new Lexicon.Word(word, article, null, part, "t", null, "A1", Lexicon.COURSE, active ? Lexicon.ACTIVE : Lexicon.HIDDEN,
                List.of(), forms, null, true);
    }

    @Test
    void unMotInconnuOuDejaProposeNeCouteRien() {
        MysteryRules.Dictionary dictionary = new MysteryRules.Dictionary(Set.of("tisch", "katze", "haus"), Set.of());
        assertEquals(MysteryRules.UNKNOWN, MysteryRules.refusal("qqqqq", "katze", List.of(), dictionary));
        assertNull(MysteryRules.refusal("tisch", "katze", List.of(), dictionary));
        assertEquals(MysteryRules.REPEATED, MysteryRules.refusal("tisch", "katze", List.of("tisch"), dictionary));
        assertNull(MysteryRules.refusal("katze", "katze", List.of(), new MysteryRules.Dictionary(Set.of(), Set.of())),
                "la solution compte toujours");
        assertNull(MysteryRules.refusal("blume", "katze", List.of(), dictionary), "mot de la liste fixe");
        assertNull(MysteryRules.refusal("qqqqq", "katze", List.of(), null), "sans lexique lisible, tout mot compte");
        List<String> refused = List.of();
        for (int index = 0; index < 25; index++) refused = MysteryRules.refused(refused, "mot" + (char) ('a' + index));
        assertEquals(MysteryRules.MAX_REFUSED, refused.size());
        assertEquals(List.of("abcd"), MysteryRules.refused(List.of("abcd"), "abcd"), "sans doublon");
    }

    @Test
    void lIndiceRetireCinquantePointsEtLesAutresScoresRestentComparables() {
        assertEquals(600, MysteryRules.score(1, true, false));
        assertEquals(250, MysteryRules.score(4, true, true));
        assertEquals(50, MysteryRules.score(6, true, true));
        assertEquals(0, MysteryRules.score(6, false, true));
        for (int tries = 1; tries <= 6; tries++) assertEquals(MysteryRules.score(tries, true), MysteryRules.score(tries, true, false));
        assertFalse(MysteryRules.hintOpen(2, false));
        assertTrue(MysteryRules.hintOpen(3, false));
        assertFalse(MysteryRules.hintOpen(4, true), "partie finie");
    }

    @Test
    void laSerieEtLaRepartitionDesEssais() {
        LocalDate today = LocalDate.of(2026, 12, 24);
        assertEquals(MysteryRules.Stats.NONE, MysteryRules.stats(List.of(), today));
        List<MysteryRules.PlayedDay> days = List.of(
                new MysteryRules.PlayedDay(today.minusDays(1), true, 3), new MysteryRules.PlayedDay(today.minusDays(2), false, 6),
                new MysteryRules.PlayedDay(today.minusDays(3), true, 2), new MysteryRules.PlayedDay(today.minusDays(6), true, 4),
                new MysteryRules.PlayedDay(today.minusDays(7), true, 4), new MysteryRules.PlayedDay(today.minusDays(8), true, 1),
                new MysteryRules.PlayedDay(today.minusDays(9), true, 5), new MysteryRules.PlayedDay(today.plusDays(1), true, 1));
        MysteryRules.Stats stats = MysteryRules.stats(days, today);
        assertEquals(7, stats.played(), "jour à venir ignoré");
        assertEquals(6, stats.solved());
        assertEquals(3, stats.streak(), "série vivante : le mot du jour reste à jouer");
        assertEquals(4, stats.best());
        assertEquals(List.of(1, 1, 1, 2, 1, 0), stats.distribution());
        List<MysteryRules.PlayedDay> withToday = new java.util.ArrayList<>(days);
        withToday.add(new MysteryRules.PlayedDay(today, true, 2));
        assertEquals(4, MysteryRules.stats(withToday, today).streak());
        assertEquals(0, MysteryRules.stats(List.of(new MysteryRules.PlayedDay(today.minusDays(2), true, 2)), today).streak(),
                "un jour manqué coupe la série");
    }
}
