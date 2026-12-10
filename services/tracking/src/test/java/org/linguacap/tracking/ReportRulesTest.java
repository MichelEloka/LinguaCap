package org.linguacap.tracking;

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
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.function.Executable;
import org.linguacap.tracking.ExchangeRules.Anchor;
import org.linguacap.tracking.ExchangeRules.Caller;
import org.linguacap.tracking.ExchangeRules.Team;
import org.linguacap.tracking.ReportRules.Viewer;
import org.linguacap.tracking.ReportStore.EventRow;
import org.linguacap.tracking.ReportStore.ReportRow;

/** Règles des signalements (EVO-048) : saisie, portée de l'équipe (Q7), examen, transitions et vue servie. */
class ReportRulesTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final UUID LEARNER = UUID.fromString("7d1f3c5a-2b4e-4f60-8a1b-9c0d2e3f4a5b");
    private static final UUID OTHER_LEARNER = UUID.fromString("8e2f4d6b-3c5f-4a71-9b2c-0d1e3f4a5b6c");
    private static final UUID TEACHER = UUID.fromString("11111111-2222-4333-8444-555555555555");
    private static final UUID EDITOR = UUID.fromString("51111111-2222-4333-8444-555555555555");
    private static final UUID ADMIN = UUID.fromString("41111111-2222-4333-8444-555555555555");

    private static final Viewer REPORTER = new Viewer(LEARNER, "learner", false);
    private static final Viewer CATALOGUE = new Viewer(EDITOR, "staff", true);
    private static final Viewer TEACHER_VIEW = new Viewer(TEACHER, "teacher", false);
    private static final Viewer ADMINISTRATION = new Viewer(ADMIN, "admin", false);

    private static int status(Executable action) {
        return assertThrows(WebApplicationException.class, action).getResponse().getStatus();
    }

    // --- Examen : question refusée, signalement permis et réservé à l'administration -----------------------------------

    @Test
    void uneQuestionSurLeCoursPendantUnExamenEstRefuséeEn409() {
        assertEquals(409, status(() -> ExchangeRules.context("exam")), "Questions fermées pendant l’épreuve");
        assertEquals(400, status(() -> ExchangeRules.context("cine")), "Contexte inconnu des questions");
        assertEquals("session", ExchangeRules.context("session"));
    }

    @Test
    void unSignalementPendantUnExamenEstAcceptéEtInvisibleDesComptesCatalogue() {
        assertEquals("exam", ReportRules.activityContext("exam"), "Signaler reste permis pendant l’épreuve");
        assertEquals("exam", ReportRules.screenContext("exam"));
        Anchor part = ReportRules.unverifiedAnchor("block", null, 2, "Teil 2 · Hören : " + "x".repeat(400));
        assertEquals(300, part.excerpt().length(), "Partie citée : 300 caractères au plus");
        assertTrue(part.ref().startsWith("b:"));
        // Contenu ou support d'une activité d'examen : administration seule (file, lecture, cloche).
        for (String category : List.of("content", "media")) {
            assertFalse(ReportRules.catalogueScope("activity", category, "exam"));
            assertFalse(ReportRules.canHandle(CATALOGUE, "activity", category, "exam"));
            assertFalse(ReportRules.canRead(CATALOGUE, LEARNER, "activity", category, "exam"));
            assertTrue(ReportRules.canHandle(ADMINISTRATION, "activity", category, "exam"));
            assertTrue(ReportRules.canRead(REPORTER, LEARNER, "activity", category, "exam"), "Son auteur le suit");
        }
        assertFalse(ReportRules.canHandle(CATALOGUE, "screen", "content", "exam"));
        assertTrue(ReportRules.CATALOGUE_SCOPE_SQL.contains("'exam'"), "Même portée en base (file et cloche)");
    }

    // --- Qui traite (Q7) -------------------------------------------------------------------------------------------

    @Test
    void laPermissionCatalogueTraiteLesContenusEtSupportsHorsExamenEtLAdministrationTout() {
        assertTrue(ReportRules.canHandle(CATALOGUE, "activity", "content", "session"));
        assertTrue(ReportRules.canHandle(CATALOGUE, "activity", "media", "library"));
        assertTrue(ReportRules.canHandle(CATALOGUE, "activity", "media", "cine"));
        assertFalse(ReportRules.canHandle(CATALOGUE, "activity", "bug", "session"), "Bogue : administration");
        assertFalse(ReportRules.canHandle(CATALOGUE, "activity", "inappropriate", "session"));
        assertFalse(ReportRules.canHandle(CATALOGUE, "message", "inappropriate", null), "Messages : administration");
        assertFalse(ReportRules.canHandle(CATALOGUE, "question_message", "content", null));
        assertFalse(ReportRules.canHandle(CATALOGUE, "screen", "bug", "screen"));
        for (String kind : ReportRules.TARGET_KINDS) {
            assertTrue(ReportRules.canHandle(ADMINISTRATION, kind, "other", null));
        }
        assertFalse(ReportRules.canHandle(TEACHER_VIEW, "activity", "content", "session"), "Sans permission Catalogue");
        assertFalse(ReportRules.canRead(TEACHER_VIEW, LEARNER, "activity", "content", "session"), "Tiers : 404");
        assertFalse(new Viewer(LEARNER, "learner", true).handler(), "Un élève ne traite jamais");
        assertEquals(403, status(() -> ReportRules.scope("queue", REPORTER)));
        assertEquals(403, status(() -> ReportRules.scope("queue", TEACHER_VIEW)));
        assertEquals("queue", ReportRules.scope("queue", CATALOGUE));
        assertEquals("mine", ReportRules.scope(null, REPORTER));
        assertEquals(400, status(() -> ReportRules.scope("all", ADMINISTRATION)));
        assertFalse(ReportResource.viewer(new Caller(LEARNER, "learner", false),
                JSON.createObjectNode().set("permissions", JSON.createArrayNode().add("catalogue"))).catalogue());
    }

    @Test
    void seuleLAdministrationMasqueUnMessage() {
        assertEquals(403, status(() -> ReportRules.checkHide(CATALOGUE, "message")));
        assertEquals(403, status(() -> ReportRules.checkHide(TEACHER_VIEW, "question_message")));
        assertEquals(409, status(() -> ReportRules.checkHide(ADMINISTRATION, "activity")));
        ReportRules.checkHide(ADMINISTRATION, "message");
        ReportRules.checkHide(ADMINISTRATION, "question_message");
    }

    // --- Saisie ----------------------------------------------------------------------------------------------------

    @Test
    void lAncreDUnBlocAbsentDuTexteEstRefuséeEn400() throws Exception {
        JsonNode content = JSON.readTree("{\"lesson\": {\"description\": \"Ich wohne in Berlin.\"}}");
        assertEquals(400, status(() -> ExchangeRules.anchor("block", null, 0, "Ich wohne in Paris.", "T", content)));
        assertEquals(400, status(() -> ReportRules.unverifiedAnchor("block", null, 0, "  ")), "Bloc sans extrait");
        assertEquals(400, status(() -> ReportRules.unverifiedAnchor("block", null, null, "Teil 1")), "Bloc sans position");
        assertEquals(400, status(() -> ReportRules.unverifiedAnchor("paragraph", null, 0, "x")));
        assertEquals(400, status(() -> ReportRules.unverifiedAnchor("question", "q 1", 0, null)));
        assertEquals(400, status(() -> ReportRules.unverifiedAnchor("media", null, 0, null)));
        assertEquals(400, status(() -> ReportRules.unverifiedAnchor("activity", null, 501, null)));
        Anchor whole = ReportRules.unverifiedAnchor(null, "ignorée", 3, "Séquence 2\u0007");
        assertEquals("activity", whole.kind());
        assertNull(whole.ref());
        assertEquals("Séquence 2", whole.excerpt(), "Caractères de contrôle retirés");
    }

    @Test
    void unMessageDUnFilQueLAppelantNeLitPasEstRefuséEn403() {
        Team team = new Team(LEARNER, TEACHER, null, false);
        assertEquals(403, status(() -> ExchangeRules.thread(new Caller(OTHER_LEARNER, "learner", false), team, "teacher")));
        assertEquals(403, status(() -> ExchangeRules.thread(new Caller(EDITOR, "staff", false), team, "teacher")),
                "La permission Catalogue ne donne pas accès aux fils");
        assertEquals(403, status(() -> ExchangeRules.questionRole(new Caller(OTHER_LEARNER, "learner", false), team)));
        ExchangeRules.thread(new Caller(LEARNER, "learner", false), team, "teacher");
    }

    @Test
    void lÉcranEstUnModèleDeRouteSansIdentifiant() {
        assertEquals("/espace/seance/:id", ReportRules.screen("/espace/seance/:id", true));
        assertEquals("/espace/examen/:id", ReportRules.screen("/espace/examen/:id", false));
        assertNull(ReportRules.screen(null, false));
        assertEquals(400, status(() -> ReportRules.screen(null, true)));
        assertEquals(400, status(() -> ReportRules.screen("/espace/seance/7d1f3c5a-2b4e-4f60-8a1b-9c0d2e3f4a5b", true)));
        assertEquals(400, status(() -> ReportRules.screen("/espace/eleves/1234567", true)));
        assertEquals(400, status(() -> ReportRules.screen("/espace?email=a@b.fr", true)), "Ni requête ni adresse");
        assertEquals(400, status(() -> ReportRules.screen("espace", true)));
        assertEquals(400, status(() -> ReportRules.screen("/" + "a".repeat(120), true)));
        assertEquals("screen", ReportRules.screenContext(null));
        assertEquals(400, status(() -> ReportRules.screenContext("session")));
        assertEquals(400, status(() -> ReportRules.activityContext("screen")));
        assertEquals(400, status(() -> ReportRules.looseActivityId("Teil Eins", true)));
        assertEquals(400, status(() -> ReportRules.looseActivityId(null, true)));
        assertNull(ReportRules.looseActivityId(" ", false));
    }

    @Test
    void leContexteTechniqueNeGardeQueLesChampsPrévus() throws Exception {
        ObjectNode technical = ReportRules.technical(JSON.readTree("""
                {"app": "1.15.0", "viewport": "1280x720", "browser": "Firefox 133", "os": "Windows 11",
                 "online": true, "lastError": "TypeError: x is undefined\\nat y", "ip": "203.0.113.7",
                 "userAgent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)", "email": "a@b.fr"}
                """));
        assertEquals(List.of("app", "viewport", "browser", "os", "online", "lastError"),
                names(technical));
        assertEquals("TypeError: x is undefined at y", technical.path("lastError").asText());
        ObjectNode bad = ReportRules.technical(JSON.readTree("""
                {"app": "<script>", "viewport": "large", "browser": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit",
                 "online": "yes", "lastError": "%s"}
                """.formatted("e".repeat(400))));
        assertEquals(List.of("lastError"), names(bad));
        assertEquals(300, bad.path("lastError").asText().length());
        assertTrue(ReportRules.technical(null).isEmpty());
        assertTrue(ReportRules.technical(JSON.readTree("[1]")).isEmpty());
    }

    private static List<String> names(ObjectNode node) {
        List<String> names = new java.util.ArrayList<>();
        node.fieldNames().forEachRemaining(names::add);
        return names;
    }

    @Test
    void lesSaisiesInvalidesSontRefusées() {
        assertEquals(400, status(() -> ReportRules.category("spam")));
        assertEquals(400, status(() -> ReportRules.targetKind("lesson")));
        assertEquals(400, status(() -> ReportRules.text(" ")));
        assertEquals(400, status(() -> ReportRules.text("x".repeat(1001))));
        assertEquals(400, status(() -> ReportRules.reply("x".repeat(2001), "La réponse")));
        assertNull(ReportRules.optionalText("  "));
        assertEquals(400, status(() -> ReportRules.resolution("moderated")), "Réservé au masquage");
        assertEquals(400, status(() -> ReportRules.statusFilter("open")));
        assertEquals(400, status(() -> ReportRules.categoryFilter("spam")));
        assertNull(ReportRules.categoryFilter(""));
    }

    // --- Transitions et avis ---------------------------------------------------------------------------------------

    @Test
    void lesTransitionsEtLesDoublonsSontContrôlés() {
        UUID id = UUID.randomUUID();
        assertEquals(409, status(() -> ReportRules.requireOpen("resolved")));
        assertEquals(409, status(() -> ReportRules.requireOpen("rejected")));
        assertEquals(409, status(() -> ReportRules.requireClosed("in_progress")));
        ReportRules.requireOpen("new");
        ReportRules.requireClosed("rejected");
        assertEquals(400, status(() -> ReportRules.checkDuplicate("duplicate", null, id)));
        assertEquals(400, status(() -> ReportRules.checkDuplicate("fixed", UUID.randomUUID(), id)));
        assertEquals(400, status(() -> ReportRules.checkDuplicate("duplicate", id, id)));
        ReportRules.checkDuplicate("duplicate", UUID.randomUUID(), id);
        assertEquals("Il rejoint le signalement n° 12, déjà suivi par l’équipe.", ReportRules.closedBody("duplicate", 12L, null));
        assertEquals("Merci, c’est corrigé.", ReportRules.closedBody("fixed", null, "Merci, c’est corrigé."));
        assertTrue(ReportRules.closedTitle(7, true).contains("n° 7"));
        assertTrue(ReportRules.link(id).matches("^/espace(/[A-Za-z0-9._?=&#/-]*)?$"), "Lien accepté par les avis");
        assertTrue(ExchangeRules.AVIS_KINDS.contains("report"), "Catégorie d’avis « report »");
    }

    @Test
    void lesNombresDeLaFileSontServisSousLeNomNew() throws Exception {
        JsonNode counts = JSON.valueToTree(new ReportResource.Counts(2, 1));
        assertEquals(2, counts.path("new").asInt());
        assertEquals(1, counts.path("inProgress").asInt());
        assertFalse(counts.has("fresh"));
    }

    // --- Vue servie ------------------------------------------------------------------------------------------------

    private static ReportRow row(UUID reporter, String kind, String category, String context, OffsetDateTime hiddenAt,
                                 UUID assignee) {
        OffsetDateTime at = OffsetDateTime.parse("2026-12-09T10:00:00Z");
        return new ReportRow(UUID.randomUUID(), 12, reporter, "learner", category, kind, "de", "A1", null, "hallo", "Hallo",
                new Anchor("block", "b:12345678", 2, "Ich wohne in Berlin."), "Ich wohne in Berlin.", context, null,
                "message".equals(kind) ? UUID.randomUUID() : null, null, null, "{\"app\":\"1.15.0\"}", "Faute de frappe",
                "in_progress", null, null, null, assignee, at, at, hiddenAt, true, true);
    }

    private static ReportResource resource() {
        ReportResource resource = new ReportResource();
        resource.json = JSON;
        return resource;
    }

    @Test
    void leSignaleurVoitLesRéponsesSignéesParLÉquipeSansNotesNiResponsable() {
        ReportRow report = row(LEARNER, "activity", "content", "session", null, EDITOR);
        OffsetDateTime at = report.createdAt();
        List<EventRow> events = List.of(
                new EventRow(UUID.randomUUID(), EDITOR, "staff", "note", null, null, "Voir la version 3", false, at),
                new EventRow(UUID.randomUUID(), EDITOR, "staff", "reply", null, null, "Merci, nous corrigeons.", true, at));
        Map<UUID, ExchangeStore.Person> people = Map.of();
        ReportResource.Report mine = resource().view(REPORTER, report, events, people);
        assertTrue(mine.mine());
        assertFalse(mine.canHandle());
        assertNull(mine.reporter());
        assertNull(mine.assignee());
        assertEquals(1, mine.events().size(), "Notes internes jamais servies au signaleur");
        assertEquals(ExchangeRules.TEAM_NAME, mine.events().get(0).authorName());
        assertEquals("team", mine.events().get(0).authorRole());
        ReportResource.Report staff = resource().view(CATALOGUE, report, events, people);
        assertTrue(staff.canHandle());
        assertFalse(staff.canHide());
        assertEquals(2, staff.events().size());
        assertEquals(ReportRules.DELETED_ACCOUNT, resource().view(CATALOGUE,
                row(null, "activity", "content", "session", null, null), List.of(), people).reporter().name(),
                "Signaleur effacé");
    }

    @Test
    void lExtraitDUnMessageMasquéNEstServiQuÀLAdministration() {
        ReportRow hidden = row(LEARNER, "message", "inappropriate", null, OffsetDateTime.parse("2026-12-09T11:00:00Z"), null);
        ReportResource.Report mine = resource().view(REPORTER, hidden, List.of(), Map.of());
        assertEquals("", mine.target().excerpt());
        assertTrue(mine.target().messageHidden());
        ReportResource.Report admin = resource().view(ADMINISTRATION, hidden, List.of(), Map.of());
        assertEquals("Ich wohne in Berlin.", admin.target().excerpt());
        assertFalse(admin.canHide(), "Déjà masqué");
        ReportRow visible = row(LEARNER, "message", "inappropriate", null, null, null);
        assertTrue(resource().view(ADMINISTRATION, visible, List.of(), Map.of()).canHide());
        assertFalse(resource().view(REPORTER, visible, List.of(), Map.of()).canHide());
    }

    // --- Suiveur (EVO-022) : signaleur, jamais de l'équipe qui traite --------------------------------------------------

    private static final UUID FOLLOWER = UUID.fromString("61111111-2222-4333-8444-555555555555");

    @Test
    void unSuiveurSignaleUnMessageOuUnÉcranMaisNeTraiteJamais() {
        Viewer follower = new Viewer(FOLLOWER, "follower", true);
        assertFalse(follower.staff());
        assertFalse(follower.handler(), "Même avec la permission Catalogue, un suiveur ne traite pas");
        assertEquals(403, status(() -> ReportRules.scope("queue", follower)));
        assertFalse(ReportRules.canHandle(follower, "activity", "content", "session"));
        assertFalse(ReportRules.canRead(follower, LEARNER, "message", "inappropriate", null), "Signalement d’un autre : 404");
        assertTrue(ReportRules.canRead(follower, FOLLOWER, "message", "inappropriate", null), "Le sien : lisible");
        assertFalse(ReportResource.viewer(new Caller(FOLLOWER, "follower", true),
                JSON.createObjectNode().set("permissions", JSON.createArrayNode().add("catalogue"))).catalogue(),
                "Permission Catalogue ignorée hors du personnel");
        assertTrue(ReportResource.viewer(new Caller(EDITOR, "staff", false),
                JSON.createObjectNode().set("permissions", JSON.createArrayNode().add("catalogue"))).catalogue());
        assertFalse(new Viewer(EDITOR, "auditor", true).handler(), "Rôle inconnu : liste positive");
        ReportRules.checkReporter("follower", "message");
        ReportRules.checkReporter("follower", "screen");
        assertEquals(403, status(() -> ReportRules.checkReporter("follower", "activity")));
        assertEquals(403, status(() -> ReportRules.checkReporter("follower", "question_message")));
        ReportRules.checkReporter("learner", "activity");
        ReportRules.checkReporter("teacher", "question_message");
    }

    @Test
    void unSuiveurEffacéApparaîtCommeAncienSuiveur() {
        OffsetDateTime at = OffsetDateTime.parse("2026-12-09T10:00:00Z");
        ReportRow report = new ReportRow(UUID.randomUUID(), 13, FOLLOWER, "follower", "inappropriate", "message", null, null,
                null, null, null, null, "Texte du message", null, null, UUID.randomUUID(), null, null, "{}", "Propos déplacés",
                "new", null, null, null, null, at, at, null, true, true);
        ReportResource.Report staff = resource().view(ADMINISTRATION, report, List.of(), Map.of());
        assertEquals(ExchangeRules.FORMER_FOLLOWER, staff.reporter().name());
        assertEquals("follower", staff.reporter().role());
    }
}
