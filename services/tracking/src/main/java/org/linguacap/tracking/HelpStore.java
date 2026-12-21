package org.linguacap.tracking;

import io.agroal.api.AgroalDataSource;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.sql.Connection;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.common.HttpError;

/**
 * Choix d'aide contextuelle d'un compte (EVO-119) : réglage ({@code tracking.help_settings}, aide activée par défaut) et
 * choix par aide ({@code tracking.help_choices}). Écritures sous le verrou du compte ; un compte sans ligne a l'aide
 * activée et aucun choix.
 */
@ApplicationScoped
class HelpStore {
    private static final Logger LOG = Logger.getLogger(HelpStore.class);

    @Inject AgroalDataSource dataSource;

    record Choice(String tipId, String choice, OffsetDateTime until, OffsetDateTime updatedAt) {}

    record State(boolean enabled, OffsetDateTime resetAt, List<Choice> choices) {}

    State state(UUID userId) {
        return run("read help", false, connection -> state(connection, userId));
    }

    /** Choix pour une aide (remplace le précédent) ; 409 au-delà de 300 aides différentes. */
    State choose(UUID userId, String tipId, String choice, OffsetDateTime requestedAt) {
        OffsetDateTime now = requestedAt.truncatedTo(ChronoUnit.MICROS);
        return run("save help choice", true, connection -> {
            lock(connection, userId);
            int count;
            try (var query = connection.prepareStatement(
                    "select count(*) filter (where tip_id <> ?) from tracking.help_choices where user_id = ?")) {
                query.setString(1, tipId);
                query.setObject(2, userId);
                try (var rows = query.executeQuery()) {
                    rows.next();
                    count = rows.getInt(1);
                }
            }
            ExchangeRules.checkRate(count, HelpRules.MAX_CHOICES, "Trop d’aides enregistrées : utilisez « Revoir toutes les aides ».");
            try (var upsert = connection.prepareStatement("""
                    insert into tracking.help_choices (user_id, tip_id, choice, until, updated_at) values (?, ?, ?, ?, ?)
                    on conflict (user_id, tip_id) do update
                    set choice = excluded.choice, until = excluded.until, updated_at = excluded.updated_at
                    """)) {
                upsert.setObject(1, userId);
                upsert.setString(2, tipId);
                upsert.setString(3, choice);
                upsert.setObject(4, HelpRules.until(choice, now));
                upsert.setObject(5, now);
                upsert.executeUpdate();
            }
            return state(connection, userId);
        });
    }

    /** Aide activée ou coupée (profil) ; les choix sont gardés. */
    State setEnabled(UUID userId, boolean enabled, OffsetDateTime now) {
        return run("save help settings", true, connection -> {
            lock(connection, userId);
            try (var upsert = connection.prepareStatement("""
                    insert into tracking.help_settings (user_id, enabled, updated_at) values (?, ?, ?)
                    on conflict (user_id) do update set enabled = excluded.enabled, updated_at = excluded.updated_at
                    """)) {
                upsert.setObject(1, userId);
                upsert.setBoolean(2, enabled);
                upsert.setObject(3, now);
                upsert.executeUpdate();
            }
            return state(connection, userId);
        });
    }

    /** « Revoir toutes les aides » : choix effacés, aide activée. */
    State reset(UUID userId, OffsetDateTime now) {
        return run("reset help", true, connection -> {
            lock(connection, userId);
            try (var delete = connection.prepareStatement("delete from tracking.help_choices where user_id = ?")) {
                delete.setObject(1, userId);
                delete.executeUpdate();
            }
            try (var upsert = connection.prepareStatement("""
                    insert into tracking.help_settings (user_id, enabled, reset_at, updated_at) values (?, true, ?, ?)
                    on conflict (user_id) do update set enabled = true, reset_at = excluded.reset_at,
                        updated_at = excluded.updated_at
                    """)) {
                upsert.setObject(1, userId);
                upsert.setObject(2, now);
                upsert.setObject(3, now);
                upsert.executeUpdate();
            }
            return state(connection, userId);
        });
    }

    static State state(Connection connection, UUID userId) throws SQLException {
        boolean enabled = true;
        OffsetDateTime resetAt = null;
        try (var query = connection.prepareStatement(
                "select enabled, reset_at from tracking.help_settings where user_id = ?")) {
            query.setObject(1, userId);
            try (var rows = query.executeQuery()) {
                if (rows.next()) {
                    enabled = rows.getBoolean("enabled");
                    resetAt = rows.getObject("reset_at", OffsetDateTime.class);
                }
            }
        }
        List<Choice> choices = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select tip_id, choice, until, updated_at from tracking.help_choices where user_id = ? order by tip_id
                """)) {
            query.setObject(1, userId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    choices.add(new Choice(rows.getString("tip_id"), rows.getString("choice"),
                            rows.getObject("until", OffsetDateTime.class), rows.getObject("updated_at", OffsetDateTime.class)));
                }
            }
        }
        return new State(enabled, resetAt, List.copyOf(choices));
    }

    private static void lock(Connection connection, UUID userId) throws SQLException {
        ExchangeStore.lock(connection, "tracking.help:" + userId);
    }

    private <T> T run(String operation, boolean write, ReportStore.Work<T> work) {
        try (Connection connection = dataSource.getConnection()) {
            if (!write) return work.run(connection);
            connection.setAutoCommit(false);
            try {
                T result = work.run(connection);
                connection.commit();
                return result;
            } catch (SQLException | RuntimeException error) {
                connection.rollback();
                throw error;
            } finally {
                connection.setAutoCommit(true);
            }
        } catch (SQLException error) {
            LOG.errorf("Help database operation '%s' failed (SQLSTATE %s)", operation, error.getSQLState());
            throw HttpError.unavailable("L’aide est temporairement indisponible.");
        }
    }
}
