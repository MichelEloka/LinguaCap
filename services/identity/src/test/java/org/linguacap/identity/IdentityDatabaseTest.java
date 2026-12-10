package org.linguacap.identity;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.ws.rs.WebApplicationException;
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
 * administrateur (409), professeur avec élèves (waiting), exécution rejouée sans erreur ni doublon. Lancé seulement si
 * LINGUACAP_TEST_JDBC_URL désigne une base jetable ; jamais la base de la pile locale.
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
    private final ObjectMapper json = new ObjectMapper();

    @BeforeEach
    void open() throws SQLException {
        connection = DriverManager.getConnection(System.getenv("LINGUACAP_TEST_JDBC_URL"));
        connection.setAutoCommit(false);
        OneConnection db = new OneConnection(connection);
        identities = new IdentityStore();
        identities.db = db;
        InvitationStore invitations = new InvitationStore();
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

    @Test
    void uneInscriptionOuvreUnCompteEnAttentePuisValide() throws SQLException {
        UUID admin = admin();
        String email = "inscription-" + UUID.randomUUID().toString().substring(0, 8) + "@test.example.org";
        SignupStore.Prepared prepared = signups.prepare(form("learner", email), "");
        assertNotNull(prepared);
        assertTrue(prepared.createdInvitation());
        // Demande ouverte pour la même adresse : ignorée en silence.
        assertNull(signups.prepare(form("learner", email), ""));

        UUID userId = UUID.randomUUID();
        signups.delivered(prepared, userId, "");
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
        // Adresse désormais connue : nouvelle demande ignorée en silence (202 sans envoi).
        assertNull(signups.prepare(form("teacher", email), ""));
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
        UUID admin = admin();
        String email = "refus-" + UUID.randomUUID().toString().substring(0, 8) + "@test.example.org";
        SignupStore.Prepared prepared = signups.prepare(form("teacher", email), "");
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
}
