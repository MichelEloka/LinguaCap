package org.linguacap.assessment;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.ws.rs.WebApplicationException;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.assessment.LiveRules.Answer;
import org.linguacap.assessment.LiveRules.Game;
import org.linguacap.assessment.LiveRules.Member;
import org.linguacap.assessment.LiveRules.Player;
import org.linguacap.assessment.LiveRules.Question;
import org.linguacap.assessment.LiveRules.Step;

/**
 * Règles du quiz en direct (EVO-122) sans base : questions, cercles (faux d'Identités aux formes du §1.3), droits sur les
 * quiz d'école (EVO-126), points, délai de grâce, doublon, arrivée tardive, étapes, échéances et état public sans corrigé
 * avant la révélation.
 */
class LiveRulesTest {
    static final ObjectMapper JSON = new ObjectMapper();
    static final OffsetDateTime T0 = OffsetDateTime.of(2027, 1, 4, 9, 0, 0, 0, ZoneOffset.UTC);
    static final UUID HOST = UUID.fromString("00000000-0000-4000-8000-000000000a01");
    static final UUID SCHOOL = UUID.fromString("00000000-0000-4000-8000-000000000b01");
    static final UUID CLASS = UUID.fromString("00000000-0000-4000-8000-000000000c01");
    static final UUID LEA = UUID.fromString("00000000-0000-4000-8000-000000000d01");
    static final UUID NORA = UUID.fromString("00000000-0000-4000-8000-000000000d02");
    static final UUID TOM = UUID.fromString("00000000-0000-4000-8000-000000000d03");

    static JsonNode json(String single) {
        try {
            return JSON.readTree(single.replace('\'', '"'));
        } catch (Exception error) {
            throw new IllegalArgumentException(error);
        }
    }

    static int status(Runnable action) {
        WebApplicationException error = assertThrows(WebApplicationException.class, action::run);
        return error.getResponse().getStatus();
    }

    static String message(Runnable action) {
        WebApplicationException error = assertThrows(WebApplicationException.class, action::run);
        return ((Map<?, ?>) error.getResponse().getEntity()).get("message").toString();
    }

    static List<Question> quiz() {
        return LiveRules.questions(json("""
                [{'kind':'choice','prompt':'Que veut dire « der Tisch » ?','options':[{'id':'x','label':'la table'},
                  {'id':'y','label':'la chaise'},{'id':'z','label':'le lit'}],'correctIds':['x'],'seconds':20},
                 {'kind':'true_false','prompt':'« Kaffee » est masculin.','correctIds':['a'],'points':'double','seconds':10,
                  'explanation':'der Kaffee'},
                 {'kind':'choice','prompt':'Ich ___ Anna.','options':[{'id':'a','label':'heiße'},{'id':'b','label':'heißt'}],
                  'correctIds':['a']}]
                """));
    }

    static Game game(String status, int index, OffsetDateTime opened, List<Member> roster) {
        List<Question> questions = quiz().stream().map(question -> new Question(question.kind(), question.prompt(),
                question.options(), question.correctIds(), question.duration(20), question.points(), question.explanation(),
                question.sourceRef())).toList();
        Question current = index >= 0 ? questions.get(index) : null;
        return new Game(UUID.randomUUID(), null, HOST, "class", CLASS, "B1 · objectif", SCHOOL, "Le lexique du module 3",
                "A1", "123456", status, index, opened, current == null ? null : opened.plusSeconds(current.seconds()),
                questions, roster, 4, 60, 20, T0, index >= 0 ? T0 : null, null, T0.plusHours(2), opened == null ? T0 : opened,
                null);
    }

    static List<Member> roster() {
        return List.of(new Member(LEA, "Léa D."), new Member(NORA, "Nora L."), new Member(TOM, "Tom G."));
    }

    static Player player(UUID id, String name, int score, int streak) {
        return new Player(id, name, T0, score, 0, streak, null, false);
    }

    // ——— Questions ———

    @Test
    void lesQuestionsSontRenumeroteesEtLeVraiFauxEstFixe() {
        List<Question> questions = quiz();
        assertEquals(List.of("a", "b", "c"), questions.get(0).options().stream().map(LiveRules.Option::id).toList());
        assertEquals(List.of("a"), questions.get(0).correctIds(), "x devient a");
        assertEquals(List.of("Vrai", "Faux"), questions.get(1).options().stream().map(LiveRules.Option::label).toList());
        assertEquals(2000, questions.get(1).base(), "points doubles");
        assertNull(questions.get(2).seconds(), "durée du quiz par défaut");
        assertEquals(20, questions.get(2).duration(20));
    }

    @Test
    void uneQuestionInvalideEstRefuseeAvecSonNumero() {
        assertEquals("Question 1 : cochez la bonne réponse.", message(() -> LiveRules.questions(json(
                "[{'kind':'choice','prompt':'Q','options':[{'id':'a','label':'1'},{'id':'b','label':'2'}],'correctIds':[]}]"))));
        assertEquals("Question 1 : proposez de 2 à 4 réponses.", message(() -> LiveRules.questions(json(
                "[{'kind':'choice','prompt':'Q','options':[{'id':'a','label':'1'}],'correctIds':['a']}]"))));
        assertEquals("Question 1 : deux réponses sont identiques.", message(() -> LiveRules.questions(json(
                "[{'kind':'choice','prompt':'Q','options':[{'id':'a','label':'Oui'},{'id':'b','label':'oui'}],'correctIds':['a']}]"))));
        assertEquals("Question 1 : toutes les réponses ne peuvent pas être justes.", message(() -> LiveRules.questions(json(
                "[{'kind':'choice','prompt':'Q','options':[{'id':'a','label':'1'},{'id':'b','label':'2'}],'correctIds':['a','b']}]"))));
        assertEquals("Ajoutez au moins une question.", message(() -> LiveRules.questions(json("[]"))));
        assertEquals(400, status(() -> LiveRules.seconds(3, 20)));
        assertEquals(400, status(() -> LiveRules.title("ab")));
    }

    // ——— Cercles et droits ———

    static final JsonNode TEACHER_CIRCLES = json("""
            {'userId':'00000000-0000-4000-8000-000000000a01','role':'teacher',
             'school':{'id':'00000000-0000-4000-8000-000000000b01','name':'École des Tilleuls','role':'principal','status':'active'},
             'classes':[{'id':'00000000-0000-4000-8000-000000000c01','name':'B1 · objectif','schoolId':'00000000-0000-4000-8000-000000000b01',
                         'role':'teacher','levelCode':'B1','mode':'target'},
                        {'id':'00000000-0000-4000-8000-000000000c02','name':'Ma classe d’élève','schoolId':null,'role':'learner',
                         'levelCode':'A2','mode':'reached'}]}
            """);

    @Test
    void lAnimateurEstProfesseurDeLaClasseOuDeLEcole() {
        List<LiveRules.Scope> scopes = LiveRules.hostScopes(TEACHER_CIRCLES);
        assertEquals(List.of("class", "school"), scopes.stream().map(LiveRules.Scope::kind).toList());
        assertEquals("B1", scopes.get(0).levelCode());
        assertEquals("École des Tilleuls", LiveRules.hostScope(TEACHER_CIRCLES, "school", SCHOOL).name());
        assertEquals(LiveRules.HOST_ONLY, message(() -> LiveRules.hostScope(TEACHER_CIRCLES, "class",
                UUID.fromString("00000000-0000-4000-8000-000000000c02"))));
        assertEquals(403, status(() -> LiveRules.hostScope(json("{'school':{'id':'" + SCHOOL
                + "','role':'learner','status':'active'},'classes':[]}"), "school", SCHOOL)));
        assertEquals(400, status(() -> LiveRules.hostScope(TEACHER_CIRCLES, "group", SCHOOL)));
    }

    @Test
    void laListeNeGardeQueLesElevesEnPrenomInitiale() {
        List<Member> roster = LiveRules.roster(json("""
                {'scope':{'kind':'class','id':'00000000-0000-4000-8000-000000000c01'},'viewerRole':'teacher','members':[
                  {'id':'00000000-0000-4000-8000-000000000d01','role':'learner','shortName':'Léa D.','displayName':'Léa Durand'},
                  {'id':'00000000-0000-4000-8000-000000000a01','role':'teacher','shortName':'Marie W.','displayName':'Marie Weber'},
                  {'id':'00000000-0000-4000-8000-000000000d01','role':'learner','shortName':'Léa D.'}]}
                """));
        assertEquals(List.of(new Member(LEA, "Léa D.")), roster, "élèves seulement, sans doublon, nom court");
    }

    @Test
    void unQuizDEcoleSuitLesProfesseursActifsDeLEcole() {
        UUID author = UUID.randomUUID();
        LiveRules.Viewer principal = LiveRules.viewer(HOST, "teacher", TEACHER_CIRCLES);
        LiveRules.Viewer colleague = new LiveRules.Viewer(UUID.randomUUID(), "teacher", SCHOOL, "teacher");
        LiveRules.Viewer departed = new LiveRules.Viewer(author, "teacher", null, null);
        LiveRules.Viewer admin = new LiveRules.Viewer(UUID.randomUUID(), "admin", null, null);
        LiveRules.Viewer pupil = new LiveRules.Viewer(LEA, "learner", SCHOOL, "learner");
        LiveRules.QuizRef shared = new LiveRules.QuizRef(author, SCHOOL);
        LiveRules.QuizRef personal = new LiveRules.QuizRef(author, null);
        assertTrue(LiveRules.canEdit(colleague, shared), "un collègue modifie");
        assertFalse(LiveRules.canArchive(colleague, shared), "seul l’auteur ou le principal archive");
        assertTrue(LiveRules.canArchive(principal, shared));
        assertFalse(LiveRules.canRead(departed, shared), "l’auteur parti n’y a plus accès");
        assertTrue(LiveRules.canRead(departed, personal));
        assertFalse(LiveRules.canRead(colleague, personal), "quiz personnel : l’auteur seul");
        assertTrue(LiveRules.canRead(admin, shared));
        assertFalse(LiveRules.canEdit(admin, shared), "l’administration lit sans modifier");
        assertFalse(LiveRules.canRead(pupil, shared), "jamais un élève (corrigé)");
        assertTrue(LiveRules.canShare(new LiveRules.Viewer(author, "teacher", SCHOOL, "teacher"), personal));
        assertFalse(LiveRules.canShare(departed, personal), "sans école, pas de partage");
        assertNull(LiveRules.viewer(HOST, "teacher", json("{'school':{'id':'" + SCHOOL
                + "','role':'teacher','status':'suspended'}}")).schoolId(), "école suspendue : aucune école");
    }

    // ——— Points ———

    @Test
    void lesPointsDecroissentAvecLeTempsEntreLaMoitieEtLaBase() {
        Question standard = quiz().get(0);
        Question twice = quiz().get(1);
        assertEquals(1000, LiveRules.score(true, standard, 20, 0, 0).points(), "réponse immédiate");
        assertEquals(750, LiveRules.score(true, standard, 20, 10_000, 0).points(), "à mi-temps : 1 − 10/40");
        assertEquals(500, LiveRules.score(true, standard, 20, 20_000, 0).points(), "à l’échéance : la moitié");
        assertEquals(500, LiveRules.score(true, standard, 20, 21_400, 0).points(), "dans la grâce : jamais sous la moitié");
        assertEquals(2000, LiveRules.score(true, twice, 20, 0, 0).points(), "question double");
        assertEquals(1500, LiveRules.score(true, twice, 20, 5_000, 0).points(), "10 s : 2000 × (1 − 5/20)");
        assertEquals(0, LiveRules.score(false, standard, 20, 0, 4).points());
        assertEquals(0, LiveRules.score(false, standard, 20, 0, 4).streak(), "la série repart de zéro");
    }

    @Test
    void laSerieAjouteCinquantePointsDesLaDeuxiemeBonneReponseJusquADeuxCentCinquante() {
        Question question = quiz().get(0);
        assertEquals(1000, LiveRules.score(true, question, 20, 0, 0).points(), "première : sans bonus");
        assertEquals(1050, LiveRules.score(true, question, 20, 0, 1).points(), "deuxième : +50");
        assertEquals(1150, LiveRules.score(true, question, 20, 0, 3).points(), "quatrième : +150");
        assertEquals(1250, LiveRules.score(true, question, 20, 0, 5).points(), "sixième : +250");
        assertEquals(1250, LiveRules.score(true, question, 20, 0, 9).points(), "+250 au plus");
        assertEquals(10, LiveRules.score(true, question, 20, 0, 9).streak());
        assertEquals(2250, LiveRules.score(true, quiz().get(1), 20, 0, 9).points(), "question double : bonus non doublé");
    }

    @Test
    void lePrixDUneErreurDependPeuDeSaPlace() {
        // EVO-147 : 20 questions répondues tout de suite, une seule fausse ; son prix selon sa place dans le quiz.
        Question question = quiz().get(0);
        int full = total(question, 20, -1);
        int cheapest = Integer.MAX_VALUE;
        int dearest = 0;
        for (int wrong = 0; wrong < 20; wrong++) {
            int cost = full - total(question, 20, wrong);
            cheapest = Math.min(cheapest, cost);
            dearest = Math.max(dearest, cost);
        }
        assertEquals(1250, cheapest, "au début ou à la fin : la question et un bonus de série");
        assertEquals(2000, dearest, "au milieu : la série coupée en deux (avant EVO-147 : de 1 500 à 3 000)");
    }

    private static int total(Question question, int count, int wrongIndex) {
        int score = 0;
        int streak = 0;
        for (int index = 0; index < count; index++) {
            LiveRules.Score result = LiveRules.score(index != wrongIndex, question, 20, 0, streak);
            score += result.points();
            streak = result.streak();
        }
        return score;
    }

    // ——— Réponses ———

    @Test
    void uneReponseEstAccepteeJusquAUneSecondeEtDemieApresLEcheance() {
        Game game = game(LiveRules.QUESTION, 0, T0, roster());
        Player lea = player(LEA, "Léa D.", 0, 0);
        Answer answer = LiveRules.answer(game, lea, 0, "a", T0.plusSeconds(4));
        assertTrue(answer.correct());
        assertEquals(4000, answer.elapsedMs());
        assertEquals(900, answer.points(), "1000 × (1 − 4/40)");
        assertEquals(500, LiveRules.answer(game, lea, 0, "a", T0.plusSeconds(21)).points(), "dans la grâce");
        assertEquals("Trop tard : le temps de cette question est écoulé.",
                message(() -> LiveRules.answer(game, lea, 0, "a", T0.plusSeconds(20).plusNanos(1_501_000_000L))));
        assertEquals(409, status(() -> LiveRules.answer(game, lea, 1, "a", T0.plusSeconds(1))), "autre question");
        assertEquals(400, status(() -> LiveRules.answer(game, lea, 0, "e", T0.plusSeconds(1))), "réponse inconnue");
        assertEquals(404, status(() -> LiveRules.answer(game, null, 0, "a", T0.plusSeconds(1))), "pas inscrit");
        Player removed = new Player(TOM, "Tom G.", T0, 0, 0, 0, null, true);
        assertEquals(403, status(() -> LiveRules.answer(game, removed, 0, "a", T0.plusSeconds(1))), "retiré");
        assertEquals(409, status(() -> LiveRules.answer(game(LiveRules.REVEAL, 0, T0, roster()), lea, 0, "a",
                T0.plusSeconds(1))), "révélation : plus de réponse");
        assertFalse(LiveRules.answer(game, lea, 0, "b", T0.plusSeconds(1)).correct());
    }

    // ——— Arrivée ———

    @Test
    void seulUnMembreRejointEtLArriveeTardiveSArreteALaDerniereQuestion() {
        Game lobby = game(LiveRules.LOBBY, -1, null, roster());
        assertEquals("Léa D.", LiveRules.join(lobby, LEA, null, 0).name(), "nom court imposé");
        assertEquals(LiveRules.NO_GAME, message(() -> LiveRules.join(lobby, UUID.randomUUID(), null, 0)),
                "non-membre : même réponse qu’un code inconnu");
        assertEquals(404, status(() -> LiveRules.join(game(LiveRules.FINISHED, 2, T0, roster()), LEA, null, 0)));
        assertEquals("Nora L.", LiveRules.join(game(LiveRules.LEADERBOARD, 1, T0, roster()), NORA, null, 1).name(),
                "arrivée tardive avant la dernière question");
        assertEquals(409, status(() -> LiveRules.join(game(LiveRules.QUESTION, 2, T0, roster()), NORA, null, 1)),
                "la dernière question a commencé");
        Player back = player(LEA, "Léa D.", 1200, 2);
        assertEquals(LEA, LiveRules.join(game(LiveRules.QUESTION, 2, T0, roster()), LEA, back, 3).id(), "retour d’un inscrit");
        assertEquals(403, status(() -> LiveRules.join(lobby, TOM, new Player(TOM, "Tom G.", T0, 0, 0, 0, null, true), 0)));
        Game full = new Game(lobby.id(), null, HOST, "class", CLASS, "", SCHOOL, "Quiz", "A1", "123456", LiveRules.LOBBY, -1,
                null, null, lobby.questions(), roster(), 1, 2, 20, T0, null, null, T0.plusMinutes(30), T0, null);
        assertEquals("La partie est complète (2 joueurs).", message(() -> LiveRules.join(full, TOM, null, 2)));
    }

    // ——— Étapes ———

    @Test
    void laPartieAvanceDeQuestionEnRevelationPuisClassementJusquAuPodium() {
        List<Player> players = List.of(player(LEA, "Léa D.", 0, 0), player(NORA, "Nora L.", 0, 0));
        assertEquals("Attendez qu’au moins un élève ait rejoint la partie.",
                message(() -> LiveRules.start(game(LiveRules.LOBBY, -1, null, roster()), List.of(), T0)));
        Step started = LiveRules.start(game(LiveRules.LOBBY, -1, null, roster()), players, T0);
        assertEquals(LiveRules.QUESTION, started.status());
        assertEquals(0, started.index());
        assertEquals(T0.plusSeconds(20), started.deadline());
        assertEquals(T0.plusHours(2), started.expiresAt(), "partie de 2 h au plus");

        Game question = game(LiveRules.QUESTION, 0, T0, roster());
        Map<UUID, Answer> one = Map.of(LEA, LiveRules.answer(question, players.get(0), 0, "a", T0.plusSeconds(2)));
        assertEquals("Le temps n’est pas écoulé : attendez la fin ou passez la question.",
                message(() -> LiveRules.next(question, players, one, false, T0.plusSeconds(5))));
        Step forced = LiveRules.next(question, players, one, true, T0.plusSeconds(5));
        assertEquals(LiveRules.REVEAL, forced.status(), "« Passer »");
        Map<UUID, Answer> both = new HashMap<>(one);
        both.put(NORA, LiveRules.answer(question, players.get(1), 0, "b", T0.plusSeconds(3)));
        Step revealed = LiveRules.next(question, players, both, false, T0.plusSeconds(5));
        assertEquals(LiveRules.REVEAL, revealed.status(), "tous ont répondu");
        Player lea = revealed.players().stream().filter(player -> player.id().equals(LEA)).findFirst().orElseThrow();
        Player nora = revealed.players().stream().filter(player -> player.id().equals(NORA)).findFirst().orElseThrow();
        assertEquals(List.of(950, 1, 1, 1), List.of(lea.score(), lea.correct(), lea.streak(), lea.rank()));
        assertEquals(List.of(0, 0, 0, 2), List.of(nora.score(), nora.correct(), nora.streak(), nora.rank()));
        assertEquals(LiveRules.REVEAL, LiveRules.next(question, players, Map.of(), false, T0.plusSeconds(20)).status(),
                "après l’échéance sans réponse");

        assertEquals(LiveRules.LEADERBOARD, LiveRules.next(game(LiveRules.REVEAL, 0, T0, roster()), players, both, false,
                T0.plusSeconds(30)).status());
        Step second = LiveRules.next(game(LiveRules.LEADERBOARD, 0, T0, roster()), players, both, false, T0.plusSeconds(40));
        assertEquals(List.of(LiveRules.QUESTION, 1), List.of(second.status(), second.index()));
        assertEquals(T0.plusSeconds(50), second.deadline(), "10 s pour la deuxième question");
        assertEquals(LiveRules.FINISHED, LiveRules.next(game(LiveRules.LEADERBOARD, 2, T0, roster()), players, Map.of(), false,
                T0.plusMinutes(3)).status(), "podium après la dernière question");
        assertEquals(409, status(() -> LiveRules.next(game(LiveRules.LOBBY, -1, null, roster()), players, Map.of(), false, T0)));
        assertEquals(409, status(() -> LiveRules.next(game(LiveRules.FINISHED, 2, T0, roster()), players, Map.of(), false, T0)));
    }

    @Test
    void aScoreEgalLePlusDeBonnesReponsesPasseDevant() {
        UUID zoe = UUID.randomUUID();
        List<Player> ranked = LiveRules.ranked(List.of(new Player(LEA, "Léa D.", T0, 1500, 1, 0, null, false),
                new Player(NORA, "Nora L.", T0.plusSeconds(5), 1500, 2, 0, null, false),
                new Player(TOM, "Tom G.", T0.plusSeconds(9), 1500, 2, 0, null, false),
                new Player(zoe, "Zoé R.", T0, 1600, 1, 0, null, false)));
        Map<UUID, Integer> ranks = new java.util.HashMap<>();
        ranked.forEach(player -> ranks.put(player.id(), player.rank()));
        assertEquals(1, ranks.get(zoe), "le score d’abord");
        assertEquals(2, ranks.get(NORA), "à score égal, deux bonnes réponses devant une");
        assertEquals(2, ranks.get(TOM), "ex aequo seulement à score et bonnes réponses égaux");
        assertEquals(4, ranks.get(LEA));
        assertTrue(LiveRules.tied(ranked.get(1), ranked.get(2)));
        assertFalse(LiveRules.tied(ranked.get(0), ranked.get(1)));
    }

    @Test
    void laMeilleureSerieSeCompteSurLesQuestionsJouees() {
        Map<Integer, Map<UUID, Answer>> answers = new java.util.HashMap<>();
        boolean[] right = {true, true, false, true, true, true, false};
        for (int index = 0; index < right.length; index++) {
            answers.put(index, Map.of(LEA, new Answer(LEA, "a", T0, 1000, right[index], right[index] ? 900 : 0)));
        }
        answers.put(7, Map.of());
        assertEquals(3, LiveRules.bestStreak(LEA, 8, answers));
        assertEquals(2, LiveRules.bestStreak(LEA, 3, answers), "questions révélées seulement");
        assertEquals(0, LiveRules.bestStreak(NORA, 8, answers), "aucune réponse");
    }

    @Test
    void lesExAequoPartagentLeRangEtLesRetiresNOntPasDeRang() {
        List<Player> ranked = LiveRules.ranked(List.of(player(LEA, "Léa D.", 900, 0), player(NORA, "Nora L.", 900, 0),
                player(TOM, "Tom G.", 400, 0), new Player(UUID.randomUUID(), "Zoé R.", T0, 2000, 0, 0, 1, true)));
        assertEquals(List.of(1, 1, 3), ranked.subList(0, 3).stream().map(Player::rank).toList());
        assertNull(ranked.get(3).rank());
    }

    @Test
    void lesEcheancesClosentLaSalleLaPartieEtLAnimateurInactif() {
        Game lobby = game(LiveRules.LOBBY, -1, null, roster());
        Game lobbyLate = new Game(lobby.id(), null, HOST, "class", CLASS, "", SCHOOL, "Quiz", "A1", "123456", LiveRules.LOBBY,
                -1, null, null, lobby.questions(), roster(), 1, 60, 20, T0, null, null, T0.plus(LiveRules.LOBBY_TTL), T0, null);
        assertNull(LiveRules.expiry(lobbyLate, T0.plusMinutes(29)));
        assertEquals(LiveRules.CANCELLED, LiveRules.expiry(lobbyLate, T0.plusMinutes(31)), "salle d’attente de 30 min");
        Game running = game(LiveRules.QUESTION, 0, T0, roster());
        assertNull(LiveRules.expiry(running, T0.plusMinutes(9)));
        assertEquals(LiveRules.FINISHED, LiveRules.expiry(running, T0.plusMinutes(11)), "animateur inactif 10 min");
        assertEquals(LiveRules.FINISHED, LiveRules.expiry(running, T0.plusHours(3)));
        assertNull(LiveRules.expiry(game(LiveRules.FINISHED, 2, T0, roster()), T0.plusHours(5)));
    }

    // ——— État public ———

    @Test
    void lEtatPublicNePorteJamaisLeCorrigeAvantLaRevelation() {
        Game question = game(LiveRules.QUESTION, 0, T0, roster());
        List<Player> players = List.of(player(LEA, "Léa D.", 0, 0), player(NORA, "Nora L.", 0, 0));
        Map<UUID, Answer> answers = Map.of(LEA, LiveRules.answer(question, players.get(0), 0, "a", T0.plusSeconds(2)));
        for (String status : List.of(LiveRules.LOBBY, LiveRules.QUESTION)) {
            ObjectNode state = LiveRules.publicState(JSON, question, 3, status, status.equals(LiveRules.LOBBY) ? -1 : 0, T0,
                    T0.plusSeconds(20), players, answers, T0.plusSeconds(3));
            String text = state.toString();
            assertFalse(text.contains("correctIds"), status + " : aucune clé correctIds");
            assertFalse(text.contains("correct\""), status + " : aucun juste ou faux");
            assertFalse(text.contains("explanation"), status + " : pas d’explication");
            assertTrue(state.path("reveal").isNull());
            assertTrue(state.path("results").isNull(), status + " : aucun point avant la révélation");
            assertEquals(2, state.path("players").asInt());
        }
        ObjectNode asked = LiveRules.publicState(JSON, question, 3, LiveRules.QUESTION, 0, T0, T0.plusSeconds(20), players,
                answers, T0.plusSeconds(3));
        assertEquals("Que veut dire « der Tisch » ?", asked.path("question").path("prompt").asText());
        assertEquals(3, asked.path("question").path("options").size());
        assertEquals(T0.plusSeconds(20).toString(), asked.path("deadline").asText());

        List<Player> scored = LiveRules.reveal(players, answers);
        ObjectNode reveal = LiveRules.publicState(JSON, question, 4, LiveRules.REVEAL, 0, T0, T0.plusSeconds(20), scored,
                answers, T0.plusSeconds(21));
        assertEquals("a", reveal.path("reveal").path("correctIds").get(0).asText());
        assertEquals(1, reveal.path("reveal").path("distribution").path("a").asInt());
        assertEquals(0, reveal.path("reveal").path("distribution").path("b").asInt());
        assertEquals(1, reveal.path("reveal").path("answered").asInt());
        assertEquals(List.of(950, 950, 1, 1, 1), values(reveal.path("results").path(LEA.toString())),
                "[points, total, rang, juste, série]");
        assertEquals(List.of(0, 0, 2, 0, 0), values(reveal.path("results").path(NORA.toString())));
        assertEquals(0, reveal.path("top").size(), "pas de classement pendant la révélation");

        ObjectNode board = LiveRules.publicState(JSON, question, 5, LiveRules.LEADERBOARD, 0, T0, T0.plusSeconds(20), scored,
                answers, T0.plusSeconds(30));
        assertTrue(board.path("question").isNull());
        assertEquals("Léa D.", board.path("top").get(0).path("name").asText());
        List<Player> many = new ArrayList<>();
        for (int index = 0; index < 8; index++) many.add(player(UUID.randomUUID(), "Élève " + index, 100 * index, 0));
        List<Player> ranked = LiveRules.ranked(many);
        assertEquals(5, LiveRules.publicState(JSON, question, 6, LiveRules.LEADERBOARD, 0, T0, T0, ranked, Map.of(), T0)
                .path("top").size(), "5 premiers au classement");
        assertEquals(3, LiveRules.publicState(JSON, question, 7, LiveRules.FINISHED, 2, T0, T0, ranked, Map.of(), T0)
                .path("top").size(), "podium de 3");
    }

    /** EVO-154 : partie rapide (périmètre « match », sans animateur) à la première question. */
    static Game match(String scopeKind) {
        Game base = game(LiveRules.QUESTION, 0, T0, roster());
        return new Game(base.id(), null, LiveAuto.hostId(base.id()), scopeKind, UUID.randomUUID(), "Partie rapide", null,
                "Partie rapide", "A2", "123456", LiveRules.QUESTION, 0, T0, T0.plusSeconds(20), base.questions(), base.roster(),
                1, 4, 20, T0, T0, null, T0.plusHours(1), T0.plusHours(1), null,
                new LiveRules.Auto(T0, null, null, T0, null, null, null, null));
    }

    @Test
    void leDirectAnnonceQuiARepondusEtEnCombienDeTempsPuisLePlusRapideEtLeClassementQuiBouge() {
        Game match = match("match");
        List<Player> players = List.of(player(LEA, "Léa D.", 0, 0), player(NORA, "Nora L.", 0, 0), player(TOM, "Tom G.", 0, 0));
        // Options renumérotées a, b, c : « a » est la bonne réponse.
        Answer nora = LiveRules.answer(match, players.get(1), 0, "b", T0.plus(java.time.Duration.ofMillis(1800)));
        Answer lea = LiveRules.answer(match, players.get(0), 0, "a", T0.plus(java.time.Duration.ofMillis(2400)));
        Map<UUID, Answer> answers = Map.of(LEA, lea, NORA, nora);

        ObjectNode asked = LiveRules.publicState(JSON, match, 2, LiveRules.QUESTION, 0, T0, T0.plusSeconds(20), players,
                answers, T0.plusSeconds(3));
        JsonNode answered = asked.path("live").path("answered");
        assertEquals(2, answered.size(), "deux réponses reçues, Tom pas encore");
        assertEquals("Nora L.", answered.get(0).path("name").asText(), "la plus rapide d’abord");
        assertEquals(1800, answered.get(0).path("ms").asLong());
        assertEquals(2400, answered.get(1).path("ms").asLong());
        JsonNode waiting = asked.path("live").path("waiting");
        assertEquals(1, waiting.size(), "Tom réfléchit encore");
        assertEquals("Tom G.", waiting.get(0).path("name").asText());
        assertEquals(TOM.toString(), waiting.get(0).path("playerId").asText());
        assertFalse(asked.toString().contains("\"correct\""), "jamais juste ou faux avant la révélation");
        assertTrue(asked.path("live").path("fastest").isNull());
        assertEquals(0, asked.path("live").path("rows").size());

        List<Player> scored = LiveRules.reveal(players, answers);
        ObjectNode reveal = LiveRules.publicState(JSON, match, 3, LiveRules.REVEAL, 0, T0, T0.plusSeconds(20), scored, answers,
                T0.plusSeconds(21));
        JsonNode fastest = reveal.path("live").path("fastest");
        assertEquals("Léa D.", fastest.path("name").asText(), "la bonne réponse la plus rapide (Nora a répondu faux)");
        assertEquals(2400, fastest.path("ms").asLong());
        assertEquals(0, reveal.path("live").path("waiting").size(), "plus d’attente à la révélation");
        JsonNode rows = reveal.path("live").path("rows");
        assertEquals(3, rows.size());
        assertEquals("Léa D.", rows.get(0).path("name").asText());
        assertTrue(rows.get(0).path("correct").asBoolean());
        assertEquals(1, rows.get(0).path("rank").asInt());
        assertEquals(1, rows.get(0).path("previousRank").asInt(), "tous à égalité avant la question");
        assertEquals(1, rows.get(0).path("streak").asInt());
        assertTrue(rows.get(0).path("points").asInt() > 0);
        JsonNode noraRow = rows.get(1).path("name").asText().equals("Nora L.") ? rows.get(1) : rows.get(2);
        assertTrue(noraRow.path("answered").asBoolean());
        assertFalse(noraRow.path("correct").asBoolean());
        assertEquals(0, noraRow.path("points").asInt());
        JsonNode tomRow = rows.get(1).path("name").asText().equals("Tom G.") ? rows.get(1) : rows.get(2);
        assertFalse(tomRow.path("answered").asBoolean());
        assertTrue(tomRow.path("ms").isNull());

        // Question suivante : Nora prend la tête, Léa recule (rang d'avant : 1).
        Game second = match;
        List<Player> before = LiveRules.ranked(List.of(player(LEA, "Léa D.", 1000, 1), player(NORA, "Nora L.", 600, 0),
                player(TOM, "Tom G.", 0, 0)));
        Map<UUID, Answer> next = Map.of(NORA, new Answer(NORA, "a", T0.plusSeconds(1), 1000, true, 900));
        List<Player> after = LiveRules.reveal(before, next);
        ObjectNode moved = LiveRules.publicState(JSON, second, 4, LiveRules.LEADERBOARD, 0, T0, T0.plusSeconds(20), after, next,
                T0.plusSeconds(30));
        JsonNode first = moved.path("live").path("rows").get(0);
        assertEquals("Nora L.", first.path("name").asText());
        assertEquals(1, first.path("rank").asInt());
        assertEquals(2, first.path("previousRank").asInt(), "Nora monte de la 2e à la 1re place");
    }

    @Test
    void lesGrandesPartiesNAnnoncentQueLePlusRapideEtLesPartiesAnimeesRien() {
        Game level = match("level");
        List<Player> players = List.of(player(LEA, "Léa D.", 0, 0), player(NORA, "Nora L.", 0, 0));
        Map<UUID, Answer> answers = Map.of(LEA, LiveRules.answer(level, players.get(0), 0, "a", T0.plus(java.time.Duration.ofMillis(900))));
        ObjectNode asked = LiveRules.publicState(JSON, level, 2, LiveRules.QUESTION, 0, T0, T0.plusSeconds(20), players, answers,
                T0.plusSeconds(2));
        assertEquals(0, asked.path("live").path("answered").size(), "quiz LinguaKlar : pas de liste des réponses");
        assertEquals(0, asked.path("live").path("waiting").size());
        ObjectNode reveal = LiveRules.publicState(JSON, level, 3, LiveRules.REVEAL, 0, T0, T0.plusSeconds(20),
                LiveRules.reveal(players, answers), answers, T0.plusSeconds(21));
        assertEquals("Léa D.", reveal.path("live").path("fastest").path("name").asText());
        assertEquals(0, reveal.path("live").path("rows").size());
        Game hosted = game(LiveRules.QUESTION, 0, T0, roster());
        assertFalse(LiveRules.publicState(JSON, hosted, 2, LiveRules.QUESTION, 0, T0, T0.plusSeconds(20), players, answers,
                T0.plusSeconds(2)).has("live"), "quiz animé par un professeur : inchangé");
    }

    static List<Integer> values(JsonNode array) {
        List<Integer> list = new ArrayList<>();
        array.forEach(item -> list.add(item.asInt()));
        return list;
    }

    @Test
    void leCodeCompteSixChiffres() {
        java.util.Random random = new java.util.Random(7);
        for (int index = 0; index < 50; index++) assertTrue(LiveRules.code(random).matches("[0-9]{6}"));
        assertEquals("000042", LiveRules.code(new java.util.random.RandomGenerator() {
            @Override public long nextLong() { return 42; }
            @Override public int nextInt(int bound) { return 42; }
        }));
    }
}
