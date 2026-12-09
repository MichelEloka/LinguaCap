package org.linguacap.learning;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.ws.rs.WebApplicationException;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.learning.PracticeRules.Context;
import org.linguacap.learning.PracticeRules.Inputs;
import org.linguacap.learning.PracticeRules.PracticeLevel;
import org.linguacap.learning.PracticeRules.PracticeOverview;
import org.linguacap.learning.PracticeRules.PracticeRecommendation;
import org.linguacap.learning.PracticeRules.Recommendation;
import org.linguacap.learning.PracticeRules.SectionView;
import org.linguacap.learning.PracticeRules.Series;
import org.linguacap.learning.PracticeRules.SkillView;

class PracticeRulesTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final UUID LEARNER = UUID.fromString("7d1f3c5a-2b4e-4f60-8a1b-9c0d2e3f4a5b");
    private static final UUID TEACHER = UUID.fromString("0c6f2b1e-3d4a-4b5c-8d6e-7f8091a2b3c4");
    private static final String A1_PRACTICE = "e0000000-0000-4000-8000-000000000001";
    private static final String A1_CERTIFICATION = "e0000000-0000-4000-8000-000000000002";
    private static final String B1_PRACTICE = "e0000000-0000-4000-8000-000000000003";

    private static JsonNode json(String text) {
        try {
            return JSON.readTree(text.replace('\'', '"'));
        } catch (Exception error) {
            throw new IllegalStateException(error);
        }
    }

    private static List<JsonNode> list(String text) {
        List<JsonNode> items = new ArrayList<>();
        json(text).forEach(items::add);
        return items;
    }

    private static int status(Runnable action) {
        return assertThrows(WebApplicationException.class, action::run).getResponse().getStatus();
    }

    /** GET /v1/tracks (cours), ?kind=practice et ?kind=certification, déjà filtrés sur la langue de l'élève. */
    private static final List<JsonNode> COURSES = list("""
            [{'versionId':'a1000000-0000-4000-8000-000000000001','levelCode':'A1','levelTitle':'Allemand A1','kind':'course'},
             {'versionId':'a2000000-0000-4000-8000-000000000001','levelCode':'A2','levelTitle':'Allemand A2','kind':'course'},
             {'versionId':'b1000000-0000-4000-8000-000000000001','levelCode':'B1','levelTitle':'Allemand B1','kind':'course'}]
            """);
    private static final List<JsonNode> PRACTICE = list("""
            [{'versionId':'%s','levelCode':'A1','kind':'practice'},{'versionId':'%s','levelCode':'B1','kind':'practice'},
             {'versionId':'e0000000-0000-4000-8000-000000000009','levelCode':'B2','kind':'practice'}]
            """.formatted(A1_PRACTICE, B1_PRACTICE));
    private static final List<JsonNode> CERTIFICATION = list("""
            [{'versionId':'%s','levelCode':'A1','kind':'certification'}]
            """.formatted(A1_CERTIFICATION));

    /** Banque d'entraînement A1 telle que GET /v1/internal/tracks/{id} la sert (structure, métadonnées, nombre de questions). */
    private static final JsonNode PRACTICE_TRACK = json("""
            {'versionId':'%s','levelId':'a1','levelCode':'A1','kind':'practice','modules':[
              {'id':'a1-x-gram','position':1,'title':'Grammaire','practice':{'skill':'grammaire'},'activities':[
                {'id':'a1-x-gram-01','kind':'exercise','title':'Le verbe en fin de phrase','estimatedMinutes':8,'lessonId':'a1-x2-a1-x-gram-01',
                 'questionCount':6,'practice':{'tags':['gram:nebensatz','thema:wohnen'],'difficulty':1}},
                {'id':'a1-x-gram-02','kind':'exercise','title':'Le parfait','estimatedMinutes':10,'lessonId':'a1-x2-a1-x-gram-02',
                 'questionCount':8,'practice':{'tags':['gram:perfekt'],'difficulty':2}},
                {'id':'a1-x-gram-03','kind':'exercise','title':'Les modaux','estimatedMinutes':10,'lessonId':'a1-x2-a1-x-gram-03',
                 'questionCount':10,'practice':{'tags':['gram:modalverben'],'difficulty':3}}]},
              {'id':'a1-x-ecrit','position':2,'title':'Production écrite','practice':{'skill':'ecrit'},'activities':[
                {'id':'a1-x-ecrit-01','kind':'mission','title':'Un message à une amie','estimatedMinutes':15,'lessonId':'a1-x2-a1-x-ecrit-01',
                 'questionCount':0,'practice':{'tags':['thema:freizeit'],'difficulty':1}}]},
              {'id':'a1-x-lect','position':3,'title':'Compréhension écrite','practice':{'skill':'lecture'},'activities':[
                {'id':'a1-x-lect-01','kind':'exercise','title':'Une annonce de travail','estimatedMinutes':8,'lessonId':'a1-x2-a1-x-lect-01',
                 'questionCount':6,'practice':{'tags':['thema:arbeit'],'difficulty':2}}]},
              {'id':'a1-x-oral','position':4,'title':'Production orale','practice':{'skill':'oral'},'activities':[
                {'id':'a1-x-oral-01','kind':'mission','title':'Se présenter','estimatedMinutes':10,'lessonId':'a1-x2-a1-x-oral-01',
                 'questionCount':0,'practice':{'tags':[],'difficulty':1}}]},
              {'id':'a1-x-autre','position':5,'title':'Sans type','practice':null,'activities':[]}]}
            """.formatted(A1_PRACTICE));

    private static final JsonNode CERTIFICATION_TRACK = json("""
            {'versionId':'%s','levelId':'a1','levelCode':'A1','kind':'certification','modules':[
              {'id':'a1-c-modell-1','position':1,'title':'Modèle 1','practice':{'skill':'certification','model':1,'passPercent':60,
                'sections':[{'section':'lesen','label':'Lesen · Compréhension écrite','minutes':25,'maxPoints':5,'strategies':'Lisez d’abord les questions.'},
                            {'section':'hoeren','label':'Hören · Compréhension orale','minutes':20,'maxPoints':5,'strategies':'Repérez les mots-clés.'},
                            {'section':'schreiben','label':'Schreiben · Production écrite','minutes':20,'maxPoints':20,'strategies':'Traitez chaque point.'},
                            {'section':'sprechen','label':'Sprechen · Production orale','minutes':15,'maxPoints':20,'passPercent':70,'strategies':'Parlez lentement.'}]},
               'activities':[
                {'id':'a1-c1-sprechen-1','kind':'mission','title':'Sich vorstellen','estimatedMinutes':15,'questionCount':0,
                 'practice':{'tags':[],'section':'sprechen','teil':1,'maxPoints':20}},
                {'id':'a1-c1-lesen-1','kind':'exercise','title':'Kurze Texte','estimatedMinutes':25,'questionCount':5,
                 'practice':{'tags':[],'section':'lesen','teil':1,'maxPoints':5}},
                {'id':'a1-c1-hoeren-1','kind':'exercise','title':'Ansagen','estimatedMinutes':20,'questionCount':5,
                 'practice':{'tags':[],'section':'hoeren','teil':1,'maxPoints':5}},
                {'id':'a1-c1-schreiben-1','kind':'mission','title':'Eine Nachricht','estimatedMinutes':20,'questionCount':0,
                 'practice':{'tags':[],'section':'schreiben','teil':1,'maxPoints':20}}]}]}
            """.formatted(A1_CERTIFICATION));

    /** GET /v1/assessments/results : du plus récent au plus ancien. */
    private static final JsonNode GRADES = json("""
            [{'lessonId':'a1-x2-a1-x-gram-01','kind':'exercise','correct':3,'total':6,'pending':0,'flagged':[],'submittedAt':'2026-11-24T18:00:00Z'},
             {'lessonId':'a1-c1-a1-c1-lesen-1','kind':'exercise','correct':4,'total':5,'pending':0,'flagged':[],'submittedAt':'2026-11-24T17:00:00Z'},
             {'lessonId':'a1-c1-a1-c1-hoeren-1','kind':'exercise','correct':3,'total':5,'pending':0,'flagged':['q4'],'submittedAt':'2026-11-24T16:30:00Z'},
             {'lessonId':'a1-x1-a1-x-gram-02','kind':'exercise','correct':5,'total':8,'pending':0,'flagged':['q2'],'submittedAt':'2026-11-23T10:00:00Z'},
             {'lessonId':'a1-x1-a1-x-gram-01','kind':'exercise','correct':6,'total':6,'pending':0,'flagged':[],'submittedAt':'2026-11-20T10:00:00Z'},
             {'lessonId':'a1-v3-a1-hallo-quiz','kind':'exercise','correct':1,'total':6,'pending':0,'flagged':[],'submittedAt':'2026-11-19T10:00:00Z'},
             {'lessonId':'a1-x1-a1-x-lect-01','kind':'diagnostic','correct':0,'total':6,'pending':0,'flagged':[],'submittedAt':'2026-11-18T10:00:00Z'}]
            """);

    /** GET /v1/assessments/missions : les plus récentes d'abord. */
    private static final JsonNode MISSIONS = json("""
            [{'activityId':'a1-x-ecrit-01','levelCode':'A1','status':'reviewed','decision':'to_redo','score':10,'maxScore':20,'submittedAt':'2026-11-24T09:00:00Z'},
             {'activityId':'a1-c1-schreiben-1','levelCode':'A1','status':'reviewed','decision':'validated','score':16,'maxScore':20,'submittedAt':'2026-11-23T09:00:00Z'},
             {'activityId':'a1-c1-sprechen-1','levelCode':'A1','status':'sent','decision':null,'score':null,'maxScore':null,'submittedAt':'2026-11-23T08:00:00Z'},
             {'activityId':'a1-x-ecrit-01','levelCode':'A1','status':'reviewed','decision':'validated','score':18,'maxScore':20,'submittedAt':'2026-11-20T09:00:00Z'}]
            """);

    private static PracticeRecommendation proposal(String activityId, String role, String note, String createdAt, String dismissedAt) {
        return new PracticeRecommendation(UUID.randomUUID(), LEARNER, "A1", activityId, TEACHER, role, note, createdAt, dismissedAt);
    }

    private static List<PracticeLevel> levels() {
        return PracticeRules.levels(COURSES, PRACTICE, CERTIFICATION, "A2");
    }

    private static PracticeOverview overview(List<PracticeRecommendation> proposals, Context context) {
        List<PracticeLevel> levels = levels();
        return PracticeRules.overview("de", levels, levels.get(0),
                new Inputs(PRACTICE_TRACK, CERTIFICATION_TRACK, GRADES, MISSIONS, proposals, context));
    }

    private static SkillView skill(PracticeOverview overview, String skill) {
        return overview.skills().stream().filter(view -> view.skill().equals(skill)).findFirst().orElseThrow();
    }

    private static Series series(SkillView skill, String activityId) {
        return skill.series().stream().filter(series -> series.activityId().equals(activityId)).findFirst().orElseThrow();
    }

    private static List<String> names(JsonNode node) {
        List<String> names = new ArrayList<>();
        node.fieldNames().forEachRemaining(names::add);
        return names;
    }

    @Test
    void seulsLesNiveauxAuCoursPublieAvecUneBanqueSontProposes() {
        List<PracticeLevel> levels = levels();
        assertEquals(List.of("A1", "B1"), levels.stream().map(PracticeLevel::levelCode).toList(),
                "A2 n'a pas de banque ; la banque B2 sans cours publié n'est pas proposée");
        assertEquals(UUID.fromString(A1_PRACTICE), levels.get(0).practiceVersionId());
        assertEquals(UUID.fromString(A1_CERTIFICATION), levels.get(0).certificationVersionId());
        assertNull(levels.get(1).certificationVersionId());
        assertEquals("Allemand A1", levels.get(0).levelTitle());
        assertFalse(levels.get(0).current());
        assertTrue(PracticeRules.levels(COURSES, PRACTICE, CERTIFICATION, "B1").get(1).current());

        assertEquals("A1", PracticeRules.selected(levels, null, "A2").levelCode(), "le plus haut niveau sous le niveau en cours");
        assertEquals("B1", PracticeRules.selected(levels, null, "B1").levelCode(), "le niveau en cours");
        assertEquals("A1", PracticeRules.selected(levels, null, null).levelCode(), "sans cours : le premier");
        assertEquals("B1", PracticeRules.selected(levels, "B1", "A1").levelCode(), "le niveau demandé");
        assertEquals(404, status(() -> PracticeRules.selected(levels, "A2", null)));
        assertNull(PracticeRules.selected(List.of(), null, "A1"));
        assertEquals("B1", PracticeRules.level("b1"));
        assertNull(PracticeRules.level(null));
        assertEquals(400, status(() -> PracticeRules.level("A3")));
    }

    @Test
    void lesResultatsSontRattachesALActiviteQuelleQueSoitLaVersion() {
        var results = PracticeRules.bankResults(GRADES);
        assertEquals(3, results.get(PracticeRules.key("a1", "x", "a1-x-gram-01")).path("correct").asInt(),
                "le résultat le plus récent, remis sur la version 2 de la banque");
        assertEquals(5, results.get(PracticeRules.key("a1", "x", "a1-x-gram-02")).path("correct").asInt(),
                "un résultat de la version 1 reste rattaché à la série");
        assertEquals(4, results.get(PracticeRules.key("a1", "c", "a1-c1-lesen-1")).path("correct").asInt());
        assertNull(results.get(PracticeRules.key("a1", "x", "a1-x-lect-01")), "un diagnostic n'est pas un résultat d'exercice");
        assertFalse(results.keySet().stream().anyMatch(key -> key.contains("hallo")), "les leçons de cours sont ignorées");
        assertEquals(1, PracticeRules.bankResults(json("[{'lessonId':'b1-x12-b1-x-gram-07','kind':'exercise'}]")).size());
    }

    @Test
    void chaqueTypeDonneSaProgressionSesSeriesARevoirEtSaMoyenne() {
        PracticeOverview overview = overview(List.of(), Context.NONE);
        assertEquals("A1", overview.level());
        assertEquals(List.of("lecture", "grammaire", "ecrit", "oral"), overview.skills().stream().map(SkillView::skill).toList(),
                "ordre de l'espace ; un module sans type est ignoré");
        SkillView grammar = skill(overview, "grammaire");
        assertEquals("langue", grammar.group());
        assertEquals("Grammaire", grammar.label());
        assertEquals("a1-x-gram", grammar.moduleId());
        assertEquals(3, grammar.seriesCount());
        assertEquals(2, grammar.done());
        assertEquals(2, grammar.toReview(), "50 % d'une part, une question à revoir de l'autre");
        assertEquals(57, grammar.averagePercent(), "moyenne de 50 % et 63 %");
        Series first = series(grammar, "a1-x-gram-01");
        assertEquals(new PracticeRules.LastResult(3, 6, "2026-11-24T18:00:00Z"), first.lastResult());
        assertTrue(first.toReview());
        assertEquals(6, first.questionCount());
        assertEquals(List.of("gram:nebensatz", "thema:wohnen"), first.tags());
        assertEquals(1, first.difficulty());
        assertNull(first.mission());
        Series third = series(grammar, "a1-x-gram-03");
        assertNull(third.lastResult());
        assertFalse(third.toReview());
        assertEquals(3, third.difficulty());

        SkillView writing = skill(overview, "ecrit");
        assertEquals("exprimer", writing.group());
        Series mission = series(writing, "a1-x-ecrit-01");
        assertEquals(new PracticeRules.MissionState("reviewed", 10, 20), mission.mission(), "la dernière production");
        assertTrue(mission.toReview(), "production à reprendre");
        assertEquals(1, writing.done());
        assertEquals(50, writing.averagePercent());
        SkillView reading = skill(overview, "lecture");
        assertEquals("comprendre", reading.group());
        assertEquals(0, reading.done());
        assertNull(reading.averagePercent(), "aucune série faite : pas de moyenne");
    }

    @Test
    void chaqueEpreuveDonneSesPointsDesQueSesPartiesSontNotees() {
        PracticeOverview overview = overview(List.of(), Context.NONE);
        var model = overview.certification().models().get(0);
        assertEquals(1, model.model());
        assertEquals(60, model.passPercent());
        assertEquals(80, model.totalMinutes());
        assertEquals(List.of("lesen", "hoeren", "schreiben", "sprechen"), model.sections().stream().map(SectionView::section).toList());
        SectionView lesen = model.sections().get(0);
        assertEquals(4.0, lesen.points());
        assertEquals(80, lesen.percent());
        assertTrue(lesen.passed());
        assertEquals("a1-c1-lesen-1", lesen.parts().get(0).activityId());
        assertEquals(1, lesen.parts().get(0).teil());
        assertEquals(new PracticeRules.LastResult(4, 5, "2026-11-24T17:00:00Z"), lesen.parts().get(0).lastResult());
        SectionView hoeren = model.sections().get(1);
        assertEquals(60, hoeren.percent());
        assertTrue(hoeren.passed(), "60 % au seuil de 60 %");
        SectionView schreiben = model.sections().get(2);
        assertEquals(16.0, schreiben.points(), "16 points sur la grille de 20, ramenés aux 20 points de la partie");
        assertEquals(80, schreiben.percent());
        SectionView sprechen = model.sections().get(3);
        assertEquals(70, sprechen.passPercent(), "seuil propre à l'épreuve");
        assertNull(sprechen.points(), "production envoyée sans retour : pas encore de résultat");
        assertNull(sprechen.percent());
        assertNull(sprechen.passed());
        assertEquals(new PracticeRules.MissionState("sent", null, null), sprechen.parts().get(0).mission());
        assertEquals(7.5, PracticeRules.partPoints("exercise", json("{'correct':3,'total':4}"), null, 10));
        assertNull(PracticeRules.partPoints("mission", null, new PracticeRules.MissionState("submitted", null, null), 20));
    }

    @Test
    void lesRecommandationsSuiventLOrdreDuPlanEtVarient() {
        PracticeOverview overview = overview(List.of(proposal("a1-x-oral-01", "teacher", "Pour jeudi", "2026-11-24T12:00:00Z", null)),
                new Context("A1", "a1-arbeit-atelier", "Travail · Arbeit"));
        List<Recommendation> recommendations = overview.recommendations();
        assertEquals(List.of("review", "weak", "theme"), recommendations.stream().map(Recommendation::reason).toList(),
                "une recommandation de chaque sorte, par priorité, trois au plus");
        assertEquals("a1-x-gram-01", recommendations.get(0).activityId(), "le score le plus faible d'abord");
        assertEquals("Votre dernier score est de 50 % : refaites cette série pour consolider.", recommendations.get(0).text());
        assertEquals("a1-x-gram-03", recommendations.get(1).activityId(), "prochaine série non faite du type faible");
        assertEquals("Votre moyenne en grammaire est de 57 % sur 2 séries : cette série vous aidera à progresser.",
                recommendations.get(1).text());
        assertEquals("a1-x-lect-01", recommendations.get(2).activityId(), "étiquette thema:arbeit de la séance en cours");
        assertEquals("lecture", recommendations.get(2).skill());
        assertEquals("En lien avec votre séance en cours : « Travail · Arbeit ».", recommendations.get(2).text());
        assertTrue(series(skill(overview, "oral"), "a1-x-oral-01").proposed());
        assertFalse(series(skill(overview, "oral"), "a1-x-oral-01").toReview());
    }

    @Test
    void laPropositionDuProfesseurEtLesTypesJamaisEssayesComplètent() {
        JsonNode freshGrades = json("[]");
        List<PracticeLevel> levels = levels();
        PracticeRecommendation open = proposal("a1-c1-lesen-1", "reviewer", "", "2026-11-24T12:00:00Z", null);
        PracticeRecommendation dismissed = proposal("a1-x-gram-02", "teacher", "", "2026-11-24T12:00:00Z", "2026-11-24T13:00:00Z");
        PracticeOverview overview = PracticeRules.overview("de", levels, levels.get(0), new Inputs(PRACTICE_TRACK,
                CERTIFICATION_TRACK, freshGrades, json("[]"), List.of(open, dismissed), Context.NONE));
        List<Recommendation> recommendations = overview.recommendations();
        assertEquals(List.of("teacher", "start", "start"), recommendations.stream().map(Recommendation::reason).toList());
        assertEquals("certification", recommendations.get(0).skill(), "une partie d'épreuve proposée par le correcteur");
        assertEquals("Proposée par votre correcteur.", recommendations.get(0).text());
        assertEquals("a1-x-lect-01", recommendations.get(1).activityId());
        assertEquals("Vous n’avez pas encore essayé la compréhension écrite : commencez par cette série.",
                recommendations.get(1).text(), "série de difficulté 2 : pas « de découverte »");
        assertEquals("a1-x-gram-01", recommendations.get(2).activityId(), "série de découverte du type suivant");
        assertEquals("Vous n’avez pas encore essayé les séries de grammaire : commencez par cette série de découverte.",
                recommendations.get(2).text());
        assertFalse(series(skill(overview, "grammaire"), "a1-x-gram-02").proposed(), "une proposition écartée ne compte plus");

        PracticeRecommendation done = proposal("a1-x-gram-01", "teacher", "Refais-la", "2026-11-24T12:00:00Z", null);
        PracticeOverview after = overview(List.of(done), Context.NONE);
        assertTrue(after.recommendations().stream().noneMatch(item -> "teacher".equals(item.reason())),
                "série remise après la proposition : plus recommandée par le professeur");
        assertTrue(series(skill(after, "grammaire"), "a1-x-gram-01").proposed(), "la proposition reste visible tant qu'elle est ouverte");
        PracticeRecommendation older = proposal("a1-x-oral-01", "admin", "Avec la grille", "2026-11-25T08:00:00Z", null);
        List<Recommendation> withNote = PracticeRules.overview("de", levels, levels.get(0), new Inputs(PRACTICE_TRACK, null,
                freshGrades, MISSIONS, List.of(older), Context.NONE)).recommendations();
        assertEquals("Proposée par l’équipe LinguaCap : « Avec la grille »", withNote.stream()
                .filter(item -> "teacher".equals(item.reason())).findFirst().orElseThrow().text());
        assertTrue(PracticeRules.doneSince(null, "2026-11-25T09:00:00+01:00", "2026-11-25T07:00:00Z"));
        assertFalse(PracticeRules.doneSince(new PracticeRules.LastResult(1, 2, "2026-11-25T07:59:00+01:00"), null,
                "2026-11-25T07:00:00Z"), "heure de Paris : remise avant la proposition");
    }

    @Test
    void unEspaceSansBanqueOuSansResultatsResteLisible() {
        PracticeOverview empty = PracticeRules.overview("de", List.of(), null, null);
        assertNull(empty.level());
        assertTrue(empty.skills().isEmpty());
        assertNull(empty.certification());
        List<PracticeLevel> levels = levels();
        PracticeOverview b1 = PracticeRules.overview("de", levels, levels.get(1), new Inputs(null, null,
                JSON.createArrayNode(), JSON.createArrayNode(), List.of(), Context.NONE));
        assertEquals("B1", b1.level());
        assertNull(b1.certification(), "aucun modèle publié au B1");
        assertTrue(b1.recommendations().isEmpty());
    }

    @Test
    void laReponseGardeLaFormeDuPlan() {
        JsonNode body = JSON.valueToTree(overview(List.of(), new Context("A1", "a1-wohnen", null)));
        assertEquals(List.of("languageId", "levels", "level", "skills", "certification", "recommendations"), names(body));
        assertEquals(List.of("levelCode", "levelTitle", "current", "practiceVersionId", "certificationVersionId"),
                names(body.path("levels").get(0)));
        assertEquals(List.of("skill", "group", "label", "moduleId", "seriesCount", "done", "toReview", "averagePercent", "series"),
                names(body.path("skills").get(0)));
        assertEquals(List.of("activityId", "title", "kind", "estimatedMinutes", "questionCount", "tags", "difficulty",
                "lastResult", "toReview", "mission", "proposed"), names(body.path("skills").get(0).path("series").get(0)));
        assertEquals(List.of("models"), names(body.path("certification")));
        assertEquals(List.of("moduleId", "title", "model", "passPercent", "totalMinutes", "sections"),
                names(body.path("certification").path("models").get(0)));
        JsonNode section = body.path("certification").path("models").get(0).path("sections").get(0);
        assertEquals(List.of("section", "label", "minutes", "maxPoints", "passPercent", "strategies", "parts", "points",
                "percent", "passed"), names(section));
        assertEquals(List.of("activityId", "teil", "title", "kind", "minutes", "maxPoints", "lastResult", "mission"),
                names(section.path("parts").get(0)));
        assertEquals(List.of("reason", "skill", "activityId", "title", "text"), names(body.path("recommendations").get(0)));
        assertTrue(body.path("skills").get(0).path("series").get(0).path("lastResult").isNull(), "null explicite");
        assertEquals(List.of("id", "learnerId", "levelCode", "activityId", "recommendedBy", "recommendedByRole", "note",
                "createdAt", "dismissedAt"), names(JSON.valueToTree(proposal("a1-x-gram-01", "teacher", "", "2026-11-24T12:00:00Z", null))));
    }

    @Test
    void leThemeDUneSeanceVientDeSonModule() {
        assertEquals("wohnen", PracticeRules.theme("a1-wohnen"));
        assertEquals("arbeit", PracticeRules.theme("b1-arbeit-atelier"));
        assertEquals("verbes-prepositions", PracticeRules.theme("a2-verbes-prepositions"));
        assertNull(PracticeRules.theme("revision-a1-wohnen"));
        assertNull(PracticeRules.theme("bilan-intermediaire"));
        assertNull(PracticeRules.theme(null));
        assertEquals("Verbes prepositions", PracticeRules.label("verbes-prepositions"));
        Recommendation untitled = overview(List.of(), new Context("A1", "a1-arbeit", " ")).recommendations().stream()
                .filter(item -> "theme".equals(item.reason())).findFirst().orElseThrow();
        assertEquals("En lien avec votre séance en cours : « Arbeit ».", untitled.text(), "séance sans titre : le thème");
        assertTrue(overview(List.of(), new Context("A2", "a2-arbeit", "Arbeit")).recommendations().stream()
                .noneMatch(item -> "theme".equals(item.reason())), "séance d'un autre niveau que celui affiché");
    }

    @Test
    void unePropositionEstBornee() {
        assertEquals("", PracticeRules.recommendationNote("A1", "a1-x-gram-01", null));
        assertEquals("Pour jeudi", PracticeRules.recommendationNote("a1", "a1-x-gram-01", "  Pour jeudi "));
        assertEquals(400, status(() -> PracticeRules.recommendationNote("A9", "a1-x-gram-01", "")));
        assertEquals(400, status(() -> PracticeRules.recommendationNote("A1", "A1 X", "")));
        assertEquals(400, status(() -> PracticeRules.recommendationNote("A1", "a".repeat(81), "")));
        assertEquals(400, status(() -> PracticeRules.recommendationNote("A1", "a1-x-gram-01", "x".repeat(301))));
    }
}
