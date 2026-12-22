package org.linguacap.learning;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.ws.rs.WebApplicationException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.function.Executable;
import org.linguacap.learning.ChallengeRules.Entry;
import org.linguacap.learning.ChallengeRules.Target;
import org.linguacap.learning.GameStore.ChallengeRow;
import org.linguacap.learning.GameStore.Counts;
import org.linguacap.learning.GameStore.EntryRow;

/**
 * Défis (EVO-121) : qui défie qui, échéance, débits, score battu, bilan et gagnant à la clôture, annulation, lecture du
 * détail ; cercles d'Identités lus depuis les formes du plan commun §1.3 (faux, le lot A livre les routes).
 */
class ChallengeRulesTest {
    private static final UUID AUTHOR = UUID.fromString("11111111-1111-4111-8111-111111111111");
    private static final UUID MATE = UUID.fromString("22222222-2222-4222-8222-222222222222");
    private static final UUID CLASS = UUID.fromString("33333333-3333-4333-8333-333333333333");
    private static final UUID SCHOOL = UUID.fromString("44444444-4444-4444-8444-444444444444");
    private static final Instant NOW = Instant.parse("2026-12-22T10:00:00Z");

    private static int status(Executable action) {
        return assertThrows(WebApplicationException.class, action).getResponse().getStatus();
    }

    @Test
    void unEleveDefieUnCamaradeOuSaClasseEtUnProfesseurSaClasseOuSonEcole() {
        assertEquals(new Target("learner", MATE.toString()),
                ChallengeRules.recipient("learner", new Target("learner", MATE.toString()), AUTHOR));
        assertEquals("class", ChallengeRules.recipient("learner", new Target("class", CLASS.toString()), AUTHOR).kind());
        assertEquals(403, status(() -> ChallengeRules.recipient("learner", new Target("school", SCHOOL.toString()), AUTHOR)));
        assertEquals(403, status(() -> ChallengeRules.recipient("teacher", new Target("learner", MATE.toString()), AUTHOR)));
        assertEquals("school", ChallengeRules.recipient("teacher", new Target("school", SCHOOL.toString()), AUTHOR).kind());
        assertEquals(400, status(() -> ChallengeRules.recipient("learner", new Target("learner", AUTHOR.toString()), AUTHOR)));
        assertEquals(400, status(() -> ChallengeRules.recipient("learner", new Target("learner", "pas-un-uuid"), AUTHOR)));
        assertEquals(400, status(() -> ChallengeRules.recipient("learner", null, AUTHOR)));
        assertEquals(403, status(() -> ChallengeRules.authorRole("admin")));
        assertEquals(403, status(() -> ChallengeRules.authorRole("follower")));
        assertEquals("teacher", ChallengeRules.authorRole("teacher"));
        assertEquals(400, status(() -> ChallengeRules.game("mystery")), "le mot du jour ne se joue pas en défi");
        assertEquals("memory", ChallengeRules.game("memory"));
    }

    @Test
    void echeanceScoreEtDebits() {
        assertEquals(3, ChallengeRules.dueDays(null));
        assertEquals(14, ChallengeRules.dueDays(14));
        assertEquals(400, status(() -> ChallengeRules.dueDays(0)));
        assertEquals(400, status(() -> ChallengeRules.dueDays(15)));
        assertNull(ChallengeRules.target(null));
        assertEquals(400, status(() -> ChallengeRules.target(-1)));
        ChallengeRules.rate("learner", "learner", 9, 2, 19);
        assertEquals(409, status(() -> ChallengeRules.rate("learner", "learner", 10, 0, 0)), "10 défis par jour");
        assertEquals(409, status(() -> ChallengeRules.rate("learner", "class", 3, 2, 3)), "2 vers une classe");
        assertEquals(409, status(() -> ChallengeRules.rate("teacher", "school", 0, 0, 20)), "20 ouverts au plus");
        ChallengeRules.rate("teacher", "class", 40, 30, 5);
    }

    @Test
    void unScoreStrictementSuperieurBatLeDefi() {
        assertEquals("won", ChallengeRules.afterRound("pending", 120, 121));
        assertEquals("played", ChallengeRules.afterRound("pending", 120, 120));
        assertEquals("played", ChallengeRules.afterRound("pending", null, 500), "sans objectif : faire de son mieux");
        assertEquals("won", ChallengeRules.afterRound("won", 120, 10), "un défi battu le reste");
        assertTrue(ChallengeRules.open("open", OffsetDateTime.parse("2026-12-23T10:00:00Z"), NOW));
        assertFalse(ChallengeRules.open("open", OffsetDateTime.parse("2026-12-22T09:59:59Z"), NOW), "échu");
        assertFalse(ChallengeRules.open("cancelled", OffsetDateTime.parse("2026-12-23T10:00:00Z"), NOW));
    }

    @Test
    void leBilanDesigneLeMeilleurScoreLePremierArrive() {
        OffsetDateTime early = OffsetDateTime.parse("2026-12-21T08:00:00Z");
        OffsetDateTime late = OffsetDateTime.parse("2026-12-21T09:00:00Z");
        UUID third = UUID.randomUUID();
        ChallengeRules.Summary summary = ChallengeRules.summary(List.of(new Entry(MATE, "Léa M.", "won", 300, late),
                new Entry(third, "Nora B.", "won", 300, early), new Entry(UUID.randomUUID(), "Tom A.", "played", 80, early),
                new Entry(UUID.randomUUID(), "Ines K.", "expired", null, null),
                new Entry(UUID.randomUUID(), "Paul R.", "declined", null, null)));
        assertEquals(5, summary.participants());
        assertEquals(3, summary.played());
        assertEquals(2, summary.beaten());
        assertEquals(third, summary.winnerId(), "à égalité, le premier arrivé");
        assertEquals("Nora B.", summary.winnerName());
        assertNull(ChallengeRules.summary(List.of()).winnerId());
    }

    @Test
    void lAnnulationEstReserveeALAuteurTantQuePersonneNAJoue() {
        ChallengeRules.checkCancel(true, false, "open");
        assertEquals(403, status(() -> ChallengeRules.checkCancel(false, false, "open")));
        assertEquals(409, status(() -> ChallengeRules.checkCancel(true, true, "open")));
        assertEquals(409, status(() -> ChallengeRules.checkCancel(true, false, "closed")));
    }

    private static ChallengeRow row(String kind, UUID scope, UUID school, String status) {
        return new ChallengeRow(UUID.randomUUID(), AUTHOR, "learner", "Ali B.", "memory", 200, null, kind, scope, "Classe B1",
                school, OffsetDateTime.parse("2026-12-21T10:00:00Z"), OffsetDateTime.parse("2026-12-24T10:00:00Z"), status,
                null, null, UUID.randomUUID());
    }

    @Test
    void leDetailSeLitParLAuteurLesDestinatairesEtLeCercle() throws Exception {
        Circles.Circle none = new Circles.Circle(MATE, "learner", null, List.of());
        Circles.Circle inClass = new Circles.Circle(MATE, "learner", null,
                List.of(new Circles.ClassRef(CLASS, "Classe B1", SCHOOL, "teacher", "B1")));
        Circles.Circle inSchool = new Circles.Circle(MATE, "learner", new Circles.School(SCHOOL, "École", "learner", "active"),
                List.of());
        ChallengeRow classChallenge = row("class", CLASS, SCHOOL, "open");
        assertTrue(ChallengeResource.visible(classChallenge, null, AUTHOR, none), "auteur");
        assertTrue(ChallengeResource.visible(classChallenge, null, MATE, inClass), "membre de la classe (professeur)");
        assertFalse(ChallengeResource.visible(classChallenge, null, MATE, none));
        EntryRow entry = new EntryRow(classChallenge.id(), MATE, "Léa M.", "pending", null, null, null, null);
        assertTrue(ChallengeResource.visible(classChallenge, entry, MATE, none), "destinataire");
        assertTrue(ChallengeResource.visible(row("school", SCHOOL, SCHOOL, "open"), null, MATE, inSchool));
        ChallengeResource.Challenge view = ChallengeResource.view(row("school", SCHOOL, SCHOOL, "open"), null, Counts.NONE, MATE,
                SCHOOL, null, NOW);
        assertTrue(view.me().canPlay(), "défi d'école : chaque élève de l'école peut jouer");
        assertTrue(view.me().canDecline());
        assertEquals("pending", view.me().status());
        ChallengeResource.Challenge mine = ChallengeResource.view(classChallenge, null, new Counts(3, 0, 0), AUTHOR, null, null, NOW);
        assertEquals("author", mine.me().role());
        assertTrue(mine.me().canCancel());
        assertFalse(mine.me().canPlay());
        ChallengeResource.Challenge due = ChallengeResource.view(classChallenge, entry, Counts.NONE, MATE, null, null,
                Instant.parse("2026-12-25T10:00:00Z"));
        assertEquals("closed", due.status(), "échu : servi clos avant le passage du traitement");
        assertFalse(due.me().canPlay());
        String json = new ObjectMapper().writeValueAsString(view);
        assertFalse(json.contains("clientId"), "jamais l'identifiant d'envoi");
    }

    @Test
    void lesCerclesSeLisentDansLaFormeDuPlanCommun() throws Exception {
        ObjectMapper json = new ObjectMapper();
        Circles.Circle circle = Circles.parseCircle(MATE, json.readTree("""
                {"userId":"%s","role":"learner","school":{"id":"%s","name":"École Goethe","role":"learner","status":"active"},
                 "classes":[{"id":"%s","name":"B1 · objectif","schoolId":"%s","role":"learner","levelCode":"B1","mode":"target"}]}
                """.formatted(MATE, SCHOOL, CLASS, SCHOOL)));
        assertEquals(SCHOOL, circle.school().id());
        assertEquals("B1 · objectif", circle.classOf(CLASS).name());
        assertNull(circle.classOf(UUID.randomUUID()));
        Circles.Members members = Circles.parseMembers(json.readTree("""
                {"scope":{"kind":"class","id":"%s","name":"B1 · objectif","schoolId":"%s","levelCode":"B1"},"viewerRole":"learner",
                 "members":[{"id":"%s","role":"learner","shortName":"Léa M.","displayName":"Léa Martin","photoUrl":null},
                            {"id":"%s","role":"teacher","shortName":"Ali B.","displayName":"Ali Benali","photoUrl":null}]}
                """.formatted(CLASS, SCHOOL, MATE, AUTHOR)));
        assertEquals(1, members.learners().size());
        assertEquals("Léa M.", members.learners().get(0).shortName());
        List<Circles.Shared> shared = Circles.parseShared(json.readTree("""
                {"shared":[{"id":"%s","school":false,"classIds":["%s"]}]}
                """.formatted(MATE, CLASS)));
        assertEquals(List.of(CLASS), shared.get(0).classIds());
        Circles.Circle fallback = Circles.fromProfile(MATE, json.readTree("""
                {"id":"%s","role":"learner","school":{"id":"%s","name":"École","role":"learner","status":"active"}}
                """.formatted(MATE, SCHOOL)));
        assertEquals(List.of(), fallback.classes(), "routes des cercles absentes : école du profil, sans classe");
        assertNull(Circles.fromProfile(MATE, json.readTree("{\"role\":\"learner\",\"school\":null}")).school());
        assertEquals("Léa M.", Circles.shortName("Léa  Martin"));
        assertEquals("Léa", Circles.shortName("Léa"));
    }
}
