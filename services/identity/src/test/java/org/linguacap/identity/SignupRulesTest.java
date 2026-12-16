package org.linguacap.identity;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.Response;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Consumer;
import org.junit.jupiter.api.Test;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;

/**
 * Inscription publique (EVO-016, Q9) : validation du formulaire, demandes ignorées en silence (adresse connue),
 * Turnstile avec les clés de test publiées par Cloudflare, et la route publique avec une base et Supabase simulés :
 * une adresse existante reçoit 202 sans aucun envoi, un faux jeton anti-robot reçoit 403.
 */
class SignupRulesTest {
    private static final Set<String> OPEN = Set.of("de");
    private static final String TERMS = "2026-12";
    private final ObjectMapper json = new ObjectMapper();

    private ObjectNode learner(String email) {
        ObjectNode body = json.createObjectNode();
        body.put("role", "learner").put("displayName", "Léa Martin").put("email", email).put("languageId", "de")
                .put("termsVersion", TERMS).put("privacyVersion", TERMS).put("adult", true)
                .put("captchaToken", Turnstile.DUMMY_TOKEN);
        return body;
    }

    private ObjectNode teacher(String email) {
        ObjectNode body = json.createObjectNode();
        body.put("role", "teacher").put("displayName", "Jonas Weber").put("email", email)
                .put("motivation", "Professeur d’allemand depuis dix ans, en lycée puis en formation adulte.")
                .put("link", "https://www.example.org/jonas").put("termsVersion", TERMS).put("privacyVersion", TERMS)
                .put("adult", true).put("captchaToken", Turnstile.DUMMY_TOKEN);
        body.putArray("languages").add("de").add("de");
        return body;
    }

    private static int status(Runnable action) {
        return assertThrows(WebApplicationException.class, action::run).getResponse().getStatus();
    }

    private int refused(ObjectNode body) {
        return status(() -> SignupRules.check(body, OPEN, TERMS));
    }

    @Test
    void unFormulaireValideEstNormalise() {
        SignupRules.SignupForm form = SignupRules.check(learner("  Lea@Example.ORG "), OPEN, TERMS);
        assertTrue(form.learner());
        assertEquals("lea@example.org", form.email());
        assertEquals("de", form.languageId());
        assertEquals(List.of(), form.languages());

        SignupRules.SignupForm teacher = SignupRules.check(teacher("jonas@example.org"), OPEN, TERMS);
        assertFalse(teacher.learner());
        assertNull(teacher.languageId());
        assertEquals(List.of("de"), teacher.languages());
        assertEquals("https://www.example.org/jonas", teacher.link());
    }

    @Test
    void unFormulaireInvalideEstRefuse() {
        assertEquals(400, refused(learner("lea@example.org").put("isAdmin", true)));
        assertEquals(400, refused(learner("lea@example.org").put("role", "admin")));
        assertEquals(400, refused(learner("pas-une-adresse")));
        assertEquals(400, refused(learner("lea@example.org").put("adult", false)));
        ObjectNode noAge = learner("lea@example.org");
        noAge.remove("adult");
        assertEquals(400, refused(noAge));
        assertEquals(400, refused(learner("lea@example.org").put("adult", "true")));
        assertEquals(400, refused(learner("lea@example.org").put("captchaToken", "")));
        assertEquals(400, refused(learner("lea@example.org").put("motivation", "Je veux enseigner l’allemand aussi.")));
        assertEquals(400, refused(learner("lea@example.org").put("languageId", "xx")));
        assertEquals(409, refused(learner("lea@example.org").put("languageId", "es")));
        assertEquals(409, refused(learner("lea@example.org").put("termsVersion", "2026-01")));
        assertEquals(400, refused(learner("lea@example.org").put("privacyVersion", "v1")));
        assertEquals(400, refused(teacher("jonas@example.org").put("languageId", "de")));
        assertEquals(400, refused(teacher("jonas@example.org").put("motivation", "Trop court.")));
        assertEquals(400, refused(teacher("jonas@example.org").put("link", "http://www.example.org")));
        assertEquals(400, refused(teacher("jonas@example.org").put("link", "https://localhost/jonas")));
        assertEquals(400, refused(teacher("jonas@example.org").put("link", "https://moi:secret@example.org/x")));
        ObjectNode many = teacher("jonas@example.org");
        many.putArray("languages").add("de").add("en").add("es").add("it").add("pt").add("nl");
        assertEquals(400, status(() -> SignupRules.checkLanguages(many.get("languages"), KnownLanguages.ALL)));
        assertEquals(400, status(() -> SignupRules.check(json.createArrayNode(), OPEN, TERMS)));
    }

    /** Toutes les langues connues ouvertes, pour isoler la règle des cinq langues. */
    private static final class KnownLanguages {
        static final Set<String> ALL = AccountRules.KNOWN_LANGUAGES;
    }

    @Test
    void lesNotesEtMessagesDeDecisionSontBornes() {
        assertEquals(400, status(() -> SignupRules.checkDecisionNote("", true)));
        assertNull(SignupRules.checkDecisionNote("  ", false));
        assertEquals("Profil incomplet", SignupRules.checkDecisionNote(" Profil incomplet ", true));
        assertNull(SignupRules.checkApplicantMessage(null));
        assertEquals(400, status(() -> SignupRules.checkApplicantMessage("a".repeat(1001))));
        assertEquals(400, status(() -> SignupRules.checkApplicantMessage("Bonjour\u0000")));
    }

    @Test
    void uneAdresseConnueEstIgnoreeEnSilence() {
        assertEquals("account", SignupRules.silentReason(true, false, 0, null, false));
        assertEquals("open_request", SignupRules.silentReason(false, true, 1, null, false));
        assertEquals("address_limit", SignupRules.silentReason(false, false, 3, null, false));
        assertEquals("account", SignupRules.silentReason(false, false, 0, "accepted", false));
        assertEquals("invitation", SignupRules.silentReason(false, false, 0, "pending", false));
        assertNull(SignupRules.silentReason(false, false, 2, "pending", true));
        assertNull(SignupRules.silentReason(false, false, 0, "expired", false));
        assertNull(SignupRules.silentReason(false, false, 0, null, false));
    }

    @Test
    void turnstileNAdmetQueLesClesDeTestHorsDeCloudRun() {
        assertEquals(Turnstile.TEST_PASS, Turnstile.effectiveSecret("", false));
        assertEquals(Turnstile.TEST_PASS, Turnstile.effectiveSecret(null, false));
        assertEquals(Turnstile.TEST_FAIL, Turnstile.effectiveSecret(" " + Turnstile.TEST_FAIL + " ", false));
        assertEquals(503, status(() -> Turnstile.effectiveSecret("", true)));
        assertEquals(503, status(() -> Turnstile.effectiveSecret(Turnstile.TEST_PASS, true)));
        assertEquals("0x-cle-reelle", Turnstile.effectiveSecret("0x-cle-reelle", true));

        assertTrue(Turnstile.testOutcome(Turnstile.TEST_PASS, Turnstile.DUMMY_TOKEN));
        assertFalse(Turnstile.testOutcome(Turnstile.TEST_PASS, "faux-jeton"));
        assertFalse(Turnstile.testOutcome(Turnstile.TEST_FAIL, Turnstile.DUMMY_TOKEN));
        assertFalse(Turnstile.testOutcome(Turnstile.TEST_SPENT, Turnstile.DUMMY_TOKEN));
        assertNull(Turnstile.testOutcome("0x-cle-reelle", Turnstile.DUMMY_TOKEN));

        Turnstile turnstile = new Turnstile();
        turnstile.json = json;
        assertTrue(turnstile.success("{\"success\":true}"));
        assertFalse(turnstile.success("{\"success\":false,\"error-codes\":[\"invalid-input-response\"]}"));
        assertFalse(turnstile.success("{\"success\":\"true\"}"));
        assertEquals(503, status(() -> turnstile.success("<html>")));
    }

    // Route publique avec une base et Supabase simulés.

    static final class PublicActor extends Actor {
        @Override public UUID id() { return new UUID(0, 0); }
        @Override public String requestId() { return ""; }
    }

    static final class FakeSignups extends SignupStore {
        final Set<String> known = new HashSet<>();
        final List<String> prepared = new ArrayList<>();
        final List<UUID> delivered = new ArrayList<>();
        final List<UUID> abandoned = new ArrayList<>();
        int recent;

        @Override int recentGlobal() { return recent; }

        @Override Prepared prepare(SignupRules.SignupForm form, String requestId) {
            if (known.contains(form.email())) return null;
            prepared.add(form.email());
            return new Prepared(UUID.randomUUID(), UUID.randomUUID(), true, null, form.email(), form.displayName());
        }

        @Override void delivered(Prepared prepared, UUID userId, String requestId) { delivered.add(prepared.requestId()); }

        @Override void abandon(Prepared prepared) { abandoned.add(prepared.requestId()); }
    }

    static final class FakeSupabase extends SupabaseInvites {
        final List<String> sent = new ArrayList<>();
        Set<String> knownToAuth = Set.of();
        RuntimeException failure;

        @Override void requireConfigured() { }

        @Override UUID sendSignup(String email, String displayName, UUID knownUserId) {
            if (failure != null) throw failure;
            if (knownToAuth.contains(email)) return null;
            sent.add(email);
            return UUID.randomUUID();
        }
    }

    /** Ouverture des inscriptions par rôle (EVO-092) : les deux rôles ouverts par défaut. */
    static final class FakeIdentities extends IdentityStore {
        SignupSettings settings = SignupSettings.DEFAULT;

        @Override SignupSettings signupSettings() { return settings; }
    }

    private record Route(SignupResource resource, FakeSignups store, FakeSupabase supabase, FakeIdentities identities) {}

    private Route route(boolean open, Consumer<Route> setup) {
        SignupResource resource = new SignupResource();
        resource.actor = new PublicActor();
        resource.json = json;
        resource.open = open;
        resource.termsVersion = TERMS;
        resource.openLanguages = "de";
        Turnstile turnstile = new Turnstile();
        turnstile.json = json;
        turnstile.secret = Optional.empty();
        turnstile.cloudRun = false;
        resource.turnstile = turnstile;
        FakeSignups store = new FakeSignups();
        FakeSupabase supabase = new FakeSupabase();
        FakeIdentities identities = new FakeIdentities();
        resource.store = store;
        resource.supabase = supabase;
        resource.identities = identities;
        Route route = new Route(resource, store, supabase, identities);
        setup.accept(route);
        return route;
    }

    @SuppressWarnings("unchecked")
    private static void assertAccepted(Response response) {
        assertEquals(202, response.getStatus());
        assertEquals(SignupRules.ACCEPTED_MESSAGE, ((Map<String, Object>) response.getEntity()).get("message"));
    }

    @Test
    void uneNouvelleAdresseRecoitUnSeulLien() {
        Route route = route(true, r -> { });
        assertAccepted(route.resource().signup(learner("lea@example.org")));
        assertEquals(List.of("lea@example.org"), route.supabase().sent);
        assertEquals(1, route.store().delivered.size());
        assertTrue(route.store().abandoned.isEmpty());
    }

    @Test
    void uneAdresseExistanteRecoit202SansAucunEnvoi() {
        Route route = route(true, r -> r.store().known.add("lea@example.org"));
        assertAccepted(route.resource().signup(learner("Lea@example.org")));
        assertTrue(route.supabase().sent.isEmpty());
        assertTrue(route.store().delivered.isEmpty());

        // Adresse inconnue d'Identités mais déjà présente dans Supabase Auth : même réponse, demande abandonnée.
        Route auth = route(true, r -> r.supabase().knownToAuth = Set.of("jonas@example.org"));
        assertAccepted(auth.resource().signup(teacher("jonas@example.org")));
        assertTrue(auth.supabase().sent.isEmpty());
        assertEquals(1, auth.store().abandoned.size());
        assertTrue(auth.store().delivered.isEmpty());
    }

    @Test
    void unFauxJetonAntiRobotEstRefuseSansRienEnregistrer() {
        Route route = route(true, r -> { });
        assertEquals(403, status(() -> route.resource().signup(learner("lea@example.org").put("captchaToken", "faux"))));
        assertTrue(route.store().prepared.isEmpty());
        assertTrue(route.supabase().sent.isEmpty());

        Route failing = route(true, r -> ((Turnstile) r.resource().turnstile).secret = Optional.of(Turnstile.TEST_FAIL));
        assertEquals(403, status(() -> failing.resource().signup(learner("lea@example.org"))));
        assertTrue(failing.store().prepared.isEmpty());
    }

    @Test
    void lesInscriptionsFermeesEtLePlafondGlobalRepondent409() {
        Route closed = route(false, r -> { });
        assertEquals(409, status(() -> closed.resource().signup(learner("lea@example.org"))));
        assertTrue(closed.store().prepared.isEmpty());

        Route busy = route(true, r -> r.store().recent = SignupRules.GLOBAL_PER_HOUR);
        assertEquals(409, status(() -> busy.resource().signup(learner("lea@example.org"))));
        assertTrue(busy.store().prepared.isEmpty());

        Route big = route(true, r -> { });
        assertEquals(400, status(() -> big.resource().signup(learner("lea@example.org")
                .put("displayName", "x".repeat(SignupRules.MAX_BODY_BYTES)))));
    }

    @Test
    void unRoleFermeParLAdministrationRepond409AvantLaVerificationAntiRobot() {
        Route teachersClosed = route(true, r -> r.identities().settings = new SignupSettings(true, false, null, null));
        WebApplicationException refused = assertThrows(WebApplicationException.class,
                () -> teachersClosed.resource().signup(teacher("jonas@example.org").put("captchaToken", "faux")));
        assertEquals(409, refused.getResponse().getStatus());
        assertEquals("Les inscriptions des professeurs sont fermées pour le moment.",
                ((Map<?, ?>) refused.getResponse().getEntity()).get("message"));
        assertTrue(teachersClosed.store().prepared.isEmpty());
        assertTrue(teachersClosed.supabase().sent.isEmpty());
        // L'autre rôle reste ouvert.
        assertAccepted(teachersClosed.resource().signup(learner("lea@example.org")));

        Route learnersClosed = route(true, r -> r.identities().settings = new SignupSettings(false, true, null, null));
        WebApplicationException learner = assertThrows(WebApplicationException.class,
                () -> learnersClosed.resource().signup(learner("lea@example.org")));
        assertEquals(409, learner.getResponse().getStatus());
        assertEquals("Les inscriptions des élèves sont fermées pour le moment.",
                ((Map<?, ?>) learner.getResponse().getEntity()).get("message"));
        assertAccepted(learnersClosed.resource().signup(teacher("jonas@example.org")));
        assertEquals(List.of("jonas@example.org"), learnersClosed.supabase().sent);

        // SIGNUP_OPEN fermé l'emporte : « Les inscriptions ouvriront bientôt », quel que soit le réglage.
        WebApplicationException general = assertThrows(WebApplicationException.class,
                () -> route(false, r -> { }).resource().signup(learner("lea@example.org")));
        assertEquals("Les inscriptions ouvriront bientôt.", ((Map<?, ?>) general.getResponse().getEntity()).get("message"));
    }

    @Test
    void unEnvoiImpossibleAbandonneLaDemande() {
        Route route = route(true, r -> r.supabase().failure = HttpError.unavailable("Supabase"));
        assertEquals(503, status(() -> route.resource().signup(learner("lea@example.org"))));
        assertEquals(1, route.store().abandoned.size());
        assertTrue(route.store().delivered.isEmpty());

        Route limited = route(true, r -> r.supabase().failure = HttpError.conflict("rate limit"));
        assertEquals(409, status(() -> limited.resource().signup(learner("lea@example.org"))));
        assertEquals(1, limited.store().abandoned.size());
    }
}
