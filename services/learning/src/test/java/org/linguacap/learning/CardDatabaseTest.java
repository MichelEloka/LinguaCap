package org.linguacap.learning;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import jakarta.ws.rs.WebApplicationException;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.linguacap.learning.CardRules.CardRow;
import org.linguacap.learning.CardRules.NewCard;
import org.linguacap.learning.CardRules.Reconciliation;
import org.linguacap.learning.CardRules.Settings;

/**
 * Cartes de révision contre une vraie base (toutes les migrations appliquées), dans une transaction annulée à la fin :
 * complément du jeu (doublons ignorés, plafond de 9 000 cartes), suspension et réactivation selon la source, révision
 * (carte d'un autre élève, clientId rejoué, carte suspendue, séance d'un autre élève, 600 révisions par jour),
 * réglages, taux de réussite, modules commencés et révision de module d'une séance. Lancé seulement si
 * LINGUACAP_TEST_JDBC_URL désigne une base jetable (jdbc:postgresql://hôte:5432/base?user=…&amp;password=…) ; jamais
 * la base de la pile locale.
 */
@EnabledIfEnvironmentVariable(named = "LINGUACAP_TEST_JDBC_URL", matches = "jdbc:postgresql://.+")
class CardDatabaseTest {
    private static final UUID LEARNER = UUID.fromString("7d1f3c5a-2b4e-4f60-8a1b-9c0d2e3f4a5b");
    private static final UUID OTHER = UUID.fromString("8e2a4d6b-3c5f-4a71-9b2c-0d1e3f4a5b6c");
    private static final UUID VERSION = UUID.fromString("b1000000-0000-4000-8000-000000000001");
    private static final Instant NOW = Instant.parse("2026-11-25T09:00:00Z");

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

    private static int status(Executable action) {
        return assertThrows(WebApplicationException.class, action::run).getResponse().getStatus();
    }

    @FunctionalInterface
    interface Executable {
        void run() throws Exception;
    }

    private List<CardRow> create(UUID learner, NewCard... cards) throws SQLException {
        return CardStore.apply(connection, learner, "de", new Reconciliation(List.of(cards), List.of(), List.of()));
    }

    private static NewCard lexicon(String ref, String facet) {
        return new NewCard(CardRules.LEXICON, ref, facet);
    }

    private CardRow find(List<CardRow> cards, String ref, String facet) {
        return cards.stream().filter(card -> card.sourceRef().equals(ref) && card.facet().equals(facet)).findFirst()
                .orElseThrow();
    }

    private int logs(UUID learner) throws SQLException {
        try (var query = connection.prepareStatement("select count(*) from learning.review_logs where learner_id = ?")) {
            query.setObject(1, learner);
            try (var rows = query.executeQuery()) {
                rows.next();
                return rows.getInt(1);
            }
        }
    }

    @Test
    void leJeuSeCompleteSansDoublonEtSuitSesSources() throws SQLException {
        List<CardRow> cards = create(LEARNER, lexicon("A1/a1-hallo/hallo", "meaning"),
                lexicon("A1/a1-hallo/hallo", "gender"), new NewCard(CardRules.WORD, UUID.randomUUID().toString(), "meaning"));
        assertEquals(3, cards.size());
        assertTrue(cards.stream().allMatch(card -> "new".equals(card.state()) && card.dueAt() == null
                && card.ease() == 250 && "de".equals(card.languageId())));
        assertEquals(3, create(LEARNER, lexicon("A1/a1-hallo/hallo", "meaning")).size(), "doublon ignoré");

        CardRow gender = find(cards, "A1/a1-hallo/hallo", "gender");
        List<CardRow> suspended = CardStore.apply(connection, LEARNER, "de",
                new Reconciliation(List.of(), List.of(gender.id()), List.of()));
        CardRow removed = find(suspended, "A1/a1-hallo/hallo", "gender");
        assertEquals("suspended", removed.state());
        assertEquals("removed", removed.suspendedReason());
        assertEquals(409, status(() -> CardStore.unsuspend(connection, LEARNER, gender.id())),
                "carte retirée du cours : l'élève ne la réactive pas");
        CardRow back = find(CardStore.apply(connection, LEARNER, "de",
                new Reconciliation(List.of(), List.of(), List.of(gender.id()))), "A1/a1-hallo/hallo", "gender");
        assertEquals("new", back.state(), "la source revient : carte rétablie");
        assertNull(back.suspendedReason());

        CardStore.Snapshot snapshot = CardStore.snapshot(connection, LEARNER, "de", NOW);
        assertEquals(3, snapshot.cards().size());
        assertEquals(3, snapshot.totalCards());
        assertNull(snapshot.settings());
        assertTrue(CardStore.snapshot(connection, LEARNER, "fr", NOW).cards().isEmpty(), "jeu par langue");
        assertTrue(CardStore.snapshot(connection, OTHER, "de", NOW).cards().isEmpty());
    }

    @Test
    void plafondDeNeufMilleCartes() throws SQLException {
        try (var fill = connection.prepareStatement("""
                insert into learning.review_cards (learner_id, language_id, source_kind, source_ref, facet)
                select ?, 'de', 'lexicon', 'A1/a1-masse/mot-' || n, 'meaning' from generate_series(1, 8999) n
                """)) {
            fill.setObject(1, LEARNER);
            fill.executeUpdate();
        }
        List<CardRow> cards = create(LEARNER, lexicon("A1/a1-hallo/a", "meaning"), lexicon("A1/a1-hallo/b", "meaning"),
                lexicon("A1/a1-hallo/c", "meaning"));
        assertEquals(CardRules.MAX_CARDS, cards.size());
        assertTrue(cards.stream().anyMatch(card -> card.sourceRef().equals("A1/a1-hallo/a")), "dans l'ordre demandé");
        assertFalse(cards.stream().anyMatch(card -> card.sourceRef().equals("A1/a1-hallo/b")));
    }

    @Test
    void revisionDUneCarte() throws SQLException {
        CardRow card = find(create(LEARNER, lexicon("A1/a1-hallo/hallo", "meaning"), lexicon("A1/a1-hallo/tschuess", "meaning")),
                "A1/a1-hallo/hallo", "meaning");
        CardRow other = find(CardStore.cards(connection, LEARNER, "de"), "A1/a1-hallo/tschuess", "meaning");
        UUID clientId = UUID.randomUUID();
        CardStore.Reviewed first = CardStore.review(connection, LEARNER, card.id(), "good", "deck", null, 4200, clientId, NOW);
        assertFalse(first.replayed());
        assertEquals("learning", first.card().state());
        assertEquals(1, first.card().step());
        assertEquals(NOW.plus(Duration.ofMinutes(10)), first.card().dueAt().toInstant());
        assertEquals(1, logs(LEARNER));

        CardStore.Reviewed replay = CardStore.review(connection, LEARNER, card.id(), "good", "deck", null, 4200, clientId,
                NOW.plusSeconds(5));
        assertTrue(replay.replayed(), "même clientId : aucun second compte");
        assertEquals(1, replay.card().step());
        assertEquals(1, logs(LEARNER));
        assertEquals(409, status(() -> CardStore.review(connection, LEARNER, other.id(), "good", "deck", null, null,
                clientId, NOW)), "clientId déjà servi pour une autre carte");

        assertNull(CardStore.review(connection, OTHER, card.id(), "good", "deck", null, null, null, NOW),
                "carte d'un autre élève : introuvable");
        assertNull(CardStore.suspend(connection, OTHER, card.id()));

        CardStore.Reviewed graduated = CardStore.review(connection, LEARNER, card.id(), "good", "deck", null, null, null,
                NOW.plus(Duration.ofMinutes(11)));
        assertEquals("review", graduated.card().state());
        assertEquals(1, graduated.card().intervalDays());
        assertEquals(CardRules.dayStart(LocalDate.of(2026, 11, 26)), graduated.card().dueAt());

        CardStore.Snapshot snapshot = CardStore.snapshot(connection, LEARNER, "de", NOW.plus(Duration.ofMinutes(12)));
        assertEquals(2, snapshot.today().size());
        assertEquals("new", snapshot.today().get(0).stateBefore());
        assertEquals("learning", snapshot.today().get(1).stateBefore());
        assertEquals(List.of(LocalDate.of(2026, 11, 25)), snapshot.days());
        int[] retention = CardStore.retention(connection, LEARNER, NOW.minus(Duration.ofDays(30)));
        assertEquals(2, retention[0]);
        assertEquals(2, retention[1]);

        CardRow paused = CardStore.suspend(connection, LEARNER, card.id());
        assertEquals("suspended", paused.state());
        assertEquals("learner", paused.suspendedReason());
        assertEquals(409, status(() -> CardStore.review(connection, LEARNER, card.id(), "easy", "deck", null, null, null,
                NOW.plus(Duration.ofDays(1)))), "carte suspendue");
        CardRow restored = CardStore.unsuspend(connection, LEARNER, card.id());
        assertEquals("review", restored.state(), "rétablie dans son état");
        assertEquals(1, restored.intervalDays());
        assertEquals(graduated.card().dueAt(), restored.dueAt());
    }

    @Test
    void seanceDUnAutreEleveEtDebitJournalier() throws SQLException {
        CardRow card = create(LEARNER, lexicon("A1/a1-hallo/hallo", "meaning")).get(0);
        UUID foreignSession = session(OTHER, "a1-hallo");
        assertEquals(404, status(() -> CardStore.review(connection, LEARNER, card.id(), "good", "session", foreignSession,
                null, null, NOW)), "séance d'un autre élève");
        UUID ownSession = session(LEARNER, "a1-hallo");
        CardStore.review(connection, LEARNER, card.id(), "again", "session", ownSession, null, null, NOW);

        try (var fill = connection.prepareStatement("""
                insert into learning.review_logs (card_id, learner_id, reviewed_at, grade, state_before, context)
                select ?, ?, ? + n * interval '1 second', 'good', 'learning', 'deck' from generate_series(1, 599) n
                """)) {
            fill.setObject(1, card.id());
            fill.setObject(2, LEARNER);
            fill.setObject(3, CardRules.utc(NOW.minus(Duration.ofHours(1))));
            fill.executeUpdate();
        }
        assertEquals(409, status(() -> CardStore.review(connection, LEARNER, card.id(), "good", "deck", null, null, null,
                NOW.plus(Duration.ofMinutes(2)))), "601e révision du jour");
        CardStore.Reviewed tomorrow = CardStore.review(connection, LEARNER, card.id(), "good", "deck", null, null, null,
                Instant.parse("2026-11-25T23:05:00Z"));
        assertEquals("learning", tomorrow.card().state(), "le lendemain à Paris (0 h 05), le débit repart");

        // Journal conservé 12 mois.
        try (var old = connection.prepareStatement("""
                insert into learning.review_logs (card_id, learner_id, reviewed_at, grade, state_before, context)
                values (?, ?, ?, 'good', 'review', 'deck')
                """)) {
            old.setObject(1, card.id());
            old.setObject(2, LEARNER);
            old.setObject(3, CardRules.utc(NOW.minus(Duration.ofDays(400))));
            old.executeUpdate();
        }
        int before = logs(LEARNER);
        CardStore.review(connection, LEARNER, card.id(), "good", "deck", null, null, null, Instant.parse("2026-11-26T09:00:00Z"));
        assertEquals(before, logs(LEARNER), "une révision ajoutée, la révision de plus de 12 mois purgée");
    }

    @Test
    void reglagesDeLEleve() throws SQLException {
        assertNull(CardStore.settings(connection, LEARNER));
        Settings saved = CardStore.saveSettings(connection, LEARNER, new Settings(25, 150, List.of("meaning", "recall")));
        assertEquals(new Settings(25, 150, List.of("meaning", "recall")), saved);
        CardStore.saveSettings(connection, LEARNER, new Settings(0, 20, List.of("gender")));
        assertEquals(new Settings(0, 20, List.of("gender")), CardStore.settings(connection, LEARNER));
        // EVO-124 : réglages personnels enregistrés et relus tels quels.
        Settings personal = new Settings(12, 90, List.of("meaning"), 15, "level", "mixed", "random", 0.85, false, 7,
                false, false);
        assertEquals(personal, CardStore.saveSettings(connection, LEARNER, personal));
        assertEquals(personal, CardStore.settings(connection, LEARNER));
    }

    /**
     * EVO-124 : une carte SM-2 en révision, posée en SQL comme les cartes existantes, reste valide ; sa conversion pose
     * stability et difficulty sans toucher l'échéance ; sa révision FSRS est notée au journal.
     */
    @Test
    void conversionFsrsSansChangerLEcheance() throws SQLException {
        CardRow card = find(create(LEARNER, lexicon("A1/a1-hallo/hallo", "meaning")), "A1/a1-hallo/hallo", "meaning");
        java.time.OffsetDateTime due = CardRules.dayStart(LocalDate.of(2026, 11, 28));
        try (var update = connection.prepareStatement("""
                update learning.review_cards set state = 'review', interval_days = 6, ease = 2.30, reps = 3, due_at = ?,
                    last_reviewed_at = ? where id = ?
                """)) {
            update.setObject(1, due);
            update.setObject(2, CardRules.utc(NOW.minus(Duration.ofDays(6))));
            update.setObject(3, card.id());
            update.executeUpdate();
        }
        CardRow stored = find(CardStore.cards(connection, LEARNER, "de"), "A1/a1-hallo/hallo", "meaning");
        assertEquals(CardRules.SM2, stored.scheduler());
        assertNull(stored.stability());
        CardRow converted = CardStore.convert(connection, LEARNER, List.of(stored)).get(0);
        CardRow reread = find(CardStore.cards(connection, LEARNER, "de"), "A1/a1-hallo/hallo", "meaning");
        assertEquals(CardRules.FSRS, reread.scheduler());
        assertEquals(due.toInstant(), reread.dueAt().toInstant(), "échéance inchangée");
        assertEquals(6.0, reread.stability(), 1e-9);
        assertEquals(converted.memory(), reread.memory());
        assertEquals(reread, CardStore.convert(connection, LEARNER, List.of(reread)).get(0), "conversion idempotente");
        CardStore.Reviewed reviewed = CardStore.review(connection, LEARNER, card.id(), "good", "deck", null, 4000, null, NOW,
                CardRules.FSRS);
        assertEquals(CardRules.REVIEW, reviewed.card().state());
        assertTrue(reviewed.card().stability() > 6, "réussite : stabilité accrue");
        try (var query = connection.prepareStatement(
                "select scheduler, stability_after, retrievability from learning.review_logs where card_id = ?")) {
            query.setObject(1, card.id());
            try (var rows = query.executeQuery()) {
                assertTrue(rows.next());
                assertEquals(CardRules.FSRS, rows.getString(1));
                assertTrue(rows.getBigDecimal(2).doubleValue() > 6);
                assertTrue(rows.getBigDecimal(3).doubleValue() > 0 && rows.getBigDecimal(3).doubleValue() <= 1);
            }
        }
        // Nouvelle carte née en FSRS : valide sans mémoire tant qu'elle est nouvelle.
        List<CardRow> born = CardStore.apply(connection, LEARNER, "de",
                new Reconciliation(List.of(lexicon("A1/a1-hallo/tschuess", "meaning")), List.of(), List.of()), CardRules.FSRS);
        assertEquals(CardRules.FSRS, find(born, "A1/a1-hallo/tschuess", "meaning").scheduler());
    }

    @Test
    void modulesCommencesEtRevisionDeModule() throws SQLException {
        UUID enrollment = enrollment(LEARNER);
        UUID lessonSession = session(enrollment, LEARNER, 1, "a1-hallo");
        activity(lessonSession, "hallo-lecon", "lesson", 1, null, null);
        activity(lessonSession, "ajout-wohnen", "lesson", 2, VERSION, "wohnen-lecon");
        activity(lessonSession, "hallo-exercice", "exercise", 3, null, null);
        progress(lessonSession, enrollment, "hallo-lecon", true);
        progress(lessonSession, enrollment, "ajout-wohnen", true);
        progress(lessonSession, enrollment, "hallo-exercice", false);
        UUID reviewSession = session(enrollment, LEARNER, 2, "a1-hallo");
        activity(reviewSession, "revision-a1-hallo", "review", 1, null, null);
        progress(reviewSession, enrollment, "revision-a1-hallo", true);

        List<CardStore.StartedActivity> started = CardStore.started(connection, LEARNER);
        assertEquals(2, started.size(), "activités terminées seulement, révisions exclues");
        assertTrue(started.contains(new CardStore.StartedActivity(VERSION, "hallo-lecon", null, null)));
        assertTrue(started.contains(new CardStore.StartedActivity(VERSION, "ajout-wohnen", VERSION, "wohnen-lecon")));

        CardStore.Revision revision = CardStore.revision(connection, reviewSession);
        assertEquals(new CardStore.Revision(LEARNER, "A1", List.of("a1-hallo")), revision);
        assertEquals(List.of("a1-hallo"), CardStore.revision(connection, lessonSession).moduleIds(),
                "sans créneau de révision : le module de la séance");
        assertNull(CardStore.revision(connection, UUID.randomUUID()));
        assertEquals(List.of(new CardStore.Enrollment("A1", VERSION)),
                CardStore.snapshot(connection, LEARNER, "de", NOW).enrollments());
    }

    // --- Données de parcours --------------------------------------------------------------------------------------

    private UUID session(UUID learner, String moduleId) throws SQLException {
        return session(enrollment(learner), learner, 1, moduleId);
    }

    private UUID enrollment(UUID learner) throws SQLException {
        try (var insert = connection.prepareStatement("""
                insert into learning.enrollments (learner_id, level_code, track_version_id, track_version_number, assigned_by)
                values (?, 'A1', ?, 1, ?) returning id
                """)) {
            insert.setObject(1, learner);
            insert.setObject(2, VERSION);
            insert.setObject(3, learner);
            try (var rows = insert.executeQuery()) {
                rows.next();
                return rows.getObject(1, UUID.class);
            }
        }
    }

    private UUID session(UUID enrollment, UUID learner, int position, String moduleId) throws SQLException {
        try (var insert = connection.prepareStatement("""
                insert into learning.sessions (enrollment_id, learner_id, position, module_id, title, due_at)
                values (?, ?, ?, ?, 'Séance', now()) returning id
                """)) {
            insert.setObject(1, enrollment);
            insert.setObject(2, learner);
            insert.setInt(3, position);
            insert.setString(4, moduleId);
            try (var rows = insert.executeQuery()) {
                rows.next();
                return rows.getObject(1, UUID.class);
            }
        }
    }

    private void activity(UUID session, String activityId, String kind, int position, UUID sourceVersion,
                          String sourceActivity) throws SQLException {
        try (var insert = connection.prepareStatement("""
                insert into learning.session_activities (session_id, activity_id, position, kind, title, estimated_minutes,
                    source_version_id, source_activity_id) values (?, ?, ?, ?, 'Activité', 10, ?, ?)
                """)) {
            insert.setObject(1, session);
            insert.setString(2, activityId);
            insert.setInt(3, position);
            insert.setString(4, kind);
            insert.setObject(5, sourceVersion);
            insert.setString(6, sourceActivity);
            insert.executeUpdate();
        }
    }

    private void progress(UUID session, UUID enrollment, String activityId, boolean completed) throws SQLException {
        try (var insert = connection.prepareStatement("""
                insert into learning.activity_progress (session_id, activity_id, learner_id, enrollment_id, completed_at)
                values (?, ?, ?, ?, case when ? then now() else null end)
                """)) {
            insert.setObject(1, session);
            insert.setString(2, activityId);
            insert.setObject(3, LEARNER);
            insert.setObject(4, enrollment);
            insert.setBoolean(5, completed);
            insert.executeUpdate();
        }
    }
}
