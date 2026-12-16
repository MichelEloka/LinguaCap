package org.linguacap.identity;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.ws.rs.WebApplicationException;
import java.lang.reflect.RecordComponent;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Predicate;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.function.Executable;
import org.linguacap.identity.IdentityResource.CurrentProfile;
import org.linguacap.identity.IdentityResource.PhoneStatus;
import org.linguacap.identity.PhoneRules.SendUsage;
import org.linguacap.identity.TwilioVerify.Checked;
import org.linguacap.identity.TwilioVerify.Sent;

/**
 * Routes de la vérification du téléphone (EVO-096) avec un Twilio et un journal simulés : en sommeil sans Twilio (503,
 * rien d'exigé, rien d'écrit), code demandé puis saisi, code incorrect ou expiré, débits avec le moment où réessayer,
 * numéro ou champ refusé, supra administrateur et chef administrateur jamais obligés, compte restreint refusé, et
 * numéro servi au compte lui-même et à l'administration seulement.
 */
class PhoneResourceTest {
    private static final OffsetDateTime START = OffsetDateTime.parse("2026-12-22T10:00:00Z");
    private static final String NUMBER = "+33612345678";
    private static final String OTHER_NUMBER = "+4915112345678";
    private static final String PHONE_BODY = "{\"phone\":\"+33 6 12 34 56 78\"}";
    private static final String CODE_BODY = "{\"code\":\"123456\"}";
    private static final String UNAVAILABLE = "La vérification du téléphone n’est pas disponible pour le moment.";
    private static final ObjectMapper JSON = new ObjectMapper();

    private static Account account(String role, String status, String rank, String nativeLanguage) {
        return new Account(UUID.randomUUID(), "Compte " + role, role, null, status, null, Set.of(),
                "learner".equals(role) ? "de" : null, role + "@example.org", "", null, null, null, Set.of(), false,
                false, rank, Map.of(), null, nativeLanguage, true, false, Account.Phone.NONE);
    }

    private static Account learner() {
        return account("learner", "active", null, "fr");
    }

    private static Account withPhone(Account account, Account.Phone phone) {
        return new Account(account.id(), account.displayName(), account.role(), account.teacherId(), account.status(),
                account.lastSeenAt(), account.permissions(), account.languageId(), account.email(), account.bio(),
                account.photoId(), account.photoUrl(), account.deletion(), account.acceptances(), account.tester(),
                account.testAccount(), account.adminRank(), account.rightOverrides(), account.selfDeactivatedAt(),
                account.nativeLanguage(), account.adsEnabled(), account.under15(), phone);
    }

    private static JsonNode body(String text) {
        try {
            return text == null ? null : JSON.readTree(text);
        } catch (JsonProcessingException error) {
            throw new IllegalArgumentException(error);
        }
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> refusalBody(int status, Executable action) {
        WebApplicationException error = assertThrows(WebApplicationException.class, action);
        assertEquals(status, error.getResponse().getStatus());
        return (Map<String, Object>) error.getResponse().getEntity();
    }

    private static String refusal(int status, Executable action) {
        return String.valueOf(refusalBody(status, action).get("message"));
    }

    /** Twilio simulé : envois et essais retenus, issue choisie par le test ; le bon code est 123456. */
    static final class FakeTwilio extends TwilioVerify {
        boolean configured = true;
        Sent nextSend = Sent.SENT;
        /** Issue imposée à l'essai suivant, ou null pour comparer le code. */
        Checked forced;
        final List<String> sent = new ArrayList<>();
        final List<String> checked = new ArrayList<>();

        @Override boolean configured() { return configured; }

        @Override Sent send(String phone, String locale) {
            sent.add(phone + " " + locale);
            return nextSend;
        }

        @Override Checked check(String phone, String code) {
            checked.add(phone + " " + code);
            if (forced != null) return forced;
            return "123456".equals(code) ? Checked.APPROVED : Checked.REFUSED;
        }
    }

    /** Journal en mémoire, avec les vraies règles de débit et l'horloge du test. */
    static final class FakeStore extends PhoneStore {
        record Row(UUID id, UUID userId, String phone, String action, String outcome, OffsetDateTime at) {}

        final World world;
        final List<Row> journal = new ArrayList<>();

        FakeStore(World world) {
            this.world = world;
        }

        List<String> outcomes() {
            return journal.stream().map(row -> row.action() + "/" + row.outcome()).toList();
        }

        private List<OffsetDateTime> dates(Predicate<Row> filter) {
            return journal.stream().filter(filter).map(Row::at).sorted(Comparator.reverseOrder()).toList();
        }

        private Attempt add(UUID userId, String phone, String action, String outcome) {
            Row row = new Row(UUID.randomUUID(), userId, phone, action, outcome, world.now);
            journal.add(row);
            return new Attempt(row.id(), phone);
        }

        private void settle(Attempt attempt, String outcome) {
            journal.replaceAll(row -> row.id().equals(attempt.id())
                    ? new Row(row.id(), row.userId(), row.phone(), row.action(), outcome, row.at()) : row);
        }

        @Override Attempt reserveSend(UUID userId, String phone) {
            List<OffsetDateTime> sent = dates(row -> row.userId().equals(userId) && row.action().equals("send")
                    && row.outcome().equals("sent"));
            List<OffsetDateTime> platform = dates(row -> row.action().equals("send")
                    && row.at().isAfter(world.now.minus(PhoneRules.HOUR)));
            PhoneRules.checkSend(new SendUsage(world.now, sent.isEmpty() ? null : sent.get(0),
                    dates(row -> row.userId().equals(userId) && row.action().equals("send")),
                    dates(row -> row.phone().equals(phone) && row.action().equals("send")),
                    platform.size() < PhoneRules.PLATFORM_SENDS_PER_HOUR ? null
                            : platform.get(PhoneRules.PLATFORM_SENDS_PER_HOUR - 1),
                    world.otherAccounts));
            Account.Phone current = world.account.phone();
            world.account = withPhone(world.account, new Account.Phone(current.number(), phone, current.verifiedAt()));
            return add(userId, phone, "send", "sent");
        }

        @Override void sendFailed(Attempt attempt, UUID userId, boolean forgetNumber) {
            settle(attempt, "failed");
            Account.Phone current = world.account.phone();
            if (forgetNumber && attempt.phone().equals(current.pending())) {
                world.account = withPhone(world.account, new Account.Phone(current.number(), null, current.verifiedAt()));
            }
        }

        @Override Attempt reserveCheck(UUID userId) {
            String pending = world.account.phone().pending();
            if (pending == null) throw org.linguacap.common.HttpError.conflict(PhoneRules.NO_PENDING_NUMBER);
            PhoneRules.checkAttempt(world.now, dates(row -> row.userId().equals(userId) && row.action().equals("check")));
            return add(userId, pending, "check", "refused");
        }

        @Override void approve(Attempt attempt, UUID userId) {
            PhoneRules.checkAccountsPerNumber(world.otherAccounts);
            world.account = withPhone(world.account, new Account.Phone(attempt.phone(), null, world.now));
            settle(attempt, "approved");
        }

        @Override void checkFailed(Attempt attempt, UUID userId) {
            settle(attempt, "failed");
        }
    }

    /** Un compte, son Twilio, son journal et l'horloge ; chaque appel est une nouvelle requête (compte relu). */
    static final class World {
        Account account;
        final FakeTwilio twilio = new FakeTwilio();
        final FakeStore store = new FakeStore(this);
        /** Réglage « chaque compte vérifie son téléphone ». */
        boolean requiredSetting = true;
        OffsetDateTime now = START;
        /** Autres comptes qui portent déjà le numéro demandé. */
        int otherAccounts;

        World(Account account) {
            this.account = account;
        }

        PhoneResource resource() {
            IdentityStore identities = new IdentityStore() {
                @Override Account findAccount(UUID id) { return account.id().equals(id) ? account : null; }
                @Override void touch(UUID id) { }
                @Override void recordEmail(UUID id, String email) { }
                @Override OffsetDateTime signupSubmittedAt(UUID userId) { return START; }
                @Override IdentityResource.TeacherProfile teacherProfile(UUID teacherId) { return null; }
                @Override AdSettings adSettings() { return AdSettings.DEFAULT; }
                @Override AnalyticsConsent analyticsConsent(UUID id) { return new AnalyticsConsent(false, null); }
                @Override SignupSettings signupSettings() {
                    return new SignupSettings(true, true, true, requiredSetting, null, null);
                }
            };
            Accounts accounts = new Accounts();
            accounts.actor = new AccessGuardTest.FixedActor(account.id());
            accounts.store = identities;
            accounts.invitations = new InvitationStore();
            PhoneSettings settings = new PhoneSettings();
            settings.twilio = twilio;
            settings.store = identities;
            IdentityResource profiles = new IdentityResource();
            profiles.accounts = accounts;
            profiles.store = identities;
            profiles.json = JSON;
            profiles.termsVersion = "2026-12";
            profiles.phoneSettings = settings;
            PhoneResource resource = new PhoneResource();
            resource.accounts = accounts;
            resource.store = store;
            resource.twilio = twilio;
            resource.profiles = profiles;
            return resource;
        }

        CurrentProfile me() {
            return resource().profiles.me();
        }

        PhoneStatus phone() {
            return me().phone();
        }

        void requestCode(String body) {
            resource().requestCode(body(body));
        }

        CurrentProfile verify(String body) {
            return resource().verify(body(body));
        }

        void advance(int seconds) {
            now = now.plusSeconds(seconds);
        }
    }

    @Test
    void enSommeilRienNEstExigeEtLesRoutesRepondent503() throws JsonProcessingException {
        World world = new World(learner());
        world.twilio.configured = false;
        assertEquals(new PhoneStatus(null, null, false, false, false), world.phone());
        assertEquals(JSON.readTree("{\"number\":null,\"pending\":null,\"verified\":false,\"required\":false,\"available\":false}"),
                JSON.valueToTree(world.me()).path("phone"));
        assertEquals(UNAVAILABLE, refusal(503, () -> world.requestCode(PHONE_BODY)));
        assertEquals(UNAVAILABLE, refusal(503, () -> world.verify(CODE_BODY)));
        // En sommeil avant toute lecture du corps : une demande mal formée reçoit la même réponse.
        assertEquals(UNAVAILABLE, refusal(503, () -> world.requestCode("{\"inconnu\":true}")));
        assertEquals(UNAVAILABLE, refusal(503, () -> world.verify(null)));
        assertTrue(world.store.journal.isEmpty(), "Rien n'est écrit en sommeil.");
        assertTrue(world.twilio.sent.isEmpty() && world.twilio.checked.isEmpty(), "Twilio n'est jamais appelé en sommeil.");
        assertEquals(Account.Phone.NONE, world.account.phone());
    }

    @Test
    void leCodeDemandePuisSaisiVerifieLeNumero() {
        World world = new World(learner());
        assertEquals(new PhoneStatus(null, null, false, true, true), world.phone());
        world.requestCode(PHONE_BODY);
        assertEquals(List.of(NUMBER + " fr"), world.twilio.sent, "Numéro normalisé, SMS en français.");
        assertEquals(new PhoneStatus(null, NUMBER, false, true, true), world.phone());

        CurrentProfile profile = world.verify("{\"code\":\" 123 456 \"}");
        assertEquals(List.of(NUMBER + " 123456"), world.twilio.checked);
        assertEquals(world.account.id(), profile.id(), "Même corps que GET /me.");
        assertEquals("learner", profile.role());
        assertEquals(new PhoneStatus(NUMBER, null, true, false, true), profile.phone());
        assertEquals(profile.phone(), world.phone());
        assertEquals(START, world.account.phone().verifiedAt());
        assertEquals(List.of("send/sent", "check/approved"), world.store.outcomes());

        // Le même numéro n'est pas renvoyé ; le code déjà utilisé ne sert plus.
        world.advance(60);
        assertEquals("Ce numéro est déjà vérifié.", refusal(409, () -> world.requestCode(PHONE_BODY)));
        assertEquals("Demandez d’abord un code.", refusal(409, () -> world.verify(CODE_BODY)));
        assertEquals(1, world.twilio.sent.size());

        // Changement de numéro : l'ancien reste vérifié jusqu'à la vérification du nouveau.
        world.requestCode("{\"phone\":\"0049 151 12345678\"}");
        assertEquals(new PhoneStatus(NUMBER, OTHER_NUMBER, true, false, true), world.phone());
        assertEquals(new PhoneStatus(OTHER_NUMBER, null, true, false, true), world.verify(CODE_BODY).phone());
    }

    @Test
    void leSmsPartEnAnglaisPourUneInterfaceAnglaise() {
        World english = new World(account("teacher", "active", null, "en"));
        english.requestCode(PHONE_BODY);
        World unset = new World(account("teacher", "active", null, null));
        unset.requestCode(PHONE_BODY);
        assertEquals(List.of(NUMBER + " en"), english.twilio.sent);
        assertEquals(List.of(NUMBER + " fr"), unset.twilio.sent);
    }

    @Test
    void unCodeIncorrectOuExpireEstRefuse() {
        World world = new World(learner());
        assertEquals("Demandez d’abord un code.", refusal(409, () -> world.verify(CODE_BODY)));
        assertTrue(world.twilio.checked.isEmpty(), "Sans numéro en attente, Twilio n'est pas appelé.");
        world.requestCode(PHONE_BODY);

        assertEquals("Code incorrect.", refusal(409, () -> world.verify("{\"code\":\"000000\"}")));
        world.twilio.forced = Checked.EXPIRED;
        assertEquals("Ce code a expiré : demandez-en un nouveau.", refusal(409, () -> world.verify(CODE_BODY)));
        world.twilio.forced = Checked.RATE_LIMITED;
        assertEquals("Trop d’essais avec ce code : demandez-en un nouveau dans 10 minutes.",
                refusal(409, () -> world.verify(CODE_BODY)));
        world.twilio.forced = Checked.UNAVAILABLE;
        assertEquals(UNAVAILABLE, refusal(503, () -> world.verify(CODE_BODY)));
        assertEquals(List.of("send/sent", "check/refused", "check/failed", "check/failed", "check/failed"),
                world.store.outcomes());
        assertEquals(new PhoneStatus(null, NUMBER, false, true, true), world.phone(), "Le numéro attend toujours son code.");

        // Code mal formé ou champ inconnu : 400 sans appel à Twilio ni essai compté.
        int calls = world.twilio.checked.size();
        for (String refused : new String[] {"{\"code\":\"12\"}", "{\"code\":\"abcdef\"}", "{\"code\":\"12345678901\"}", "{}",
                "{\"code\":123456}", "{\"code\":null}"}) {
            assertEquals("Indiquez le code reçu par SMS (4 à 10 chiffres).", refusal(400, () -> world.verify(refused)), refused);
        }
        assertEquals("Champ inconnu : phone.",
                refusal(400, () -> world.verify("{\"code\":\"123456\",\"phone\":\"+33612345678\"}")));
        assertEquals("Un objet JSON est attendu.", refusal(400, () -> world.verify(null)));
        assertEquals(calls, world.twilio.checked.size());
        assertEquals(5, world.store.journal.size());

        // Le bon code passe ensuite.
        world.twilio.forced = null;
        assertTrue(world.verify(CODE_BODY).phone().verified());
    }

    @Test
    void lesEnvoisDUnCompteSontLimitesAvecLeMomentDeReessayer() {
        World world = new World(learner());
        world.requestCode(PHONE_BODY);
        assertEquals("Un code vient de vous être envoyé : patientez encore 30 secondes avant d’en demander un autre.",
                refusal(409, () -> world.requestCode(PHONE_BODY)));
        world.advance(12);
        assertEquals("Un code vient de vous être envoyé : patientez encore 18 secondes avant d’en demander un autre.",
                refusal(409, () -> world.requestCode(PHONE_BODY)));
        world.advance(19);
        world.requestCode(PHONE_BODY);
        world.advance(31);
        world.requestCode(PHONE_BODY);
        // Trois envois en 62 secondes : le premier sort de la fenêtre de 10 minutes dans 8 minutes 27.
        world.advance(31);
        assertEquals("Vous avez demandé trop de codes : réessayez dans 9 minutes.",
                refusal(409, () -> world.requestCode(PHONE_BODY)));
        assertEquals(3, world.twilio.sent.size(), "Un envoi refusé par un débit n'appelle pas Twilio.");
        assertEquals(3, world.store.journal.size(), "Un envoi refusé par un débit n'est pas inscrit.");

        // Six envois en 24 heures, quel que soit le numéro : le septième attend que le premier ait 24 heures.
        String other = "{\"phone\":\"" + OTHER_NUMBER + "\"}";
        String third = "{\"phone\":\"+44 7911 123456\"}";
        world.now = START.plusMinutes(11);
        world.requestCode(other);
        world.advance(31);
        world.requestCode(other);
        world.advance(31);
        world.requestCode(other);
        world.now = START.plusMinutes(23);
        assertEquals("Vous avez demandé trop de codes aujourd’hui : réessayez dans 24 heures.",
                refusal(409, () -> world.requestCode(third)));
        world.now = START.plusHours(23).plusMinutes(30);
        assertEquals("Vous avez demandé trop de codes aujourd’hui : réessayez dans 30 minutes.",
                refusal(409, () -> world.requestCode(third)));
        assertEquals(6, world.twilio.sent.size());
        world.now = START.plusHours(24).plusSeconds(1);
        world.requestCode(third);
        assertEquals("+447911123456 fr", world.twilio.sent.get(6));
    }

    @Test
    void unNumeroEtLaPlateformeOntLeurPropreDebit() {
        // Cinq envois vers le numéro par d'autres comptes en 24 heures : ce compte ne peut plus le viser aujourd'hui.
        World world = new World(learner());
        for (int hour = 1; hour <= 5; hour++) {
            world.store.journal.add(new FakeStore.Row(UUID.randomUUID(), UUID.randomUUID(), NUMBER, "send", "sent",
                    START.minusHours(hour * 2L)));
        }
        assertEquals("Trop de codes ont été demandés pour ce numéro : réessayez dans 14 heures.",
                refusal(409, () -> world.requestCode(PHONE_BODY)));
        // Un autre numéro passe.
        world.requestCode("{\"phone\":\"" + OTHER_NUMBER + "\"}");
        assertEquals(List.of(OTHER_NUMBER + " fr"), world.twilio.sent);

        // Trois cents envois de la plateforme dans l'heure : plus aucun envoi avant que le plus ancien sorte de l'heure.
        World busy = new World(learner());
        for (int index = 0; index < PhoneRules.PLATFORM_SENDS_PER_HOUR; index++) {
            busy.store.journal.add(new FakeStore.Row(UUID.randomUUID(), UUID.randomUUID(), "+336" + (10000000 + index),
                    "send", "sent", START.minusMinutes(30)));
        }
        assertEquals("La vérification du téléphone est très demandée en ce moment : réessayez dans 30 minutes.",
                refusal(409, () -> busy.requestCode(PHONE_BODY)));
        assertTrue(busy.twilio.sent.isEmpty());
        busy.now = START.plusMinutes(31);
        busy.requestCode(PHONE_BODY);
        assertEquals(1, busy.twilio.sent.size());
    }

    @Test
    void dixEssaisDeCodeParHeure() {
        World world = new World(learner());
        world.requestCode(PHONE_BODY);
        for (int attempt = 1; attempt <= PhoneRules.CHECKS_PER_HOUR; attempt++) {
            assertEquals("Code incorrect.", refusal(409, () -> world.verify("{\"code\":\"000000\"}")));
        }
        // Le onzième essai n'atteint pas Twilio, même avec le bon code.
        assertEquals("Trop d’essais : réessayez dans 1 heure.", refusal(409, () -> world.verify(CODE_BODY)));
        assertEquals(PhoneRules.CHECKS_PER_HOUR, world.twilio.checked.size());
        world.advance(45 * 60);
        assertEquals("Trop d’essais : réessayez dans 15 minutes.", refusal(409, () -> world.verify(CODE_BODY)));
        world.advance(15 * 60);
        assertTrue(world.verify(CODE_BODY).phone().verified());
    }

    @Test
    void unNumeroDejaSurCinqComptesEstRefuse() {
        World world = new World(learner());
        world.otherAccounts = PhoneRules.ACCOUNTS_PER_NUMBER;
        assertEquals("Ce numéro est déjà utilisé par 5 comptes : indiquez un autre numéro.",
                refusal(409, () -> world.requestCode(PHONE_BODY)));
        assertTrue(world.twilio.sent.isEmpty());
        assertNull(world.account.phone().pending());

        // Cinquième compte entre la demande du code et sa saisie : la vérification est refusée elle aussi.
        world.otherAccounts = PhoneRules.ACCOUNTS_PER_NUMBER - 1;
        world.requestCode(PHONE_BODY);
        world.otherAccounts = PhoneRules.ACCOUNTS_PER_NUMBER;
        assertEquals(PhoneRules.TOO_MANY_ACCOUNTS, refusal(409, () -> world.verify(CODE_BODY)));
        assertFalse(world.phone().verified());
    }

    @Test
    void unNumeroIncompletOuUnChampInconnuEstRefuse() {
        World world = new World(learner());
        String incomplete = "Indiquez un numéro de téléphone complet, avec l’indicatif du pays (par exemple +33 6 12 34 56 78).";
        for (String refused : new String[] {"{\"phone\":\"06 12 34 56 78\"}", "{\"phone\":\"+33 6 12\"}", "{\"phone\":\"\"}",
                "{}", "{\"phone\":33612345678}", "{\"phone\":null}"}) {
            assertEquals(incomplete, refusal(400, () -> world.requestCode(refused)), refused);
        }
        assertEquals("Champ inconnu : country.",
                refusal(400, () -> world.requestCode("{\"phone\":\"+33612345678\",\"country\":\"FR\"}")));
        assertEquals("Champ inconnu : code.", refusal(400, () -> world.requestCode(CODE_BODY)));
        assertEquals("Un objet JSON est attendu.", refusal(400, () -> world.requestCode(null)));
        assertEquals("Un objet JSON est attendu.", refusal(400, () -> world.requestCode("[\"+33612345678\"]")));
        assertTrue(world.store.journal.isEmpty() && world.twilio.sent.isEmpty(), "Aucun envoi pour une demande refusée.");
    }

    @Test
    void unNumeroRefuseParTwilioOuUnePanneNeLaissentPasDeNumeroEnAttente() {
        World world = new World(learner());
        world.twilio.nextSend = Sent.INVALID_NUMBER;
        assertEquals("Ce numéro ne peut pas recevoir de code par SMS : vérifiez-le ou indiquez un numéro de mobile.",
                refusal(400, () -> world.requestCode(PHONE_BODY)));
        assertEquals(new PhoneStatus(null, null, false, true, true), world.phone());
        assertEquals(List.of("send/failed"), world.store.outcomes());

        // Le numéro se corrige aussitôt : l'attente de 30 secondes ne suit qu'un envoi réussi.
        world.twilio.nextSend = Sent.SENT;
        world.requestCode("{\"phone\":\"" + OTHER_NUMBER + "\"}");
        assertEquals(OTHER_NUMBER, world.phone().pending());

        // Twilio ne répond pas : 503, la tentative compte, le numéro n'attend plus de code.
        World down = new World(learner());
        down.twilio.nextSend = Sent.UNAVAILABLE;
        assertEquals(UNAVAILABLE, refusal(503, () -> down.requestCode(PHONE_BODY)));
        assertNull(down.phone().pending());
        assertEquals(List.of("send/failed"), down.store.outcomes());

        // Limite propre à Twilio : un code envoyé plus tôt reste valable, le numéro reste en attente.
        World limited = new World(learner());
        limited.requestCode(PHONE_BODY);
        limited.advance(31);
        limited.twilio.nextSend = Sent.RATE_LIMITED;
        assertEquals("Trop de codes ont été envoyés à ce numéro : réessayez dans 10 minutes.",
                refusal(409, () -> limited.requestCode(PHONE_BODY)));
        assertEquals(NUMBER, limited.phone().pending());
        assertEquals(List.of("send/sent", "send/failed"), limited.store.outcomes());
        assertTrue(limited.verify(CODE_BODY).phone().verified());

        // Les tentatives qui échouent comptent dans les débits : trois en 10 minutes, la quatrième n'atteint pas Twilio.
        World abusive = new World(learner());
        abusive.twilio.nextSend = Sent.INVALID_NUMBER;
        for (int attempt = 0; attempt < PhoneRules.SENDS_PER_SHORT_WINDOW; attempt++) {
            refusal(400, () -> abusive.requestCode(PHONE_BODY));
        }
        assertEquals("Vous avez demandé trop de codes : réessayez dans 10 minutes.",
                refusal(409, () -> abusive.requestCode(PHONE_BODY)));
        assertEquals(PhoneRules.SENDS_PER_SHORT_WINDOW, abusive.twilio.sent.size());
    }

    @Test
    void leSupraEtLeChefAdministrateurNeSontJamaisObliges() {
        for (String rank : new String[] {AdminRights.SUPER, AdminRights.CHIEF}) {
            World world = new World(account("admin", "active", rank, "fr"));
            assertEquals(new PhoneStatus(null, null, false, false, true), world.phone(), rank);
            // La vérification leur reste proposée.
            world.requestCode(PHONE_BODY);
            assertEquals(new PhoneStatus(null, NUMBER, false, false, true), world.phone(), rank);
            assertEquals(new PhoneStatus(NUMBER, null, true, false, true), world.verify(CODE_BODY).phone(), rank);
        }
        // Un administrateur sans rang et les autres rôles y sont tenus, tant que le réglage le demande.
        for (String role : new String[] {"admin", "teacher", "staff", "follower", "learner"}) {
            World world = new World(account(role, "active", null, "fr"));
            assertTrue(world.phone().required(), role);
            world.requiredSetting = false;
            assertEquals(new PhoneStatus(null, null, false, false, true), world.phone(), role);
        }
    }

    @Test
    void unCompteRestreintNePasse() {
        World pending = new World(account("learner", "pending", null, "fr"));
        assertEquals("ACCOUNT_RESTRICTED", refusalBody(403, () -> pending.requestCode(PHONE_BODY)).get("code"));
        assertEquals("pending_approval", refusalBody(403, () -> pending.verify(CODE_BODY)).get("state"));
        assertTrue(pending.twilio.sent.isEmpty() && pending.store.journal.isEmpty());
        // GET /me reste permis et dit le téléphone.
        assertEquals(new PhoneStatus(null, null, false, true, true), pending.phone());
    }

    private static List<String> components(Class<?> record) {
        return Arrays.stream(record.getRecordComponents()).map(RecordComponent::getName).toList();
    }

    @Test
    void seulsLeCompteLuiMemeEtLAdministrationLisentLeNumero() {
        // Profil du compte connecté et fiche de l'administration : les seuls objets servis qui portent le téléphone.
        assertTrue(components(CurrentProfile.class).contains("phone"));
        assertEquals(List.of("number", "pending", "verified", "required", "available"), components(PhoneStatus.class));
        assertTrue(components(AdminUserResource.AdminUser.class).containsAll(List.of("phone", "phoneVerified")));
        // Élève vu par son professeur ou son correcteur : aucun numéro (seule son école active s'y ajoute, EVO-098).
        assertEquals(List.of("id", "displayName", "role", "teacherId", "languageId", "bio", "photoUrl", "schoolId"),
                components(IdentityResource.Profile.class));
        // Réglages des inscriptions : « téléphone exigé » et « SMS en service », aucun numéro.
        Set<Class<?>> allowed = Set.of(CurrentProfile.class, PhoneStatus.class, AdminUserResource.AdminUser.class,
                SignupSettingsResource.SignupSettingsView.class, SignupSettingsResource.SignupSettingsChange.class);
        List<Class<?>> served = List.of(IdentityResource.class, AdminUserResource.class, DirectoryResource.class,
                FollowerResource.class, FollowInternalResource.class, GraderResource.class, InvitationResource.class,
                ReviewResource.class, SignupResource.class, TeacherRequestResource.class, DeletionResource.class,
                AttentionResource.class, AdSettingsResource.class, SignupSettingsResource.class, PublicAdsResource.class,
                IdentityStore.class, FollowerStore.class, ReviewStore.class, TeacherRequestStore.class, SignupStore.class,
                InvitationStore.class, DeletionStore.class, SchoolResource.class, AdminSchoolResource.class,
                SchoolStore.class, SchoolRules.class);
        for (Class<?> owner : served) {
            for (Class<?> dto : owner.getDeclaredClasses()) {
                if (!dto.isRecord() || allowed.contains(dto)) continue;
                for (String component : components(dto)) {
                    assertFalse(component.toLowerCase(Locale.ROOT).contains("phone"),
                            owner.getSimpleName() + "." + dto.getSimpleName() + "." + component);
                }
            }
        }
    }
}
