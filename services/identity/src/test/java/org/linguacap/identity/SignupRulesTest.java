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

    /**
     * EVO-149 : nom, adresse, rôle, âge et textes suffisent ; la langue (élève), les langues enseignées et la
     * présentation (professeur) se donnent à la construction du profil. Une ancienne interface peut encore les envoyer.
     */
    @Test
    void laLangueEtLaPresentationSontFacultatives() {
        ObjectNode learner = learner("lea@example.org");
        learner.remove("languageId");
        SignupRules.SignupForm form = SignupRules.check(learner, OPEN, TERMS);
        assertNull(form.languageId());
        assertEquals(List.of(), form.languages());

        ObjectNode teacher = teacher("jonas@example.org");
        teacher.remove("languages");
        teacher.remove("motivation");
        SignupRules.SignupForm minimal = SignupRules.check(teacher, OPEN, TERMS);
        assertEquals(List.of(), minimal.languages());
        assertEquals("", minimal.motivation());
        assertEquals("https://www.example.org/jonas", minimal.link());

        teacher.remove("link");
        teacher.putArray("languages");
        teacher.put("motivation", "  ");
        SignupRules.SignupForm empty = SignupRules.check(teacher, OPEN, TERMS);
        assertEquals(List.of(), empty.languages());
        assertEquals("", empty.motivation());
        assertNull(empty.link());
        // Présentation courte d'une ancienne interface : acceptée telle quelle (plus de minimum).
        assertEquals("Court.", SignupRules.check(teacher("jonas@example.org").put("motivation", " Court. "), OPEN, TERMS)
                .motivation());
        // La session (Google) suit les mêmes règles.
        ObjectNode completion = teacher("jonas@example.org");
        completion.remove("email");
        completion.remove("captchaToken");
        completion.remove("languages");
        completion.remove("motivation");
        assertEquals(List.of(), SignupRules.checkCompletion(completion, "jonas@example.org", OPEN, TERMS).languages());
    }

    /** Accord à l'analyse d'utilisation (plan des écoles §9) : facultatif, faux par défaut, booléen seulement. */
    @Test
    void lAccordALAnalyseEstFacultatif() {
        assertFalse(SignupRules.check(learner("lea@example.org"), OPEN, TERMS).analyticsConsent());
        assertTrue(SignupRules.check(learner("lea@example.org").put("analyticsConsent", true), OPEN, TERMS).analyticsConsent());
        assertFalse(SignupRules.check(teacher("jonas@example.org").put("analyticsConsent", false), OPEN, TERMS).analyticsConsent());
        assertEquals(400, refused(learner("lea@example.org").put("analyticsConsent", "oui")));
        SignupRules.SignupForm withSchool = SignupRules.check(learner("lea@example.org").put("analyticsConsent", true), OPEN, TERMS)
                .withSchool(null);
        assertTrue(withSchool.analyticsConsent(), "L'accord suit la demande quand l'école est contrôlée");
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
        assertEquals(400, refused(teacher("jonas@example.org").put("motivation", "a".repeat(1001))));
        assertEquals(400, refused(teacher("jonas@example.org").put("motivation", "Bonjour\u0007")));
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
        /** Adresses d'un compte existant (rappel), de liens en cours (renvoi), ou au-delà des débits (rien). */
        final Map<String, UUID> known = new java.util.HashMap<>();
        final Set<String> pendingSignup = new HashSet<>();
        final Set<String> pendingInvitation = new HashSet<>();
        final Set<String> limited = new HashSet<>();
        final List<String> prepared = new ArrayList<>();
        final List<UUID> delivered = new ArrayList<>();
        final List<UUID> abandoned = new ArrayList<>();
        final List<String> resent = new ArrayList<>();
        final List<String> completed = new ArrayList<>();
        int recent;

        @Override int recentGlobal() { return recent; }

        @Override Outcome prepare(SignupRules.SignupForm form, String requestId) {
            if (known.containsKey(form.email())) return new KnownAccount(known.get(form.email()), form.email());
            if (pendingSignup.contains(form.email()) || pendingInvitation.contains(form.email())) {
                return new PendingLink(UUID.randomUUID(), null, form.email(), "Nom saisi",
                        pendingSignup.contains(form.email()));
            }
            if (limited.contains(form.email())) return null;
            prepared.add(form.email());
            return new Prepared(UUID.randomUUID(), UUID.randomUUID(), true, null, form.email(), form.displayName());
        }

        @Override void delivered(Prepared prepared, UUID userId, String requestId) { delivered.add(prepared.requestId()); }

        @Override void abandon(Prepared prepared) { abandoned.add(prepared.requestId()); }

        @Override void resent(PendingLink link, UUID userId, String requestId) { resent.add(link.email()); }

        @Override Account complete(UUID userId, SignupRules.SignupForm form, boolean immediate, String requestId) {
            completed.add(form.email() + "/" + form.role() + (immediate ? "/immédiat" : "/validation"));
            return null;
        }
    }

    static final class FakeSupabase extends SupabaseInvites {
        final List<String> sent = new ArrayList<>();
        final List<String> sentAgain = new ArrayList<>();
        final List<Boolean> immediate = new ArrayList<>();
        Set<String> knownToAuth = Set.of();
        RuntimeException failure;

        @Override void requireConfigured() { }

        @Override UUID sendSignup(String email, String displayName, UUID knownUserId, boolean immediateAccess) {
            if (failure != null) throw failure;
            if (knownToAuth.contains(email)) return null;
            sent.add(email);
            immediate.add(immediateAccess);
            return UUID.randomUUID();
        }

        @Override UUID sendAgain(String email, String displayName, UUID knownUserId, boolean signup, boolean immediateAccess) {
            if (failure != null) throw failure;
            sentAgain.add(email + (signup ? "/inscription" : "/invitation"));
            return UUID.randomUUID();
        }
    }

    /** Courriels transactionnels enregistrés au lieu d'être envoyés. */
    static final class FakeMails extends Mailer {
        final List<String> sent = new ArrayList<>();

        @Override boolean send(Kind kind, UUID userId, String email, Map<String, String> params, boolean recordLog) {
            sent.add(kind.code + ":" + email);
            return true;
        }
    }

    /** Session reconnue par la passerelle (EVO-097) : identifiant et adresse, vérifiée ou non. */
    static final class SessionActor extends Actor {
        final UUID id = UUID.randomUUID();
        final String email;
        final boolean verified;

        SessionActor(String email, boolean verified) {
            this.email = email;
            this.verified = verified;
        }

        @Override public UUID id() { return id; }
        @Override public String email() { return email; }
        @Override public boolean emailVerified() { return verified; }
        @Override public String token() { return ""; }
        @Override public String requestId() { return ""; }
    }

    /** Ouverture des inscriptions par rôle (EVO-092) : les deux rôles ouverts par défaut. */
    static final class FakeIdentities extends IdentityStore {
        SignupSettings settings = SignupSettings.DEFAULT;

        @Override SignupSettings signupSettings() { return settings; }
    }

    private record Route(SignupResource resource, FakeSignups store, FakeSupabase supabase, FakeIdentities identities,
                         FakeMails mails) {}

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
        FakeMails mails = new FakeMails();
        resource.store = store;
        resource.supabase = supabase;
        resource.identities = identities;
        resource.mailer = mails;
        Route route = new Route(resource, store, supabase, identities, mails);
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

    /**
     * EVO-094 : une adresse qui a déjà un compte reçoit la même réponse et un rappel « vous avez déjà un compte »
     * (au lieu du silence d'avant, qui laissait croire que l'e-mail de vérification ne partait pas) ; aucun lien.
     */
    @Test
    void uneAdresseExistanteRecoit202EtUnRappelSansLien() {
        UUID account = UUID.randomUUID();
        Route route = route(true, r -> r.store().known.put("lea@example.org", account));
        assertAccepted(route.resource().signup(learner("Lea@example.org")));
        assertTrue(route.supabase().sent.isEmpty());
        assertTrue(route.store().delivered.isEmpty());
        assertEquals(List.of("signup_known_account:lea@example.org"), route.mails().sent);

        // Au-delà des débits de l'adresse : même réponse, plus rien n'est envoyé.
        Route limited = route(true, r -> r.store().limited.add("lea@example.org"));
        assertAccepted(limited.resource().signup(learner("lea@example.org")));
        assertTrue(limited.supabase().sent.isEmpty() && limited.mails().sent.isEmpty());

        // Adresse inconnue d'Identités mais déjà présente dans Supabase Auth : même réponse, demande abandonnée.
        Route auth = route(true, r -> r.supabase().knownToAuth = Set.of("jonas@example.org"));
        assertAccepted(auth.resource().signup(teacher("jonas@example.org")));
        assertTrue(auth.supabase().sent.isEmpty());
        assertEquals(1, auth.store().abandoned.size());
        assertTrue(auth.store().delivered.isEmpty());
    }

    /**
     * EVO-094 : une demande pas encore confirmée, ou une invitation en cours, reçoit de nouveau son lien quand on
     * remplit le formulaire une seconde fois (avant : rien ne repartait pendant 7 jours).
     */
    @Test
    void unLienEnCoursEstRenvoyeAuLieuDuSilence() {
        Route route = route(true, r -> {
            r.store().pendingSignup.add("lea@example.org");
            r.store().pendingInvitation.add("jonas@example.org");
        });
        assertAccepted(route.resource().signup(learner("lea@example.org")));
        assertAccepted(route.resource().signup(teacher("jonas@example.org")));
        assertEquals(List.of("lea@example.org/inscription", "jonas@example.org/invitation"), route.supabase().sentAgain);
        assertEquals(List.of("lea@example.org", "jonas@example.org"), route.store().resent);
        assertTrue(route.store().prepared.isEmpty(), "aucune nouvelle demande");

        // Un renvoi impossible (limite d'envoi) ne change pas la réponse.
        Route failing = route(true, r -> {
            r.store().pendingSignup.add("lea@example.org");
            r.supabase().failure = HttpError.conflict("limite");
        });
        assertAccepted(failing.resource().signup(learner("lea@example.org")));
        assertTrue(failing.store().resent.isEmpty());
    }

    /** EVO-095 : le message de confirmation annonce l'accès immédiat, ou l'examen par l'équipe s'il est coupé. */
    @Test
    void leLienDeConfirmationSuitLAccesImmediat() {
        Route immediate = route(true, r -> { });
        assertAccepted(immediate.resource().signup(learner("lea@example.org")));
        Route reviewed = route(true, r -> r.identities().settings = new SignupSettings(true, true, false, false, null, null));
        assertAccepted(reviewed.resource().signup(learner("lea@example.org")));
        assertEquals(List.of(true), immediate.supabase().immediate);
        assertEquals(List.of(false), reviewed.supabase().immediate);

        Map<String, String> link = Map.of("link", "https://linguacap.example/activer");
        Map<String, String> immediateLink = Map.of("link", "https://linguacap.example/activer", "immediate", "true");
        String now = Mailer.compose(Mailer.Kind.SIGNUP_CONFIRMATION, immediateLink, "https://linguacap.example").text();
        String later = Mailer.compose(Mailer.Kind.SIGNUP_CONFIRMATION, link, "https://linguacap.example").text();
        assertTrue(now.contains("votre espace s’ouvre aussitôt"), now);
        assertTrue(later.contains("l’équipe examinera ensuite votre demande"), later);
        String reminder = Mailer.compose(Mailer.Kind.SIGNUP_KNOWN_ACCOUNT, Map.of(), "https://linguacap.example").text();
        assertTrue(reminder.contains("Vous avez déjà un compte") && reminder.contains("https://linguacap.example/connexion"),
                reminder);
    }

    /**
     * EVO-097 : une session reconnue (Google) termine son inscription sans adresse ni anti-robot ; mêmes règles que la
     * demande publique ; accès immédiat ou validation selon le réglage.
     */
    @Test
    void uneSessionGoogleTermineSonInscription() {
        Route route = route(true, r -> r.resource().actor = new SessionActor("ada@gmail.com", true));
        ObjectNode body = learner("ignoree@example.org");
        body.remove("email");
        body.remove("captchaToken");
        assertEquals(204, route.resource().complete(body).getStatus());
        assertEquals(List.of("ada@gmail.com/learner/immédiat"), route.store().completed);
        // Adresse et anti-robot viennent de la session : envoyés, ils sont refusés.
        assertEquals(400, status(() -> route.resource().complete(learner("autre@example.org"))));
        ObjectNode withToken = learner("x@example.org");
        withToken.remove("email");
        assertEquals(400, status(() -> route.resource().complete(withToken)));

        Route reviewed = route(true, r -> {
            r.resource().actor = new SessionActor("jonas@gmail.com", true);
            r.identities().settings = new SignupSettings(true, true, false, false, null, null);
        });
        ObjectNode teacherBody = teacher("x@example.org");
        teacherBody.remove("email");
        teacherBody.remove("captchaToken");
        assertEquals(204, reviewed.resource().complete(teacherBody).getStatus());
        assertEquals(List.of("jonas@gmail.com/teacher/validation"), reviewed.store().completed);

        // Adresse non vérifiée, inscriptions fermées, rôle fermé : refusés sans rien enregistrer.
        Route unverified = route(true, r -> r.resource().actor = new SessionActor("ada@gmail.com", false));
        assertEquals(403, status(() -> unverified.resource().complete(body)));
        Route closed = route(false, r -> r.resource().actor = new SessionActor("ada@gmail.com", true));
        assertEquals(409, status(() -> closed.resource().complete(body)));
        Route learnersClosed = route(true, r -> {
            r.resource().actor = new SessionActor("ada@gmail.com", true);
            r.identities().settings = new SignupSettings(false, true, true, false, null, null);
        });
        assertEquals(409, status(() -> learnersClosed.resource().complete(body)));
        assertTrue(unverified.store().completed.isEmpty() && closed.store().completed.isEmpty()
                && learnersClosed.store().completed.isEmpty());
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
        Route teachersClosed = route(true, r -> r.identities().settings = new SignupSettings(true, false, true, false, null, null));
        WebApplicationException refused = assertThrows(WebApplicationException.class,
                () -> teachersClosed.resource().signup(teacher("jonas@example.org").put("captchaToken", "faux")));
        assertEquals(409, refused.getResponse().getStatus());
        assertEquals("Les inscriptions des professeurs sont fermées pour le moment.",
                ((Map<?, ?>) refused.getResponse().getEntity()).get("message"));
        assertTrue(teachersClosed.store().prepared.isEmpty());
        assertTrue(teachersClosed.supabase().sent.isEmpty());
        // L'autre rôle reste ouvert.
        assertAccepted(teachersClosed.resource().signup(learner("lea@example.org")));

        Route learnersClosed = route(true, r -> r.identities().settings = new SignupSettings(false, true, true, false, null, null));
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
