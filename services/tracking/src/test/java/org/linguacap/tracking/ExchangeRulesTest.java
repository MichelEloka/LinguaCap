package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.ws.rs.WebApplicationException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.function.Executable;
import org.linguacap.tracking.ExchangeRules.Access;
import org.linguacap.tracking.ExchangeRules.Anchor;
import org.linguacap.tracking.ExchangeRules.Caller;
import org.linguacap.tracking.ExchangeRules.Team;

class ExchangeRulesTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final UUID LEARNER = UUID.fromString("7d1f3c5a-2b4e-4f60-8a1b-9c0d2e3f4a5b");
    private static final UUID OTHER_LEARNER = UUID.fromString("8e2f4d6b-3c5f-4a71-9b2c-0d1e3f4a5b6c");
    private static final UUID TEACHER = UUID.fromString("11111111-2222-4333-8444-555555555555");
    private static final UUID OTHER_TEACHER = UUID.fromString("21111111-2222-4333-8444-555555555555");
    private static final UUID REVIEWER = UUID.fromString("31111111-2222-4333-8444-555555555555");
    private static final UUID ADMIN = UUID.fromString("41111111-2222-4333-8444-555555555555");
    private static final UUID FOLLOWER = UUID.fromString("51111111-2222-4333-8444-555555555555");
    private static final UUID OTHER_FOLLOWER = UUID.fromString("61111111-2222-4333-8444-555555555555");

    private static final Team ACCOMPANIED = new Team(LEARNER, TEACHER, null, false);
    private static final Team AUTONOMOUS = new Team(LEARNER, null, null, false);

    private static int status(Executable action) {
        return assertThrows(WebApplicationException.class, action).getResponse().getStatus();
    }

    private static Caller learner(UUID id) {
        return new Caller(id, "learner", false);
    }

    private static Team reviewed(boolean canGrade) {
        return new Team(LEARNER, null, REVIEWER, canGrade);
    }

    // --- Fils et canaux ---------------------------------------------------------------------------------------------

    @Test
    void lÉlèveÉcritÀSonProfesseurEtÀLÉquipeMaisPasÀUnCanalFermé() {
        Access teacher = ExchangeRules.thread(learner(LEARNER), ACCOMPANIED, "teacher");
        assertTrue(teacher.write());
        assertEquals("learner", teacher.authorRole());
        assertTrue(ExchangeRules.thread(learner(LEARNER), ACCOMPANIED, "team").write(), "Tout élève écrit à l’équipe");
        Access reviewer = ExchangeRules.thread(learner(LEARNER), ACCOMPANIED, "reviewer");
        assertFalse(reviewer.write(), "Un élève accompagné n’a pas de correcteur désigné");
        assertEquals(403, status(() -> ExchangeRules.requireWrite(reviewer)), "Écrire à un autre canal : 403");
        Access former = ExchangeRules.thread(learner(LEARNER), AUTONOMOUS, "teacher");
        assertFalse(former.write(), "Élève devenu autonome : le fil du professeur reste lisible, sans écriture");
        assertTrue(former.readOnlyReason().contains("consultable"));
        assertEquals(403, status(() -> ExchangeRules.requireWrite(former)));
    }

    @Test
    void unÉlèveNeLitJamaisLeFilDUnAutreÉlève() {
        for (String channel : ExchangeRules.STAFF_CHANNELS) {
            assertEquals(403, status(() -> ExchangeRules.thread(learner(OTHER_LEARNER), ACCOMPANIED, channel)));
        }
    }

    @Test
    void seulLeRéférentÉcritDansLeFilProfesseurEtLAdministrationLeLitSansÉcrire() {
        Access referent = ExchangeRules.thread(new Caller(TEACHER, "teacher", false), ACCOMPANIED, "teacher");
        assertTrue(referent.write());
        assertEquals("teacher", referent.authorRole());
        assertEquals(403, status(() -> ExchangeRules.thread(new Caller(OTHER_TEACHER, "teacher", true), ACCOMPANIED, "teacher")),
                "Un autre professeur : 403");
        assertEquals(403, status(() -> ExchangeRules.thread(new Caller(TEACHER, "teacher", false), ACCOMPANIED, "team")),
                "Le fil de l’équipe n’est pas celui du professeur");
        Access admin = ExchangeRules.thread(new Caller(ADMIN, "admin", false), ACCOMPANIED, "teacher");
        assertFalse(admin.write());
        assertFalse(admin.participant(), "L’administration n’est pas comptée dans les lectures du fil professeur");
        assertTrue(ExchangeRules.thread(new Caller(ADMIN, "admin", false), ACCOMPANIED, "team").write());
        assertEquals("admin", ExchangeRules.thread(new Caller(ADMIN, "admin", false), ACCOMPANIED, "team").authorRole());
    }

    // --- L'équipe LinguaKlar écrit à tout compte (EVO-144) -------------------------------------------------------

    private static Caller admin(boolean teamWriter) {
        return new Caller(ADMIN, "admin", false, teamWriter);
    }

    @Test
    void sansLeDroitÉcrireAuxUtilisateursLAdministrateurLitLeFilDeLÉquipeSansYÉcrire() {
        Access writer = ExchangeRules.thread(admin(true), ACCOMPANIED, "team");
        assertTrue(writer.write());
        assertTrue(writer.participant());
        assertEquals("admin", writer.authorRole());
        Access reader = ExchangeRules.thread(admin(false), ACCOMPANIED, "team");
        assertFalse(reader.write(), "Droit messages.team absent : lecture seule, aussi pour le fil d’un élève");
        assertFalse(reader.participant(), "Ni non-lus ni accusé de lecture sans le droit");
        assertEquals(ExchangeRules.TEAM_READ_ONLY, reader.readOnlyReason());
        assertTrue(reader.readOnlyReason().contains("Écrire aux utilisateurs"));
        assertEquals(403, status(() -> ExchangeRules.requireWrite(reader)), "Écrire sans le droit : 403");
        assertTrue(new Caller(ADMIN, "admin", false).teamWriter(), "Sans droits lus, un administrateur écrit (tests)");
        assertFalse(new Caller(TEACHER, "teacher", false).teamWriter());
    }

    @Test
    void unCompteQuiNEstPasÉlèveÉchangeSeulementAvecLÉquipe() {
        Team account = Team.account(TEACHER);
        Access own = ExchangeRules.thread(new Caller(TEACHER, "teacher", false), account, "team");
        assertTrue(own.write(), "Le professeur répond dans sa conversation avec l’équipe");
        assertEquals("account", own.authorRole());
        assertTrue(own.participant());
        Access follower = ExchangeRules.thread(follower(FOLLOWER), Team.account(FOLLOWER), "team");
        assertTrue(follower.write(), "Un suiveur répond à l’équipe dans son propre fil");
        assertEquals("account", follower.authorRole());
        assertEquals(404, status(() -> ExchangeRules.thread(new Caller(TEACHER, "teacher", false), account, "teacher")),
                "Aucun autre canal pour un compte qui n’est pas élève");
        assertEquals(404, status(() -> ExchangeRules.thread(admin(true), account, "reviewer")));
        assertTrue(ExchangeRules.thread(admin(true), account, "team").write());
        assertFalse(ExchangeRules.thread(admin(false), account, "team").write());
        assertEquals(403, status(() -> ExchangeRules.thread(new Caller(OTHER_TEACHER, "teacher", false), account, "team")),
                "Un autre professeur ne lit pas cette conversation");
        assertEquals(403, status(() -> ExchangeRules.thread(learner(LEARNER), account, "team")));
        assertEquals(403, status(() -> ExchangeRules.thread(follower(OTHER_FOLLOWER), Team.account(FOLLOWER), "team")));
        assertTrue(ExchangeRules.learnerSide("account"), "Le titulaire est du côté de l’élève");
        assertTrue(ExchangeRules.learnerSide("learner"));
        assertFalse(ExchangeRules.learnerSide("admin"));
    }

    @Test
    void leDroitÉcrireAuxUtilisateursSeLitDansLesDroitsDeMe() throws Exception {
        assertTrue(ExchangeDirectory.teamWriter(JSON.readTree("{\"role\":\"admin\",\"rights\":[\"invite\",\"messages.team\"]}")));
        assertFalse(ExchangeDirectory.teamWriter(JSON.readTree("{\"role\":\"admin\",\"rights\":[\"invite\"]}")));
        assertFalse(ExchangeDirectory.teamWriter(JSON.readTree("{\"role\":\"admin\"}")), "Identités sans le droit : refus");
        assertFalse(ExchangeDirectory.teamWriter(JSON.readTree("{\"role\":\"teacher\",\"rights\":[\"messages.team\"]}")),
                "Réservé à l’administration");
        assertFalse(ExchangeDirectory.teamWriter(null));
    }

    @Test
    void leCorrecteurDésignéÉcritÀLÉlèveAutonomeAvecLaPermissionCorrection() {
        Caller reviewer = new Caller(REVIEWER, "staff", true);
        Access access = ExchangeRules.thread(reviewer, reviewed(true), "reviewer");
        assertTrue(access.write());
        assertEquals("reviewer", access.authorRole());
        assertEquals(403, status(() -> ExchangeRules.thread(reviewer, reviewed(false), "reviewer")),
                "Sans droit de correction (permission retirée) : 403");
        assertEquals(403, status(() -> ExchangeRules.thread(reviewer, reviewed(true), "teacher")));
        assertTrue(ExchangeRules.thread(learner(LEARNER), reviewed(false), "reviewer").write());
        assertFalse(ExchangeRules.thread(learner(LEARNER), new Team(LEARNER, TEACHER, REVIEWER, false), "reviewer").write(),
                "Un professeur référent met fin au canal du correcteur");
    }

    @Test
    void unCanalInconnuEstRefusé() {
        assertEquals(400, status(() -> ExchangeRules.channel("parents")));
        assertEquals(400, status(() -> ExchangeRules.channel(null)));
        assertEquals("team", ExchangeRules.channel("team"));
        assertEquals("follower", ExchangeRules.channel("follower"));
    }

    // --- Suiveur (EVO-022) : jamais du personnel ---------------------------------------------------------------------

    private static Caller follower(UUID id) {
        return new Caller(id, "follower", false);
    }

    @Test
    void leSuiveurNEstJamaisDuPersonnel() {
        assertFalse(follower(FOLLOWER).staff(), "Liste positive : le suiveur n’est pas du personnel");
        assertTrue(follower(FOLLOWER).follower());
        assertFalse(learner(LEARNER).staff());
        assertFalse(new Caller(ADMIN, "auditor", false).staff(), "Un rôle inconnu n’est pas du personnel");
        assertTrue(new Caller(TEACHER, "teacher", false).staff());
        assertTrue(new Caller(ADMIN, "admin", false).staff());
        assertTrue(new Caller(REVIEWER, "staff", true).staff());
        // Même désigné correcteur ou référent par erreur, un suiveur n'entre dans aucun fil de l'équipe.
        for (Team team : List.of(ACCOMPANIED, AUTONOMOUS, new Team(LEARNER, FOLLOWER, null, true),
                new Team(LEARNER, null, FOLLOWER, true))) {
            for (String channel : ExchangeRules.STAFF_CHANNELS) {
                assertEquals(403, status(() -> ExchangeRules.thread(follower(FOLLOWER), team, channel)),
                        "Suiveur sur le canal " + channel + " : 403");
                assertEquals(403, status(() -> ExchangeRules.thread(new Caller(FOLLOWER, "follower", true), team, channel)),
                        "Même avec un droit de correction : 403");
            }
            assertEquals(403, status(() -> ExchangeRules.questionRole(follower(FOLLOWER), team)), "Questions : 403");
            assertEquals(403, status(() -> ExchangeRules.questionRole(new Caller(FOLLOWER, "follower", true), team)));
        }
    }

    @Test
    void leCanalFollowerExigeSonSuiveurEtLuiSeul() {
        assertEquals(FOLLOWER, ExchangeRules.followerParam("follower", FOLLOWER.toString()));
        assertEquals(400, status(() -> ExchangeRules.followerParam("follower", null)), "followerId manquant : 400");
        assertEquals(400, status(() -> ExchangeRules.followerParam("follower", "claire")), "followerId invalide : 400");
        assertNull(ExchangeRules.followerParam("teacher", null));
        assertNull(ExchangeRules.followerParam("team", ""));
        assertEquals(400, status(() -> ExchangeRules.followerParam("teacher", FOLLOWER.toString())),
                "followerId donné pour un autre canal : 400");
        assertEquals(400, status(() -> ExchangeRules.thread(learner(LEARNER), ACCOMPANIED, "follower")),
                "Le canal follower ne passe pas par la règle des fils de l’équipe");
    }

    @Test
    void lÉlèveEtSonSuiveurÉcriventTantQueLeLienEstActif() {
        Access learner = ExchangeRules.followerThread(learner(LEARNER), LEARNER, FOLLOWER, true, "Claire");
        assertTrue(learner.write());
        assertTrue(learner.participant());
        assertEquals("learner", learner.authorRole());
        Access follower = ExchangeRules.followerThread(follower(FOLLOWER), LEARNER, FOLLOWER, true, "Claire");
        assertTrue(follower.write());
        assertTrue(follower.participant());
        assertEquals("follower", follower.authorRole());
    }

    @Test
    void unLienFiniLaisseLeFilEnLectureÀLÉlèveEtFermeToutAuSuiveur() {
        Access learner = ExchangeRules.followerThread(learner(LEARNER), LEARNER, FOLLOWER, false, "Claire");
        assertFalse(learner.write());
        assertTrue(learner.participant(), "L’élève garde son accusé de lecture");
        assertEquals("Claire ne suit plus vos progrès : cet échange reste consultable.", learner.readOnlyReason());
        assertEquals(403, status(() -> ExchangeRules.requireWrite(learner)));
        Access erased = ExchangeRules.followerThread(learner(LEARNER), LEARNER, FOLLOWER, false, null);
        assertEquals("Ce suiveur ne suit plus vos progrès : cet échange reste consultable.", erased.readOnlyReason(),
                "Suiveur effacé : fil lisible sans écriture");
        assertEquals(404, status(() -> ExchangeRules.followerThread(follower(FOLLOWER), LEARNER, FOLLOWER, false, "Claire")),
                "Lien retiré : 404 immédiat pour le suiveur");
    }

    @Test
    void personneDAutreNÉcritDansLeFilDUnSuiveur() {
        assertEquals(404, status(() -> ExchangeRules.followerThread(follower(OTHER_FOLLOWER), LEARNER, FOLLOWER, true, "Claire")),
                "Un autre suiveur : 404");
        assertEquals(403, status(() -> ExchangeRules.followerThread(learner(OTHER_LEARNER), LEARNER, FOLLOWER, true, null)),
                "Un autre élève : 403");
        assertEquals(403, status(() -> ExchangeRules.followerThread(new Caller(TEACHER, "teacher", true), LEARNER, FOLLOWER,
                true, null)), "Le professeur référent : 403");
        assertEquals(403, status(() -> ExchangeRules.followerThread(new Caller(REVIEWER, "staff", true), LEARNER, FOLLOWER,
                true, null)), "Le correcteur ou l’équipe : 403");
        Access admin = ExchangeRules.followerThread(new Caller(ADMIN, "admin", false), LEARNER, FOLLOWER, true, "Claire");
        assertFalse(admin.write(), "L’administration lit sans écrire");
        assertFalse(admin.participant());
        assertEquals(403, status(() -> ExchangeRules.requireWrite(admin)));
        assertEquals(404, status(() -> ExchangeRules.followerThread(new Caller(LEARNER, "follower", false), LEARNER, FOLLOWER,
                true, null)), "Un suiveur ne se fait pas passer pour l’élève");
    }

    // --- Textes et débits -------------------------------------------------------------------------------------------

    @Test
    void unMessageCompteDe1À2000CaractèresSansCaractèreDeContrôle() {
        assertEquals("Danke!", ExchangeRules.text("  Danke!\n", ExchangeRules.MESSAGE_MAX, "Le message"));
        String longest = "ä".repeat(2000);
        assertEquals(longest, ExchangeRules.text(longest, ExchangeRules.MESSAGE_MAX, "Le message"));
        assertEquals(400, status(() -> ExchangeRules.text("a".repeat(2001), ExchangeRules.MESSAGE_MAX, "Le message")),
                "2 001 caractères : 400");
        assertEquals(400, status(() -> ExchangeRules.text("   ", ExchangeRules.MESSAGE_MAX, "Le message")));
        assertEquals(400, status(() -> ExchangeRules.text("bip\u0007", ExchangeRules.MESSAGE_MAX, "Le message")));
        assertEquals("Zeile 1\n\tZeile 2", ExchangeRules.text("Zeile 1\n\tZeile 2", ExchangeRules.MESSAGE_MAX, "Le message"));
        String emoji = "😀".repeat(2000);
        assertEquals(emoji, ExchangeRules.text(emoji, ExchangeRules.MESSAGE_MAX, "Le message"), "Caractères, non unités UTF-16");
        assertEquals(400, status(() -> ExchangeRules.text("a".repeat(501), ExchangeRules.ENCOURAGEMENT_MAX, "L’encouragement")),
                "L’ancienne route garde ses 500 caractères");
        assertEquals(400, status(() -> ExchangeRules.text("a".repeat(1001), ExchangeRules.QUESTION_MAX, "La question")));
    }

    @Test
    void le21eMessageEn10MinutesEstRefusé() {
        ExchangeRules.checkRate(19, ExchangeRules.MESSAGES_PER_WINDOW, "trop");
        assertEquals(409, status(() -> ExchangeRules.checkRate(20, ExchangeRules.MESSAGES_PER_WINDOW, "trop")));
        assertEquals(409, status(() -> ExchangeRules.checkRate(30, ExchangeRules.QUESTIONS_PER_DAY, "trop")));
        assertEquals(409, status(() -> ExchangeRules.checkRate(5, ExchangeRules.OPEN_PER_ELEMENT, "trop")));
    }

    @Test
    void lAperçuTientEn140Caractères() {
        assertEquals("Bonjour Awa, bravo", ExchangeRules.preview("Bonjour   Awa,\n\nbravo "));
        String preview = ExchangeRules.preview("x".repeat(300));
        assertEquals(140, preview.codePointCount(0, preview.length()));
        assertTrue(preview.endsWith("…"));
    }

    @Test
    void leJourDuPiloteCommenceÀMinuitÀParis() {
        assertEquals(OffsetDateTime.parse("2026-11-24T23:00:00Z").toInstant(),
                ExchangeRules.dayStart(OffsetDateTime.parse("2026-11-25T22:30:00Z")).toInstant());
        assertEquals(OffsetDateTime.parse("2026-11-25T23:00:00Z").toInstant(),
                ExchangeRules.dayStart(OffsetDateTime.parse("2026-11-25T23:30:00Z")).toInstant(), "Après minuit à Paris");
    }

    @Test
    void lesBornesDesPagesSontVérifiées() {
        assertEquals(30, ExchangeRules.limit(null));
        assertEquals(50, ExchangeRules.limit(50));
        assertEquals(400, status(() -> ExchangeRules.limit(0)));
        assertEquals(400, status(() -> ExchangeRules.limit(51)));
        assertNull(ExchangeRules.before(null));
        assertEquals(OffsetDateTime.parse("2026-11-25T09:30:00.123456Z"), ExchangeRules.before("2026-11-25T09:30:00.123456Z"));
        assertEquals(400, status(() -> ExchangeRules.before("hier")));
        assertEquals(400, status(() -> ExchangeRules.clientId("pas-un-uuid")));
    }

    // --- Questions ----------------------------------------------------------------------------------------------------

    @Test
    void laQuestionDUnTiersEstRefusée() {
        assertEquals("learner", ExchangeRules.questionRole(learner(LEARNER), ACCOMPANIED));
        assertEquals(403, status(() -> ExchangeRules.questionRole(learner(OTHER_LEARNER), ACCOMPANIED)), "Autre élève");
        assertEquals(403, status(() -> ExchangeRules.questionRole(new Caller(OTHER_TEACHER, "teacher", true), ACCOMPANIED)),
                "Autre professeur");
        assertEquals("teacher", ExchangeRules.questionRole(new Caller(TEACHER, "teacher", false), ACCOMPANIED));
        assertEquals("reader", ExchangeRules.questionRole(new Caller(ADMIN, "admin", false), ACCOMPANIED),
                "L’administration lit, le référent répond");
        assertEquals("reviewer", ExchangeRules.questionRole(new Caller(REVIEWER, "staff", true), reviewed(true)));
        assertEquals(403, status(() -> ExchangeRules.questionRole(new Caller(REVIEWER, "staff", true), reviewed(false))));
        assertEquals("reader", ExchangeRules.questionRole(new Caller(ADMIN, "admin", false), reviewed(true)));
        assertEquals("admin", ExchangeRules.questionRole(new Caller(ADMIN, "admin", false), AUTONOMOUS),
                "Élève autonome sans correcteur : l’administration répond (Q8)");
        assertEquals(403, status(() -> ExchangeRules.questionRole(new Caller(TEACHER, "teacher", false), AUTONOMOUS)));
    }

    private static JsonNode content() throws Exception {
        return JSON.readTree("""
                {"lesson": {"description": "SICH VORSTELLEN\\n• der Name — le nom • die Stadt — la ville\\nAnna: Hallo, wie geht’s?\\nLesen Sie den Text. [fr] Lisez le texte.\\nIch wohne in Berlin."},
                 "questions": [{"id": "q1", "prompt": "Wie heißt die Frau?"}, {"id": "q2", "prompt": ""}],
                 "placements": [{"position": 0, "assetId": "a1-bahnhof", "alt": "Ein Bahnhof in Berlin", "caption": ""},
                                {"position": 2, "assetId": "a1-dialog", "alt": "", "caption": "Dialogue au guichet"}]}
                """);
    }

    @Test
    void lExtraitDUnBlocAbsentDuTexteEstRefusé() throws Exception {
        assertEquals(400, status(() -> ExchangeRules.anchor("block", null, 3, "Ich wohne in Paris.", "Titre", content())));
        assertEquals(400, status(() -> ExchangeRules.anchor("block", null, 3, "   ", "Titre", content())));
        assertEquals(400, status(() -> ExchangeRules.anchor("block", null, null, "Ich wohne in Berlin.", "Titre", content())),
                "Position du bloc obligatoire");
        assertEquals(400, status(() -> ExchangeRules.anchor("block", null, 501, "Ich wohne in Berlin.", "Titre", content())));
    }

    @Test
    void lExtraitDUnBlocEstRetrouvéMalgréLaMiseEnFormeEtSonEmpreinteEstCelleDeLInterface() throws Exception {
        Anchor block = ExchangeRules.anchor("block", "b:ignorée", 4, "  Ich  WOHNE in Berlin. ", "Titre", content());
        assertEquals("b:65493b46", block.ref(), "SHA-256 de l’extrait normalisé (même calcul que l’interface)");
        assertEquals(4, block.index());
        assertEquals("Ich  WOHNE in Berlin.", block.excerpt());
        assertEquals("b:ca5c973a", ExchangeRules.anchor("block", null, 2, "Anna : Hallo, wie geht’s?", "T", content()).ref(),
                "Réplique « Nom : texte » rendue par l’interface");
        assertEquals("block", ExchangeRules.anchor("block", null, 1, "der Name le nom die Stadt la ville", "T", content()).kind(),
                "Puces de vocabulaire « allemand — français »");
        ExchangeRules.anchor("block", null, 3, "Lesen Sie den Text. Lisez le texte.", "T", content());
        ExchangeRules.anchor("block", null, 3, "Lesen Sie den Te", "T", content());
        assertEquals(400, status(() -> ExchangeRules.anchor("block", null, 3, "esen Sie den Text", "T", content())),
                "L’extrait commence sur un début de mot");
        assertEquals(ExchangeRules.blockRef("Ich wohne in Berlin."), ExchangeRules.blockRef("ich   wohne in berlin."));
    }

    @Test
    void lÉnoncéDUneQuestionEtLaLégendeDUnSupportSontLusParLeServeur() throws Exception {
        Anchor question = ExchangeRules.anchor("question", "q1", 0, "texte de l’interface ignoré", "Titre", content());
        assertEquals("Wie heißt die Frau?", question.excerpt());
        assertEquals("q1", question.ref());
        assertEquals(400, status(() -> ExchangeRules.anchor("question", "q9", 0, null, "Titre", content())),
                "Question absente de l’activité");
        assertEquals(400, status(() -> ExchangeRules.anchor("question", null, 0, null, "Titre", content())));
        Anchor media = ExchangeRules.anchor("media", "a1-dialog", 7, null, "Titre", content());
        assertEquals(2, media.index(), "Position réelle du support");
        assertEquals("Dialogue au guichet", media.excerpt(), "Légende quand le texte alternatif est vide");
        assertEquals("Ein Bahnhof in Berlin", ExchangeRules.anchor("media", "a1-bahnhof", 0, null, "T", content()).excerpt());
        assertEquals(400, status(() -> ExchangeRules.anchor("media", "a1-inconnu", 0, null, "Titre", content())),
                "Support inexistant : 400");
        Anchor activity = ExchangeRules.anchor("activity", "q1", 2, "x", "Se présenter", content());
        assertNull(activity.ref());
        assertNull(activity.index());
        assertEquals("Se présenter", activity.excerpt());
        assertEquals(400, status(() -> ExchangeRules.anchor("paragraph", null, 0, null, "Titre", content())));
    }

    @Test
    void leLienMèneÀLaSéanceSinonÀLaBibliothèque() {
        UUID session = UUID.fromString("a0000000-0000-4000-8000-000000000001");
        UUID version = UUID.fromString("b1000000-0000-4000-8000-0000000000a1");
        assertEquals("/espace/seance/" + session, ExchangeRules.link("session", session, version, "hallo"));
        assertEquals("/espace/bibliotheque/" + version + "/hallo", ExchangeRules.link("library", null, version, "hallo"));
        assertEquals("/espace/bibliotheque/" + version + "/hallo", ExchangeRules.link("practice", null, version, "hallo"));
        assertEquals(400, status(() -> ExchangeRules.context("devoirs")));
        assertEquals(400, status(() -> ExchangeRules.activityId("Hallo Welt")));
        assertEquals(400, status(() -> ExchangeRules.status("pending")));
    }

    @Test
    void lesCatégoriesDAvisMasquéesSontConnues() {
        assertEquals(List.of("planning", "grading"), ExchangeRules.muted(List.of("grading", "planning")));
        assertEquals(List.of(), ExchangeRules.muted(List.of()));
        assertEquals(400, status(() -> ExchangeRules.muted(List.of("messages"))), "Les « À traiter » ne se masquent pas");
        assertEquals(400, status(() -> ExchangeRules.muted(List.of("path", "path"))));
        assertEquals(400, status(() -> ExchangeRules.muted(null)));
        assertEquals(List.of("follow", "directory"), ExchangeRules.muted(List.of("directory", "follow")),
                "Catégories des suiveurs et de l’annuaire (1.16.0)");
        assertEquals(List.of("directory", "reminder"), ExchangeRules.muted(List.of("reminder", "directory")),
                "Rappels automatiques (1.18.0)");
        assertEquals(ExchangeRules.AVIS_KINDS, ExchangeRules.muted(ExchangeRules.AVIS_KINDS));
        assertEquals(List.of("reminder", "feedback"), ExchangeRules.muted(List.of("feedback", "reminder")),
                "Avis et notes (1.31.0)");
        assertEquals(List.of("feedback", "school"), ExchangeRules.muted(List.of("school", "feedback")),
                "Écoles (1.36.0)");
        assertEquals(List.of("school", "class"), ExchangeRules.muted(List.of("class", "school")), "Classes (EVO-120)");
        assertEquals(List.of("class", "game"), ExchangeRules.muted(List.of("game", "class")), "Défis des jeux (lot B)");
        assertEquals(List.of("game", "meeting"), ExchangeRules.muted(List.of("meeting", "game")), "Rencontres en ligne (EVO-137)");
        // Lot A ajoute « class », le lot B « game », EVO-137 « meeting » : 14 catégories, le plafond du contrat.
        assertEquals(14, ExchangeRules.AVIS_KINDS.size(), "14 catégories masquables (plafond du contrat)");
    }
}
