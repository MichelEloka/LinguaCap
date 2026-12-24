package org.linguacap.assessment;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.ws.rs.WebApplicationException;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.linguacap.assessment.LiveRules.Option;
import org.linguacap.assessment.LiveRules.Question;

/** Quiz proposé par LinguaKlar (EVO-122, §4.4) : genres, intrus, filtres, déterminisme et absence de doublon. */
class LiveGeneratorTest {
    static final ObjectMapper JSON = new ObjectMapper();

    static final JsonNode POOL = LiveRulesTest.json("""
            {'versionId':'a1000000-0000-4000-8000-000000000001','levelCode':'A1',
             'modules':[{'id':'a1-zahlen','title':'Les nombres'},{'id':'a1-kurs','title':'Au cours'}],
             'vocabulary':[
               {'moduleId':'a1-kurs','entryId':'tisch','word':'Tisch','article':'der','partOfSpeech':'noun','translation':'la table'},
               {'moduleId':'a1-kurs','entryId':'stuhl','word':'Stuhl','article':'der','partOfSpeech':'noun','translation':'la chaise'},
               {'moduleId':'a1-kurs','entryId':'lampe','word':'Lampe','article':'die','partOfSpeech':'noun','translation':'la lampe'},
               {'moduleId':'a1-kurs','entryId':'buch','word':'Buch','article':'das','partOfSpeech':'noun','translation':'le livre'},
               {'moduleId':'a1-kurs','entryId':'heft','word':'Heft','article':'das','partOfSpeech':'noun','translation':'le cahier'},
               {'moduleId':'a1-zahlen','entryId':'alt','word':'alt','article':null,'partOfSpeech':'adjective','translation':'âgé ; vieux'},
               {'moduleId':'a1-zahlen','entryId':'neu','word':'neu','article':null,'partOfSpeech':'adjective','translation':'nouveau'},
               {'moduleId':'a1-zahlen','entryId':'zaehlen','word':'zählen','article':null,'partOfSpeech':'verb','translation':'compter'}],
             'questions':[
               {'moduleId':'a1-kurs','activityId':'a1-kurs-lesen','lessonId':'a1-kurs-lesen','questionId':'q1','competence':'lecture',
                'prompt':'Complétez : Ich ___ Anna.','options':[{'id':'a','label':'heiße'},{'id':'b','label':'heißt'},
                {'id':'c','label':'heißen'},{'id':'d','label':'heiß'},{'id':'e','label':'hieß'}],'correctIds':['a']},
               {'moduleId':'a1-kurs','activityId':'a1-kurs-lesen','lessonId':'a1-kurs-lesen','questionId':'q2','competence':'lecture',
                'prompt':'D’après le texte, où habite Anna ?','options':[{'id':'a','label':'Berlin'},{'id':'b','label':'Wien'}],
                'correctIds':['a']},
               {'moduleId':'a1-kurs','activityId':'a1-kurs-lesen','lessonId':'a1-kurs-lesen','questionId':'q3','competence':'lecture',
                'prompt':'Écoutez et choisissez.','options':[{'id':'a','label':'eins'},{'id':'b','label':'zwei'}],'correctIds':['a']}]}
            """);

    @Test
    void chaqueGenreDonneSaQuestionAvecSaBonneReponse() {
        LiveGenerator.Generated generated = LiveGenerator.generate(JSON, POOL, 10, LiveGenerator.KINDS, 42);
        List<Question> questions = generated.questions();
        assertEquals(10, questions.size());
        Set<String> kinds = new HashSet<>();
        for (Question question : questions) {
            kinds.add(question.sourceRef().substring(0, question.sourceRef().indexOf(':')));
            assertEquals(LiveRules.CHOICE, question.kind());
            assertEquals(1, question.correctIds().size());
            assertTrue(question.options().size() >= 2 && question.options().size() <= 4);
            assertTrue(question.options().stream().map(Option::id).toList().containsAll(question.correctIds()));
            assertTrue(question.prompt().length() <= 200);
        }
        assertEquals(Set.of("vocabulary", "translation", "gender", "question"), kinds, "genres alternés");
        assertEquals(1, generated.sources().path("counts").path("grammar").asInt(), "une seule question du cours retenue");
        assertEquals("A1", generated.sources().path("levelCode").asText());
    }

    @Test
    void lesIntrusSontDeMemeNatureEtLeGenreDitDerDieDas() {
        List<Question> vocabulary = LiveGenerator.generate(JSON, POOL, 8, List.of("vocabulary"), 1).questions();
        Question table = vocabulary.stream().filter(question -> question.prompt().contains("der Tisch")).findFirst().orElseThrow();
        assertEquals(4, table.options().size());
        String answer = label(table, table.correctIds().get(0));
        assertEquals("la table", answer);
        assertTrue(table.options().stream().map(Option::label).allMatch(label -> label.startsWith("la ") || label.startsWith("le ")),
                "intrus parmi les noms : " + table.options());
        List<Question> translation = LiveGenerator.generate(JSON, POOL, 8, List.of("translation"), 1).questions();
        Question book = translation.stream().filter(question -> question.prompt().contains("le livre")).findFirst().orElseThrow();
        assertEquals("das Buch", label(book, book.correctIds().get(0)), "mot allemand avec son article");
        List<Question> gender = LiveGenerator.generate(JSON, POOL, 5, List.of("gender"), 1).questions();
        assertEquals(5, gender.size(), "les cinq noms");
        Question lamp = gender.stream().filter(question -> question.prompt().contains("« Lampe »")).findFirst().orElseThrow();
        assertEquals(List.of("der", "die", "das"), lamp.options().stream().map(Option::label).toList());
        assertEquals("die", label(lamp, lamp.correctIds().get(0)));
    }

    @Test
    void lesQuestionsQuiRenvoientAUnTexteOuAUnSonSontEcarteesEtLesReponsesLimiteesAQuatre() {
        List<Question> grammar = LiveGenerator.generate(JSON, POOL, 5, List.of("grammar"), 3).questions();
        assertEquals(1, grammar.size(), "« D’après le texte » et « Écoutez » écartées");
        assertEquals(4, grammar.get(0).options().size(), "la bonne et trois autres");
        assertEquals("heiße", label(grammar.get(0), grammar.get(0).correctIds().get(0)));
        assertTrue(LiveGenerator.NEEDS_SUPPORT.matcher("Écoutez le dialogue.").find());
        assertFalse(LiveGenerator.NEEDS_SUPPORT.matcher("Complétez : Wir ___ Deutsch.").find());
    }

    @Test
    void leTirageEstDeterministeEtSansDoublon() {
        List<Question> first = LiveGenerator.generate(JSON, POOL, 12, LiveGenerator.KINDS, 7).questions();
        List<Question> again = LiveGenerator.generate(JSON, POOL, 12, LiveGenerator.KINDS, 7).questions();
        assertEquals(first, again, "même graine, même quiz");
        assertEquals(first.size(), new HashSet<>(first.stream().map(Question::prompt).toList()).size(), "aucun énoncé en double");
        Set<String> entries = new HashSet<>();
        for (Question question : first) {
            if (question.sourceRef().startsWith("question:")) continue;
            assertTrue(entries.add(LiveGenerator.entryOf(question.sourceRef())),
                    "un mot n’est demandé qu’une fois dans chaque sens : " + question.sourceRef());
        }
        assertEquals("word:a1-kurs/tisch", LiveGenerator.entryOf("translation:a1-kurs/tisch"), "questions miroirs");
        List<Question> other = LiveGenerator.generate(JSON, POOL, 12, LiveGenerator.KINDS, 8).questions();
        assertFalse(first.equals(other), "une autre graine change le quiz");
    }

    /** Réserve à pièges (EVO-147) : sens proches, noms à deux articles, pluriel seul, adjectif employé comme nom. */
    static final JsonNode TRAPS = LiveRulesTest.json("""
            {'versionId':'a1000000-0000-4000-8000-000000000002','levelCode':'A2','modules':[{'id':'a2-m','title':'Pièges'}],
             'vocabulary':[
               {'moduleId':'a2-m','entryId':'auch','word':'auch','article':null,'partOfSpeech':'adverb','translation':'aussi'},
               {'moduleId':'a2-m','entryId':'ebenfalls','word':'ebenfalls','article':null,'partOfSpeech':'adverb','translation':'également, aussi'},
               {'moduleId':'a2-m','entryId':'abend','word':'Abend','article':'der','partOfSpeech':'noun','translation':'le soir'},
               {'moduleId':'a2-m','entryId':'abendessen','word':'Abendessen','article':'das','partOfSpeech':'noun','translation':'le repas du soir'},
               {'moduleId':'a2-m','entryId':'see-lac','word':'See','article':'der','partOfSpeech':'noun','translation':'le lac'},
               {'moduleId':'a2-m','entryId':'see-mer','word':'See','article':'die','partOfSpeech':'noun','translation':'la mer'},
               {'moduleId':'a2-m','entryId':'eltern','word':'Eltern','article':'die','partOfSpeech':'noun','translation':'les parents'},
               {'moduleId':'a2-m','entryId':'bekannte','word':'Bekannte','article':'der','partOfSpeech':'noun','translation':'la connaissance'},
               {'moduleId':'a2-m','entryId':'teil','word':'Teil','article':'der','partOfSpeech':'noun','translation':'la partie'},
               {'moduleId':'a2-m','entryId':'zeitung','word':'Zeitung','article':'die','partOfSpeech':'noun','translation':'le journal'},
               {'moduleId':'a2-m','entryId':'fenster','word':'Fenster','article':'das','partOfSpeech':'noun','translation':'la fenêtre'},
               {'moduleId':'a2-m','entryId':'oft','word':'oft','article':null,'partOfSpeech':'adverb','translation':'souvent'},
               {'moduleId':'a2-m','entryId':'gern','word':'gern','article':null,'partOfSpeech':'adverb','translation':'volontiers'},
               {'moduleId':'a2-m','entryId':'hier','word':'hier','article':null,'partOfSpeech':'adverb','translation':'ici'}],
             'questions':[]}
            """);

    @Test
    void unIntrusNeVeutJamaisDireLaMemeChose() {
        for (long seed = 0; seed < 40; seed++) {
            for (Question question : LiveGenerator.generate(JSON, TRAPS, 20, List.of("vocabulary", "translation"), seed).questions()) {
                List<String> labels = question.options().stream().map(Option::label).toList();
                if (question.prompt().contains("« auch »")) assertFalse(labels.contains("également, aussi"), labels.toString());
                if (question.prompt().contains("« ebenfalls »")) assertFalse(labels.contains("aussi"), labels.toString());
                if (question.prompt().contains("« aussi »")) assertFalse(labels.contains("ebenfalls"), labels.toString());
                if (question.prompt().contains("« le soir »")) assertFalse(labels.contains("das Abendessen"), labels.toString());
                if (question.prompt().contains("« der Abend »")) assertFalse(labels.contains("le repas du soir"), labels.toString());
            }
        }
    }

    @Test
    void lArticleNEstDemandeQueSIlNeFaitAucunDoute() {
        List<Question> gender = LiveGenerator.generate(JSON, TRAPS, 10, List.of("gender"), 3).questions();
        Set<String> nouns = new HashSet<>();
        gender.forEach(question -> nouns.add(question.prompt().replaceAll(".*« (.+) ».*", "$1")));
        assertEquals(Set.of("Abend", "Abendessen", "Zeitung", "Fenster"), nouns,
                "ni der/die See, ni die Eltern (pluriel), ni der/die Bekannte, ni der/das Teil");
    }

    @Test
    void lesEnoncesDeMemeFormeNeComptentQuUneFois() {
        JsonNode twice = LiveRulesTest.json("""
                {'versionId':'v','levelCode':'A1','modules':[],'vocabulary':[],'questions':[
                  {'lessonId':'l1','questionId':'q1','prompt':'Complétez : Ich ___ Anna.','options':[{'id':'a','label':'heiße'},
                   {'id':'b','label':'heißt'}],'correctIds':['a']},
                  {'lessonId':'l2','questionId':'q1','prompt':'Complétez :  ich ___ Anna','options':[{'id':'a','label':'heiße'},
                   {'id':'b','label':'heißen'}],'correctIds':['a']},
                  {'lessonId':'l3','questionId':'q1','prompt':'Complétez : Du ___ Tom.','options':[{'id':'a','label':'heißt'},
                   {'id':'b','label':'heiße'}],'correctIds':['a']}]}
                """);
        assertEquals(2, LiveGenerator.generate(JSON, twice, 5, List.of("grammar"), 1).questions().size());
    }

    @Test
    void lesDemandesInvalidesSontRefusees() {
        assertEquals(400, status(() -> LiveGenerator.generate(JSON, POOL, 4, LiveGenerator.KINDS, 1)));
        assertEquals(400, status(() -> LiveGenerator.generate(JSON, POOL, 21, LiveGenerator.KINDS, 1)));
        assertEquals(400, status(() -> LiveGenerator.kinds(LiveRulesTest.json("['vocabulary','poesie']"))));
        assertEquals(409, status(() -> LiveGenerator.generate(JSON, LiveRulesTest.json("{'vocabulary':[],'questions':[]}"), 5,
                LiveGenerator.KINDS, 1)), "réserve vide");
        assertEquals(LiveGenerator.KINDS, LiveGenerator.kinds(null));
    }

    static String label(Question question, String id) {
        return question.options().stream().filter(option -> option.id().equals(id)).findFirst().orElseThrow().label();
    }

    static int status(Runnable action) {
        return assertThrows(WebApplicationException.class, action::run).getResponse().getStatus();
    }
}
