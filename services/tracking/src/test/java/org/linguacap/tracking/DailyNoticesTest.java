package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.UUID;
import org.junit.jupiter.api.Test;

/**
 * Avis du défi LinguaKlar du jour (EVO-161) : événements pris en charge, genres de la catégorie « Jeux et défis », textes
 * écrits en entier sans nom d'élève, lien vers le défi.
 */
class DailyNoticesTest {
    @Test
    void evenementsEtGenres() {
        assertTrue(DailyNotices.handles("learning.daily_challenge_opened"));
        assertTrue(DailyNotices.handles("learning.daily_challenge_cancelled"));
        assertTrue(DailyNotices.handles("learning.daily_challenge_closed"));
        assertFalse(DailyNotices.handles("learning.daily_challenge_scheduled"), "Programmation : au journal, sans avis");
        assertFalse(DailyNotices.handles("learning.challenge_closed"));
        assertFalse(LiveInviteRules.handles("learning.daily_challenge_opened"));
        for (String kind : new String[] {DailyNotices.KIND_OPENED, DailyNotices.KIND_CANCELLED, DailyNotices.KIND_RESULTS}) {
            assertEquals(LiveInviteRules.CATEGORY, kind.split("_")[0], kind);
        }
        UUID id = UUID.fromString("5f0c3d1e-2a4b-4c6d-8e9f-0a1b2c3d4e5f");
        assertEquals("/espace/jeux/defi-du-jour?defi=" + id, DailyNotices.link(id));
    }

    @Test
    void textes() {
        assertEquals("Défi LinguaKlar du jour", DailyNotices.openedDailyTitle());
        assertEquals("Défi LinguaKlar : Paires cachées", DailyNotices.openedTeamTitle("memory"));
        assertEquals("Niveau A2 · Paires cachées, 6 paires : ouvert 24 heures. Une seule partie compte pour le classement du"
                + " niveau.", DailyNotices.openedBody(true, "A2", "memory", 6));
        assertEquals("Niveau B1 · Quiz, 10 questions : un défi de l’équipe LinguaKlar. Une seule partie compte pour le"
                + " classement du niveau.", DailyNotices.openedBody(false, "B1", "quiz", 10));
        assertEquals("Phrase en désordre, 5 phrases", DailyNotices.what("sentence", 5));
        assertEquals("Der, die, das chrono, 30 noms", DailyNotices.what("articles", 30));
        assertEquals("Écoute, 10 mots", DailyNotices.what("listening", 10));
        // EVO-158 : jeux de classement.
        assertEquals("Genre avancé, 12 noms", DailyNotices.what("genders", 12));
        assertEquals("Pluriels, 8 noms", DailyNotices.what("plurals", 8));
        assertEquals("Prépositions et cas, 12 éléments", DailyNotices.what("cases", 12));
        assertEquals("Verbes, 20 verbes", DailyNotices.what("verbs", 20));
        // EVO-159 : jeux de grille.
        assertEquals("Stadt, Land, Fluss, 5 colonnes", DailyNotices.what("categories", 5));
        assertEquals("Conjugaison, 4 tableaux", DailyNotices.what("conjugation", 4));
        assertEquals("Déclinaison, 3 tableaux", DailyNotices.what("declension", 3));
        // EVO-160 : jeux de lettres.
        assertEquals("Moisson de mots, 1 tirage de 2 minutes", DailyNotices.what("letters", 1));
        assertEquals("Mot-fleuve, 5 tirages", DailyNotices.what("longest", 5));
        assertEquals("Lettres mêlées, 8 mots", DailyNotices.what("anagrams", 8));
        assertEquals("Défi LinguaKlar : Moisson de mots", DailyNotices.openedTeamTitle("letters"));
        assertEquals("Défi LinguaKlar : Stadt, Land, Fluss", DailyNotices.openedTeamTitle("categories"));
        assertEquals("Défi LinguaKlar : Prépositions et cas", DailyNotices.openedTeamTitle("cases"));
        assertEquals("Quiz", DailyNotices.what("inconnu", 0));
        assertEquals("Le défi du niveau A1 (Écrire le mot) a été annulé par l’équipe LinguaKlar.",
                DailyNotices.cancelledBody("A1", "typing"));
        assertEquals("Niveau A2 · Contre-la-montre : place 3 sur 41, 540 points.",
                DailyNotices.resultsBody("A2", "speed", 3, 41, 540));
        assertEquals("Niveau A2 · Contre-la-montre : seul joueur classé, 120 points.",
                DailyNotices.resultsBody("A2", "speed", 1, 1, 120));
        assertEquals("Niveau A1 · Quiz : place 7 sur 9, 0 point.", DailyNotices.resultsBody("A1", "quiz", 7, 9, 0));
        assertEquals("Niveau A1 · Quiz : seul joueur classé, 1 point.", DailyNotices.resultsBody("A1", "quiz", 1, 1, 1));
        for (String text : new String[] {DailyNotices.openedDailyTitle(), DailyNotices.cancelledTitle(),
                DailyNotices.resultsTitle(), DailyNotices.openedBody(true, "C1", "match", 15)}) {
            assertTrue(text.length() <= 300, text);
            assertFalse(text.contains("'"), "Apostrophe typographique : " + text);
        }
    }
}
