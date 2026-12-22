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
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.linguacap.identity.FollowerRules.Caller;

/**
 * Mineurs et pièces d'identité des suiveurs (EVO-102) contre la base migrée, dans une transaction annulée à la fin :
 * échéance tenue par les déclencheurs (moins de 15 ans, lien accepté, fin du lien, retour à faux), rappels idempotents
 * et relance du parent invité, suppression « system » à l'échéance passée, pièces (dépôt rejoué, refus avec motif,
 * vérification, expiration, retrait, fichiers à effacer, badge) et effacement du suiveur. Lancé par la recette
 * (.github/workflows/recette.yml) quand LINGUACAP_TEST_DATABASE_URL désigne la base locale jetable.
 */
@EnabledIfEnvironmentVariable(named = "LINGUACAP_TEST_DATABASE_URL", matches = "jdbc:postgresql://.+")
class MinorDatabaseTest {
    private Connection connection;
    private IdentityStore identities;
    private FollowerStore followers;
    private DeletionStore deletions;
    private MinorStore minors;
    private IdentityCheckStore checks;

    @BeforeEach
    void open() throws SQLException {
        connection = DriverManager.getConnection(System.getenv("LINGUACAP_TEST_DATABASE_URL"));
        connection.setAutoCommit(false);
        IdentityDatabaseTest.OneConnection db = new IdentityDatabaseTest.OneConnection(connection);
        identities = new IdentityStore();
        identities.db = db;
        followers = new FollowerStore();
        followers.db = db;
        followers.identities = identities;
        deletions = new DeletionStore();
        deletions.db = db;
        deletions.identities = identities;
        deletions.json = new ObjectMapper();
        minors = new MinorStore();
        minors.db = db;
        minors.identities = identities;
        minors.deletions = deletions;
        checks = new IdentityCheckStore();
        checks.db = db;
    }

    @AfterEach
    void close() throws SQLException {
        connection.rollback();
        connection.close();
    }

    // ---- Outils ----

    private void execute(String sql, Object... parameters) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) statement.setObject(index + 1, parameters[index]);
            statement.executeUpdate();
        }
    }

    private String text(String sql, Object... parameters) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) statement.setObject(index + 1, parameters[index]);
            try (ResultSet rows = statement.executeQuery()) {
                return rows.next() ? rows.getString(1) : null;
            }
        }
    }

    private int number(String sql, Object... parameters) throws SQLException {
        return Integer.parseInt(text(sql, parameters));
    }

    private boolean truth(String sql, Object... parameters) throws SQLException {
        return "t".equals(text(sql, parameters)) || "true".equals(text(sql, parameters));
    }

    private OffsetDateTime now() throws SQLException {
        try (var statement = connection.prepareStatement("select now()"); ResultSet rows = statement.executeQuery()) {
            rows.next();
            return rows.getObject(1, OffsetDateTime.class);
        }
    }

    private int events(String type, UUID subject) throws SQLException {
        return number("select count(*) from identity.outbox_events where type = ? and subject_id = ?", type,
                subject.toString());
    }

    private String eventData(String type, UUID subject, String field) throws SQLException {
        return text("""
                select data->>? from identity.outbox_events where type = ? and subject_id = ?
                order by occurred_at desc limit 1
                """, field, type, subject.toString());
    }

    private UUID profile(String role, UUID teacherId) throws SQLException {
        UUID id = UUID.randomUUID();
        execute("""
                insert into identity.profiles (id, display_name, role, teacher_id, status, email, language_id)
                values (?, ?, ?, ?, 'active', ?, ?)
                """, id, "Test " + role, role, teacherId, id.toString().substring(0, 8) + "@test.example.org",
                "learner".equals(role) ? "de" : null);
        return id;
    }

    private Account account(UUID id) {
        return identities.findAccount(id);
    }

    private static Caller caller(Account account) {
        return new Caller(account.id(), account.role(), account.tester());
    }

    private static int status(Runnable action) {
        return assertThrows(WebApplicationException.class, action::run).getResponse().getStatus();
    }

    private String deadline(UUID learnerId) throws SQLException {
        return text("select follower_deadline_at::text from identity.profiles where id = ?", learnerId);
    }

    private boolean deadlineIn30Days(UUID learnerId) throws SQLException {
        return truth("select follower_deadline_at = now() + interval '30 days' from identity.profiles where id = ?",
                learnerId);
    }

    /** Échéance dont le début (J0) tombe 7 jours civils de Paris avant aujourd'hui, à midi : J+7 quel que soit l'horaire. */
    private OffsetDateTime deadlineAtDay(int day) throws SQLException {
        return now().atZoneSameInstant(MinorRules.PARIS).toLocalDate().minusDays(day).atTime(12, 0)
                .atZone(MinorRules.PARIS).toOffsetDateTime().plus(MinorRules.GRACE).withOffsetSameInstant(ZoneOffset.UTC);
    }

    // ---- Échéance ----

    @Test
    void lEcheanceNaitAvecMoinsDe15AnsEtSuitLeSuiveurAccepte() throws SQLException {
        UUID teacherId = profile("teacher", null);
        Account learner = account(profile("learner", teacherId));
        assertNull(deadline(learner.id()));
        assertNull(minors.minor(learner.id()), "Pas de moins de 15 ans : aucune échéance");

        execute("update identity.profiles set under_15 = true where id = ?", learner.id());
        assertTrue(deadlineIn30Days(learner.id()));
        MinorStore.Minor minor = minors.minor(learner.id());
        assertNotNull(minor.deadline());
        assertFalse(minor.followerAccepted());
        int left = minor.view(now()).daysLeft();
        assertTrue(left == 30 || left == 31, "30 jours civils (31 au passage à l’heure d’été vers minuit)");
        assertTrue(minors.list().stream().anyMatch(item -> item.learnerId().equals(learner.id())
                && teacherId.equals(item.teacherId()) && !item.urgent()));

        // Invitation d'un parent sans compte : l'échéance reste ; elle disparaît quand il accepte.
        followers.invite(caller(learner), learner.id(), "parent-mineur@test.example.org", "Parent", "parent", "");
        assertTrue(deadlineIn30Days(learner.id()));
        UUID followerId = UUID.randomUUID();
        assertNotNull(identities.activate(followerId, "parent-mineur@test.example.org", ""));
        InvitationReviewDatabaseTest.approveInvited(identities, followerId);
        UUID link = UUID.fromString(text("select id from identity.follower_links where learner_id = ? and status <> 'expired'",
                learner.id()));
        assertEquals("active", followers.followerAccept(account(followerId), link, true, "").status());
        assertNull(deadline(learner.id()));
        assertTrue(minors.minor(learner.id()).followerAccepted());
        assertNull(minors.minor(learner.id()).view(now()).daysLeft());

        // Le seul lien accepté prend fin : une nouvelle échéance de 30 jours commence.
        execute("""
                update identity.follower_links set status = 'revoked', ended_at = now(), ended_reason = 'learner'
                where id = ?
                """, link);
        assertTrue(deadlineIn30Days(learner.id()));

        // under_15 repasse à faux : l'échéance disparaît ; remis à vrai avec un lien actif : aucune échéance.
        execute("update identity.profiles set under_15 = false where id = ?", learner.id());
        assertNull(deadline(learner.id()));
        execute("""
                update identity.follower_links set status = 'active', ended_at = null, ended_reason = null where id = ?
                """, link);
        execute("update identity.profiles set under_15 = true where id = ?", learner.id());
        assertNull(deadline(learner.id()));
        execute("delete from identity.follower_links where id = ?", link);
        assertTrue(deadlineIn30Days(learner.id()), "Lien supprimé : l'échéance repart");
    }

    @Test
    void lesRappelsPartentUneFoisParJourAvecLaRelanceDuParentInvite() throws SQLException {
        UUID teacherId = profile("teacher", null);
        Account learner = account(profile("learner", teacherId));
        execute("update identity.profiles set under_15 = true where id = ?", learner.id());
        FollowerStore.Delivery delivery = followers.invite(caller(learner), learner.id(),
                "tutrice-mineur@test.example.org", "Tutrice", "tutor", "");
        assertNotNull(delivery);
        execute("update identity.profiles set follower_deadline_at = ? where id = ?", deadlineAtDay(7), learner.id());
        execute("update identity.follower_links set expires_at = now() + interval '1 day' where learner_id = ?",
                learner.id());

        MinorStore.Pass first = minors.remind("");
        List<MinorStore.Reminder> mine = first.reminders().stream().filter(item -> item.learnerId().equals(learner.id()))
                .toList();
        assertEquals(1, mine.size());
        assertEquals(7, mine.get(0).day());
        assertEquals(teacherId, mine.get(0).teacherId());
        assertNotNull(mine.get(0).teacherEmail());
        assertEquals(1, events("identity.minor_follower_reminder", learner.id()));
        assertEquals("7", eventData("identity.minor_follower_reminder", learner.id(), "day"));
        assertEquals(teacherId.toString(), eventData("identity.minor_follower_reminder", learner.id(), "teacherId"));
        List<MinorStore.Relaunch> relaunched = first.relaunches().stream()
                .filter(item -> item.learnerId().equals(learner.id())).toList();
        assertEquals(1, relaunched.size());
        assertEquals(delivery.invitationId(), relaunched.get(0).invitationId());
        assertEquals("tutrice-mineur@test.example.org", relaunched.get(0).email());
        assertTrue(truth("""
                select bool_and(expires_at >= now() + interval '7 days') from identity.follower_links where learner_id = ?
                """, learner.id()), "7 jours de plus pour accepter");
        assertEquals(2, number("select count(*) from identity.minor_reminders where learner_id = ?", learner.id()));

        // Rejoué le même jour : rien de plus.
        MinorStore.Pass again = minors.remind("");
        assertTrue(again.reminders().stream().noneMatch(item -> item.learnerId().equals(learner.id())));
        assertTrue(again.relaunches().stream().noneMatch(item -> item.learnerId().equals(learner.id())));
        assertEquals(1, events("identity.minor_follower_reminder", learner.id()));

        // Jour sans rappel (J+8) : rien.
        execute("update identity.profiles set follower_deadline_at = ? where id = ?", deadlineAtDay(8), learner.id());
        assertTrue(minors.remind("").reminders().stream().noneMatch(item -> item.learnerId().equals(learner.id())));

        // Moins de 7 jours : l'administration le voit dans « À traiter ».
        int urgent = minors.urgentCount();
        execute("update identity.profiles set follower_deadline_at = now() + interval '3 days' where id = ?", learner.id());
        assertEquals(urgent + 1, minors.urgentCount());
        assertTrue(minors.list().stream().anyMatch(item -> item.learnerId().equals(learner.id()) && item.urgent()
                && item.daysLeft() <= 4 && item.pendingFollowers() == 1));

        // Effacement de l'élève : ses rappels partent avec lui.
        deletions.anonymize(learner.id(), learner.id(), "");
        assertEquals(0, number("select count(*) from identity.minor_reminders where learner_id = ?", learner.id()));
        assertEquals(0, number("select count(*) from identity.minor_reminders where invitation_id = ?",
                delivery.invitationId()));
    }

    @Test
    void lEcheancePasseeProgrammeUneSuppressionSystemeUneSeuleFois() throws SQLException {
        UUID teacherId = profile("teacher", null);
        Account learner = account(profile("learner", teacherId));
        execute("update identity.profiles set under_15 = true where id = ?", learner.id());
        assertNull(minors.scheduleDeletion(learner.id(), ""), "Échéance à venir : rien n'est programmé");
        execute("update identity.profiles set follower_deadline_at = now() - interval '1 minute' where id = ?",
                learner.id());
        assertTrue(minors.due().contains(learner.id()));
        assertTrue(minors.remind("").reminders().stream().noneMatch(item -> item.learnerId().equals(learner.id())),
                "Échéance passée : plus de rappel");

        UUID deletionId = minors.scheduleDeletion(learner.id(), "");
        assertNotNull(deletionId);
        assertEquals("system", text("select requested_by_role from identity.account_deletions where id = ?", deletionId));
        assertEquals(MinorRules.SYSTEM.toString(),
                text("select requested_by::text from identity.account_deletions where id = ?", deletionId));
        assertEquals(MinorRules.DELETION_REASON, text("select reason from identity.account_deletions where id = ?",
                deletionId));
        assertTrue(truth("select scheduled_for <= now() from identity.account_deletions where id = ?", deletionId));
        assertEquals(1, events("identity.minor_deleted_without_follower", learner.id()));
        assertEquals(teacherId.toString(),
                eventData("identity.minor_deleted_without_follower", learner.id(), "teacherId"));
        assertEquals("system", eventData("identity.deletion_requested", learner.id(), "by"));

        // Effacement interrompu puis repris : même demande, aucun second avis.
        assertEquals(deletionId, minors.scheduleDeletion(learner.id(), ""));
        assertEquals(1, events("identity.minor_deleted_without_follower", learner.id()));

        // Suppression demandée par l'élève lui-même : avancée à maintenant par le système.
        Account other = account(profile("learner", null));
        execute("update identity.profiles set under_15 = true where id = ?", other.id());
        UUID selfDeletion = deletions.requestBySelf(other.id(), "").id();
        execute("update identity.profiles set follower_deadline_at = now() - interval '1 minute' where id = ?", other.id());
        assertEquals(selfDeletion, minors.scheduleDeletion(other.id(), ""));
        assertTrue(truth("select scheduled_for <= now() from identity.account_deletions where id = ?", selfDeletion));
        assertEquals(1, events("identity.minor_deleted_without_follower", other.id()));
    }

    // ---- Pièces d'identité ----

    @Test
    void unePieceEstVerifieeOuRefuseeEtSonFichierEstAEffacer() throws SQLException {
        Account follower = account(profile("follower", null));
        UUID adminId = profile("admin", null);
        Account learner = account(profile("learner", null));
        execute("""
                insert into identity.follower_links (learner_id, follower_id, display_name, relation, status, invited_by,
                                                     invited_by_role, accepted_at)
                values (?, ?, 'Parent', 'parent', 'active', ?, 'learner', now())
                """, learner.id(), follower.id(), learner.id());

        UUID document = UUID.randomUUID();
        IdentityCheckStore.Check pending = checks.submit(follower, document, "image/png", "");
        assertEquals("pending", pending.liveStatus());
        assertTrue(truth("select expires_at = now() + interval '30 days' from identity.identity_checks where id = ?",
                pending.id()));
        assertEquals(pending.id(), checks.submit(follower, document, "image/png", "").id(), "Dépôt rejoué");
        assertEquals(409, status(() -> checks.submit(follower, UUID.randomUUID(), "image/png", "")));
        assertEquals(403, status(() -> checks.submit(learner, UUID.randomUUID(), "image/png", "")));
        assertEquals(1, events("identity.identity_document_submitted", pending.id()));
        assertNull(eventData("identity.identity_document_submitted", pending.id(), "learnerId"));
        assertTrue(checks.list("pending").stream().anyMatch(item -> item.id().equals(pending.id())));
        assertTrue(checks.pendingCount() >= 1);
        assertTrue(checks.learners(List.of(follower.id())).get(follower.id()).stream()
                .anyMatch(item -> item.learnerId().equals(learner.id()) && "active".equals(item.linkStatus())));
        assertFalse(checks.toErase().contains(document), "En attente : le fichier reste");

        IdentityCheckStore.Check refused = checks.decide(pending.id(), adminId, false, "Photo floue.", "");
        assertEquals("refused", refused.status());
        assertEquals("Photo floue.", refused.refusalReason());
        assertEquals("Test admin", refused.decidedByName());
        assertEquals(409, status(() -> checks.decide(pending.id(), adminId, true, null, "")));
        assertNull(eventData("identity.identity_check_refused", pending.id(), "reason"), "Motif absent de l'événement");
        assertTrue(checks.toErase().contains(document));
        checks.erased(List.of(document));
        assertFalse(checks.toErase().contains(document));
        assertNotNull(text("select file_erased_at from identity.identity_checks where id = ?", pending.id()));

        // Nouvelle pièce, vérifiée : badge et trace « vérifiée le … », plus d'envoi possible.
        UUID second = UUID.randomUUID();
        IdentityCheckStore.Check next = checks.submit(follower, second, "application/pdf", "");
        IdentityCheckStore.Check verified = checks.decide(next.id(), adminId, true, null, "");
        assertEquals("verified", verified.status());
        IdentityCheckStore.State state = checks.state(follower.id());
        assertNotNull(state.verifiedAt());
        assertTrue(state.view().verified());
        assertEquals(409, status(() -> checks.submit(follower, UUID.randomUUID(), "image/jpeg", "")));
        assertTrue(IdentityCheckStore.verified(connection, List.of(follower.id(), learner.id())).contains(follower.id()));
        assertTrue(followers.ofLearner(learner.id()).stream().anyMatch(FollowerStore.LinkRow::shownVerified),
                "Badge « Identité vérifiée » côté élève");

        // Effacement de l'administrateur : la décision reste, sans son auteur ; effacement du suiveur : tout part.
        deletions.anonymize(adminId, adminId, "");
        assertNull(text("select decided_by from identity.identity_checks where id = ?", next.id()));
        assertEquals("verified", text("select status from identity.identity_checks where id = ?", next.id()));
        deletions.anonymize(follower.id(), follower.id(), "");
        assertEquals(0, number("select count(*) from identity.identity_checks where follower_id = ?", follower.id()));
    }

    @Test
    void unePieceSansDecisionExpireAuBoutDe30JoursEtLeRetraitEstPossible() throws SQLException {
        Account follower = account(profile("follower", null));
        IdentityCheckStore.Check check = checks.submit(follower, UUID.randomUUID(), "image/jpeg", "");
        execute("update identity.identity_checks set expires_at = now() - interval '1 minute' where id = ?", check.id());
        assertEquals("expired", checks.find(check.id()).liveStatus());
        assertEquals(409, status(() -> checks.decide(check.id(), UUID.randomUUID(), true, null, "")));
        assertTrue(checks.expire("") >= 1);
        assertEquals("expired", text("select status from identity.identity_checks where id = ?", check.id()));
        assertEquals(1, events("identity.identity_check_expired", check.id()));
        assertTrue(checks.toErase().contains(check.documentId()));

        // Une nouvelle pièce, puis son retrait par le suiveur.
        IdentityCheckStore.Check fresh = checks.submit(follower, UUID.randomUUID(), "image/png", "");
        assertEquals("withdrawn", checks.withdraw(follower.id(), "").status());
        assertEquals(1, events("identity.identity_check_withdrawn", fresh.id()));
        assertEquals(404, status(() -> checks.withdraw(follower.id(), "")));
        assertTrue(checks.toErase().contains(fresh.documentId()));
        assertFalse(checks.state(follower.id()).pending());
    }
}
