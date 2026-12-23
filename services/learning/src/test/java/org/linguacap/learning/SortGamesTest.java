package org.linguacap.learning;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.learning.GameRules.Item;
import org.linguacap.learning.SortGames.Candidate;
import org.linguacap.learning.SortGames.Lexicon;

/**
 * Jeux de classement (EVO-158) : règles de genre (terminaisons, noms composés, sens, verbe d'origine, exceptions), de
 * pluriel, de cas (prépositions, rections, groupes des phrases) et des verbes (séparable, auxiliaire, fort ou faible),
 * tirage varié et sans doublon, bilan et vue sans corrigé, avancement en direct. Mots allemands réels, comme dans les
 * cours.
 */
class SortGamesTest {

    static GamePools.Word noun(String word, String article, String plural, String translation) {
        return noun(word, article, plural, translation, null);
    }

    static GamePools.Word noun(String word, String article, String plural, String translation, String example) {
        return new GamePools.Word("m1/" + word.toLowerCase(), "m1", word.toLowerCase(), word, article, plural, "noun",
                translation, null, example, null, List.of(), 1);
    }

    static GamePools.Word verb(String infinitive, Boolean separable, String prefix, String auxiliary, String participle,
                               String preterite, String translation) {
        return new GamePools.Word("m1/" + infinitive, "m1", infinitive, infinitive, null, null, "verb", translation, null,
                null, new GamePools.Verb(infinitive, false, separable, prefix, auxiliary, participle, preterite, Map.of()),
                List.of(), 1);
    }

    static GamePools.Word word(String text, String partOfSpeech, String translation, String example,
                               List<GamePools.Government> governs) {
        return new GamePools.Word("m1/" + text.replace(' ', '-'), "m1", text.replace(' ', '-'), text, null, null,
                partOfSpeech, translation, null, example, null, governs, 1);
    }

    static GamePools.Pool pool(String level, List<GamePools.Word> words, List<GamePools.Sentence> sentences) {
        return new GamePools.Pool(1, UUID.randomUUID(), "de", level, "2026-12-23T10:00:00Z",
                new GamePools.Counts(1, words.size(), 0, 0, 0, 0, 0, 0, sentences.size(), 0),
                List.of(new GamePools.ModuleRef("m1", "Module 1", 1)), words, sentences);
    }

    private static Lexicon lexicon(GamePools.Word... words) {
        return Lexicon.of(List.of(words));
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Genre avancé

    @Test
    void lesTerminainsonsSuresDonnentLeGenreEtLaRegle() {
        Lexicon none = lexicon();
        SortGenders.Rule zeitung = SortGenders.rule("Zeitung", "die", none);
        assertEquals(SortGenders.ENDING, zeitung.block());
        assertEquals("Les noms en -ung sont toujours féminins.", zeitung.explanation());
        assertEquals(SortGenders.ENDING, SortGenders.rule("Freiheit", "die", none).block());
        assertEquals(SortGenders.ENDING, SortGenders.rule("Mädchen", "das", none).block());
        assertTrue(SortGenders.rule("Mädchen", "das", none).explanation().contains("das Mädchen"));
        assertEquals(SortGenders.ENDING, SortGenders.rule("Tourismus", "der", none).block());
        assertEquals(SortGenders.ENDING, SortGenders.rule("Dokument", "das", none).block());
        // Exception courante, signalée comme telle.
        SortGenders.Rule moment = SortGenders.rule("Moment", "der", none);
        assertEquals(SortGenders.EXCEPTION, moment.block());
        assertTrue(moment.explanation().contains("der Moment"));
        // Un article du cours qui contredit une règle sûre : le nom n'est pas proposé.
        assertNull(SortGenders.rule("Zeitung", "der", none));
    }

    @Test
    void unNomComposePrendLeGenreDeSonDernierMot() {
        Lexicon lexicon = lexicon(noun("Bahn", "die", "Bahnen", "le train"), noun("Hof", "der", "Höfe", "la cour"),
                noun("Haus", "das", "Häuser", "la maison"), noun("Tür", "die", "Türen", "la porte"));
        SortGenders.Rule bahnhof = SortGenders.rule("Bahnhof", "der", lexicon);
        assertEquals(SortGenders.COMPOUND, bahnhof.block());
        assertEquals("Bahnhof est un nom composé : il prend le genre de son dernier mot, der Hof.", bahnhof.explanation());
        assertEquals(SortGenders.COMPOUND, SortGenders.rule("Haustür", "die", lexicon).block());
        // Le genre du cours contredit celui du dernier mot : écarté.
        assertNull(SortGenders.rule("Haustür", "das", lexicon));
        // Sans début connu, pas de nom composé deviné.
        assertNull(SortGenders.compound("Xyhof", "der", lexicon));
    }

    @Test
    void leSensLeVerbeEtLeFemininEnInExpliquentAussiLeGenre() {
        Lexicon lexicon = lexicon(verb("fahren", false, null, "sein", "gefahren", "fuhr", "conduire"),
                verb("essen", false, null, "haben", "gegessen", "aß", "manger"), noun("Lehrer", "der", "Lehrer", "le professeur"));
        assertEquals(SortGenders.MEANING, SortGenders.rule("Montag", "der", lexicon).block());
        assertEquals(SortGenders.MEANING, SortGenders.rule("Winter", "der", lexicon).block());
        assertEquals(SortGenders.EXCEPTION, SortGenders.rule("Nacht", "die", lexicon).block());
        SortGenders.Rule essen = SortGenders.rule("Essen", "das", lexicon);
        assertEquals(SortGenders.VERB, essen.block());
        assertTrue(essen.explanation().contains("das Essen"));
        assertEquals(SortGenders.VERB, SortGenders.rule("Fahrer", "der", lexicon).block());
        SortGenders.Rule lehrerin = SortGenders.rule("Lehrerin", "die", lexicon);
        assertEquals(SortGenders.ENDING, lehrerin.block());
        assertTrue(lehrerin.explanation().contains("der Lehrer → die Lehrerin"));
    }

    @Test
    void lesNomsEnEOntLeurRegleEtLeursExceptions() {
        Lexicon none = lexicon();
        SortGenders.Rule lampe = SortGenders.rule("Lampe", "die", none);
        assertEquals(SortGenders.ENDING, lampe.block());
        assertEquals(2, lampe.explanation().split("\n").length);
        assertEquals(SortGenders.EXCEPTION, SortGenders.rule("Name", "der", none).block());
        assertEquals(SortGenders.EXCEPTION, SortGenders.rule("Junge", "der", none).block());
        assertEquals(SortGenders.EXCEPTION, SortGenders.rule("Auge", "das", none).block());
        // Un masculin en -e qui n'est pas une exception connue : rien de sûr à dire.
        assertNull(SortGenders.rule("Tee", "der", none));
    }

    @Test
    void uneMancheDeGenreLimiteLesExceptionsEtNeMontrePasLArticle() {
        List<GamePools.Word> words = new ArrayList<>(List.of(noun("Zeitung", "die", "Zeitungen", "le journal"),
                noun("Wohnung", "die", "Wohnungen", "l’appartement"), noun("Freiheit", "die", null, "la liberté"),
                noun("Mädchen", "das", "Mädchen", "la fille"), noun("Brötchen", "das", "Brötchen", "le petit pain"),
                noun("Tourismus", "der", null, "le tourisme"), noun("Montag", "der", "Montage", "lundi"),
                noun("Sommer", "der", "Sommer", "l’été"), noun("Lampe", "die", "Lampen", "la lampe"),
                noun("Name", "der", "Namen", "le nom"), noun("Junge", "der", "Jungen", "le garçon"),
                noun("Auge", "das", "Augen", "l’œil"), noun("Ende", "das", "Enden", "la fin"),
                noun("Moment", "der", "Momente", "le moment"), noun("Universität", "die", "Universitäten", "l’université")));
        GamePools.Pool pool = pool("A1", words, List.of());
        List<Item> items = SortGames.draw(GameRules.GENDERS, List.of(pool), null, 12, 8, new Random(4));
        assertNotNull(items);
        assertEquals(12, items.size());
        Set<String> nouns = new HashSet<>();
        for (Item item : items) {
            assertTrue(nouns.add(item.word()), "un nom une fois : " + item.word());
            assertEquals(item.article() + " " + item.word(), item.sentence());
            assertEquals(List.of(item.article()), item.correctIds());
            assertNotNull(item.explanation());
            GameRules.ItemView view = GameRules.view(GameRules.GENDERS, item);
            assertNull(view.article(), "le genre est la question");
            assertEquals(3, view.options().size());
        }
        long exceptions = items.stream().filter(item -> item.explanation().startsWith("Exception")).count();
        assertTrue(exceptions <= 2, "deux exceptions au plus sur douze : " + exceptions);
        assertEquals(List.of("k1", "k2", "k3"), items.subList(0, 3).stream().map(Item::id).toList());
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Pluriels

    @Test
    void laFormationDuPlurielSeLitAuSingulierEtAuPluriel() {
        assertEquals(SortPlurals.E, SortPlurals.classOf("Tisch", "Tische"));
        assertEquals(SortPlurals.E, SortPlurals.classOf("Bus", "Busse"));
        assertEquals(SortPlurals.E, SortPlurals.classOf("Zeugnis", "Zeugnisse"));
        assertEquals(SortPlurals.UMLAUT_E, SortPlurals.classOf("Stuhl", "Stühle"));
        assertEquals(SortPlurals.UMLAUT_E, SortPlurals.classOf("Stadt", "Städte"));
        assertEquals(SortPlurals.ER, SortPlurals.classOf("Kind", "Kinder"));
        assertEquals(SortPlurals.UMLAUT_ER, SortPlurals.classOf("Haus", "Häuser"));
        assertEquals(SortPlurals.UMLAUT_ER, SortPlurals.classOf("Buch", "Bücher"));
        assertEquals(SortPlurals.EN, SortPlurals.classOf("Lampe", "Lampen"));
        assertEquals(SortPlurals.EN, SortPlurals.classOf("Frau", "Frauen"));
        assertEquals(SortPlurals.EN, SortPlurals.classOf("Lehrerin", "Lehrerinnen"));
        assertEquals(SortPlurals.S, SortPlurals.classOf("Auto", "Autos"));
        assertEquals(SortPlurals.NONE, SortPlurals.classOf("Lehrer", "Lehrer"));
        assertEquals(SortPlurals.UMLAUT, SortPlurals.classOf("Vater", "Väter"));
        assertEquals(SortPlurals.UMLAUT, SortPlurals.classOf("Garten", "Gärten"));
        // Autres formes (Museum → Museen) : pas proposées.
        assertNull(SortPlurals.classOf("Museum", "Museen"));
    }

    @Test
    void unPlurielSeCorrigeAvecLaFormeJusteEtSaRegle() {
        List<Candidate> candidates = SortPlurals.candidates(List.of(noun("Lehrerin", "die", "Lehrerinnen", "la professeure"),
                noun("Haus", "das", "die Häuser", "la maison"), noun("Museum", "das", "Museen", "le musée")));
        assertEquals(2, candidates.size());
        Item lehrerin = candidates.get(0).item();
        assertEquals("die Lehrerinnen", lehrerin.sentence());
        assertEquals("Les noms féminins en -in doublent le n au pluriel : -innen.", lehrerin.explanation());
        Item haus = candidates.get(1).item();
        assertEquals(List.of(SortPlurals.UMLAUT_ER), haus.correctIds());
        assertEquals("die Häuser", haus.sentence());
        // Pluriels : l'article du singulier est montré (il aide à deviner).
        assertEquals("das", GameRules.view(GameRules.PLURALS, haus.withId("k1")).article());
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Prépositions et cas

    @Test
    void chaquePrepositionASonCas() {
        assertEquals(SortCases.DAT, SortCases.preposition("mit", null).answer());
        assertEquals("mit + Dat.", SortCases.preposition("mit", null).item().sentence());
        assertEquals(SortCases.ACC, SortCases.preposition("für", null).answer());
        assertEquals(SortCases.GEN, SortCases.preposition("wegen", null).answer());
        assertTrue(SortCases.preposition("wegen", null).item().explanation().contains("à l’oral"));
        Candidate in = SortCases.preposition("in", null);
        assertEquals(SortCases.MIXED, in.answer());
        assertEquals("in + Dat. (wo?) / + Akk. (wohin?)", in.item().sentence());
        assertFalse(SortCases.TABLE.containsKey("bis"), "bis se passe d’article ou se combine : pas de case sûre");
    }

    @Test
    void lesGroupesDesPhrasesSeRangentAuCasDuDeterminant() {
        Lexicon lexicon = lexicon(noun("Bus", "der", "Busse", "le bus"), noun("Arbeit", "die", "Arbeiten", "le travail"),
                noun("Kind", "das", "Kinder", "l’enfant"), noun("Regen", "der", null, "la pluie"),
                noun("Freund", "der", "Freunde", "l’ami"), noun("Lehrer", "der", "Lehrer", "le professeur"));
        Map<String, String> cases = new java.util.LinkedHashMap<>();
        for (String sentence : List.of("Ich fahre mit dem Bus zur Arbeit.", "Wir warten auf den Bus.",
                "Er spielt mit den Kindern.", "Wegen des Regens bleiben wir zu Hause.", "Das Geschenk ist für den Lehrer.",
                "Sie geht ohne ihren Freund.")) {
            for (Candidate candidate : SortCases.groups(sentence, null, lexicon)) cases.put(candidate.item().word(), candidate.answer());
        }
        assertEquals(SortCases.DAT, cases.get("mit dem Bus"));
        assertEquals(SortCases.DAT, cases.get("zur Arbeit"));
        assertEquals(SortCases.ACC, cases.get("auf den Bus"));
        assertEquals(SortCases.DAT, cases.get("mit den Kindern"));
        assertEquals(SortCases.GEN, cases.get("wegen des Regens"));
        assertEquals(SortCases.ACC, cases.get("für den Lehrer"));
        assertEquals(SortCases.ACC, cases.get("ohne ihren Freund"));
        Candidate group = SortCases.groups("Wir warten auf den Bus.", null, lexicon).get(0);
        assertEquals(SortCases.GROUP, group.item().kind());
        assertEquals("Wir warten auf den Bus.", group.item().context());
        assertEquals("auf den Bus (Akk.)", group.item().sentence());
        assertEquals(2, group.item().explanation().split("\n").length);
    }

    @Test
    void uneRectionDuCoursDonneLeCasDeLaPrepositionMixte() {
        GamePools.Word warten = word("warten", "verb", "attendre", "Wir warten auf den Bus.",
                List.of(new GamePools.Government("auf", "accusative", null)));
        Candidate rection = SortCases.rection(warten, "warten", "auf", "accusative");
        assertNotNull(rection);
        assertEquals("warten auf …", rection.item().word());
        assertEquals("warten auf + Akk.", rection.item().sentence());
        assertEquals("auf", rection.item().context());
        // Un cas que la préposition ne prend jamais (mit + accusatif) : écarté.
        assertNull(SortCases.rection(word("rechnen", "verb", "compter", null, List.of()), "rechnen", "mit", "accusative"));
        assertEquals("Angst vor … haben", SortCases.rectionLabel("Angst haben", "expression", null, "vor"));
        assertEquals("der Grund für …", SortCases.rectionLabel("Grund", "noun", "der", "für"));
        // Le groupe de la phrase d'exemple dit d'où vient le cas.
        Lexicon lexicon = lexicon(noun("Bus", "der", "Busse", "le bus"), warten);
        Candidate group = SortCases.groups("Wir warten auf den Bus.", warten, lexicon).get(0);
        assertTrue(group.item().explanation().startsWith("Ici, le cas vient de warten : auf + accusatif."));
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Verbes

    @Test
    void separableOuInseparableSelonLePrefixeEtLeParticipe() {
        Lexicon lexicon = lexicon(verb("kommen", false, null, "sein", "gekommen", "kam", "venir"),
                verb("suchen", false, null, "haben", "gesucht", "suchte", "chercher"));
        GamePools.Word ankommen = verb("ankommen", true, "an", "sein", "angekommen", "kam an", "arriver");
        Candidate an = SortVerbs.separable(ankommen, ankommen.verb(), "ankommen", "ankommen", lexicon);
        assertEquals(SortVerbs.YES, an.answer());
        assertEquals("an|kommen", an.item().sentence());
        assertTrue(an.item().explanation().contains("angekommen"));
        GamePools.Word besuchen = verb("besuchen", false, null, "haben", "besucht", "besuchte", "rendre visite");
        Candidate be = SortVerbs.separable(besuchen, besuchen.verb(), "besuchen", "besuchen", lexicon);
        assertEquals(SortVerbs.NO, be.answer());
        assertTrue(be.item().explanation().startsWith("be- est un préfixe inséparable"));
        // betteln n'a pas de préfixe : le participe en ge- le dit.
        GamePools.Word betteln = verb("betteln", false, null, "haben", "gebettelt", "bettelte", "mendier");
        assertNull(SortVerbs.separable(betteln, betteln.verb(), "betteln", "betteln", lexicon));
        // Un long radical en -ieren n'est pas un préfixe (zertifizieren).
        assertNull(SortVerbs.inseparable("zertifizieren", lexicon));
        assertEquals("ge", SortVerbs.inseparable("gewinnen", lexicon));
        assertNull(SortVerbs.inseparable("gehen", lexicon));
    }

    @Test
    void lAuxiliaireEtLaForceDuVerbe() {
        GamePools.Word fahren = verb("fahren", false, null, "sein", "gefahren", "fuhr", "aller en voiture");
        Candidate sein = SortVerbs.auxiliary(fahren, fahren.verb(), "fahren", "fahren");
        assertEquals(SortVerbs.SEIN, sein.answer());
        assertEquals("ist gefahren", sein.item().sentence());
        GamePools.Word bleiben = verb("bleiben", false, null, "sein", "geblieben", "blieb", "rester");
        assertTrue(SortVerbs.auxiliary(bleiben, bleiben.verb(), "bleiben", "bleiben").item().explanation()
                .startsWith("bleiben fait son parfait avec sein sans dire de déplacement"));
        GamePools.Word stehen = verb("stehen", false, null, "haben", "gestanden", "stand", "être debout");
        assertTrue(SortVerbs.auxiliary(stehen, stehen.verb(), "stehen", "stehen").item().explanation().contains("Suisse"));
        assertEquals(SortVerbs.STRONG, SortVerbs.strengthOf(fahren.verb(), "fahren", "gefahren"));
        GamePools.Word machen = verb("machen", false, null, "haben", "gemacht", "machte", "faire");
        assertEquals(SortVerbs.WEAK, SortVerbs.strengthOf(machen.verb(), "machen", "gemacht"));
        GamePools.Word arbeiten = verb("arbeiten", false, null, "haben", "gearbeitet", "arbeitete", "travailler");
        assertEquals(SortVerbs.WEAK, SortVerbs.strengthOf(arbeiten.verb(), "arbeiten", "gearbeitet"));
        GamePools.Word bringen = verb("bringen", false, null, "haben", "gebracht", "brachte", "apporter");
        assertEquals(SortVerbs.MIXED, SortVerbs.strengthOf(bringen.verb(), "bringen", "gebracht"));
        GamePools.Word einkaufen = verb("einkaufen", true, "ein", "haben", "eingekauft", "kaufte ein", "faire les courses");
        assertEquals(SortVerbs.WEAK, SortVerbs.strengthOf(einkaufen.verb(), "einkaufen", "eingekauft"));
        Candidate strength = SortVerbs.strength(fahren, fahren.verb(), "fahren", "fahren");
        assertEquals("fahren – fuhr – ist gefahren", strength.item().sentence());
    }

    @Test
    void uneMancheDeVerbesGardeSesBlocsDansLOrdreEtUnVerbeUneFois() {
        List<GamePools.Word> words = List.of(
                verb("ankommen", true, "an", "sein", "angekommen", "kam an", "arriver"),
                verb("aufstehen", true, "auf", "sein", "aufgestanden", "stand auf", "se lever"),
                verb("einkaufen", true, "ein", "haben", "eingekauft", "kaufte ein", "faire les courses"),
                verb("besuchen", false, null, "haben", "besucht", "besuchte", "rendre visite"),
                verb("verstehen", false, null, "haben", "verstanden", "verstand", "comprendre"),
                verb("bezahlen", false, null, "haben", "bezahlt", "bezahlte", "payer"),
                verb("fahren", false, null, "sein", "gefahren", "fuhr", "aller en voiture"),
                verb("gehen", false, null, "sein", "gegangen", "ging", "aller"),
                verb("machen", false, null, "haben", "gemacht", "machte", "faire"),
                verb("spielen", false, null, "haben", "gespielt", "spielte", "jouer"),
                verb("bringen", false, null, "haben", "gebracht", "brachte", "apporter"),
                verb("schreiben", false, null, "haben", "geschrieben", "schrieb", "écrire"),
                verb("lernen", false, null, "haben", "gelernt", "lernte", "apprendre"),
                verb("kommen", false, null, "sein", "gekommen", "kam", "venir"));
        List<Item> items = SortGames.draw(GameRules.VERBS, List.of(pool("A1", words, List.of())), null, 12, 8, new Random(2));
        assertNotNull(items);
        assertTrue(items.size() >= 8);
        Set<String> verbs = new HashSet<>();
        String previousKind = null;
        List<String> kinds = new ArrayList<>();
        for (Item item : items) {
            assertTrue(verbs.add(item.word()), "un verbe une fois : " + item.word());
            if (!item.kind().equals(previousKind)) kinds.add(item.kind());
            previousKind = item.kind();
        }
        assertEquals(kinds.stream().distinct().toList(), kinds, "les blocs se suivent sans se mélanger");
        assertEquals(SortVerbs.BLOCKS.stream().filter(kinds::contains).toList(), kinds);
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Tirage, bilan, direct

    @Test
    void sansAssezDElementsLeJeuNEstPasPropose() {
        GamePools.Pool small = pool("A1", List.of(noun("Zeitung", "die", "Zeitungen", "le journal"),
                noun("Mädchen", "das", "Mädchen", "la fille")), List.of());
        assertNull(SortGames.draw(GameRules.GENDERS, List.of(small), null, 12, 8, new Random(1)));
        assertFalse(SortGames.available(GameRules.GENDERS, List.of(small), null));
        assertFalse(LevelDraws.available(GameRules.GENDERS, small));
        // Une seule case possible : pas de jeu non plus.
        List<GamePools.Word> feminine = new ArrayList<>();
        for (String noun : List.of("Zeitung", "Wohnung", "Rechnung", "Meinung", "Übung", "Prüfung", "Sitzung", "Lösung",
                "Werbung", "Heizung")) {
            feminine.add(noun(noun, "die", noun + "en", "mot"));
        }
        assertNull(SortGames.draw(GameRules.GENDERS, List.of(pool("A1", feminine, List.of())), null, 12, 8, new Random(1)));
    }

    @Test
    void lesMotsDejaVusSeulsSurLesCoursVus() {
        List<GamePools.Word> words = new ArrayList<>();
        for (String noun : List.of("Zeitung", "Wohnung", "Rechnung", "Freiheit", "Mädchen", "Brötchen", "Tourismus",
                "Montag", "Sommer", "Lampe", "Universität", "Dokument")) {
            String article = noun.endsWith("chen") || noun.endsWith("ment") ? "das"
                    : noun.equals("Tourismus") || noun.equals("Montag") || noun.equals("Sommer") ? "der" : "die";
            words.add(noun(noun, article, null, "mot"));
        }
        GamePools.Pool pool = pool("A1", words, List.of());
        Set<String> seen = new HashSet<>();
        for (GamePools.Word word : words.subList(0, 9)) seen.add(SortGames.key(pool, word));
        assertTrue(seen.contains("lexicon|A1/m1/zeitung"));
        List<Item> items = SortGames.draw(GameRules.GENDERS, List.of(pool), seen, 12, 8, new Random(3));
        assertNotNull(items);
        assertEquals(9, items.size());
        assertTrue(items.stream().noneMatch(item -> List.of("Lampe", "Universität", "Dokument").contains(item.word())));
        seen.remove("lexicon|A1/m1/zeitung");
        seen.remove("lexicon|A1/m1/wohnung");
        assertNull(SortGames.draw(GameRules.GENDERS, List.of(pool), seen, 12, 8, new Random(3)));
    }

    @Test
    void leBilanCompteDixPointsParBonneCaseEtLErreurDuGenre() {
        List<Item> items = List.of(
                Item.sorted("Zeitung", "die", "le journal", null, null, null, SortGenders.OPTIONS, "die", "die Zeitung",
                        "Les noms en -ung sont toujours féminins.", null).withId("k1"),
                Item.sorted("Mädchen", "das", "la fille", null, null, null, SortGenders.OPTIONS, "das", "das Mädchen",
                        "Les diminutifs…", null).withId("k2"),
                Item.sorted("Montag", "der", "lundi", null, null, null, SortGenders.OPTIONS, "der", "der Montag",
                        "Les jours…", null).withId("k3"));
        ObjectNode answers = GameStore.JSON.createObjectNode();
        ObjectNode attempts = answers.putObject("attempts");
        attempts.putArray("k1").addObject().put("correct", true).put("atMs", 2000).put("choice", "die");
        attempts.putArray("k2").addObject().put("correct", false).put("atMs", 5000).put("choice", "der");
        GameRules.Outcome genders = GameRules.choiceOutcome(GameRules.GENDERS, items, answers, 9000L, 9000);
        assertEquals(5, genders.score(), "10 − 5, l’élément sans réponse ne retire rien");
        assertEquals(30, genders.maxScore());
        assertEquals(1, genders.correct());
        assertEquals("das Mädchen", genders.details().get(1).expected());
        GameRules.Outcome plurals = GameRules.choiceOutcome(GameRules.PLURALS, items, answers, 9000L, 9000);
        assertEquals(10, plurals.score(), "pas de point retiré hors Genre avancé");
        Item houses = Item.sorted("Haus", "das", "la maison", null, null, null, SortPlurals.OPTIONS, SortPlurals.UMLAUT_ER,
                "die Häuser", "…", null);
        assertEquals("¨-er · die Häuser", SortGames.expected(GameRules.PLURALS, houses), "la bonne case, puis la forme");
        Item pay = Item.sorted("bezahlen", null, "payer", null, SortVerbs.SEPARABLE, null, SortVerbs.SEPARABLE_OPTIONS,
                SortVerbs.NO, "bezahlen", "…", null);
        assertEquals("Inséparable · bezahlen", SortGames.expected(GameRules.VERBS, pay));
        assertEquals("die Zeitung", SortGames.expected(GameRules.GENDERS, items.get(0)), "le genre se lit dans la forme");
        GameRules.RulesView rules = GameRules.rules(GameRules.GENDERS, 12);
        assertEquals(120, rules.maxScore());
        assertEquals(-5, rules.perWrong());
        assertEquals(12, GameRules.rules(GameRules.GENDERS, 12).questionSeconds());
        assertEquals(15, GameRules.rules(GameRules.CASES, 12).questionSeconds());
        assertTrue(GameRules.checked(GameRules.VERBS));
        assertTrue(GameRules.choices(GameRules.CASES));
        assertNull(GameRules.timeLimitSeconds(GameRules.CASES));
    }

    @Test
    void leDirectSuitLesReponsesVerifiees() {
        List<Item> items = List.of(
                Item.sorted("mit", null, "avec", null, SortCases.PREPOSITION, null, SortCases.OPTIONS, "dative", "mit + Dat.",
                        "…", null).withId("k1"),
                Item.sorted("für", null, "pour", null, SortCases.PREPOSITION, null, SortCases.OPTIONS, "accusative",
                        "für + Akk.", "…", null).withId("k2"));
        ObjectNode answers = GameStore.JSON.createObjectNode();
        ObjectNode attempts = answers.putObject("attempts");
        attempts.putArray("k2").addObject().put("correct", false).put("atMs", 4000);
        attempts.putArray("k1").addObject().put("correct", true).put("atMs", 2000);
        LiveRaceRules.Progress progress = LiveRaceRules.progress(GameRules.CASES, items, answers, 5000);
        assertEquals(2, progress.answered());
        assertEquals(1, progress.correct());
        assertEquals(10, progress.score());
        assertEquals(0, progress.streak());
        assertEquals(Boolean.FALSE, progress.last());
        List<LiveRaceRules.Step> steps = LiveRaceRules.timeline(GameRules.CASES, items, answers, 10, 1, 6000);
        assertEquals(2000, steps.get(0).atMs());
        assertEquals(1, steps.get(0).correct());
        assertEquals(12, LiveRaceRules.itemCount(GameRules.CASES));
        assertTrue(LiveRaceRules.GAMES.containsAll(SortGames.GAMES));
        assertEquals("Prépositions et cas", LiveRaceRules.NAMES.get(GameRules.CASES));
    }

    @Test
    void laVueNeDonneJamaisLaBonneCase() throws Exception {
        Item item = Item.sorted("auf den Bus", null, null, null, SortCases.GROUP, "Wir warten auf den Bus.",
                SortCases.CASE_OPTIONS, "accusative", "auf den Bus (Akk.)", "auf est une préposition mixte…", null).withId("k1");
        JsonNode view = GameStore.JSON.valueToTree(GameRules.view(GameRules.CASES, item));
        assertEquals("auf den Bus", view.path("word").asText());
        assertEquals("Wir warten auf den Bus.", view.path("context").asText());
        assertEquals("group", view.path("kind").asText());
        assertEquals(3, view.path("options").size(), "un groupe : le cas employé, jamais « mixte »");
        assertFalse(view.toString().contains("Akk."));
        assertFalse(view.has("correctIds"));
        // Les autres jeux gardent leur forme : ni kind ni context.
        JsonNode card = GameStore.JSON.valueToTree(GameRules.view(GameRules.MATCH,
                Item.card("c1", "Tisch", "der", "la table", null, "noun", "meaning")));
        assertFalse(card.has("kind"));
        assertFalse(card.has("context"));
        // Un élément enregistré avant EVO-158 (sans kind, context ni example) se relit tel quel.
        Item old = GameStore.JSON.readValue("{\"id\":\"c1\",\"word\":\"Tisch\",\"extra\":1}", Item.class);
        assertEquals("Tisch", old.word());
        assertNull(old.kind());
        assertFalse(GameStore.JSON.writeValueAsString(old).contains("\"kind\""));
    }

    @Test
    void lesListesDesJeuxComptentLaFamille() {
        assertTrue(GameRules.GAMES.containsAll(SortGames.GAMES));
        assertTrue(GameRules.ROUND_GAMES.containsAll(SortGames.GAMES));
        assertTrue(DailyRules.GAMES.containsAll(SortGames.GAMES));
        assertTrue(ChallengeRules.GAMES.containsAll(SortGames.GAMES));
        assertEquals("Genre avancé", DailyRules.GAME_NAMES.get(GameRules.GENDERS));
        assertEquals(SortGames.MIN_KEPT, DailyRules.minimum(GameRules.VERBS));
        assertEquals(12, LevelDraws.count(GameRules.PLURALS, LevelDraws.NORMAL));
        assertEquals(20, LevelDraws.count(GameRules.PLURALS, LevelDraws.LONG));
        assertEquals("Défi LinguaKlar · Pluriels", DailyRules.title(DailyRules.TEAM, GameRules.PLURALS));
    }
}
