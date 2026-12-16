package org.linguacap.identity;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.ws.rs.WebApplicationException;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.sql.Savepoint;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

/**
 * Vérification du téléphone (EVO-096) contre une vraie base (toutes les migrations appliquées), dans une transaction
 * annulée à la fin : code réservé puis accepté, issue d'une tentative remplacée dans le journal, débits lus dans
 * identity.phone_checks (compte, numéro, plateforme, essais), cinq comptes par numéro, fiche de l'administration,
 * export, effacement du compte, purge à 30 jours et contraintes de la base. Lancé seulement si LINGUACAP_TEST_JDBC_URL
 * désigne une base jetable ; jamais la base de la pile locale.
 */
@EnabledIfEnvironmentVariable(named = "LINGUACAP_TEST_JDBC_URL", matches = "jdbc:postgresql://.+")
class PhoneDatabaseTest {
    private static final String NUMBER = "+33612345678";
    private static final String OTHER_NUMBER = "+4915112345678";

    private Connection connection;
    private IdentityStore identities;
    private PhoneStore phones;
    private DeletionStore deletions;

    @BeforeEach
    void open() throws SQLException {
        connection = DriverManager.getConnection(System.getenv("LINGUACAP_TEST_JDBC_URL"));
        connection.setAutoCommit(false);
        IdentityDatabaseTest.OneConnection db = new IdentityDatabaseTest.OneConnection(connection);
        identities = new IdentityStore();
        identities.db = db;
        phones = new PhoneStore();
        phones.db = db;
        deletions = new DeletionStore();
        deletions.db = db;
        deletions.identities = identities;
        deletions.json = new ObjectMapper();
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

    private int number(String sql, Object... parameters) throws SQLException {
        return Integer.parseInt(text(sql, parameters));
    }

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

    private UUID profile(String role) throws SQLException {
        UUID id = UUID.randomUUID();
        execute("""
                insert into identity.profiles (id, display_name, role, status, email, language_id)
                values (?, ?, ?, 'active', ?, ?)
                """, id, "Test " + role, role, id.toString().substring(0, 8) + "@test.example.org",
                "learner".equals(role) ? "de" : null);
        return id;
    }

    /** Tentative passée, inscrite directement au journal. */
    private void past(UUID userId, String phone, String action, String outcome, String age) throws SQLException {
        execute("insert into identity.phone_checks (user_id, phone, action, outcome, created_at) values (?, ?, ?, ?, now() - interval '"
                + age + "')", userId, phone, action, outcome);
    }

    @SuppressWarnings("unchecked")
    private static String refusal(int status, Runnable action) {
        WebApplicationException error = assertThrows(WebApplicationException.class, action::run);
        assertEquals(status, error.getResponse().getStatus());
        return String.valueOf(((Map<String, Object>) error.getResponse().getEntity()).get("message"));
    }

    private String journal(UUID userId) throws SQLException {
        return text("""
                select string_agg(action || '/' || outcome, ',' order by action desc, outcome)
                from identity.phone_checks where user_id = ?
                """, userId);
    }

    @Test
    void leCodeReservePuisAccepteVerifieLeNumero() throws SQLException {
        UUID learner = profile("learner");
        assertEquals(Account.Phone.NONE, identities.findAccount(learner).phone());
        assertEquals(PhoneRules.NO_PENDING_NUMBER, refusal(409, () -> phones.reserveCheck(learner)));

        PhoneStore.Attempt sent = phones.reserveSend(learner, NUMBER);
        assertEquals(NUMBER, sent.phone());
        assertEquals(new Account.Phone(null, NUMBER, null), identities.findAccount(learner).phone());
        assertEquals("send/sent", journal(learner));
        // Même transaction, donc même heure : l'envoi qui vient d'être réservé impose l'attente de 30 secondes.
        assertTrue(refusal(409, () -> phones.reserveSend(learner, NUMBER)).startsWith("Un code vient de vous être envoyé"));

        PhoneStore.Attempt check = phones.reserveCheck(learner);
        assertEquals(NUMBER, check.phone());
        assertEquals("send/sent,check/refused", journal(learner));
        phones.approve(check, learner);
        Account.Phone phone = identities.findAccount(learner).phone();
        assertEquals(NUMBER, phone.number());
        assertNull(phone.pending());
        assertTrue(phone.verified());
        assertEquals("send/sent,check/approved", journal(learner));
        assertEquals(PhoneRules.NO_PENDING_NUMBER, refusal(409, () -> phones.reserveCheck(learner)));

        // Fiche et liste de l'administration : numéro vérifié ; un compte sans numéro : null et faux.
        AdminUserResource.AdminUser user = identities.user(learner).user();
        assertEquals(NUMBER, user.phone());
        assertTrue(user.phoneVerified());
        UUID teacher = profile("teacher");
        AdminUserResource.AdminUser other = identities.users(null).stream().filter(item -> item.id().equals(teacher))
                .findFirst().orElseThrow();
        assertNull(other.phone());
        assertFalse(other.phoneVerified());

        // Export des données personnelles : numéro, date et journal.
        PersonalExport export = new PersonalExport();
        export.db = identities.db;
        export.json = new ObjectMapper();
        ObjectNode part = export.json.createObjectNode();
        Account account = identities.findAccount(learner);
        identities.db.read("export", c -> {
            export.identityPart(c, account, part);
            return null;
        });
        assertEquals(NUMBER, part.path("account").path("phone").asText());
        assertFalse(part.path("account").path("phoneVerifiedAt").isNull());
        assertTrue(part.path("account").path("phonePending").isNull());
        assertEquals(2, part.path("phoneChecks").size());
        assertEquals(NUMBER, part.path("phoneChecks").path(0).path("phone").asText());
    }

    @Test
    void uneTentativeSansSuiteEstRemplaceeDansLeJournal() throws SQLException {
        UUID learner = profile("learner");
        PhoneStore.Attempt sent = phones.reserveSend(learner, NUMBER);
        phones.sendFailed(sent, learner, true);
        assertEquals("send/failed", journal(learner));
        assertNull(identities.findAccount(learner).phone().pending(), "Le numéro refusé n'attend plus de code.");
        // Aucun envoi réussi : pas d'attente de 30 secondes, le numéro corrigé part aussitôt.
        PhoneStore.Attempt again = phones.reserveSend(learner, OTHER_NUMBER);
        phones.sendFailed(again, learner, false);
        assertEquals(OTHER_NUMBER, identities.findAccount(learner).phone().pending(), "Limite de Twilio : le numéro reste en attente.");
        PhoneStore.Attempt check = phones.reserveCheck(learner);
        phones.checkFailed(check, learner);
        assertEquals("send/failed,send/failed,check/failed", journal(learner));
        assertEquals(3, number("select count(*) from identity.phone_checks where user_id = ?", learner));
        // Une tentative déjà disparue (compte effacé entre-temps) n'est pas réinscrite.
        execute("delete from identity.phone_checks where user_id = ?", learner);
        phones.checkFailed(check, learner);
        assertEquals(0, number("select count(*) from identity.phone_checks where user_id = ?", learner));
    }

    @Test
    void lesDebitsSeLisentDansLeJournal() throws SQLException {
        // Trois tentatives d'un compte en 10 minutes, réussies ou non.
        UUID learner = profile("learner");
        past(learner, NUMBER, "send", "failed", "2 minutes");
        past(learner, NUMBER, "send", "sent", "4 minutes");
        past(learner, OTHER_NUMBER, "send", "failed", "6 minutes");
        assertEquals("Vous avez demandé trop de codes : réessayez dans 4 minutes.",
                refusal(409, () -> phones.reserveSend(learner, NUMBER)));
        assertNull(identities.findAccount(learner).phone().pending(), "Un envoi refusé ne retient pas le numéro.");

        // Six tentatives d'un compte en 24 heures.
        UUID daily = profile("teacher");
        for (int hours = 1; hours <= 6; hours++) past(daily, "+3361234567" + hours, "send", "sent", hours * 3 + " hours");
        assertEquals("Vous avez demandé trop de codes aujourd’hui : réessayez dans 6 heures.",
                refusal(409, () -> phones.reserveSend(daily, NUMBER)));

        // Cinq tentatives vers un numéro en 24 heures, tous comptes confondus.
        String shared = "+447911123456";
        for (int hours = 1; hours <= 5; hours++) past(profile("learner"), shared, "send", "sent", hours * 4 + " hours");
        UUID newcomer = profile("learner");
        assertEquals("Trop de codes ont été demandés pour ce numéro : réessayez dans 4 heures.",
                refusal(409, () -> phones.reserveSend(newcomer, shared)));
        // Un autre numéro passe, et une tentative de plus de 24 heures ne compte plus.
        past(newcomer, OTHER_NUMBER, "send", "sent", "25 hours");
        assertEquals(OTHER_NUMBER, phones.reserveSend(newcomer, OTHER_NUMBER).phone());

        // Dix essais de code d'un compte en une heure.
        UUID guesser = profile("learner");
        execute("update identity.profiles set phone_pending = ? where id = ?", NUMBER, guesser);
        for (int minutes = 1; minutes <= 10; minutes++) past(guesser, NUMBER, "check", "refused", minutes * 5 + " minutes");
        assertEquals("Trop d’essais : réessayez dans 10 minutes.", refusal(409, () -> phones.reserveCheck(guesser)));
        execute("delete from identity.phone_checks where user_id = ? and created_at < now() - interval '45 minutes'", guesser);
        assertEquals(NUMBER, phones.reserveCheck(guesser).phone());
    }

    @Test
    void troisCentsEnvoisParHeurePourLaPlateforme() throws SQLException {
        UUID sender = profile("learner");
        execute("""
                insert into identity.phone_checks (user_id, phone, action, outcome, created_at)
                select ?, '+4915100000000', 'send', 'sent', now() - interval '20 minutes' from generate_series(1, 299)
                """, sender);
        UUID learner = profile("learner");
        assertEquals(NUMBER, phones.reserveSend(learner, NUMBER).phone(), "299 envois dans l'heure : le 300e passe.");
        UUID next = profile("learner");
        assertEquals("La vérification du téléphone est très demandée en ce moment : réessayez dans 40 minutes.",
                refusal(409, () -> phones.reserveSend(next, OTHER_NUMBER)));
    }

    @Test
    void unNumeroSertACinqComptesAuPlus() throws SQLException {
        for (int index = 0; index < PhoneRules.ACCOUNTS_PER_NUMBER - 1; index++) {
            execute("update identity.profiles set phone = ?, phone_verified_at = now() where id = ?", NUMBER, profile("learner"));
        }
        // Cinquième compte : le code part, puis le numéro est vérifié.
        UUID fifth = profile("learner");
        phones.reserveSend(fifth, NUMBER);
        PhoneStore.Attempt check = phones.reserveCheck(fifth);
        // Sixième compte, code demandé avant la vérification du cinquième : refusé à la saisie du code.
        UUID sixth = profile("learner");
        execute("update identity.profiles set phone_pending = ? where id = ?", NUMBER, sixth);
        PhoneStore.Attempt late = phones.reserveCheck(sixth);
        phones.approve(check, fifth);
        assertTrue(identities.findAccount(fifth).phone().verified());
        assertEquals(PhoneRules.TOO_MANY_ACCOUNTS, refusal(409, () -> phones.approve(late, sixth)));
        assertFalse(identities.findAccount(sixth).phone().verified());
        // Septième compte : refusé dès la demande du code.
        UUID seventh = profile("learner");
        assertEquals(PhoneRules.TOO_MANY_ACCOUNTS, refusal(409, () -> phones.reserveSend(seventh, NUMBER)));
        // Le numéro en attente a changé pendant le contrôle du code : le code n'est plus celui du compte.
        UUID changing = profile("learner");
        execute("update identity.profiles set phone_pending = ? where id = ?", OTHER_NUMBER, changing);
        PhoneStore.Attempt stale = phones.reserveCheck(changing);
        execute("update identity.profiles set phone_pending = ? where id = ?", "+447911123456", changing);
        assertEquals(PhoneRules.EXPIRED_CODE, refusal(409, () -> phones.approve(stale, changing)));
    }

    @Test
    void lEffacementDuCompteRetireLeNumeroEtLeJournal() throws SQLException {
        UUID admin = profile("admin");
        UUID learner = profile("learner");
        phones.approve(verifiable(learner, NUMBER), learner);
        past(learner, NUMBER, "send", "sent", "31 seconds");
        phones.reserveSend(learner, OTHER_NUMBER);
        assertEquals(new Account.Phone(NUMBER, OTHER_NUMBER, identities.findAccount(learner).phone().verifiedAt()),
                identities.findAccount(learner).phone());
        Map<String, Object> counts = deletions.anonymize(learner, admin, "");
        assertEquals(3, counts.get("phoneChecks"));
        assertNull(text("select phone from identity.profiles where id = ?", learner));
        assertNull(text("select phone_pending from identity.profiles where id = ?", learner));
        assertNull(text("select phone_verified_at::text from identity.profiles where id = ?", learner));
        assertEquals(0, number("select count(*) from identity.phone_checks where user_id = ?", learner));
        // Un compte effacé ne demande plus de code.
        assertEquals(404, assertThrows(WebApplicationException.class, () -> phones.reserveSend(learner, NUMBER))
                .getResponse().getStatus());
    }

    /** Numéro mis en attente et essai réservé, prêt à être accepté. */
    private PhoneStore.Attempt verifiable(UUID userId, String phone) throws SQLException {
        execute("update identity.profiles set phone_pending = ? where id = ?", phone, userId);
        return phones.reserveCheck(userId);
    }

    @Test
    void leJournalEstPurgeATrenteJours() throws SQLException {
        UUID learner = profile("learner");
        past(learner, NUMBER, "send", "sent", "31 days");
        past(learner, NUMBER, "check", "approved", "31 days");
        past(learner, NUMBER, "send", "sent", "29 days");
        assertTrue(phones.purge() >= 2);
        assertEquals("send/sent", journal(learner));
        assertEquals(0, phones.purge());
    }

    @Test
    void laBaseRefuseUnNumeroMalFormeOuUneDateSansNumero() throws SQLException {
        UUID learner = profile("learner");
        assertTrue(refused("update identity.profiles set phone = '0612345678' where id = ?", learner));
        assertTrue(refused("update identity.profiles set phone_pending = '+33 6 12 34 56 78' where id = ?", learner));
        assertTrue(refused("update identity.profiles set phone_pending = '+0612345678' where id = ?", learner));
        assertTrue(refused("update identity.profiles set phone_verified_at = now() where id = ?", learner));
        assertTrue(refused("insert into identity.phone_checks (user_id, phone, action, outcome) values (?, ?, 'call', 'sent')",
                learner, NUMBER));
        assertTrue(refused("insert into identity.phone_checks (user_id, phone, action, outcome) values (?, ?, 'send', 'lost')",
                learner, NUMBER));
        assertFalse(refused("update identity.profiles set phone = ?, phone_verified_at = now() where id = ?", NUMBER, learner));
    }
}
