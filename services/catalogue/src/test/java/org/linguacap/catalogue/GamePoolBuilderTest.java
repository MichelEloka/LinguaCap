package org.linguacap.catalogue;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.catalogue.GamePoolBuilder.Government;
import org.linguacap.catalogue.GamePoolBuilder.Pool;
import org.linguacap.catalogue.GamePoolBuilder.Sentence;
import org.linguacap.catalogue.GamePoolBuilder.SourceModule;
import org.linguacap.catalogue.GamePoolBuilder.SourceOrder;
import org.linguacap.catalogue.GamePoolBuilder.Verb;
import org.linguacap.catalogue.GamePoolBuilder.Word;
import org.linguacap.catalogue.VersionDocument.VocabularyAudio;
import org.linguacap.catalogue.VersionDocument.VocabularyEntry;

/** Réservoir des jeux (EVO-157) : mots, genres, pluriels, verbes, rections et phrases tirés d'un cours. */
class GamePoolBuilderTest {
    private static final UUID VERSION = UUID.fromString("7b1d2c3e-4f50-4a61-8b72-93a4b5c6d7e8");

    private static VocabularyEntry entry(String id, String word, String article, String plural, String pos, String translation,
                                         String example, String note) {
        return new VocabularyEntry(id, word, article, plural, pos, translation, example, note, null, null);
    }

    private static Word word(String word, String pos, String note) {
        return GamePoolBuilder.word("m1", entry("e1", word, null, null, pos, "traduction", null, note), 0);
    }

    @Test
    void unNomGardeSonGenreEtSonPluriel() {
        Word tisch = GamePoolBuilder.word("a1-kurs", entry("tisch", " Tisch ", "der", "Tische", "noun", "la table",
                "Der Tisch ist neu und groß.", null), 3);
        assertEquals("a1-kurs/tisch", tisch.ref());
        assertEquals("Tisch", tisch.word());
        assertEquals("der", tisch.article());
        assertEquals("Tische", tisch.plural());
        assertNull(tisch.verb());
        assertEquals(3, tisch.order());
        Word adjective = GamePoolBuilder.word("m", entry("alt", "alt", "", "", "adjective", "âgé", null, null), 0);
        assertNull(adjective.article());
        assertNull(adjective.plural());
        assertNull(GamePoolBuilder.word("m", entry("x", "Wort", "der", null, "noun", " ", null, null), 0), "sans traduction");
        assertNull(GamePoolBuilder.word("m", entry(null, "Wort", "der", null, "noun", "mot", null, null), 0), "sans identifiant");
    }

    @Test
    void unVerbeSeparableDonneSaParticuleEtSonParfait() {
        Verb ankommen = word("ankommen", "verb", "séparable : an|kommen · Perfekt : ist angekommen").verb();
        assertEquals("ankommen", ankommen.infinitive());
        assertEquals(Boolean.TRUE, ankommen.separable());
        assertEquals("an", ankommen.prefix());
        assertEquals("sein", ankommen.auxiliary());
        assertEquals("angekommen", ankommen.participle());
        assertFalse(ankommen.reflexive());

        Verb reservieren = word("reservieren", "verb", "Perfekt sans ge- : hat reserviert").verb();
        assertEquals("haben", reservieren.auxiliary());
        assertEquals("reserviert", reservieren.participle());
        assertNull(reservieren.separable(), "la note ne dit rien de la particule");

        Verb widerrufen = word("widerrufen", "verb", "widerrief, hat widerrufen ; non séparable").verb();
        assertEquals(Boolean.FALSE, widerrufen.separable());
        assertEquals("widerrief", widerrufen.preterite());
        assertEquals("widerrufen", widerrufen.participle());
    }

    @Test
    void lePreteriteEtLePresentSontLusQuandLaNoteEstClaire() {
        Verb werben = word("werben", "verb", "wirbt, warb, hat geworben").verb();
        assertEquals("warb", werben.preterite());
        assertEquals("geworben", werben.participle());
        assertEquals(Map.of("er", "wirbt"), werben.present());

        Verb vorschlagen = word("vorschlagen", "verb", "séparable : vor|schlagen · schlug vor, hat vorgeschlagen").verb();
        assertEquals("schlug vor", vorschlagen.preterite());
        assertEquals("vor", vorschlagen.prefix());

        Verb sein = word("sein", "verb", "irrégulier : ich bin, du bist, er ist, Sie sind").verb();
        assertEquals(Map.of("ich", "bin", "du", "bist", "er", "ist", "Sie", "sind"), sein.present());
        assertNull(sein.participle(), "« er ist, » n'est pas un parfait");

        Verb gelten = word("gelten", "verb", "es gilt · Perfekt : hat gegolten").verb();
        assertEquals(Map.of("er", "gilt"), gelten.present());
        assertEquals("gegolten", gelten.participle());

        assertNull(word("anrufen", "verb", "séparable : an|rufen ; ich rufe meine Mutter an").verb().present(),
                "une phrase n'est pas une liste de formes");
        assertNull(word("regnen", "verb", "es regnet : il pleut").verb().present());
    }

    @Test
    void uneNoteAmbigueNeDonneAucuneForme() {
        Verb haengen = word("hängen", "verb", "Wohin? + acc. (hat gehängt) · Wo? + datif (hat gehangen)").verb();
        assertNull(haengen.participle(), "deux participes : rien plutôt qu'une forme douteuse");
        assertNull(haengen.auxiliary());
        Verb auswandern = word("auswandern", "verb", "séparable : aus|wandern · parfait avec sein").verb();
        assertEquals("sein", auswandern.auxiliary());
        assertNull(auswandern.participle());
        Verb ausruhen = word("sich ausruhen", "verb", "réfléchi et séparable : ich ruhe mich aus").verb();
        assertTrue(ausruhen.reflexive());
        assertEquals("ausruhen", ausruhen.infinitive());
        assertEquals(Boolean.TRUE, ausruhen.separable());
        assertNull(ausruhen.prefix(), "sans barre, la particule n'est pas devinée");
        assertEquals(Boolean.FALSE, word("verstehen", "verb", "inséparable").verb().separable());
    }

    @Test
    void lesRectionsDesVerbesEtDesPrepositions() {
        assertEquals(List.of(new Government("an", GamePoolBuilder.ACCUSATIVE, null)),
                word("sich gewöhnen", "verb", "sich an + accusatif gewöhnen").governs());
        assertEquals(List.of(new Government("mit", GamePoolBuilder.DATIVE, null), new Government("über", GamePoolBuilder.ACCUSATIVE, null)),
                word("sich streiten", "verb", "mit + datif (avec qn) ; über + accusatif (à propos de) · stritt, hat gestritten").governs());
        assertEquals(List.of(new Government("an", GamePoolBuilder.ACCUSATIVE, null)),
                word("sich wenden an", "verb", "+ accusatif · Ich wende mich mit einem Anliegen an Sie.").governs());
        assertEquals(List.of(new Government(null, GamePoolBuilder.ACCUSATIVE, null)),
                word("brauchen", "verb", "+ accusatif : Ich brauche einen Stift.").governs());
        assertEquals(List.of(new Government("auf", GamePoolBuilder.ACCUSATIVE, null)),
                word("auf etwas eingehen", "verb", "+ accusatif ; séparable : ein|gehen").governs());
        assertEquals("eingehen", word("auf etwas eingehen", "verb", "+ accusatif ; séparable : ein|gehen").verb().infinitive());
        assertEquals(List.of(new Government("zwischen", GamePoolBuilder.DATIVE, "wo"), new Government("zwischen", GamePoolBuilder.ACCUSATIVE, "wohin")),
                word("zwischen", "preposition", "Wo? + datif · Wohin? + accusatif").governs());
        assertEquals(List.of(new Government("wegen", GamePoolBuilder.GENITIVE, null)),
                word("wegen", "preposition", "+ génitif (à l’oral, souvent + datif)").governs());
        assertEquals(List.of(new Government("vor", GamePoolBuilder.DATIVE, null)),
                word("vor", "preposition", "lieu : vor + datif (vor dem Kino)").governs());
        assertTrue(word("kommen", "verb", "kommen aus + pays ou ville : Ich komme aus Belgien.").governs().isEmpty());
        assertTrue(word("sich trauen", "verb", "sich trauen + zu + infinitif").governs().isEmpty());
    }

    @Test
    void leReservoirGardeLOrdreDuCoursSansDoublonEtSesPhrases() {
        List<SourceModule> modules = List.of(
                new SourceModule("m1", "Au café", 1, List.of(
                        entry("kaffee", "Kaffee", "der", "Kaffees", "noun", "le café", "Ich trinke gern einen Kaffee.", null),
                        entry("bestellen", "bestellen", null, null, "verb", "commander", "Wir bestellen zwei Kaffee bitte.",
                                "Perfekt sans ge- : hat bestellt"),
                        entry("ja", "ja", null, null, "other", "oui", "Ja.", null))),
                new SourceModule("m2", "Encore", 2, List.of(
                        entry("kaffee2", "Kaffee", "der", "Kaffees", "noun", "le café (bis)", "Der Kaffee ist heiß heute.", null),
                        entry("museum", "Museum", "das", "Museen", "noun", "le musée", null, null))));
        List<SourceOrder> orders = List.of(
                new SourceOrder("m2", "l1", "q1", "Remettez les mots dans l’ordre.",
                        List.of(List.of("Am Sonntag", "bin", "ich", "ins Museum", "gegangen."))),
                new SourceOrder("m2", "l1", "q2", "Bilden Sie einen Satz. [fr] Remettez les mots dans l’ordre en commençant par « Wir ».",
                        List.of(List.of("Wir", "warten", "draußen"))),
                new SourceOrder("m2", "l1", "q3", "Deux solutions.", List.of(List.of("a", "b", "c"), List.of("b", "a", "c"))),
                new SourceOrder("m2", "l1", "q4", "Trop court.", List.of(List.of("Ja", "gut"))));
        Pool pool = GamePoolBuilder.build(VERSION, "de", "A1", "2026-12-23T10:00:00Z", modules, orders);
        assertEquals(List.of("m1/kaffee", "m1/bestellen", "m1/ja", "m2/museum"), pool.words().stream().map(Word::ref).toList(),
                "même article et même mot : la première entrée gagne");
        assertEquals(List.of("Ich trinke gern einen Kaffee.", "Wir bestellen zwei Kaffee bitte.",
                "Am Sonntag bin ich ins Museum gegangen.", "Wir warten draußen"), pool.sentences().stream().map(Sentence::text).toList());
        Sentence museum = pool.sentences().get(2);
        assertEquals(GamePoolBuilder.EXERCISE, museum.source());
        assertEquals(List.of("Am Sonntag", "bin", "ich", "ins Museum", "gegangen."), museum.tokens());
        assertEquals("das Museum", museum.hint(), "un nom du module présent dans la phrase sert d'indice");
        assertEquals("le musée", museum.hintTranslation());
        Sentence wir = pool.sentences().get(3);
        assertNull(wir.hint());
        assertEquals("Commencez par « Wir ».", wir.hintTranslation(), "sans mot du lexique : ce que dit la consigne française");
        Sentence kaffee = pool.sentences().get(0);
        assertEquals("der Kaffee", kaffee.hint());
        assertEquals(List.of("Ich", "trinke", "gern", "einen", "Kaffee."), kaffee.tokens());
        assertEquals(2, pool.counts().modules());
        assertEquals(4, pool.counts().words());
        assertEquals(2, pool.counts().nouns());
        assertEquals(2, pool.counts().plurals());
        assertEquals(1, pool.counts().verbs());
        assertEquals(1, pool.counts().participles());
        assertEquals(4, pool.counts().sentences());
        assertEquals(2, pool.counts().exerciseSentences());
    }

    @Test
    void laConsigneDonneLeContexteEtLeDebutImpose() {
        assertEquals("Pour demander comment le nom s’écrit.",
                GamePoolBuilder.orderPrompt("Remettez les mots dans l’ordre pour demander comment le nom s’écrit."));
        assertEquals("La médecin interdit le sport. Commencez par « Diese Woche ».", GamePoolBuilder.orderPrompt(
                "La médecin interdit le sport. Remettez les mots dans l’ordre en commençant par « Diese Woche »."));
        assertEquals("Donnez la raison avec weil.", GamePoolBuilder.orderPrompt("Donnez la raison avec weil : remettez les mots dans l’ordre."));
        assertEquals("Commencez par « Am Sonntag ».", GamePoolBuilder.orderPrompt("Remettez les mots dans l’ordre. Commencez par « Am Sonntag »."));
        assertEquals("Commencez par « Nachdem ».", GamePoolBuilder.orderPrompt(
                "Bilden Sie einen Satz. Beginnen Sie mit „Nachdem“. [fr] Remettez les mots dans l’ordre en commençant par « Nachdem »."));
        assertNull(GamePoolBuilder.orderPrompt("Bilden Sie einen Satz. [fr] Remettez les mots dans l’ordre."), "rien d'utile");
        assertNull(GamePoolBuilder.orderPrompt("D’après le texte, remettez les mots dans l’ordre."), "renvoie à un support");
    }

    @Test
    void leReservoirSeLitEnJsonStable() throws Exception {
        ObjectMapper json = new ObjectMapper();
        Pool pool = GamePoolBuilder.build(VERSION, "de", "A2", "2026-12-23T10:00:00Z", List.of(new SourceModule("m1", "Wo?", 1,
                List.of(entry("neben", "neben", null, null, "preposition", "à côté de", null, "Wo? + datif · Wohin? + accusatif")))),
                List.of());
        JsonNode tree = json.valueToTree(pool);
        assertEquals(GamePoolBuilder.FORMAT, tree.path("format").asInt());
        JsonNode governs = tree.path("words").get(0).path("governs");
        assertEquals("dative", governs.get(0).path("case").asText());
        assertEquals("wo", governs.get(0).path("question").asText());
        assertFalse(tree.path("words").get(0).has("article"), "les champs vides ne sont pas servis");
        assertFalse(tree.path("words").get(0).has("audio"), "mot sans son");
        assertEquals(pool, json.treeToValue(tree, Pool.class));
    }

    @Test
    void unMotGardeLeSonDuCours() throws Exception {
        // EVO-147 : Écoute, Écrire le mot et Paires cachées sur tout le niveau font entendre le son du cours.
        VocabularyAudio sound = new VocabularyAudio(" lexique-m1 ", 3, 1.5, 2.25);
        Word haus = GamePoolBuilder.word("m1", new VocabularyEntry("haus", "Haus", "das", "Häuser", "noun", "la maison", null, null,
                sound, null), 0);
        assertEquals(new GamePoolBuilder.Audio("lexique-m1", 3, 1.5, 2.25), haus.audio());
        assertNull(GamePoolBuilder.audio(new VocabularyAudio("lexique-m1", 3, 2, 2)), "passage vide");
        assertNull(GamePoolBuilder.audio(new VocabularyAudio(" ", 3, 1, 2)), "sans fichier");
        assertNull(GamePoolBuilder.audio(null));
        ObjectMapper json = new ObjectMapper();
        Pool pool = GamePoolBuilder.build(VERSION, "de", "A1", "2026-12-24T10:00:00Z", List.of(new SourceModule("m1", "Wohnen", 1,
                List.of(new VocabularyEntry("haus", "Haus", "das", "Häuser", "noun", "la maison", null, null, sound, null)))), List.of());
        JsonNode tree = json.valueToTree(pool);
        assertEquals(2, tree.path("format").asInt());
        assertEquals("lexique-m1", tree.path("words").get(0).path("audio").path("assetId").asText());
        assertEquals(1.5, tree.path("words").get(0).path("audio").path("start").asDouble());
        assertEquals(pool, json.treeToValue(tree, Pool.class));
    }

    @Test
    void unReservoirPlusRecentSeRelitSansSesChampsInconnus() throws Exception {
        // Comme le Catalogue (quarkus.jackson.fail-on-unknown-properties=true) : un retour arrière lit un réservoir enregistré
        // par une version plus récente sans rendre les jeux du niveau indisponibles.
        ObjectMapper strict = new ObjectMapper().enable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES);
        Pool pool = GamePoolBuilder.build(VERSION, "de", "A1", "2026-12-24T10:00:00Z", List.of(new SourceModule("m1", "Wohnen", 1,
                List.of(new VocabularyEntry("haus", "Haus", "das", "Häuser", "noun", "la maison", null, null,
                        new VocabularyAudio("lexique-m1", 3, 1.5, 2.25), null)))), List.of());
        ObjectNode tree = strict.valueToTree(pool);
        tree.put("later", true);
        ((ObjectNode) tree.path("counts")).put("later", 1);
        ((ObjectNode) tree.path("modules").get(0)).put("later", 1);
        ObjectNode word = (ObjectNode) tree.path("words").get(0);
        word.put("later", "x");
        ((ObjectNode) word.path("audio")).put("later", 1);
        assertEquals(pool, strict.treeToValue(tree, Pool.class));
    }
}
