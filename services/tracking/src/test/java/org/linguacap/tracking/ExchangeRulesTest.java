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
        for (String channel : ExchangeRules.CHANNELS) {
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
    }
}
