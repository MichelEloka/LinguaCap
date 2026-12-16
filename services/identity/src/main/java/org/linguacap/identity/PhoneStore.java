package org.linguacap.identity;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.linguacap.common.HttpError;
import org.linguacap.identity.PhoneRules.SendUsage;

/**
 * Numéro de téléphone des comptes et journal identity.phone_checks (EVO-096). Chaque tentative (envoi d'un code, essai
 * d'un code) est réservée dans le journal avant l'appel à Twilio, sous le verrou du profil : deux demandes simultanées
 * d'un même compte ne passent jamais ensemble sous un débit. Aucune transaction ne reste ouverte pendant l'appel à
 * Twilio ; l'issue est enregistrée ensuite. Les lignes du journal ne sont jamais modifiées (droits : lecture,
 * insertion, suppression) : une tentative dont l'issue diffère de celle réservée est remplacée. Le plafond de la
 * plateforme est lu sans verrou général : il peut être dépassé de quelques envois simultanés.
 */
@ApplicationScoped
class PhoneStore {
    private static final String ACCOUNT_SENDS = """
            select created_at from identity.phone_checks
            where user_id = ? and action = 'send' and created_at > now() - interval '%d seconds'
            order by created_at desc limit %d
            """.formatted(PhoneRules.DAY.toSeconds(), PhoneRules.SENDS_PER_DAY);
    private static final String NUMBER_SENDS = """
            select created_at from identity.phone_checks
            where phone = ? and action = 'send' and created_at > now() - interval '%d seconds'
            order by created_at desc limit %d
            """.formatted(PhoneRules.DAY.toSeconds(), PhoneRules.SENDS_PER_NUMBER_PER_DAY);
    private static final String ACCOUNT_CHECKS = """
            select created_at from identity.phone_checks
            where user_id = ? and action = 'check' and created_at > now() - interval '%d seconds'
            order by created_at desc limit %d
            """.formatted(PhoneRules.HOUR.toSeconds(), PhoneRules.CHECKS_PER_HOUR);
    /** Heure de la base, dernier envoi réussi du compte, plafond de la plateforme atteint ou non, autres comptes du numéro. */
    private static final String SEND_USAGE = """
            select now() as checked_at,
                   (select max(created_at) from identity.phone_checks
                     where user_id = ? and action = 'send' and outcome = 'sent') as last_sent,
                   (select created_at from identity.phone_checks
                     where action = 'send' and created_at > now() - interval '%d seconds'
                     order by created_at desc offset %d limit 1) as platform_full,
                   (select count(*) from identity.profiles
                     where phone = ? and phone_verified_at is not null and id <> ?) as other_accounts
            """.formatted(PhoneRules.HOUR.toSeconds(), PhoneRules.PLATFORM_SENDS_PER_HOUR - 1);

    @Inject Database db;

    /** Tentative réservée dans le journal : sa ligne et le numéro visé. */
    record Attempt(UUID id, String phone) {}

    /**
     * Réserve l'envoi d'un code au numéro (déjà normalisé) : débits vérifiés sous verrou (409, PhoneRules.checkSend), le
     * numéro devient celui que le compte doit vérifier et la tentative est inscrite « sent » avant l'appel à Twilio.
     */
    Attempt reserveSend(UUID userId, String phone) {
        return db.transaction("reserve phone code", connection -> {
            lockNumber(connection, phone);
            lockPending(connection, userId);
            PhoneRules.checkSend(sendUsage(connection, userId, phone));
            try (PreparedStatement update = connection.prepareStatement(
                    "update identity.profiles set phone_pending = ?, updated_at = now() where id = ?")) {
                update.setString(1, phone);
                update.setObject(2, userId);
                update.executeUpdate();
            }
            return new Attempt(record(connection, userId, phone, "send", "sent"), phone);
        });
    }

    /**
     * L'envoi réservé n'a pas eu lieu (numéro refusé par Twilio, limite de Twilio, panne) : la tentative devient
     * « failed » et compte toujours dans les débits. forgetNumber : le numéro n'attend plus de code.
     */
    void sendFailed(Attempt attempt, UUID userId, boolean forgetNumber) {
        db.transaction("record phone code failure", connection -> {
            settle(connection, attempt, userId, "send", "failed");
            if (forgetNumber) {
                try (PreparedStatement update = connection.prepareStatement("""
                        update identity.profiles set phone_pending = null, updated_at = now()
                        where id = ? and phone_pending = ?
                        """)) {
                    update.setObject(1, userId);
                    update.setString(2, attempt.phone());
                    update.executeUpdate();
                }
            }
            return null;
        });
    }

    /**
     * Réserve un essai de code pour le numéro en attente du compte : 409 sans numéro en attente ou au-delà du débit
     * des essais (PhoneRules.checkAttempt) ; l'essai est inscrit « refused » avant l'appel à Twilio.
     */
    Attempt reserveCheck(UUID userId) {
        return db.transaction("reserve phone check", connection -> {
            String pending = lockPending(connection, userId);
            if (pending == null) throw HttpError.conflict(PhoneRules.NO_PENDING_NUMBER);
            PhoneRules.checkAttempt(now(connection), dates(connection, ACCOUNT_CHECKS, userId));
            return new Attempt(record(connection, userId, pending, "check", "refused"), pending);
        });
    }

    /**
     * Code accepté par Twilio : le numéro en attente devient le numéro vérifié du compte, daté ; l'essai devient
     * « approved ». 409 si le numéro en attente a changé entre-temps ou s'il est devenu celui de cinq autres comptes.
     */
    void approve(Attempt attempt, UUID userId) {
        db.transaction("verify phone", connection -> {
            lockNumber(connection, attempt.phone());
            if (!attempt.phone().equals(lockPending(connection, userId))) throw HttpError.conflict(PhoneRules.EXPIRED_CODE);
            PhoneRules.checkAccountsPerNumber(otherAccounts(connection, attempt.phone(), userId));
            try (PreparedStatement update = connection.prepareStatement("""
                    update identity.profiles
                    set phone = ?, phone_verified_at = now(), phone_pending = null, updated_at = now()
                    where id = ?
                    """)) {
                update.setString(1, attempt.phone());
                update.setObject(2, userId);
                update.executeUpdate();
            }
            settle(connection, attempt, userId, "check", "approved");
            return null;
        });
    }

    /** L'essai réservé n'a pas été jugé (code expiré, limite de Twilio, panne) : il devient « failed ». */
    void checkFailed(Attempt attempt, UUID userId) {
        db.transaction("record phone check failure", connection -> {
            settle(connection, attempt, userId, "check", "failed");
            return null;
        });
    }

    /** Efface le journal de plus de 30 jours (traitement quotidien). */
    int purge() {
        return db.read("purge phone checks", connection -> {
            try (PreparedStatement delete = connection.prepareStatement(
                    "delete from identity.phone_checks where created_at < now() - interval '%d days'"
                            .formatted(PhoneRules.CHECKS_KEPT_DAYS))) {
                return delete.executeUpdate();
            }
        });
    }

    /** Sérialise les demandes qui visent un même numéro (débit du numéro, cinq comptes au plus). */
    private static void lockNumber(Connection connection, String phone) throws SQLException {
        try (PreparedStatement lock = connection.prepareStatement(
                "select pg_advisory_xact_lock(hashtextextended(?, 0))")) {
            lock.setString(1, "phone:" + phone);
            lock.execute();
        }
    }

    /** Verrouille le profil et renvoie son numéro en attente (ou null) ; 404 pour un compte inconnu ou effacé. */
    private static String lockPending(Connection connection, UUID userId) throws SQLException {
        try (PreparedStatement statement = connection.prepareStatement(
                "select phone_pending from identity.profiles where id = ? and status <> 'erased' for update")) {
            statement.setObject(1, userId);
            try (ResultSet rows = statement.executeQuery()) {
                if (!rows.next()) throw HttpError.notFound("Compte introuvable.");
                return rows.getString(1);
            }
        }
    }

    private static SendUsage sendUsage(Connection connection, UUID userId, String phone) throws SQLException {
        List<OffsetDateTime> account = dates(connection, ACCOUNT_SENDS, userId);
        List<OffsetDateTime> number = dates(connection, NUMBER_SENDS, phone);
        try (PreparedStatement query = connection.prepareStatement(SEND_USAGE)) {
            query.setObject(1, userId);
            query.setString(2, phone);
            query.setObject(3, userId);
            try (ResultSet rows = query.executeQuery()) {
                rows.next();
                return new SendUsage(rows.getObject("checked_at", OffsetDateTime.class),
                        rows.getObject("last_sent", OffsetDateTime.class), account, number,
                        rows.getObject("platform_full", OffsetDateTime.class), rows.getInt("other_accounts"));
            }
        }
    }

    private static int otherAccounts(Connection connection, String phone, UUID userId) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement("""
                select count(*) from identity.profiles where phone = ? and phone_verified_at is not null and id <> ?
                """)) {
            query.setString(1, phone);
            query.setObject(2, userId);
            try (ResultSet rows = query.executeQuery()) {
                rows.next();
                return rows.getInt(1);
            }
        }
    }

    private static OffsetDateTime now(Connection connection) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement("select now()");
             ResultSet rows = query.executeQuery()) {
            rows.next();
            return rows.getObject(1, OffsetDateTime.class);
        }
    }

    /** Dates des tentatives d'un compte (identifiant) ou d'un numéro (texte), de la plus récente à la plus ancienne. */
    private static List<OffsetDateTime> dates(Connection connection, String sql, Object key) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement(sql)) {
            query.setObject(1, key);
            try (ResultSet rows = query.executeQuery()) {
                List<OffsetDateTime> dates = new ArrayList<>();
                while (rows.next()) dates.add(rows.getObject(1, OffsetDateTime.class));
                return dates;
            }
        }
    }

    private static UUID record(Connection connection, UUID userId, String phone, String action, String outcome)
            throws SQLException {
        UUID id = UUID.randomUUID();
        try (PreparedStatement insert = connection.prepareStatement("""
                insert into identity.phone_checks (id, user_id, phone, action, outcome) values (?, ?, ?, ?, ?)
                """)) {
            insert.setObject(1, id);
            insert.setObject(2, userId);
            insert.setString(3, phone);
            insert.setString(4, action);
            insert.setString(5, outcome);
            insert.executeUpdate();
        }
        return id;
    }

    /**
     * Issue définitive d'une tentative réservée : sa ligne est remplacée par une ligne de même objet et de cette issue.
     * Rien n'est réinscrit si la ligne a disparu entre-temps (compte effacé).
     */
    private static void settle(Connection connection, Attempt attempt, UUID userId, String action, String outcome)
            throws SQLException {
        int removed;
        try (PreparedStatement delete = connection.prepareStatement(
                "delete from identity.phone_checks where id = ? and user_id = ?")) {
            delete.setObject(1, attempt.id());
            delete.setObject(2, userId);
            removed = delete.executeUpdate();
        }
        if (removed == 1) record(connection, userId, attempt.phone(), action, outcome);
    }
}
