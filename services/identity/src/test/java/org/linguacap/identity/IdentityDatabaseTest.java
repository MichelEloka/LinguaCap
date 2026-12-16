package org.linguacap.identity;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.ws.rs.WebApplicationException;
import java.math.BigDecimal;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.sql.Savepoint;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

/**
 * Inscription et suppression contre une vraie base (toutes les migrations appliquées), dans une transaction annulée
 * à la fin : demande publique puis lien ouvert (compte « pending »), adresse connue ignorée, validation sans
 * teacher_assigned, refus effacé aussitôt ; suppression programmée puis annulée (deletion_scheduled → open), dernier
 * administrateur (409), professeur avec élèves (waiting), exécution rejouée sans erreur ni doublon ; testeurs et
 * comptes de test (EVO-058) : marquage, invitation d'un testeur puis réémission, activation, pierre tombale. Lancé
 * seulement si LINGUACAP_TEST_JDBC_URL désigne une base jetable ; jamais la base de la pile locale.
 */
@EnabledIfEnvironmentVariable(named = "LINGUACAP_TEST_JDBC_URL", matches = "jdbc:postgresql://.+")
class IdentityDatabaseTest {
    private static final String TERMS = "2026-12";

    /** Une seule connexion, chaque transaction des magasins dans un point de sauvegarde. */
    static final class OneConnection extends Database {
        final Connection connection;

        OneConnection(Connection connection) {
            this.connection = connection;
            this.json = new ObjectMapper();
        }

        @Override <T> T read(String operation, Work<T> work) {
            return transaction(operation, work);
        }

        @Override <T> T transaction(String operation, Work<T> work) {
            Savepoint savepoint;
            try {
                savepoint = connection.setSavepoint();
            } catch (SQLException error) {
                throw new IllegalStateException(error);
            }
            try {
                T result = work.run(connection);
                connection.releaseSavepoint(savepoint);
                return result;
            } catch (SQLException error) {
                undo(savepoint);
                throw new IllegalStateException(operation + " : " + error.getSQLState() + " " + error.getMessage(), error);
            } catch (RuntimeException error) {
                undo(savepoint);
                throw error;
            }
        }

        private void undo(Savepoint savepoint) {
            try {
                connection.rollback(savepoint);
            } catch (SQLException ignored) {
                // la transaction de test est annulée de toute façon
            }
        }
    }

    private Connection connection;
    private IdentityStore identities;
    private SignupStore signups;
    private DeletionStore deletions;
    private InvitationStore invitations;
    private final ObjectMapper json = new ObjectMapper();

    @BeforeEach
    void open() throws SQLException {
        connection = DriverManager.getConnection(System.getenv("LINGUACAP_TEST_JDBC_URL"));
        connection.setAutoCommit(false);
        OneConnection db = new OneConnection(connection);
        identities = new IdentityStore();
        identities.db = db;
        invitations = new InvitationStore();
        invitations.db = db;
        deletions = new DeletionStore();
        deletions.db = db;
        deletions.identities = identities;
        deletions.json = json;
        signups = new SignupStore();
        signups.db = db;
        signups.identities = identities;
        signups.deletions = deletions;
        signups.invitations = invitations;
    }

    @AfterEach
    void close() throws SQLException {
        connection.rollback();
        connection.close();
    }

    private void execute(String sql, Object... parameters) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) statement.setObject(index + 1, parameters[index]);
            statement.executeUpdate();
        }
    }

    private String text(String sql, Object... parameters) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) statement.setObject(index + 1, parameters[index]);
            try (var rows = statement.executeQuery()) {
                return rows.next() ? rows.getString(1) : null;
            }
        }
    }

    private int events(String type, UUID subject) throws SQLException {
        return Integer.parseInt(text("select count(*) from identity.outbox_events where type = ? and subject_id = ?",
                type, subject.toString()));
    }

    private UUID profile(String role, String status, UUID teacherId) throws SQLException {
        UUID id = UUID.randomUUID();
        execute("""
                insert into identity.profiles (id, display_name, role, teacher_id, status, email, language_id)
                values (?, ?, ?, ?, ?, ?, ?)
                """, id, "Test " + role, role, teacherId, status, id.toString().substring(0, 8) + "@test.example.org",
                "learner".equals(role) ? "de" : null);
        return id;
    }

    private UUID admin() throws SQLException {
        return profile("admin", "active", null);
    }

    private SignupRules.SignupForm form(String role, String email) {
        boolean learner = "learner".equals(role);
        return new SignupRules.SignupForm(role, "Personne Test", email, learner ? "de" : null,
                learner ? List.of() : List.of("de"), learner ? "" : "Professeur d’allemand depuis dix ans en lycée.",
                null, TERMS, TERMS, Turnstile.DUMMY_TOKEN);
    }

    private static int status(Runnable action) {
        return assertThrows(WebApplicationException.class, action::run).getResponse().getStatus();
    }

    /** Moteur réel (registre en base, anonymisation et blocages réels) ; services, Storage et Auth simulés. */
    private Erasure.Engine engine(int[] authDeletions) {
        Erasure.Ledger ledger = new Erasure.Ledger() {
            @Override public DeletionStore.Claim claim(UUID id) { return deletions.claim(id); }
            @Override public void step(UUID id, String step, Map<String, Object> report) { deletions.step(id, step, report); }
            @Override public void waiting(UUID id, Map<String, Object> blocked) { deletions.waiting(id, blocked); }
            @Override public void failed(UUID id, String error) { deletions.failed(id, error); }
            @Override public void done(UUID id) { deletions.done(id); }
        };
        Erasure.Ports ports = new Erasure.Ports() {
            @Override public Map<String, Object> blocker(UUID userId, String role) { return deletions.blocker(userId, role); }
            @Override public Map<String, Object> eraseService(String service, UUID userId, String role, UUID actorId) {
                return Map.of("rows", 0);
            }
            @Override public List<Erasure.StoredObject> eraseMedia(UUID userId, String role, UUID actorId) { return List.of(); }
            @Override public int deleteObjects(String bucket, List<String> paths) { return 0; }
            @Override public Map<String, Object> confirmMedia(UUID userId, UUID actorId) { return Map.of(); }
            @Override public void deleteAuthUser(UUID userId) { authDeletions[0]++; }
            @Override public Map<String, Object> anonymize(UUID userId, UUID actorId) {
                return deletions.anonymize(userId, actorId, "");
            }
            @Override public void mailDone(UUID userId, String email) { }
        };
        return new Erasure.Engine(ledger, ports);
    }

    /** Accès immédiat coupé (EVO-095) : le compte attend la validation de l'administration, comme avant. */
    private void validationFirst() throws SQLException {
        execute("update identity.signup_settings set immediate_access = false where singleton");
    }

    @Test
    void uneInscriptionOuvreUnCompteEnAttentePuisValide() throws SQLException {
        validationFirst();
        UUID admin = admin();
        String email = "inscription-" + UUID.randomUUID().toString().substring(0, 8) + "@test.example.org";
        SignupStore.Prepared prepared = (SignupStore.Prepared) signups.prepare(form("learner", email), "");
        assertNotNull(prepared);
        assertTrue(prepared.createdInvitation());

        UUID userId = UUID.randomUUID();
        signups.delivered(prepared, userId, "");
        // EVO-094 : demande ouverte pour la même adresse, lien envoyé il y a moins de 5 minutes : rien de plus.
        assertNull(signups.prepare(form("learner", email), ""));
        // Plus tard, le formulaire rempli de nouveau renvoie le même lien (aucune nouvelle demande).
        execute("update identity.invitations set last_sent_at = now() - interval '6 minutes' where email = ?", email);
        SignupStore.PendingLink again = (SignupStore.PendingLink) signups.prepare(form("learner", email), "");
        assertTrue(again.signup());
        assertEquals(prepared.invitationId(), again.invitationId());
        assertEquals(userId, again.knownUserId());
        signups.resent(again, userId, "");
        assertEquals("2", text("select send_count from identity.invitations where email = ?", email));
        assertEquals("1", text("select count(*) from identity.signup_requests where email = ?", email));
        Account pending = identities.activate(userId, email, "");
        assertEquals("pending", pending.status());
        assertEquals(AccountRules.ACCESS_PENDING, AccountRules.accessState(pending));
        assertEquals("awaiting_approval", text("select status from identity.signup_requests where id = ?",
                prepared.requestId()));
        assertEquals("2", text("select count(*) from identity.terms_acceptances where user_id = ?", userId));
        assertEquals(0, events("identity.account_activated", userId));
        assertNotNull(identities.signupSubmittedAt(userId));
        assertTrue(identities.users(null).stream().noneMatch(user -> user.id().equals(userId)),
                "un compte en attente n'apparaît pas dans la liste des utilisateurs");

        SignupStore.Decision decision = signups.approve(admin, prepared.requestId(), null, null, "");
        assertEquals(userId, decision.userId());
        Account open = identities.findAccount(userId);
        assertEquals("active", open.status());
        assertEquals(AccountRules.ACCESS_OPEN, AccountRules.accessState(open));
        assertFalse(AccountRules.termsPending(open, TERMS), "textes acceptés à l'inscription dans la version courante");
        assertEquals(1, events("identity.account_activated", userId));
        assertEquals("signup", text("""
                select data->>'source' from identity.outbox_events where type = 'identity.account_activated'
                and subject_id = ?""", userId.toString()));
        assertEquals("0", text("select count(*) from identity.outbox_events where type = 'identity.teacher_assigned' "
                + "and subject_id = ?", userId.toString()));
        // Adresse désormais connue (EVO-094) : rappel « vous avez déjà un compte », sans nouvelle demande.
        SignupStore.KnownAccount known = (SignupStore.KnownAccount) signups.prepare(form("teacher", email), "");
        assertEquals(userId, known.userId());
        assertEquals("1", text("select count(*) from identity.signup_requests where email = ?", email));
    }

    /**
     * EVO-095 : accès immédiat (réglage par défaut) : l'adresse vérifiée ouvre le compte aussitôt, la demande reste à
     * examiner. Valider clôt l'examen sans rien changer au compte ; refuser le supprime comme une demande en attente.
     */
    @Test
    void lAccesImmediatOuvreLeCompteEtLaDemandeResteAExaminer() throws SQLException {
        UUID admin = admin();
        String email = "immediat-" + UUID.randomUUID().toString().substring(0, 8) + "@test.example.org";
        SignupStore.Prepared prepared = (SignupStore.Prepared) signups.prepare(form("teacher", email), "");
        UUID userId = UUID.randomUUID();
        signups.delivered(prepared, userId, "");
        Account open = identities.activate(userId, email, "");
        assertEquals("active", open.status());
        assertEquals(AccountRules.ACCESS_OPEN, AccountRules.accessState(open));
        assertEquals("awaiting_approval", text("select status from identity.signup_requests where id = ?",
                prepared.requestId()));
        assertNotNull(text("select access_opened_at from identity.signup_requests where id = ?", prepared.requestId()));
        assertEquals(1, events("identity.account_activated", userId));
        assertEquals("true", text("""
                select data->>'immediate' from identity.outbox_events where type = 'identity.account_activated'
                and subject_id = ?""", userId.toString()));
        // Professeur : questionnaire d'accueil prérempli avec les langues de sa demande, comme après une validation.
        assertEquals("{de}", text("select languages::text from identity.teacher_profiles where profile_id = ?", userId));
        assertFalse(AccountRules.termsPending(open, TERMS));
        SignupResource.SignupDetail detail = signups.detail(prepared.requestId());
        assertTrue(detail.accessOpened());
        assertEquals("email", detail.source());

        SignupStore.Decision decision = signups.approve(admin, prepared.requestId(), null, "Profil vérifié", "");
        assertFalse(decision.opened(), "compte déjà ouvert : aucun courriel de validation");
        assertEquals("approved", text("select status from identity.signup_requests where id = ?", prepared.requestId()));
        assertEquals(1, events("identity.account_activated", userId), "pas de seconde activation");

        // Une autre inscription à accès immédiat, refusée : le compte ouvert est supprimé.
        String other = "immediat-refus-" + UUID.randomUUID().toString().substring(0, 8) + "@test.example.org";
        SignupStore.Prepared second = (SignupStore.Prepared) signups.prepare(form("learner", other), "");
        UUID secondUser = UUID.randomUUID();
        signups.delivered(second, secondUser, "");
        assertEquals("active", identities.activate(secondUser, other, "").status());
        SignupStore.Rejection rejection = signups.reject(admin, second.requestId(), "Inscription frauduleuse", "");
        int[] auth = {0};
        assertEquals(Erasure.Outcome.DONE, engine(auth).run(rejection.deletionId()));
        assertEquals("erased", text("select status from identity.profiles where id = ?", secondUser));
    }

    /**
     * EVO-097 : une session Google sans compte termine son inscription : demande « google » déjà vérifiée, compte
     * ouvert (accès immédiat) ou en attente, textes acceptés ; une demande par e-mail non confirmée est close.
     */
    @Test
    void uneSessionGoogleTermineSonInscription() throws SQLException {
        String email = "google-" + UUID.randomUUID().toString().substring(0, 8) + "@test.example.org";
        SignupStore.Prepared byMail = (SignupStore.Prepared) signups.prepare(form("learner", email), "");
        signups.delivered(byMail, UUID.randomUUID(), "");
        UUID userId = UUID.randomUUID();
        Account account = signups.complete(userId, form("learner", email), true, "");
        assertEquals("active", account.status());
        assertEquals(email, account.email());
        assertEquals("expired", text("select status from identity.signup_requests where id = ?", byMail.requestId()));
        assertNotNull(text("select cancelled_at from identity.invitations where email = ?", email));
        assertEquals("google", text("select source from identity.signup_requests where user_id = ?", userId));
        assertEquals("awaiting_approval", text("select status from identity.signup_requests where user_id = ?", userId));
        assertEquals("2", text("select count(*) from identity.terms_acceptances where user_id = ?", userId));
        assertEquals(1, events("identity.account_activated", userId));
        // Déjà inscrit : 409.
        assertEquals(409, status(() -> signups.complete(userId, form("learner", email), true, "")));

        validationFirst();
        String later = "google-attente-" + UUID.randomUUID().toString().substring(0, 8) + "@test.example.org";
        UUID waiting = UUID.randomUUID();
        Account pending = signups.complete(waiting, form("teacher", later), false, "");
        assertEquals("pending", pending.status());
        assertEquals(0, events("identity.account_activated", waiting));
    }

    @Test
    void unCompteExistantAccepteLesTextesSansDoublonNiRestriction() throws SQLException {
        UUID learner = profile("learner", "active", null);
        Account before = identities.findAccount(learner);
        assertTrue(AccountRules.termsPending(before, TERMS));
        assertEquals(AccountRules.ACCESS_OPEN, AccountRules.accessState(before));
        assertEquals(2, identities.acceptTerms(learner, TERMS));
        assertEquals(0, identities.acceptTerms(learner, TERMS));
        assertEquals("2", text("select count(*) from identity.terms_acceptances where user_id = ?", learner));
        Account after = identities.findAccount(learner);
        assertFalse(AccountRules.termsPending(after, TERMS));
        assertEquals(java.util.Set.of("terms:" + TERMS, "privacy:" + TERMS), after.acceptances());
        // Nouvelle version des textes : la fenêtre revient.
        assertTrue(AccountRules.termsPending(after, "2027-06"));
    }

    @Test
    void unRefusEffaceLeCompteAussitot() throws SQLException {
        validationFirst();
        UUID admin = admin();
        String email = "refus-" + UUID.randomUUID().toString().substring(0, 8) + "@test.example.org";
        SignupStore.Prepared prepared = (SignupStore.Prepared) signups.prepare(form("teacher", email), "");
        UUID userId = UUID.randomUUID();
        signups.delivered(prepared, userId, "");
        identities.activate(userId, email, "");
        SignupStore.Rejection rejection = signups.reject(admin, prepared.requestId(), "Profil hors périmètre", "");
        int[] auth = {0};
        assertEquals(Erasure.Outcome.DONE, engine(auth).run(rejection.deletionId()));
        assertEquals(1, auth[0]);
        assertEquals("erased", text("select status from identity.profiles where id = ?", userId));
        assertNull(text("select email from identity.profiles where id = ?", userId));
        assertEquals("0", text("select count(*) from identity.signup_requests where email = ?", email));
        assertEquals("0", text("select count(*) from identity.invitations where email = ?", email));
        assertEquals("never_opened", text("""
                select steps->'tracking'->>'skipped' from identity.account_deletions where id = ?""",
                rejection.deletionId()));
    }

    @Test
    void uneSuppressionProgrammeePuisAnnuleeRendLAcces() throws SQLException {
        admin();
        UUID learner = profile("learner", "active", null);
        DeletionStore.Scheduled scheduled = deletions.requestBySelf(learner, "");
        assertTrue(scheduled.created());
        assertEquals("self", scheduled.requestedBy());
        Account account = identities.findAccount(learner);
        assertEquals(AccountRules.ACCESS_DELETION, AccountRules.accessState(account));
        assertTrue(account.deletion().cancellableBySelf());
        // Demande répétée : la demande ouverte est renvoyée telle quelle.
        DeletionStore.Scheduled again = deletions.requestBySelf(learner, "");
        assertEquals(scheduled.id(), again.id());
        assertTrue(!again.created());
        // Pas encore échue : aucun passage ne l'exécute.
        assertNull(deletions.claim(scheduled.id()));

        deletions.cancel(learner, learner, true, "");
        assertEquals(AccountRules.ACCESS_OPEN, AccountRules.accessState(identities.findAccount(learner)));
        assertEquals("cancelled", text("select status from identity.account_deletions where id = ?", scheduled.id()));
        assertEquals(1, events("identity.deletion_cancelled", learner));
    }

    @Test
    void leDernierAdministrateurNePeutPasPartir() throws SQLException {
        UUID admin = admin();
        execute("update identity.profiles set status = 'disabled', disabled_at = now() "
                + "where role = 'admin' and status = 'active' and id <> ?", admin);
        assertEquals(409, status(() -> deletions.requestBySelf(admin, "")));
        UUID other = admin();
        DeletionStore.Scheduled scheduled = deletions.requestBySelf(admin, "");
        assertTrue(scheduled.created());
        // Le second ne peut plus partir tant que la demande du premier est ouverte.
        assertEquals(409, status(() -> deletions.requestBySelf(other, "")));
    }

    @Test
    void unProfesseurAvecDesElevesAttendPuisLExecutionRejoueeNeDoublePas() throws SQLException {
        UUID admin = admin();
        UUID teacher = profile("teacher", "active", null);
        UUID learner = profile("learner", "active", teacher);
        DeletionStore.Scheduled scheduled = deletions.requestByAdmin(admin, teacher, "now", "Départ", "");
        assertTrue(scheduled.run());
        int[] auth = {0};
        Erasure.Engine engine = engine(auth);
        assertEquals(Erasure.Outcome.WAITING, engine.run(scheduled.id()));
        assertEquals("waiting", text("select status from identity.account_deletions where id = ?", scheduled.id()));
        assertEquals("1", text("select steps->'blocked'->>'learners' from identity.account_deletions where id = ?",
                scheduled.id()));
        assertEquals(0, auth[0]);
        assertEquals("active", text("select status from identity.profiles where id = ?", teacher));

        execute("update identity.profiles set teacher_id = null where id = ?", learner);
        assertEquals(Erasure.Outcome.DONE, engine.run(scheduled.id()));
        assertEquals("done", text("select status from identity.account_deletions where id = ?", scheduled.id()));
        assertNull(text("select steps->'blocked' from identity.account_deletions where id = ?", scheduled.id()));
        assertEquals(AccountRules.ERASED_NAME, text("select display_name from identity.profiles where id = ?", teacher));
        assertEquals(1, events("identity.account_erased", teacher));

        // Rejeu : la demande terminée n'est plus reprise ; l'anonymisation rejouée n'émet rien de plus.
        assertEquals(Erasure.Outcome.SKIPPED, engine.run(scheduled.id()));
        assertEquals("already_erased", deletions.anonymize(teacher, admin, "").get("profile"));
        assertEquals(1, events("identity.account_erased", teacher));
        assertEquals(1, auth[0]);
        assertEquals(409, status(() -> deletions.requestByAdmin(admin, teacher, "grace", "", "")));
    }

    // ---- Testeurs et comptes de test (EVO-058) ----

    private String testerSince(UUID id) throws SQLException {
        return text("select tester_since::text from identity.profiles where id = ?", id);
    }

    @Test
    void leMarquageTesteurPoseSaDateEtNAvertitQuAuPassageATesteur() throws SQLException {
        UUID admin = admin();
        UUID teacher = profile("teacher", "active", null);
        identities.updateTesting(admin, teacher, true, false, "");
        Account marked = identities.findAccount(teacher);
        assertTrue(marked.tester());
        assertFalse(marked.testAccount());
        assertNotNull(testerSince(teacher));
        // Marquage plus ancien que la transaction du test (now() y est constant) : la date gardée se voit.
        execute("update identity.profiles set tester_since = now() - interval '3 days' where id = ?", teacher);
        String since = testerSince(teacher);
        assertEquals(1, events("identity.tester_granted", teacher));
        assertEquals("account", text("""
                select subject_kind from identity.outbox_events where type = 'identity.tester_granted' and subject_id = ?
                """, teacher.toString()));
        // Données sans nom ni adresse : { by: "admin" } seulement.
        assertEquals("{\"by\": \"admin\"}", text("""
                select data::text from identity.outbox_events where type = 'identity.tester_granted' and subject_id = ?
                """, teacher.toString()));
        assertEquals(1, events("identity.testing_changed", teacher));
        assertEquals("true", text("""
                select data->>'tester' from identity.outbox_events where type = 'identity.testing_changed' and subject_id = ?
                """, teacher.toString()));

        // Envoi identique : rien ne change, aucun événement.
        identities.updateTesting(admin, teacher, true, false, "");
        assertEquals(1, events("identity.testing_changed", teacher));
        // Compte de test en plus : la date du marquage est gardée, pas de second avis.
        identities.updateTesting(admin, teacher, true, true, "");
        assertEquals(since, testerSince(teacher));
        assertEquals(1, events("identity.tester_granted", teacher));
        assertEquals(2, events("identity.testing_changed", teacher));
        AdminUserResource.AdminUser view = identities.user(teacher).user();
        assertTrue(view.tester());
        assertTrue(view.testAccount());
        assertNotNull(view.testerSince());
        assertTrue(identities.users(null).stream().anyMatch(user -> user.id().equals(teacher) && user.testAccount()));
        assertTrue(identities.testAccounts().contains(teacher));
        // Indicateurs : le questionnaire d'un professeur compte de test n'est pas servi.
        int teachersWithTest = identities.teacherKpiProfiles().size();
        identities.updateTesting(admin, teacher, true, false, "");
        assertEquals(teachersWithTest + 1, identities.teacherKpiProfiles().size());
        identities.updateTesting(admin, teacher, true, true, "");
        assertEquals(4, events("identity.testing_changed", teacher));
        assertEquals(1, events("identity.tester_granted", teacher));

        // Retrait : la date s'efface ; un nouveau marquage avertit de nouveau.
        identities.updateTesting(admin, teacher, false, true, "");
        assertNull(testerSince(teacher));
        assertNull(identities.user(teacher).user().testerSince());
        assertFalse(identities.findAccount(teacher).tester());
        identities.updateTesting(admin, teacher, true, true, "");
        assertEquals(2, events("identity.tester_granted", teacher));

        // Un administrateur peut être testeur, y compris lui-même ; compte inconnu : 404 ; valeur manquante : 400.
        identities.updateTesting(admin, admin, true, false, "");
        assertTrue(identities.findAccount(admin).tester());
        assertEquals(404, status(() -> identities.updateTesting(admin, UUID.randomUUID(), true, false, "")));
        assertEquals(400, status(() -> identities.updateTesting(admin, teacher, null, false, "")));
    }

    @Test
    void lInvitationDUnTesteurOuvreUnCompteDeTestEtLaReemissionSuitLInviteurCourant() throws SQLException {
        UUID adminId = admin();
        identities.updateTesting(adminId, adminId, true, false, "");
        Account testerAdmin = identities.findAccount(adminId);
        Account realAdmin = identities.findAccount(admin());
        String email = "testeur-" + UUID.randomUUID().toString().substring(0, 8) + "@test.example.org";

        InvitationStore.Row first = invitations.reserve(testerAdmin, email, "Élève de test", "learner", null, "de");
        assertTrue(first.testAccount());
        // Réémission par un administrateur qui n'est pas testeur : l'invitation devient celle d'un vrai compte.
        InvitationStore.Row reissued = invitations.reserve(realAdmin, email, "Élève", "learner", null, "de");
        assertEquals(first.id(), reissued.id());
        assertFalse(reissued.testAccount());
        // De nouveau par l'administration testeuse, case « Compte de test » cochée : compte de test, servi dans la liste.
        InvitationStore.Row again = invitations.reserve(testerAdmin, email, "Élève de test", "learner", null, "de",
                false, AccountRules.invitationTestAccount(true, "admin", true));
        assertTrue(again.testAccount());
        assertTrue(invitations.list(null).stream().anyMatch(item -> item.id().equals(first.id()) && item.testAccount()));

        UUID userId = UUID.randomUUID();
        Account account = identities.activate(userId, email, "");
        assertTrue(account.tester());
        assertTrue(account.testAccount());
        assertNotNull(testerSince(userId));
        assertEquals(1, events("identity.account_activated", userId));
        // Avis « Vous êtes testeur » dès l'activation, par l'invitation.
        assertEquals(1, events("identity.tester_granted", userId));
        assertEquals("invitation", text("""
                select data->>'by' from identity.outbox_events where type = 'identity.tester_granted' and subject_id = ?
                """, userId.toString()));
        assertTrue(identities.testAccounts().contains(userId));

        // L'administration testeuse décoche la case : vrai compte, ni testeur ni compte de test.
        String realEmail = "vrai-" + UUID.randomUUID().toString().substring(0, 8) + "@test.example.org";
        InvitationStore.Row real = invitations.reserve(testerAdmin, realEmail, "Vrai professeur", "teacher", null, null,
                false, AccountRules.invitationTestAccount(true, "admin", false));
        assertFalse(real.view().testAccount());
        UUID realId = UUID.randomUUID();
        Account realAccount = identities.activate(realId, realEmail, "");
        assertFalse(realAccount.tester());
        assertFalse(realAccount.testAccount());
        assertNull(testerSince(realId));
        assertEquals(0, events("identity.tester_granted", realId));
        assertFalse(identities.testAccounts().contains(realId));
    }

    @Test
    void uneInscriptionPubliqueQuiReprendUneInvitationDeTestOuvreUnVraiCompte() throws SQLException {
        UUID adminId = admin();
        identities.updateTesting(adminId, adminId, true, false, "");
        String email = "reprise-" + UUID.randomUUID().toString().substring(0, 8) + "@test.example.org";
        InvitationStore.Row invitation = invitations.reserve(identities.findAccount(adminId), email, "Élève de test",
                "learner", null, "de");
        assertTrue(invitation.testAccount());
        execute("update identity.invitations set expires_at = now() - interval '1 minute' where id = ?", invitation.id());
        SignupStore.Prepared prepared = (SignupStore.Prepared) signups.prepare(form("learner", email), "");
        assertNotNull(prepared);
        assertEquals(invitation.id(), prepared.invitationId());
        assertEquals("false", text("select test_account::text from identity.invitations where id = ?", invitation.id()));
    }

    @Test
    void laPierreTombaleRetireLeMarquageTesteurEtGardeLeCompteDeTest() throws SQLException {
        UUID admin = admin();
        UUID learner = profile("learner", "active", null);
        identities.updateTesting(admin, learner, true, true, "");
        assertTrue(identities.testAccounts().contains(learner));
        deletions.anonymize(learner, admin, "");
        assertEquals("false", text("select tester::text from identity.profiles where id = ?", learner));
        assertNull(testerSince(learner));
        assertEquals("true", text("select test_account::text from identity.profiles where id = ?", learner));
        // Effacé : plus dans la liste des comptes de test, plus de marquage possible.
        assertFalse(identities.testAccounts().contains(learner));
        assertEquals(409, status(() -> identities.updateTesting(admin, learner, true, true, "")));
    }

    // ---------------------------------------------------------------------------------------------------------------
    // EVO-069 : supra administrateur, chef administrateur, droits par compte.
    // ---------------------------------------------------------------------------------------------------------------

    /** Instruction refusée par la base (déclencheur ou contrainte) sans abîmer la transaction du test. */
    private boolean refused(String sql, Object... parameters) throws SQLException {
        Savepoint savepoint = connection.setSavepoint();
        try {
            execute(sql, parameters);
            connection.releaseSavepoint(savepoint);
            return false;
        } catch (SQLException expected) {
            connection.rollback(savepoint);
            return true;
        }
    }

    private UUID superAdmin() throws SQLException {
        org.junit.jupiter.api.Assumptions.assumeTrue("0".equals(
                text("select count(*) from identity.profiles where admin_rank = 'super'")), "base sans supra administrateur");
        UUID id = admin();
        assertNotNull(identities.claimSuperAdmin(id, ""));
        return id;
    }

    @Test
    void laBaseProtegeLeSupraAdministrateur() throws SQLException {
        UUID supra = superAdmin();
        assertEquals("super", text("select admin_rank from identity.profiles where id = ?", supra));
        assertEquals(1, events("identity.super_admin_claimed", supra));
        // Un seul supra : l'amorçage ne se refait pas, un second rang « super » est refusé.
        UUID other = admin();
        assertNull(identities.claimSuperAdmin(other, ""));
        assertTrue(refused("update identity.profiles set admin_rank = 'super' where id = ?", other));
        // Ni suppression, ni désactivation, ni changement de rôle, ni retrait du rang hors transfert.
        assertTrue(refused("delete from identity.profiles where id = ?", supra));
        assertTrue(refused("update identity.profiles set status = 'disabled', disabled_at = now() where id = ?", supra));
        assertTrue(refused("update identity.profiles set role = 'teacher', admin_rank = null where id = ?", supra));
        assertTrue(refused("update identity.profiles set admin_rank = null where id = ?", supra));
        assertTrue(refused("update identity.profiles set status = 'erased' where id = ?", supra));
        // Son nom et sa présentation restent modifiables.
        assertFalse(refused("update identity.profiles set display_name = 'Nouveau nom' where id = ?", supra));
        // Les règles du service le refusent aussi.
        Account caller = identities.findAccount(other);
        assertEquals(409, status(() -> AdminRights.checkActOn(caller, identities.findAccount(supra),
                AdminRights.ACCOUNTS_DELETE, AdminRights.ADMINS_DELETE)));
        assertEquals(409, status(() -> deletions.requestBySelf(supra, "")));
        assertEquals(409, status(() -> deletions.requestByAdmin(other, supra, "now", "", "")));
    }

    @Test
    void leTransfertEchangeLesRangsEtLeChefEstUnique() throws SQLException {
        UUID supra = superAdmin();
        UUID chief = admin();
        UUID heir = admin();
        Account me = identities.findAccount(supra);
        identities.updateRank(me, chief, "chief", "");
        assertEquals("chief", text("select admin_rank from identity.profiles where id = ?", chief));
        // Nommer un autre chef destitue le premier.
        identities.updateRank(me, heir, "chief", "");
        assertNull(text("select admin_rank from identity.profiles where id = ?", chief));
        assertEquals("chief", text("select admin_rank from identity.profiles where id = ?", heir));
        identities.updateRank(me, chief, "chief", "");
        // Transfert à un administrateur : il devient supra, l'ancien supra devient chef, l'ancien chef administrateur.
        assertEquals(400, status(() -> identities.transferSuperAdmin(me, heir, "autre@example.org", "")));
        identities.transferSuperAdmin(me, heir, me.email(), "");
        assertEquals("super", text("select admin_rank from identity.profiles where id = ?", heir));
        assertEquals("chief", text("select admin_rank from identity.profiles where id = ?", supra));
        assertNull(text("select admin_rank from identity.profiles where id = ?", chief));
        assertEquals(1, events("identity.super_admin_transferred", heir));
        // Le réglage du transfert ne survit pas à l'opération.
        assertTrue(refused("update identity.profiles set admin_rank = null where id = ?", heir));
        // L'ancien supra, désormais chef, ne peut plus rien sur le nouveau.
        Account former = identities.findAccount(supra);
        assertEquals(403, status(() -> identities.transferSuperAdmin(former, chief, former.email(), "")));
    }

    @Test
    void laPersonneDesactivePuisReactiveSonCompte() throws SQLException {
        UUID admin = admin();
        UUID teacher = profile("teacher", "active", null);
        UUID learner = profile("learner", "active", teacher);
        identities.selfDeactivate(learner, "");
        Account deactivated = identities.findAccount(learner);
        assertTrue(deactivated.selfDeactivated());
        assertEquals("deactivated", AccountRules.accessState(deactivated));
        assertEquals(1, events("identity.account_self_deactivated", learner));
        // Invisible chez son professeur (et donc dans sa messagerie) ; l'administration le voit, avec l'origine.
        assertTrue(identities.learners(teacher).stream().noneMatch(profile -> profile.id().equals(learner)));
        assertTrue(identities.learners(null).stream().anyMatch(profile -> profile.id().equals(learner)));
        assertTrue(identities.users(null).stream().filter(user -> user.id().equals(learner)).findFirst().orElseThrow()
                .selfDeactivated());
        identities.reactivate(learner, "");
        Account back = identities.findAccount(learner);
        assertEquals("active", back.status());
        assertNull(back.selfDeactivatedAt());
        assertEquals(1, events("identity.account_reactivated", learner));
        assertEquals(409, status(() -> identities.reactivate(learner, "")));
        // Désactivé ensuite par l'administration : la personne ne peut plus se réactiver seule.
        identities.selfDeactivate(learner, "");
        identities.updateStatus(admin, learner, "disabled", "");
        assertFalse(identities.findAccount(learner).selfDeactivated());
        assertEquals(409, status(() -> identities.reactivate(learner, "")));
        // Le supra administrateur ne se désactive pas.
        UUID supra = superAdmin();
        assertEquals(409, status(() -> identities.selfDeactivate(supra, "")));
    }

    @Test
    void lEleveQuitteSonProfesseurEtLeProfesseurLaisseUnEleve() throws SQLException {
        UUID teacher = profile("teacher", "active", null);
        UUID other = profile("teacher", "active", null);
        UUID leaving = profile("learner", "active", teacher);
        UUID released = profile("learner", "active", teacher);
        // L'élève quitte son professeur : autonome, événement teacher_assigned sans professeur.
        identities.endAccompaniment(identities.findAccount(leaving), leaving, "learner_left", "");
        assertNull(identities.findAccount(leaving).teacherId());
        assertEquals("learner_left", text("select data->>'source' from identity.outbox_events where type = "
                + "'identity.teacher_assigned' and subject_id = ? order by occurred_at desc limit 1", leaving.toString()));
        assertEquals(409, status(() -> identities.endAccompaniment(identities.findAccount(leaving), leaving, "learner_left", "")));
        // Un autre professeur ne laisse pas l'élève d'un collègue (404) ; le référent, oui.
        assertEquals(404, status(() -> identities.endAccompaniment(identities.findAccount(other), released, "teacher_left", "")));
        identities.endAccompaniment(identities.findAccount(teacher), released, "teacher_left", "");
        assertNull(identities.findAccount(released).teacherId());
        assertTrue(identities.learners(teacher).isEmpty());
    }

    @Test
    void lesDroitsSontGardesCommeEcartsAuxDroitsParDefaut() throws SQLException {
        UUID admin = admin();
        UUID learner = profile("learner", "active", null);
        Account caller = identities.findAccount(admin);
        identities.updateRights(caller, learner, List.of(), "");
        assertEquals("invite:false", text(
                "select right_name || ':' || granted::text from identity.account_rights where profile_id = ?", learner));
        assertFalse(AdminRights.effective(identities.findAccount(learner)).contains("invite"));
        assertEquals(1, events("identity.rights_changed", learner));
        // Rendu : plus aucun écart.
        identities.updateRights(caller, learner, List.of("invite"), "");
        assertEquals("0", text("select count(*) from identity.account_rights where profile_id = ?", learner));
        assertTrue(AdminRights.effective(identities.findAccount(learner)).contains("invite"));
        // Liste de l'administration : droits effectifs et rang.
        AdminUserResource.AdminUser listed = identities.users(null).stream()
                .filter(user -> user.id().equals(learner)).findFirst().orElseThrow();
        assertEquals(List.of("invite"), listed.rights());
        assertNull(listed.adminRank());
        // Effacé : les écarts disparaissent.
        identities.updateRights(caller, learner, List.of(), "");
        deletions.anonymize(learner, admin, "");
        assertEquals("0", text("select count(*) from identity.account_rights where profile_id = ?", learner));
    }

    @Test
    void lesElevesNotentLeurProfesseurQuiPeutLeurDemanderUnAvis() throws SQLException {
        ReviewStore reviews = new ReviewStore();
        reviews.db = identities.db;
        TeacherRequestStore directory = new TeacherRequestStore();
        directory.db = identities.db;
        directory.identities = identities;
        UUID admin = admin();
        UUID teacher = profile("teacher", "active", null);
        UUID learner = profile("learner", "active", teacher);
        UUID stranger = profile("learner", "active", null);
        // Demande d'avis : l'élève actuel est sollicité, une seule fois par 30 jours.
        assertEquals(new ReviewStore.RequestResult(1, 0), reviews.request(identities.findAccount(teacher), null, ""));
        assertEquals(new ReviewStore.RequestResult(0, 1), reviews.request(identities.findAccount(teacher), null, ""));
        assertEquals(1, events("identity.review_requested", learner));
        assertEquals(400, status(() -> reviews.request(identities.findAccount(teacher), List.of(stranger), "")));
        ReviewStore.TeacherReviews asked = reviews.view(identities.findAccount(learner), teacher);
        assertTrue(asked.canReview());
        assertNotNull(asked.requestedAt(), "Demande ouverte");
        assertEquals(1, asked.learners());
        // Avis donné : la demande est close, la moyenne compte l'avis.
        ReviewStore.TeacherReviews given = reviews.save(identities.findAccount(learner), teacher, 4, "Très clair.", "");
        assertNull(given.requestedAt());
        assertEquals(4, given.mine().rating());
        assertEquals(1, given.count());
        assertEquals(0, new BigDecimal("4.0").compareTo(given.average()));
        assertEquals("true", text("select data->>'created' from identity.outbox_events where type = "
                + "'identity.teacher_reviewed' and subject_id = ?", teacher.toString()));
        // Annuaire (EVO-073) : élèves suivis, nombre et somme des notes visibles.
        TeacherRequestRules.TeacherFacts facts = directory.teacher(teacher);
        assertEquals(1, facts.activeLearners());
        assertEquals(1, facts.reviewCount());
        assertEquals(4, facts.reviewTotal());
        assertEquals(0, new BigDecimal("4.0").compareTo(TeacherRequestRules.card(facts).average()));
        // Modifié : un seul avis par élève.
        assertEquals(2, reviews.save(identities.findAccount(learner), teacher, 2, "", "").mine().rating());
        assertEquals("1", text("select count(*) from identity.teacher_reviews where teacher_id = ?", teacher));
        // Un élève qui n'a jamais été suivi ne note pas ce professeur.
        assertEquals(403, status(() -> reviews.save(identities.findAccount(stranger), teacher, 5, "", "")));
        assertFalse(reviews.view(identities.findAccount(stranger), teacher).canReview());
        // Ancien élève : il garde son avis et peut encore le modifier.
        identities.endAccompaniment(identities.findAccount(learner), learner, "learner_left", "");
        assertEquals(5, reviews.save(identities.findAccount(learner), teacher, 5, "", "").mine().rating());
        // Masqué par l'administration : ne compte plus, motif visible de l'administration seule.
        UUID reviewId = reviews.view(identities.findAccount(admin), teacher).reviews().get(0).id();
        ReviewStore.TeacherReviews moderated = reviews.moderate(identities.findAccount(admin), reviewId, "Hors sujet", "");
        assertEquals(0, moderated.count());
        assertEquals(0, directory.teacher(teacher).reviewCount(), "Avis masqué : hors de la moyenne de l’annuaire");
        assertTrue(moderated.reviews().get(0).hidden());
        assertEquals("Hors sujet", moderated.reviews().get(0).hiddenReason());
        assertTrue(reviews.view(identities.findAccount(stranger), teacher).reviews().isEmpty());
        assertTrue(reviews.view(identities.findAccount(learner), teacher).mine().hidden());
        assertEquals(1, reviews.moderate(identities.findAccount(admin), reviewId, null, "").count());
        // Effacement de l'élève : son avis et ses demandes disparaissent.
        deletions.anonymize(learner, admin, "");
        assertEquals("0", text("select count(*) from identity.teacher_reviews where learner_id = ?", learner));
        assertEquals("0", text("select count(*) from identity.review_requests where learner_id = ?", learner));
    }

    @Test
    void laLangueMaternelleSeChoisitEtSEfface() throws SQLException {
        UUID admin = admin();
        UUID learner = profile("learner", "active", null);
        // Nouveau compte : pas encore choisie (la question est posée à la première connexion).
        assertNull(identities.findAccount(learner).nativeLanguage());
        identities.chooseNativeLanguage(identities.findAccount(learner), "en");
        assertEquals("en", identities.findAccount(learner).nativeLanguage());
        identities.chooseNativeLanguage(identities.findAccount(learner), "fr");
        assertEquals("fr", identities.findAccount(learner).nativeLanguage());
        // Contrainte de la base : seulement fr ou en.
        assertEquals(400, status(() -> identities.chooseNativeLanguage(identities.findAccount(learner),
                AccountRules.checkNativeLanguage("de"))));
        deletions.anonymize(learner, admin, "");
        assertNull(text("select native_language from identity.profiles where id = ?", learner));
    }
}
