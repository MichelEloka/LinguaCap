package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.ws.rs.WebApplicationException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.function.Executable;
import org.linguacap.tracking.ExchangeRules.Caller;
import org.linguacap.tracking.ExchangeRules.Team;
import org.linguacap.tracking.SchoolRules.Candidate;
import org.linguacap.tracking.SchoolRules.MemberRow;
import org.linguacap.tracking.SchoolRules.PeerAccess;
import org.linguacap.tracking.SchoolRules.PeerSide;
import org.linguacap.tracking.SchoolRules.RankRow;
import org.linguacap.tracking.SchoolRules.SchoolRow;
import org.linguacap.tracking.SchoolRules.View;

/**
 * Règles des écoles dans Suivi (EVO-099 à EVO-101), sans base : visibilité par rôle, fil de l'école, messages entre
 * élèves (jamais pour un élève de moins de 15 ans, des deux côtés), historique d'un élève, fil « teacher » ouvert aux
 * professeurs de l'école, camarades et classement (ex æquo, élèves retirés), semaine de Paris, points, noms, assemblage
 * des camarades avec un faux Apprentissage.
 */
class SchoolRulesTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final UUID SCHOOL = UUID.fromString("a0000000-0000-4000-8000-000000000001");
    private static final UUID OTHER_SCHOOL = UUID.fromString("a0000000-0000-4000-8000-000000000002");
    private static final UUID PRINCIPAL = UUID.fromString("b0000000-0000-4000-8000-000000000001");
    private static final UUID TEACHER = UUID.fromString("b0000000-0000-4000-8000-000000000002");
    private static final UUID LEA = UUID.fromString("c0000000-0000-4000-8000-000000000001");
    private static final UUID NORA = UUID.fromString("c0000000-0000-4000-8000-000000000002");
    private static final UUID TOM = UUID.fromString("c0000000-0000-4000-8000-000000000003");
    private static final UUID ADMIN = UUID.fromString("d0000000-0000-4000-8000-000000000001");

    private static final SchoolRow ACTIVE = new SchoolRow(SCHOOL, "Lycée Goethe", "active", PRINCIPAL, true, true, true);

    private static int status(Executable action) {
        return assertThrows(WebApplicationException.class, action).getResponse().getStatus();
    }

    private static String message(Executable action) {
        return SchoolRules.reason(assertThrows(WebApplicationException.class, action));
    }

    private static Caller caller(UUID id, String role) {
        return new Caller(id, role, false);
    }

    private static MemberRow member(UUID school, UUID profile, String role) {
        return new MemberRow(school, profile, role, "active");
    }

    private static SchoolRow school(boolean wall, boolean peers, boolean ranking, String status) {
        return new SchoolRow(SCHOOL, "Lycée Goethe", status, PRINCIPAL, wall, peers, ranking);
    }

    // --- Visibilité -------------------------------------------------------------------------------------------------

    @Test
    void lesPagesDeLÉcoleSontRéservéesÀSesMembresActifsEtÀLAdministration() {
        assertEquals("learner", SchoolRules.view(caller(LEA, "learner"), ACTIVE, member(SCHOOL, LEA, "learner")).role());
        assertEquals("principal",
                SchoolRules.view(caller(PRINCIPAL, "teacher"), ACTIVE, member(SCHOOL, PRINCIPAL, "principal")).role());
        assertTrue(SchoolRules.view(caller(ADMIN, "admin"), ACTIVE, null).admin(), "Administration : sans adhésion");
        assertEquals(403, status(() -> SchoolRules.view(caller(TOM, "learner"), ACTIVE, member(OTHER_SCHOOL, TOM, "learner"))),
                "Élève d’une autre école");
        assertEquals(403, status(() -> SchoolRules.view(caller(TOM, "learner"), ACTIVE,
                new MemberRow(SCHOOL, TOM, "learner", "pending"))), "Demande en attente : pas encore membre");
        assertEquals(403, status(() -> SchoolRules.view(caller(TOM, "learner"), ACTIVE, null)));
        assertEquals(404, status(() -> SchoolRules.view(caller(LEA, "learner"), null, null)), "École inconnue");
        assertEquals(404, status(() -> SchoolRules.view(caller(ADMIN, "admin"), school(true, true, true, "deleted"), null)),
                "École supprimée : 404, même pour l’administration");
        SchoolRow suspended = school(true, true, true, "suspended");
        assertEquals("Cette école est suspendue.",
                message(() -> SchoolRules.view(caller(LEA, "learner"), suspended, member(SCHOOL, LEA, "learner"))));
        assertEquals(409, status(() -> SchoolRules.view(caller(LEA, "learner"), suspended, member(SCHOOL, LEA, "learner"))));
        assertTrue(SchoolRules.view(caller(ADMIN, "admin"), suspended, null).admin(), "L’administration lit une école suspendue");
    }

    @Test
    void leJournalDeLÉcoleEstLuParSesProfesseursEtLAdministrationPasParLesÉlèves() {
        SchoolRules.requireJournal(new View(ACTIVE, "principal"));
        SchoolRules.requireJournal(new View(ACTIVE, "teacher"));
        SchoolRules.requireJournal(new View(ACTIVE, "admin"));
        assertEquals(403, status(() -> SchoolRules.requireJournal(new View(ACTIVE, "learner"))));
        assertEquals("Le journal de l’école est réservé à ses professeurs.",
                message(() -> SchoolRules.requireJournal(new View(ACTIVE, "learner"))));
    }

    @Test
    void leFilSePublieParLesMembresSeMasqueParLesProfesseursEtSuitLesRéglages() {
        View learner = new View(ACTIVE, "learner");
        View teacher = new View(ACTIVE, "teacher");
        View admin = new View(ACTIVE, "admin");
        assertTrue(SchoolRules.canPost(learner));
        assertTrue(SchoolRules.canPost(teacher));
        assertFalse(SchoolRules.canPost(admin), "L’administration modère sans publier");
        assertFalse(SchoolRules.canModerate(learner));
        assertTrue(SchoolRules.canModerate(teacher));
        assertTrue(SchoolRules.canModerate(new View(ACTIVE, "principal")));
        assertTrue(SchoolRules.canModerate(admin));
        assertEquals(403, status(() -> SchoolRules.requireModerate(learner)));
        View off = new View(school(false, true, true, "active"), "learner");
        assertEquals(409, status(() -> SchoolRules.requireWall(off)));
        assertEquals("Le fil de l’école est désactivé.", message(() -> SchoolRules.requireWall(off)));
        assertFalse(SchoolRules.canPost(off));
        assertEquals("Le classement est désactivé dans cette école.",
                message(() -> SchoolRules.requireRanking(new View(school(true, true, false, "active"), "learner"))));
    }

    @Test
    void lHistoriqueDUnÉlèveEstLuParSonRéférentLesProfesseursDeSonÉcoleEtLAdministration() {
        SchoolRules.checkHistory(caller(TEACHER, "teacher"), TEACHER, false);
        SchoolRules.checkHistory(caller(TEACHER, "teacher"), PRINCIPAL, true);
        SchoolRules.checkHistory(caller(ADMIN, "admin"), null, false);
        assertEquals(403, status(() -> SchoolRules.checkHistory(caller(TEACHER, "teacher"), PRINCIPAL, false)),
                "Professeur hors de l’école, ni référent");
        assertEquals(403, status(() -> SchoolRules.checkHistory(caller(LEA, "learner"), null, true)), "L’élève lui-même");
        assertEquals(403, status(() -> SchoolRules.checkHistory(caller(TOM, "follower"), null, false)));
    }

    @Test
    void lesProfesseursDeLÉcoleÉcriventDansLeFilDuProfesseurEtRépondentAuxQuestions() {
        Team school = new Team(LEA, PRINCIPAL, null, true, true);
        var access = ExchangeRules.thread(caller(TEACHER, "teacher"), school, "teacher");
        assertTrue(access.write());
        assertEquals("teacher", access.authorRole());
        assertEquals("teacher", ExchangeRules.questionRole(caller(TEACHER, "teacher"), school));
        Team personal = new Team(LEA, PRINCIPAL, null, false, false);
        assertEquals(403, status(() -> ExchangeRules.thread(caller(TEACHER, "teacher"), personal, "teacher")),
                "Élève personnel d’un autre professeur : invisible");
        assertEquals(403, status(() -> ExchangeRules.thread(caller(TEACHER, "teacher"), school, "reviewer")),
                "Professeur de l’école : jamais le canal du correcteur");
        assertFalse(ExchangeRules.thread(caller(ADMIN, "admin"), school, "teacher").write(), "L’administration lit seulement");
        assertEquals(403, status(() -> ExchangeRules.thread(caller(TOM, "learner"), school, "teacher")));
        Team noReferent = new Team(LEA, null, null, true, true);
        assertEquals(403, status(() -> ExchangeRules.thread(caller(TEACHER, "teacher"), noReferent, "teacher")),
                "Sans référent, le fil du professeur est fermé");
    }

    // --- Messages entre élèves ----------------------------------------------------------------------------------------

    private static PeerSide side(UUID id, UUID school, boolean under15) {
        return new PeerSide(id, school == null ? null : member(school, id, "learner"), under15);
    }

    @Test
    void deuxÉlèvesDeQuinzeAnsOuPlusDeLaMêmeÉcoleSÉcrivent() {
        SchoolRules.checkPeer(caller(LEA, "learner"), side(LEA, SCHOOL, false), side(NORA, SCHOOL, false), ACTIVE);
        PeerAccess access = SchoolRules.peerAccess(caller(LEA, "learner"), side(LEA, SCHOOL, false),
                side(NORA, SCHOOL, false), ACTIVE, false);
        assertTrue(access.write());
        assertNull(access.readOnlyReason());
    }

    @Test
    void jamaisDeMessagePrivéSiLUnDesDeuxAMoinsDeQuinzeAns() {
        assertEquals(409, status(() -> SchoolRules.checkPeer(caller(LEA, "learner"), side(LEA, SCHOOL, true),
                side(NORA, SCHOOL, false), ACTIVE)), "L’auteur a moins de 15 ans");
        assertEquals("Les messages privés entre élèves ne sont pas ouverts aux élèves de moins de 15 ans.",
                message(() -> SchoolRules.checkPeer(caller(LEA, "learner"), side(LEA, SCHOOL, true),
                        side(NORA, SCHOOL, false), ACTIVE)));
        assertEquals(409, status(() -> SchoolRules.checkPeer(caller(LEA, "learner"), side(LEA, SCHOOL, false),
                side(NORA, SCHOOL, true), ACTIVE)), "Le destinataire a moins de 15 ans");
        assertEquals("Cet élève a moins de 15 ans : les messages privés ne lui sont pas ouverts.",
                message(() -> SchoolRules.checkPeer(caller(LEA, "learner"), side(LEA, SCHOOL, false),
                        side(NORA, SCHOOL, true), ACTIVE)));
        assertEquals(409, status(() -> SchoolRules.peerAccess(caller(LEA, "learner"), side(LEA, SCHOOL, true),
                side(NORA, SCHOOL, false), ACTIVE, true)), "Moins de 15 ans : ni lecture ni écriture");
        PeerAccess later = SchoolRules.peerAccess(caller(LEA, "learner"), side(LEA, SCHOOL, false), side(NORA, SCHOOL, true),
                ACTIVE, true);
        assertFalse(later.write(), "Camarade marqué moins de 15 ans ensuite : conversation en lecture seule");
        assertEquals(SchoolRules.PEER_UNDER_15, later.readOnlyReason());
    }

    @Test
    void lesMessagesEntreÉlèvesRestentDansLÉcoleEtSuiventSesRéglages() {
        Caller lea = caller(LEA, "learner");
        assertEquals(403, status(() -> SchoolRules.checkPeer(caller(TEACHER, "teacher"), side(TEACHER, SCHOOL, false),
                side(NORA, SCHOOL, false), ACTIVE)), "Professeur : jamais");
        assertEquals(403, status(() -> SchoolRules.checkPeer(lea, side(LEA, null, false), side(NORA, SCHOOL, false), null)),
                "Sans école");
        assertEquals(403, status(() -> SchoolRules.checkPeer(lea, side(LEA, SCHOOL, false), side(TOM, OTHER_SCHOOL, false),
                ACTIVE)), "Autre école");
        assertEquals(403, status(() -> SchoolRules.checkPeer(lea, side(LEA, SCHOOL, false),
                new PeerSide(PRINCIPAL, member(SCHOOL, PRINCIPAL, "principal"), false), ACTIVE)), "Un professeur de l’école");
        assertEquals(400, status(() -> SchoolRules.checkPeer(lea, side(LEA, SCHOOL, false), side(LEA, SCHOOL, false), ACTIVE)));
        assertEquals(409, status(() -> SchoolRules.checkPeer(lea, side(LEA, SCHOOL, false), side(NORA, SCHOOL, false),
                school(true, false, true, "active"))));
        assertEquals("Les messages entre élèves sont désactivés dans cette école.", message(() -> SchoolRules.checkPeer(lea,
                side(LEA, SCHOOL, false), side(NORA, SCHOOL, false), school(true, false, true, "active"))));
        assertEquals("Cette école est suspendue.", message(() -> SchoolRules.checkPeer(lea, side(LEA, SCHOOL, false),
                side(NORA, SCHOOL, false), school(true, true, true, "suspended"))));
        PeerAccess left = SchoolRules.peerAccess(lea, side(LEA, SCHOOL, false), side(NORA, OTHER_SCHOOL, false), ACTIVE, true);
        assertFalse(left.write(), "Camarade parti : la conversation reste lisible");
        assertEquals(SchoolRules.PEERS_OTHER_SCHOOL, left.readOnlyReason());
        assertEquals(403, status(() -> SchoolRules.peerAccess(lea, side(LEA, SCHOOL, false), side(TOM, OTHER_SCHOOL, false),
                ACTIVE, false)), "Sans message, aucune conversation à lire");
    }

    // --- Camarades et classement ----------------------------------------------------------------------------------------

    private static Candidate candidate(UUID id, String name, String level, Integer percent, int points, boolean hidden) {
        return new Candidate(id, name, null, level, percent, points, hidden);
    }

    @Test
    void leClassementPlaceLesExÆquoAuMêmeRangEtGardeSoiMêmeRetiré() {
        UUID ana = UUID.fromString("c0000000-0000-4000-8000-000000000004");
        List<Candidate> candidates = List.of(candidate(LEA, "Léa Martin", "B1", 60, 40, false),
                candidate(NORA, "Nora Benali", "B1", 80, 40, false), candidate(TOM, "Tom Weber", "B1", 60, 12, true),
                candidate(ana, "Ana Silva", "B2", 90, 70, false));
        List<RankRow> progress = SchoolRules.ranking(candidates, LEA, "B1", "progress");
        assertEquals(List.of(NORA, LEA), progress.stream().map(RankRow::learnerId).toList(), "Tom s’est retiré, Ana vise B2");
        assertEquals(List.of(1, 2), progress.stream().map(RankRow::rank).toList());
        assertEquals("Nora B.", progress.get(0).name());
        List<RankRow> week = SchoolRules.ranking(candidates, TOM, "B1", "week");
        assertEquals(List.of(1, 1, 3), week.stream().map(RankRow::rank).toList(), "Ex æquo au même rang");
        assertEquals(List.of(LEA, NORA, TOM), week.stream().map(RankRow::learnerId).toList(),
                "À égalité, ordre des noms ; soi-même toujours visible, même retiré");
        assertTrue(week.get(2).me());
        List<Candidate> withoutPath = List.of(candidate(LEA, "Léa", "B1", null, 10, false));
        assertTrue(SchoolRules.ranking(withoutPath, LEA, "B1", "progress").isEmpty(), "Sans parcours : pas de progression");
        assertEquals("B1", SchoolRules.rankingLevel(null, candidates, LEA), "Niveau de l’appelant par défaut");
        assertEquals("B1", SchoolRules.rankingLevel(null, candidates, PRINCIPAL), "Sinon le premier niveau présent");
        assertEquals("B2", SchoolRules.rankingLevel("B2", candidates, LEA));
        assertEquals(List.of("B1", "B2"), SchoolRules.levels(candidates));
        assertEquals(400, status(() -> SchoolRules.period("month")));
        assertEquals(400, status(() -> SchoolRules.level("b1")));
        assertEquals("progress", SchoolRules.period(null));
    }

    @Test
    void lesCamaradesCachentLesÉlèvesRetirésSaufSoiEtDisentÀQuiÉcrire() {
        List<Candidate> candidates = List.of(candidate(TOM, "Tom Weber", "B1", 10, 5, true),
                candidate(LEA, "Léa Martin", "B1", 60, 40, true), candidate(NORA, "Nora Benali", null, null, 0, false));
        var list = SchoolRules.classmates(candidates, LEA, id -> !id.equals(NORA));
        assertEquals(List.of(LEA, NORA), list.stream().map(SchoolRules.Classmate::learnerId).toList());
        assertTrue(list.get(0).me());
        assertFalse(list.get(0).canMessage(), "Jamais à soi-même");
        assertFalse(list.get(1).canMessage(), "Règles des messages entre élèves");
        assertEquals("Léa M.", list.get(0).name());
    }

    @Test
    void lAssemblageDesCamaradesLitLAvancementChezApprentissage() {
        List<Collection<UUID>> asked = new ArrayList<>();
        LearningProgress.Source fake = ids -> {
            asked.add(ids);
            return Map.of(LEA, new LearningProgress.Progress(LEA, "B1", "A2", 12, 40, 30));
        };
        List<Candidate> candidates = SchoolResource.candidates(List.of(LEA, NORA), Map.of(LEA, "Léa Martin"), Map.of(),
                fake, Map.of(NORA, new SchoolRules.Week(1, 2, 1, 3)), Set.of(NORA));
        assertEquals(1, asked.size());
        assertEquals(Set.of(LEA, NORA), Set.copyOf(asked.get(0)));
        assertEquals(new Candidate(LEA, "Léa Martin", null, "B1", 30, 0, false), candidates.get(0));
        assertEquals(new Candidate(NORA, "", null, null, null, 10 + 6 + 5 + 6, true), candidates.get(1));
        assertTrue(SchoolResource.candidates(List.of(), Map.of(), Map.of(), ids -> {
            throw new AssertionError("Aucun appel sans élève");
        }, Map.of(), Set.of()).isEmpty());
        var parsed = LearningProgress.parse(JSON.createArrayNode().add(JSON.createObjectNode().put("learnerId", LEA.toString())
                .put("targetLevel", "B1").put("startLevel", "A2").put("sessionsDone", 3).put("sessionsPlanned", 10)
                .put("progressPercent", 130)).add(JSON.createObjectNode().put("learnerId", "pas-un-uuid")));
        assertEquals(1, parsed.size());
        assertEquals(100, parsed.get(LEA).progressPercent(), "Part bornée à 100");
        assertEquals(1, LearningProgress.parse(JSON.createObjectNode().set("items", JSON.createArrayNode()
                .add(JSON.createObjectNode().put("learnerId", NORA.toString())))).size(), "Forme { items } acceptée");
    }

    // --- Semaine, points, noms ----------------------------------------------------------------------------------------

    @Test
    void laSemaineCommenceLeLundiÀMinuitHeureDeParis() {
        // Dimanche 23:30 à Paris (22:30 UTC, heure d'hiver) : encore la semaine du lundi 7 décembre.
        OffsetDateTime sunday = OffsetDateTime.parse("2026-12-13T22:30:00Z");
        assertEquals(OffsetDateTime.parse("2026-12-06T23:00:00Z").toInstant(), SchoolRules.weekStart(sunday).toInstant());
        assertEquals(OffsetDateTime.parse("2026-12-13T23:00:00Z").toInstant(), SchoolRules.weekEnd(sunday).toInstant());
        // Lundi 00:10 à Paris (dimanche 23:10 UTC) : nouvelle semaine, points remis à zéro.
        OffsetDateTime monday = OffsetDateTime.parse("2026-12-13T23:10:00Z");
        assertEquals(OffsetDateTime.parse("2026-12-13T23:00:00Z").toInstant(), SchoolRules.weekStart(monday).toInstant());
        // Heure d'été : le lundi 30 mars 2026 commence à 22:00 UTC la veille.
        assertEquals(OffsetDateTime.parse("2026-03-29T22:00:00Z").toInstant(),
                SchoolRules.weekStart(OffsetDateTime.parse("2026-04-02T12:00:00Z")).toInstant());
        // Semaine du passage à l'heure d'été (dimanche 29 mars) : lundi 23 mars 00:00 heure d'hiver.
        assertEquals(OffsetDateTime.parse("2026-03-22T23:00:00Z").toInstant(),
                SchoolRules.weekStart(OffsetDateTime.parse("2026-03-29T12:00:00Z")).toInstant());
    }

    @Test
    void lesPointsDeLaSemaineSuiventLaRègleDuPlan() {
        assertEquals(10 * 2 + 3 * 4 + 5 * 1 + 2 * 3, new SchoolRules.Week(2, 4, 1, 3).points());
        assertEquals(0, SchoolRules.Week.NONE.points());
    }

    @Test
    void leNomCourtGardeLePrénomEtLInitialeDuNom() {
        assertEquals("Léa M.", SchoolRules.shortName("Léa Martin"));
        assertEquals("Jean-Paul D.", SchoolRules.shortName("  Jean-Paul   de Dupont "));
        assertEquals("Élodie", SchoolRules.shortName("Élodie"));
        assertEquals("Anna É.", SchoolRules.shortName("Anna élise"));
        assertEquals("", SchoolRules.shortName(null));
    }
}
