package org.linguacap.identity;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.ws.rs.WebApplicationException;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.linguacap.identity.IdentityDatabaseTest.OneConnection;

/**
 * Comptes invités validés par l'administration (EVO-134) contre une vraie base, dans une transaction annulée : élève
 * invité par un professeur ouvert « pending » sans référent, demande dans la file et dans « À traiter », invitation
 * « awaiting_approval » chez le professeur ; validation (compte actif rattaché, account_activated source invitation,
 * invited_account_approved) ; refus (suppression programmée, invited_account_rejected) ; invitation de l'administration
 * ouverte aussitôt. Lancé seulement si LINGUACAP_TEST_JDBC_URL désigne une base jetable.
 */
@EnabledIfEnvironmentVariable(named = "LINGUACAP_TEST_JDBC_URL", matches = "jdbc:postgresql://.+")
class InvitationReviewDatabaseTest {
    private Connection connection;
    private IdentityStore identities;
    private InvitationStore invitations;
    private InvitationReviewStore reviews;

    @BeforeEach
    void open() throws SQLException {
        connection = DriverManager.getConnection(System.getenv("LINGUACAP_TEST_JDBC_URL"));
        connection.setAutoCommit(false);
        OneConnection db = new OneConnection(connection);
        identities = new IdentityStore();
        identities.db = db;
        invitations = new InvitationStore();
        invitations.db = db;
        DeletionStore deletions = new DeletionStore();
        deletions.db = db;
        deletions.identities = identities;
        deletions.json = new ObjectMapper();
        reviews = new InvitationReviewStore();
        reviews.db = db;
        reviews.identities = identities;
        reviews.deletions = deletions;
    }

    @AfterEach
    void close() throws SQLException {
        connection.rollback();
        connection.close();
    }

    private String text(String sql, Object... parameters) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) statement.setObject(index + 1, parameters[index]);
            try (var rows = statement.executeQuery()) {
                return rows.next() ? rows.getString(1) : null;
            }
        }
    }

    private UUID profile(String role) throws SQLException {
        UUID id = UUID.randomUUID();
        try (var insert = connection.prepareStatement("""
                insert into identity.profiles (id, display_name, role, status, email, language_id)
                values (?, ?, ?, 'active', ?, ?)
                """)) {
            insert.setObject(1, id);
            insert.setString(2, "Test " + role);
            insert.setString(3, role);
            insert.setString(4, id.toString().substring(0, 8) + "@test.example.org");
            insert.setString(5, "learner".equals(role) ? "de" : null);
            insert.executeUpdate();
        }
        return id;
    }

    /** Valide le compte invité qui attend sa validation (EVO-134), pour les autres tests ; sans demande ouverte, rien. */
    static void approveInvited(IdentityStore identities, UUID userId) {
        InvitationReviewStore store = new InvitationReviewStore();
        store.db = identities.db;
        store.identities = identities;
        InvitationReviewStore.Review review = store.pendingOf(userId);
        if (review != null) store.approve(UUID.randomUUID(), review.id(), null, "");
    }

    private static String email(String prefix) {
        return prefix + "-" + UUID.randomUUID().toString().substring(0, 8) + "@test.example.org";
    }

    @Test
    void learnerInvitedByATeacherWaitsThenOpensWithHisTeacher() throws SQLException {
        UUID teacherId = profile("teacher");
        UUID adminId = profile("admin");
        Account teacher = identities.findAccount(teacherId);
        String email = email("invite");
        InvitationStore.Row invitation = invitations.reserve(teacher, email, "Inès Bernard", "learner", teacherId, "de");

        UUID userId = UUID.randomUUID();
        Account pending = identities.activate(userId, email, "");
        assertTrue(pending.pending());
        assertNull(pending.teacherId());
        assertEquals("0", text("select count(*) from identity.outbox_events where type = 'identity.account_activated'"
                + " and subject_id = ?", userId.toString()));
        InvitationReviewStore.Review review = reviews.pendingOf(userId);
        assertNotNull(review);
        assertEquals("teacher", review.kind());
        assertEquals(teacherId, review.invitedBy());
        assertEquals("Invité par le professeur Test teacher", review.invitedByView().text());
        assertTrue(reviews.list(null).stream().anyMatch(item -> item.id().equals(review.id())
                && "invitation".equals(item.source())));
        assertTrue(reviews.counts().toReview() >= 1);
        assertTrue(invitations.list(teacherId).stream().anyMatch(item -> item.id().equals(invitation.id())
                && "awaiting_approval".equals(item.status())));

        reviews.approve(adminId, review.id(), "Élève connu du lycée", "");
        Account open = identities.findAccount(userId);
        assertTrue(open.active());
        assertEquals(teacherId, open.teacherId());
        assertEquals("invitation", text("select data->>'source' from identity.outbox_events"
                + " where type = 'identity.account_activated' and subject_id = ?", userId.toString()));
        assertEquals("1", text("select count(*) from identity.outbox_events where type = ? and subject_id = ?",
                InvitationReviewStore.APPROVED, review.id().toString()));
        assertNull(reviews.pendingOf(userId));
        assertEquals(409, assertThrows(WebApplicationException.class,
                () -> reviews.approve(adminId, review.id(), null, "")).getResponse().getStatus());
    }

    @Test
    void refusalSchedulesTheErasureAndInvitationsOfTheAdministrationOpenAtOnce() throws SQLException {
        UUID teacherId = profile("teacher");
        UUID adminId = profile("admin");
        String email = email("refus");
        invitations.reserve(identities.findAccount(teacherId), email, "Élève refusé", "learner", teacherId, "de");
        UUID userId = UUID.randomUUID();
        identities.activate(userId, email, "");
        InvitationReviewStore.Review review = reviews.pendingOf(userId);
        assertEquals(400, assertThrows(WebApplicationException.class,
                () -> reviews.reject(adminId, review.id(), " ", "")).getResponse().getStatus());
        SignupStore.Rejection rejection = reviews.reject(adminId, review.id(), "Adresse inconnue du professeur", "");
        assertNotNull(rejection.deletionId());
        assertEquals("rejected", rejection.detail().status());
        assertEquals("1", text("select count(*) from identity.outbox_events where type = ? and subject_id = ?",
                InvitationReviewStore.REJECTED, review.id().toString()));

        String direct = email("direct");
        invitations.reserve(identities.findAccount(adminId), direct, "Élève de l’équipe", "learner", teacherId, "de");
        UUID directId = UUID.randomUUID();
        Account account = identities.activate(directId, direct, "");
        assertTrue(account.active());
        assertEquals(teacherId, account.teacherId());
        assertNull(reviews.pendingOf(directId));
    }
}
