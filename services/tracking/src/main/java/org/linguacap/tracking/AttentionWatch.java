package org.linguacap.tracking;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.agroal.api.AgroalDataSource;
import jakarta.annotation.PreDestroy;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.sql.Connection;
import java.sql.SQLException;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import org.jboss.logging.Logger;
import org.linguacap.common.IdentityClient;
import org.linguacap.common.Parallel;
import org.linguacap.common.Permissions;

/**
 * « À traiter » annoncés sur l'appareil (EVO-138) : chaque nouvel élément de la cloche d'un administrateur ou d'un
 * professeur (corrections, copies d'examen de passage, signalements, retours des testeurs, avis, contenus mal notés,
 * suppressions de compte, mineurs, pièces d'identité, certificats de langue, demandes « Devenir professeur ») part une
 * fois, à qui a le droit de le traiter, hors connexion. Règles dans {@link PushRules#watched}, {@link PushRules#added} et
 * {@link PushRules#attention}.
 *
 * <p>Les comptes viennent des mêmes sources et des mêmes droits que la cloche ({@link NotificationResource#summary}) :
 * <ul>
 *   <li>à chaque lecture de la cloche, ce que la personne voit devient son point de départ ({@link #remember}) : rien de
 *   ce qu'elle a déjà vu n'est annoncé ;</li>
 *   <li>hors connexion, un relevé ({@link #sweep}) relit les comptes du personnel qui a un appareil (Évaluations,
 *   Identités pour l'administration, comptes du Suivi) et met en file une annonce par genre en hausse, regroupée ensuite
 *   comme les autres envois. Relevé demandé après un import d'événements, après une action dans l'interface
 *   ({@code POST /notifications/push/dispatch}) et par le traitement périodique ; 20 secondes au moins entre deux relevés
 *   d'une instance (une demande arrivée entre-temps en relance un à la fin du délai), 20 secondes au moins entre deux
 *   relevés d'un même compte.</li>
 * </ul>
 * Au mieux : une source injoignable laisse son compte tel quel (relu au relevé suivant). Limite : un élément traité et un
 * nouveau entre deux relevés se compensent (compte inchangé) ; le point du jour du personnel les rappelle.
 */
@ApplicationScoped
class AttentionWatch {
    private static final Logger LOG = Logger.getLogger(AttentionWatch.class);
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final TypeReference<Map<String, Integer>> COUNTS = new TypeReference<>() {};
    /** Délai minimal entre deux relevés d'une instance, et entre deux relevés d'un même compte. */
    static final Duration GAP = Duration.ofSeconds(20);
    /** Comptes relevés au plus par passage, et appels en parallèle. */
    static final int MAX_USERS = 200;
    static final int PARALLEL = 8;

    @Inject AgroalDataSource dataSource;
    @Inject AttentionClient attention;
    @Inject IdentityClient identities;
    @Inject Pushes pushes;

    private final ScheduledExecutorService executor = Executors.newSingleThreadScheduledExecutor(task -> {
        Thread thread = new Thread(task, "push-attention");
        thread.setDaemon(true);
        return thread;
    });
    private CompletableFuture<Void> running;
    private ScheduledFuture<?> trailing;
    private boolean again;
    private long lastStart;
    private boolean started;

    /** Compte du personnel à relever : identifiant et rôle vu par le Suivi. */
    record Candidate(UUID id, String role) {}

    // --- Déclenchement ------------------------------------------------------------------------------------------------

    /**
     * Relevé demandé (import d'événements, action dans l'interface) : aussitôt s'il n'y en a pas eu depuis 20 s, sinon à
     * la fin du délai ; un relevé en cours en enchaîne un autre. Sans envoi configuré (clés VAPID), aucun appareil ne
     * s'abonne : aucun compte à relever.
     */
    CompletableFuture<Void> request() {
        return request(false);
    }

    /** Relevé demandé, au plus {@code wait} d'attente (dans la requête : hors requête, Cloud Run ralentit le processeur). */
    void request(Duration wait, boolean force) {
        try {
            request(force).get(wait.toMillis(), TimeUnit.MILLISECONDS);
        } catch (TimeoutException | ExecutionException error) {
            // Le relevé continue ; le suivant ou le traitement périodique rattrape sinon.
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
        }
    }

    private CompletableFuture<Void> request(boolean force) {
        if (dataSource == null) return CompletableFuture.completedFuture(null);
        synchronized (this) {
            if (running != null) {
                again = true;
                return running;
            }
            long remaining = GAP.toNanos() - (System.nanoTime() - lastStart);
            if (!force && started && remaining > 0) {
                if (trailing == null) {
                    trailing = executor.schedule(() -> {
                        synchronized (this) {
                            trailing = null;
                        }
                        request(false);
                    }, remaining, TimeUnit.NANOSECONDS);
                }
                return CompletableFuture.completedFuture(null);
            }
            started = true;
            lastStart = System.nanoTime();
            again = false;
            CompletableFuture<Void> next = new CompletableFuture<>();
            running = next;
            executor.execute(() -> {
                try {
                    int queued = sweep(OffsetDateTime.now());
                    if (queued > 0 && pushes != null) pushes.dispatch();
                } catch (RuntimeException error) {
                    LOG.warnf("Attention sweep failed: %s", error.getClass().getSimpleName());
                } finally {
                    boolean more;
                    synchronized (this) {
                        running = null;
                        more = again;
                        again = false;
                    }
                    next.complete(null);
                    if (more) request(false);
                }
            });
            return next;
        }
    }

    @PreDestroy
    void stop() {
        executor.shutdownNow();
    }

    // --- Relevé -------------------------------------------------------------------------------------------------------

    /**
     * Relevé hors connexion : comptes du personnel qui ont un appareil, pas connectés, pas relevés depuis 20 s ; comptes
     * lus chez leurs sources (en parallèle, 2 s par source) ; annonces mises en file. Renvoie le nombre d'éléments en file.
     */
    int sweep(OffsetDateTime now) {
        List<Candidate> candidates = transaction(connection -> candidates(connection, now));
        if (candidates.isEmpty()) return 0;
        List<Map<String, Integer>> counts = Parallel.map(candidates, this::counts, PARALLEL);
        Map<UUID, Map<String, Integer>> current = new LinkedHashMap<>();
        for (int index = 0; index < candidates.size(); index++) {
            current.put(candidates.get(index).id(), counts.get(index) == null ? Map.of() : counts.get(index));
        }
        int queued = transaction(connection -> record(connection, current, now));
        if (queued > 0) LOG.infof("Attention sweep: %d new items announced", queued);
        return queued;
    }

    /**
     * Personnel (professeur, équipe, administration) qui a un appareil, sans relevé depuis {@link #GAP} et pas connecté en
     * ce moment (sa cloche lui montre déjà tout).
     */
    static List<Candidate> candidates(Connection connection, OffsetDateTime now) throws SQLException {
        List<Candidate> candidates = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select p.id, p.role from tracking.people p
                where p.role in ('teacher', 'staff', 'admin')
                  and exists (select 1 from tracking.push_subscriptions s where s.user_id = p.id)
                  and not exists (select 1 from tracking.push_attention a where a.user_id = p.id and a.checked_at > ?)
                order by p.id limit ?
                """)) {
            query.setObject(1, now.minus(GAP));
            query.setInt(2, MAX_USERS);
            try (var rows = query.executeQuery()) {
                while (rows.next()) candidates.add(new Candidate(rows.getObject(1, UUID.class), rows.getString(2)));
            }
        }
        if (candidates.isEmpty()) return candidates;
        Set<UUID> ids = new LinkedHashSet<>();
        for (Candidate candidate : candidates) ids.add(candidate.id());
        Set<UUID> connected = Pushes.connected(connection, ids, now);
        candidates.removeIf(candidate -> connected.contains(candidate.id()));
        return candidates;
    }

    /**
     * Comptes suivis d'un compte du personnel, avec ses droits : administration, Évaluations et Identités pour son compte
     * puis les comptes du Suivi ; professeur et équipe, leur profil (permissions Correction et Catalogue) puis Évaluations
     * et les signalements s'ils en ont le droit. null si son profil est illisible (relu au relevé suivant).
     */
    Map<String, Integer> counts(Candidate candidate) {
        UUID id = candidate.id();
        try {
            if (ExchangeRules.ADMIN.equals(candidate.role())) {
                long deadline = System.nanoTime() + AttentionClient.TIMEOUT.toNanos();
                CompletableFuture<JsonNode> corrections = attention.corrections(id, "");
                CompletableFuture<JsonNode> accounts = attention.accounts(id, "");
                // EVO-160 : mots signalés à relire, chez Apprentissage (droit « Quiz LinguaKlar »).
                CompletableFuture<JsonNode> learning = attention.contracts(id, "");
                JsonNode correctionsBody = AttentionClient.await(corrections, deadline, "assessment");
                JsonNode accountsBody = AttentionClient.await(accounts, deadline, "identity");
                JsonNode learningBody = AttentionClient.await(learning, deadline, "learning");
                Integer words = PushRules.wordReports(learningBody);
                return read(connection -> {
                    TestStore.Todo tests = TestStore.todo(connection);
                    FeedbackStore.Todo feedback = FeedbackStore.todo(connection);
                    int reports = ReportStore.todo(connection, new ReportRules.Viewer(id, ExchangeRules.ADMIN, false));
                    return PushRules.watched(correctionsBody, accountsBody, reports, tests.feedback() + tests.reviews(),
                            feedback.fresh(), feedback.lowRated(), words);
                });
            }
            JsonNode me = identities.current(id);
            String role = me.path("role").asText("");
            if (!ExchangeRules.STAFF_ROLES.contains(role)) return Map.of();
            boolean correction = Permissions.has(me, Permissions.CORRECTION);
            boolean catalogue = Permissions.has(me, Permissions.CATALOGUE);
            JsonNode correctionsBody = ExchangeRules.TEACHER.equals(role) || ExchangeRules.ADMIN.equals(role) || correction
                    ? AttentionClient.await(attention.corrections(id, ""),
                            System.nanoTime() + AttentionClient.TIMEOUT.toNanos(), "assessment")
                    : null;
            ReportRules.Viewer viewer = new ReportRules.Viewer(id, role, catalogue);
            Integer reports = viewer.handler() ? read(connection -> ReportStore.todo(connection, viewer)) : null;
            return PushRules.watched(correctionsBody, null, reports, null, null, null);
        } catch (RuntimeException error) {
            LOG.debugf("Attention counts unavailable for one account: %s", error.getClass().getSimpleName());
            return null;
        }
    }

    /**
     * Compare les comptes relevés au dernier compte connu de chacun (sous verrou), met en file une annonce par genre en
     * hausse (pour qui a un appareil), puis garde les nouveaux comptes et l'heure du relevé. Renvoie le nombre d'éléments
     * mis en file.
     */
    static int record(Connection connection, Map<UUID, Map<String, Integer>> current, OffsetDateTime now)
            throws SQLException {
        if (current.isEmpty()) return 0;
        Map<UUID, Map<String, Integer>> previous = new LinkedHashMap<>();
        try (var query = connection.prepareStatement(
                "select user_id, counts::text from tracking.push_attention where user_id = any(?) for update")) {
            query.setArray(1, connection.createArrayOf("uuid", current.keySet().toArray()));
            try (var rows = query.executeQuery()) {
                while (rows.next()) previous.put(rows.getObject(1, UUID.class), parse(rows.getString(2)));
            }
        }
        List<PushRules.Todo> todos = new ArrayList<>();
        for (Map.Entry<UUID, Map<String, Integer>> entry : current.entrySet()) {
            Map<String, Integer> added = PushRules.added(previous.get(entry.getKey()), entry.getValue());
            for (Map.Entry<String, Integer> item : added.entrySet()) {
                PushRules.Todo todo = PushRules.attention(entry.getKey(), item.getKey(), item.getValue());
                if (todo != null) todos.add(todo);
            }
        }
        int queued = Pushes.queueTodo(connection, todos);
        try (var upsert = connection.prepareStatement("""
                insert into tracking.push_attention as pa (user_id, counts, checked_at) values (?, ?::jsonb, ?)
                on conflict (user_id) do update set counts = pa.counts || excluded.counts,
                    checked_at = excluded.checked_at, updated_at = now()
                """)) {
            for (Map.Entry<UUID, Map<String, Integer>> entry : current.entrySet()) {
                upsert.setObject(1, entry.getKey());
                upsert.setString(2, json(entry.getValue()));
                upsert.setObject(3, now);
                upsert.addBatch();
            }
            upsert.executeBatch();
        }
        return queued;
    }

    /**
     * Ce que la personne voit dans sa cloche devient son point de départ (lecture du résumé) : rien de ce qu'elle a déjà
     * vu ne lui sera annoncé. Écrit seulement si un compte a changé.
     */
    static void remember(Connection connection, UUID userId, Map<String, Integer> counts) throws SQLException {
        if (counts == null || counts.isEmpty()) return;
        try (var upsert = connection.prepareStatement("""
                insert into tracking.push_attention as pa (user_id, counts) values (?, ?::jsonb)
                on conflict (user_id) do update set counts = pa.counts || excluded.counts, updated_at = now()
                where not (pa.counts @> excluded.counts)
                """)) {
            upsert.setObject(1, userId);
            upsert.setString(2, json(counts));
            upsert.executeUpdate();
        }
    }

    /** {@link #remember} hors transaction, au mieux : une erreur n'empêche jamais la lecture de la cloche. */
    void remember(UUID userId, Map<String, Integer> counts) {
        if (counts == null || counts.isEmpty() || dataSource == null) return;
        try (Connection connection = dataSource.getConnection()) {
            remember(connection, userId, counts);
        } catch (SQLException error) {
            LOG.debugf("Attention baseline not saved (SQLSTATE %s)", error.getSQLState());
        }
    }

    static Map<String, Integer> parse(String json) {
        if (json == null || json.isBlank()) return new LinkedHashMap<>();
        try {
            Map<String, Integer> counts = JSON.readValue(json, COUNTS);
            return counts == null ? new LinkedHashMap<>() : new LinkedHashMap<>(counts);
        } catch (JsonProcessingException error) {
            return new LinkedHashMap<>();
        }
    }

    static String json(Map<String, Integer> counts) {
        try {
            return JSON.writeValueAsString(counts == null ? Map.of() : counts);
        } catch (JsonProcessingException error) {
            return "{}";
        }
    }

    // --- Base ---------------------------------------------------------------------------------------------------------

    @FunctionalInterface
    interface SqlWork<T> {
        T run(Connection connection) throws SQLException;
    }

    private <T> T read(SqlWork<T> work) {
        try (Connection connection = dataSource.getConnection()) {
            return work.run(connection);
        } catch (SQLException error) {
            throw new IllegalStateException("SQLSTATE " + error.getSQLState(), error);
        }
    }

    private <T> T transaction(SqlWork<T> work) {
        try (Connection connection = dataSource.getConnection()) {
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
            throw new IllegalStateException("SQLSTATE " + error.getSQLState(), error);
        }
    }
}
