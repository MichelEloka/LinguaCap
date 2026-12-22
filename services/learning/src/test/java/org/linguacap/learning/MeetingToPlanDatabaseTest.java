package org.linguacap.learning;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.linguacap.learning.MeetingResource.ToPlanItem;
import org.linguacap.learning.MeetingStore.MeetingRow;
import org.linguacap.learning.MeetingStore.SeriesRow;

/**
 * EVO-143 contre une vraie base (toutes les migrations appliquées), dans une transaction annulée : rencontres lues
 * pour le professeur, élève sans rencontre prévue dans les sept jours (aucune série, rencontre annulée, déplacée au-delà),
 * élève qui en a une, rencontre d'un autre professeur ignorée. Lancé seulement si LINGUACAP_TEST_JDBC_URL désigne une base
 * jetable.
 */
@EnabledIfEnvironmentVariable(named = "LINGUACAP_TEST_JDBC_URL", matches = "jdbc:postgresql://.+")
class MeetingToPlanDatabaseTest {
    private static final OffsetDateTime NOW = OffsetDateTime.parse("2026-12-22T10:00:00+01:00");

    private Connection connection;

    @BeforeEach
    void open() throws SQLException {
        connection = DriverManager.getConnection(System.getenv("LINGUACAP_TEST_JDBC_URL"));
        connection.setAutoCommit(false);
    }

    @AfterEach
    void close() throws SQLException {
        connection.rollback();
        connection.close();
    }

    private UUID activeSeries(UUID learner, UUID teacher) throws SQLException {
        try (var insert = connection.prepareStatement("""
                insert into learning.meeting_series (learner_id, teacher_id, status, frequency, weekday, local_time, duration_minutes)
                values (?, ?, 'active', 'weekly', 2, '18:00', 45) returning id
                """)) {
            insert.setObject(1, learner);
            insert.setObject(2, teacher);
            try (var rows = insert.executeQuery()) {
                rows.next();
                return rows.getObject(1, UUID.class);
            }
        }
    }

    private void meeting(UUID series, UUID learner, UUID teacher, int sequence, OffsetDateTime start, String status)
            throws SQLException {
        try (var insert = connection.prepareStatement("""
                insert into learning.meetings (series_id, learner_id, teacher_id, sequence, starts_at, duration_minutes, status)
                values (?, ?, ?, ?, ?, 45, ?)
                """)) {
            insert.setObject(1, series);
            insert.setObject(2, learner);
            insert.setObject(3, teacher);
            insert.setInt(4, sequence);
            insert.setObject(5, start);
            insert.setString(6, status);
            insert.executeUpdate();
        }
    }

    @Test
    void lesElevesSansRencontrePrevueDansLesSeptJours() throws SQLException {
        UUID teacher = UUID.randomUUID();
        UUID other = UUID.randomUUID();
        UUID planned = UUID.randomUUID();
        UUID cancelled = UUID.randomUUID();
        UUID moved = UUID.randomUUID();
        UUID none = UUID.randomUUID();
        UUID formerTeacher = UUID.randomUUID();
        UUID first = activeSeries(planned, teacher);
        meeting(first, planned, teacher, 0, NOW.plusDays(2), "planned");
        UUID second = activeSeries(cancelled, teacher);
        meeting(second, cancelled, teacher, 0, NOW.plusDays(2), "cancelled");
        meeting(second, cancelled, teacher, 1, NOW.plusDays(9), "planned");
        UUID third = activeSeries(moved, teacher);
        meeting(third, moved, teacher, 0, NOW.plusDays(12), "planned");
        // Rencontre prévue avec un ancien professeur : elle ne compte pas pour le professeur actuel.
        UUID old = activeSeries(formerTeacher, other);
        meeting(old, formerTeacher, other, 0, NOW.plusDays(1), "planned");

        Map<UUID, String> names = new LinkedHashMap<>();
        names.put(cancelled, "Awa Diallo");
        names.put(formerTeacher, "Inès Martin");
        names.put(moved, "Léa Durand");
        names.put(none, "Nora Lefèvre");
        names.put(planned, "Yanis Benali");
        List<MeetingRow> meetings = MeetingStore.ofTeacher(connection, teacher, names.keySet(), NOW.minusHours(1),
                NOW.plusDays(MeetingRules.HORIZON_DAYS + 7L));
        Map<UUID, SeriesRow> series = new LinkedHashMap<>();
        for (UUID learner : List.of(planned, cancelled, moved)) series.put(learner, MeetingStore.live(connection, learner));

        List<ToPlanItem> items = MeetingResource.toPlan(names, series, meetings, NOW);
        assertEquals(List.of(cancelled, formerTeacher, moved, none), items.stream().map(ToPlanItem::learnerId).toList());
        assertEquals(NOW.plusDays(9).toInstant(), OffsetDateTime.parse(items.get(0).nextAt()).toInstant());
        assertEquals("active", items.get(0).state());
        assertEquals("none", items.get(1).state(), "la série en vigueur est celle d'un autre professeur");
        assertEquals(NOW.plusDays(12).toInstant(), OffsetDateTime.parse(items.get(2).nextAt()).toInstant());
        assertEquals("none", items.get(3).state());
    }
}
