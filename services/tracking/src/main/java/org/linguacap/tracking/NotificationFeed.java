package org.linguacap.tracking;

import com.fasterxml.jackson.databind.JsonNode;
import io.agroal.api.AgroalDataSource;
import jakarta.annotation.PreDestroy;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.ws.rs.WebApplicationException;
import java.sql.Connection;
import java.sql.SQLException;
import java.sql.Savepoint;
import java.time.Duration;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicReference;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.linguacap.common.HttpError;
import org.linguacap.common.Outbox;
import org.linguacap.common.ServiceClient;
import org.linguacap.tracking.TrackingSync.Event;

/**
 * Import des avis (EVO-011) : faits passés tirés des tables de sortie d'Identités, d'Apprentissage et d'Évaluations,
 * avec des curseurs propres ({@code tracking.notification_cursors}, indépendants de {@code tracking.checkpoints} : les
 * projections du Suivi ne changent pas), un avis par destinataire et par événement.
 *
 * <ul>
 *   <li><b>À la lecture</b> ({@code GET /notifications/summary} et {@code GET /notifications}) : un passage si le dernier
 *   date de plus de 10 s, un seul à la fois (verrou consultatif {@code pg_try_advisory_xact_lock}), 200 événements par
 *   producteur ; la lecture l'attend au plus un court instant, le passage continue sinon en arrière-plan.</li>
 *   <li><b>Par le traitement</b> ({@code jobs/sync}, {@code jobs/notifications}) : passages successifs jusqu'au bout des
 *   tables de sortie, puis purge des avis de plus de 90 jours.</li>
 * </ul>
 * Les événements d'Identités tiennent à jour l'équipe de chaque élève ({@code tracking.learner_contacts}) : destinataires
 * des avis sans appel à Identités. Aucun avis pour un événement antérieur à la mise en service des curseurs ; un
 * producteur injoignable garde son curseur (failures, last_error) et le passage suivant reprend sans perte ni doublon.
 */
@ApplicationScoped
class NotificationFeed {
    private static final Logger LOG = Logger.getLogger(NotificationFeed.class);
    static final Duration FRESH = Duration.ofSeconds(10);
    static final int PAGE = Outbox.MAX_BATCH;
    static final int JOB_PASSES = 20;
    static final List<String> PRODUCERS = List.of("identity", "learning", "assessment");
    static final String LOCK_KEY = "tracking.notification_feed";
    /**
     * Causes d'un planning recalculé qui ne créent pas d'avis de planning : la décision sur un contrat (l'avis du contrat
     * suffit) et une action de l'équipe sur le parcours (séance modifiée, cours ou ressource ajoutés : leur avis suffit).
     */
    static final Set<String> SILENT_PLAN_CAUSES = Set.of("contract", "adjustment");
    private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("MMMM yyyy", Locale.FRENCH);

    @Inject AgroalDataSource dataSource;
    @Inject ServiceClient services;

    @ConfigProperty(name = "lingua.services.identity") String identityUrl;
    @ConfigProperty(name = "lingua.services.learning") String learningUrl;
    @ConfigProperty(name = "lingua.services.assessment") String assessmentUrl;
    @ConfigProperty(name = "lingua.services.catalogue") String catalogueUrl;

    private final ExecutorService executor = Executors.newVirtualThreadPerTaskExecutor();
    private final AtomicReference<CompletableFuture<Result>> running = new AtomicReference<>();

    /** Passage : busy (un autre import tenait le verrou), événements lus, avis créés, lot plein (suite au passage suivant). */
    public record Result(boolean busy, int imported, int created, boolean more, Map<String, String> errors) {
        static final Result BUSY = new Result(true, 0, 0, false, Map.of());
    }

    /** Lot d'événements d'un producteur après un curseur (forme de {@code $defs.page} du schéma des événements). */
    @FunctionalInterface
    interface Source {
        JsonNode page(String producer, Outbox.Cursor from, int limit);
    }

    /** Structure d'une version publiée ou retirée (titres des activités), ou null si elle est illisible. */
    @FunctionalInterface
    interface Tracks {
        JsonNode track(UUID versionId);
    }

    /** Noms des personnes et titres des activités pour rédiger un avis (null si inconnus). */
    interface Lookup {
        String name(UUID id);

        String title(UUID versionId, String activityId);
    }

    /** Équipe d'un élève tirée des événements d'Identités. */
    record Contacts(UUID teacherId, UUID reviewerId) {
        static final Contacts NONE = new Contacts(null, null);
    }

    /** Avis à créer pour un destinataire. */
    record Avis(UUID recipientId, String kind, String title, String body, String link, UUID learnerId) {}

    // --- Déclenchement ------------------------------------------------------------------------------------------

    /**
     * Import à la lecture : rien si chaque producteur a été lu il y a moins de 10 s ; sinon un passage (un seul à la fois
     * dans l'instance, et entre instances par le verrou consultatif), attendu au plus {@code wait}.
     */
    void refresh(Duration wait) {
        CompletableFuture<Result> task = running.get();
        if (task == null || task.isDone()) {
            if (fresh()) return;
            CompletableFuture<Result> next = new CompletableFuture<>();
            if (running.compareAndSet(task, next)) {
                executor.execute(() -> {
                    try {
                        next.complete(pass(true));
                    } catch (RuntimeException error) {
                        next.completeExceptionally(error);
                    }
                });
                task = next;
            } else {
                task = running.get();
            }
        }
        try {
            if (task != null) task.get(wait.toMillis(), TimeUnit.MILLISECONDS);
        } catch (TimeoutException | ExecutionException error) {
            // La lecture sert les avis déjà importés ; le passage continue ou sera relancé à la lecture suivante.
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
        }
    }

    /** Traitement (jobs/sync, jobs/notifications) : passages jusqu'au bout des tables de sortie, puis purge à 90 jours. */
    Result runJob() {
        int imported = 0;
        int created = 0;
        boolean more = false;
        Map<String, String> errors = new LinkedHashMap<>();
        for (int round = 0; round < JOB_PASSES; round++) {
            Result result = pass(false);
            imported += result.imported();
            created += result.created();
            errors.putAll(result.errors());
            more = result.more();
            if (!more || !result.errors().isEmpty()) break;
        }
        purge();
        return new Result(false, imported, created, more, errors);
    }

    /**
     * Un passage dans une transaction. À la lecture ({@code onlyStale}), le verrou est tenté (un autre import en cours :
     * rien) et seuls les producteurs lus il y a plus de 10 s le sont ; le traitement attend le verrou et lit tout.
     */
    Result pass(boolean onlyStale) {
        try (Connection connection = dataSource.getConnection()) {
            connection.setAutoCommit(false);
            try {
                if (onlyStale ? !tryLock(connection) : !waitLock(connection)) {
                    connection.rollback();
                    return Result.BUSY;
                }
                Result result = pass(connection, this::page, this::track, onlyStale);
                connection.commit();
                return result;
            } catch (SQLException | RuntimeException error) {
                connection.rollback();
                throw error;
            } finally {
                connection.setAutoCommit(true);
            }
        } catch (SQLException error) {
            LOG.errorf("Notification import failed (SQLSTATE %s)", error.getSQLState());
            throw HttpError.unavailable("L’import des avis est temporairement indisponible.");
        }
    }

    /** Chaque producteur a-t-il été lu il y a moins de 10 s ? (en cas de doute : oui, la lecture n'attend rien) */
    private boolean fresh() {
        try (Connection connection = dataSource.getConnection();
             var query = connection.prepareStatement("""
                     select coalesce(bool_and(pulled_at is not null and pulled_at > now() - interval '10 seconds'), true)
                     from tracking.notification_cursors
                     """);
             var rows = query.executeQuery()) {
            rows.next();
            return rows.getBoolean(1);
        } catch (SQLException error) {
            return true;
        }
    }

    private void purge() {
        try (Connection connection = dataSource.getConnection();
             var delete = connection.prepareStatement(
                     "delete from tracking.notifications where created_at < now() - interval '90 days'")) {
            int purged = delete.executeUpdate();
            if (purged > 0) LOG.infof("Purged %d notifications older than 90 days", purged);
        } catch (SQLException error) {
            LOG.warnf("Notification purge failed (SQLSTATE %s)", error.getSQLState());
        }
    }

    private JsonNode page(String producer, Outbox.Cursor from, int limit) {
        String base = switch (producer) {
            case "identity" -> identityUrl;
            case "learning" -> learningUrl;
            default -> assessmentUrl;
        };
        String path = switch (producer) {
            case "identity" -> "/v1/internal/identity/events";
            case "learning" -> "/v1/internal/learning/events";
            default -> "/v1/internal/assessments/events";
        };
        return services.request(base, pagePath(path, from, limit), "GET", TrackingSync.SYSTEM, null);
    }

    static String pagePath(String path, Outbox.Cursor from, int limit) {
        return path + "?cursor=" + from + "&after=" + from.sequence() + "&limit=" + limit;
    }

    private JsonNode track(UUID versionId) {
        try {
            return services.request(catalogueUrl, "/v1/internal/tracks/" + versionId, "GET", TrackingSync.SYSTEM, null);
        } catch (WebApplicationException error) {
            return null;
        }
    }

    static boolean tryLock(Connection connection) throws SQLException {
        try (var lock = connection.prepareStatement("select pg_try_advisory_xact_lock(hashtextextended(?, 0))")) {
            lock.setString(1, LOCK_KEY);
            try (var rows = lock.executeQuery()) {
                rows.next();
                return rows.getBoolean(1);
            }
        }
    }

    private static boolean waitLock(Connection connection) throws SQLException {
        ExchangeStore.lock(connection, LOCK_KEY);
        return true;
    }

    // --- Passage ------------------------------------------------------------------------------------------------

    /**
     * Passage dans la transaction de {@code connection}, verrou déjà pris : pour chaque producteur (Identités d'abord,
     * pour que l'équipe des élèves soit à jour), lecture d'un lot après son curseur, mise à jour de l'équipe des élèves,
     * création des avis des événements postérieurs à la mise en service, avance du curseur. Un producteur en échec est
     * annulé seul (point de sauvegarde) et noté. Si Identités a encore des événements à lire ou ne répond pas, Apprentissage et
     * Évaluations attendent le passage suivant (un destinataire n'est jamais choisi sur une équipe en retard).
     */
    static Result pass(Connection connection, Source source, Tracks tracks, boolean onlyStale) throws SQLException {
        int imported = 0;
        int created = 0;
        boolean more = false;
        boolean contactsBehind = false;
        Map<String, String> errors = new LinkedHashMap<>();
        DbLookup lookup = new DbLookup(connection, tracks);
        for (String producer : PRODUCERS) {
            Outbox.Cursor from;
            OffsetDateTime since;
            boolean fresh;
            try (var query = connection.prepareStatement("""
                    select last_tx, last_sequence, created_at,
                           pulled_at is not null and pulled_at > now() - interval '10 seconds' as fresh
                    from tracking.notification_cursors where producer = ? for update
                    """)) {
                query.setString(1, producer);
                try (var rows = query.executeQuery()) {
                    if (!rows.next()) continue;
                    from = new Outbox.Cursor(rows.getLong("last_tx"), rows.getLong("last_sequence"));
                    since = rows.getObject("created_at", OffsetDateTime.class);
                    fresh = rows.getBoolean("fresh");
                }
            }
            if (onlyStale && fresh) continue;
            if (contactsBehind) {
                more = true;
                continue;
            }
            Savepoint savepoint = connection.setSavepoint();
            try {
                JsonNode page = source.page(producer, from, PAGE);
                JsonNode items = page == null ? null : page.path("items");
                if (items == null || !items.isArray()) throw new IllegalStateException("Lot d’événements illisible");
                Outbox.Cursor next = TrackingSync.nextCursor(from, page);
                for (JsonNode item : items) {
                    Event event = event(item.path("event"));
                    imported++;
                    if ("identity".equals(producer)) updateContacts(connection, event);
                    if (event.occurredAt().isBefore(since)) continue;
                    List<Avis> avis = avis(event, contacts(connection, event.learnerId()), lookup);
                    created += insert(connection, event, avis);
                }
                try (var update = connection.prepareStatement("""
                        update tracking.notification_cursors
                        set last_sequence = case when (last_tx, last_sequence) < (?, ?) then ? else last_sequence end,
                            last_tx = greatest(last_tx, ?), pulled_at = now(), failures = 0, last_error = null
                        where producer = ?
                        """)) {
                    update.setLong(1, next.tx());
                    update.setLong(2, next.sequence());
                    update.setLong(3, next.sequence());
                    update.setLong(4, next.tx());
                    update.setString(5, producer);
                    update.executeUpdate();
                }
                connection.releaseSavepoint(savepoint);
                boolean full = items.size() >= PAGE;
                more |= full;
                if ("identity".equals(producer) && full) contactsBehind = true;
            } catch (SQLException | RuntimeException error) {
                connection.rollback(savepoint);
                String message = error instanceof WebApplicationException web ? "HTTP " + web.getResponse().getStatus()
                        : error.getClass().getSimpleName();
                errors.put(producer, message);
                try (var update = connection.prepareStatement("""
                        update tracking.notification_cursors set failures = failures + 1, last_error = ?, pulled_at = now()
                        where producer = ?
                        """)) {
                    update.setString(1, message);
                    update.setString(2, producer);
                    update.executeUpdate();
                }
                LOG.warnf("Notification import from %s failed: %s", producer, message);
                if ("identity".equals(producer)) contactsBehind = true;
            }
        }
        return new Result(false, imported, created, more, errors);
    }

    static Event event(JsonNode envelope) {
        UUID id = UUID.fromString(envelope.path("eventId").asText());
        UUID learnerId = envelope.hasNonNull("learnerId") ? UUID.fromString(envelope.path("learnerId").asText()) : null;
        return new Event(id, envelope.path("type").asText(), OffsetDateTime.parse(envelope.path("occurredAt").asText()),
                learnerId, envelope.path("data"));
    }

    /** Équipe d'un élève d'après les événements d'Identités : activation, professeur référent, correcteur désigné. */
    static void updateContacts(Connection connection, Event event) throws SQLException {
        UUID learnerId = event.learnerId();
        if (learnerId == null) return;
        JsonNode data = event.data();
        String sql = switch (event.type()) {
            case "identity.account_activated" -> "learner".equals(data.path("role").asText()) ? """
                    insert into tracking.learner_contacts (learner_id, teacher_id) values (?, ?)
                    on conflict (learner_id) do update set teacher_id = excluded.teacher_id, updated_at = now()
                    """ : null;
            // Un professeur référent met fin au correcteur désigné (Identités fait de même).
            case "identity.teacher_assigned" -> """
                    insert into tracking.learner_contacts (learner_id, teacher_id) values (?, ?)
                    on conflict (learner_id) do update set teacher_id = excluded.teacher_id,
                        reviewer_id = case when excluded.teacher_id is null then learner_contacts.reviewer_id end,
                        updated_at = now()
                    """;
            case "identity.reviewer_assigned" -> """
                    insert into tracking.learner_contacts (learner_id, reviewer_id) values (?, ?)
                    on conflict (learner_id) do update set reviewer_id = excluded.reviewer_id, updated_at = now()
                    """;
            default -> null;
        };
        if (sql == null) return;
        String field = "identity.reviewer_assigned".equals(event.type()) ? "reviewerId" : "teacherId";
        try (var upsert = connection.prepareStatement(sql)) {
            upsert.setObject(1, learnerId);
            upsert.setObject(2, uuid(data.path(field)));
            upsert.executeUpdate();
        }
    }

    static Contacts contacts(Connection connection, UUID learnerId) throws SQLException {
        if (learnerId == null) return Contacts.NONE;
        try (var query = connection.prepareStatement(
                "select teacher_id, reviewer_id from tracking.learner_contacts where learner_id = ?")) {
            query.setObject(1, learnerId);
            try (var rows = query.executeQuery()) {
                return rows.next() ? new Contacts(rows.getObject(1, UUID.class), rows.getObject(2, UUID.class))
                        : Contacts.NONE;
            }
        }
    }

    /** Enregistre les avis d'un événement (un par destinataire, sans doublon au rejeu). */
    private static int insert(Connection connection, Event event, List<Avis> avis) throws SQLException {
        int created = 0;
        for (Avis item : avis) {
            try (var insert = connection.prepareStatement("""
                    insert into tracking.notifications (recipient_id, kind, title, body, link, learner_id, source_event_id)
                    values (?, ?, ?, ?, ?, ?, ?) on conflict (recipient_id, source_event_id) do nothing
                    """)) {
                insert.setObject(1, item.recipientId());
                insert.setString(2, item.kind());
                insert.setString(3, ExchangeRules.truncate(item.title(), 120));
                insert.setString(4, ExchangeRules.truncate(item.body() == null ? "" : item.body(), 300));
                insert.setString(5, item.link());
                insert.setObject(6, item.learnerId());
                insert.setObject(7, event.id());
                created += insert.executeUpdate();
            }
        }
        return created;
    }

    /** Noms (tracking.people) et titres d'activité (catalogue, une lecture par version et par passage). */
    private static final class DbLookup implements Lookup {
        private final Connection connection;
        private final Tracks tracks;
        private final Map<UUID, String> names = new HashMap<>();
        private final Map<UUID, JsonNode> versions = new HashMap<>();

        DbLookup(Connection connection, Tracks tracks) {
            this.connection = connection;
            this.tracks = tracks;
        }

        @Override
        public String name(UUID id) {
            if (id == null) return null;
            return names.computeIfAbsent(id, key -> {
                try {
                    ExchangeStore.Person person = ExchangeStore.people(connection, List.of(key)).get(key);
                    return person == null ? null : person.name();
                } catch (SQLException error) {
                    throw new IllegalStateException(error);
                }
            });
        }

        @Override
        public String title(UUID versionId, String activityId) {
            if (versionId == null || activityId == null) return null;
            JsonNode track = versions.computeIfAbsent(versionId, key -> {
                JsonNode found = tracks.track(key);
                return found == null ? com.fasterxml.jackson.databind.node.NullNode.getInstance() : found;
            });
            for (JsonNode module : track.path("modules")) {
                for (JsonNode activity : module.path("activities")) {
                    if (activityId.equals(activity.path("id").asText())) {
                        String title = activity.path("title").asText("").strip();
                        return title.isEmpty() ? null : title;
                    }
                }
            }
            return null;
        }
    }

    // --- Rédaction des avis (règles pures) ----------------------------------------------------------------------

    /**
     * Avis d'un événement, d'après l'équipe de l'élève. Genre {@code <catégorie>_<précision>} :
     * <ul>
     *   <li>planning ({@code plan_validated} d'une révision &gt; 1, sauf le recalcul d'une décision sur un contrat ou
     *   d'une action de l'équipe sur le parcours, {@code cause} « contract » ou « adjustment » ; {@code goal_paused},
     *   {@code goal_resumed}) : l'auteur
     *   ({@code actorId}) n'est pas l'élève → l'élève ; c'est l'élève accompagné → son professeur référent ; sans
     *   {@code actorId} (avant 1.14.0) → aucun avis ;</li>
     *   <li>path ({@code path_addition_created}, y compris une ressource du professeur ou un ajout à une séance ;
     *   {@code course_recommended}, cours proposé hors planning) : l'élève, si l'ajout ou la proposition n'est pas de
     *   lui ;</li>
     *   <li>planning ({@code path_adjusted}, EVO-014 : date, retrait, ordre ou note d'une séance) : l'élève, si la
     *   modification n'est pas de lui (la note n'est jamais citée) ;</li>
     *   <li>contract ({@code contract_accepted|rejected|withdrawn}) : l'auteur de la proposition, prévenu de la décision de
     *   l'autre partie (aucun avis pour sa propre décision) ;</li>
     *   <li>grading ({@code mission_reviewed}, {@code attempt_graded} corrigé par un humain) : l'élève ;</li>
     *   <li>assignment ({@code teacher_assigned}, {@code reviewer_assigned} ; {@code account_activated} d'une inscription
     *   validée avec un professeur référent, {@code source} « signup ») : l'élève et son nouveau titulaire.</li>
     * </ul>
     * Un avis n'est jamais adressé à l'auteur de l'action ({@code actorId}).
     */
    static List<Avis> avis(Event event, Contacts contacts, Lookup lookup) {
        UUID learner = event.learnerId();
        JsonNode data = event.data();
        if (learner == null || data == null) return List.of();
        List<Avis> avis = new ArrayList<>();
        switch (event.type()) {
            case "learning.plan_validated" -> {
                // Planning recalculé par un contrat ou une action de l'équipe sur le parcours : l'avis d'origine suffit.
                if (data.path("revision").asInt(0) > 1 && !SILENT_PLAN_CAUSES.contains(data.path("cause").asText("")))
                    planning(avis, learner, data, contacts, lookup, "updated");
            }
            case "learning.goal_paused" -> planning(avis, learner, data, contacts, lookup, "paused");
            case "learning.goal_resumed" -> planning(avis, learner, data, contacts, lookup, "resumed");
            case "learning.path_addition_created" -> addition(avis, learner, data, contacts, lookup);
            case "learning.path_adjusted" -> session(avis, learner, data, contacts);
            case "learning.course_recommended" -> recommended(avis, learner, data, contacts, lookup);
            case "learning.contract_accepted", "learning.contract_rejected", "learning.contract_withdrawn" ->
                    contract(avis, event.type().substring("learning.contract_".length()), learner, data, contacts, lookup);
            case "assessment.mission_reviewed" -> {
                if (!data.hasNonNull("reviewedAt")) break;
                UUID versionId = uuid(data.path("trackVersionId"));
                String activityId = data.path("activityId").asText(null);
                String title = lookup.title(versionId, activityId);
                String decision = "validated".equals(data.path("decision").asText()) ? "Mission validée"
                        : "to_redo".equals(data.path("decision").asText()) ? "Mission à reprendre" : "Retour disponible";
                String score = data.path("score").isIntegralNumber() && data.path("maxScore").isIntegralNumber()
                        ? " · " + data.path("score").asInt() + "/" + data.path("maxScore").asInt() : "";
                UUID sessionId = uuid(data.path("sessionId"));
                String link = sessionId != null ? "/espace/seance/" + sessionId
                        : versionId != null && activityId != null && activityId.matches("[a-z0-9]+(-[a-z0-9]+)*")
                        ? "/espace/bibliotheque/" + versionId + "/" + activityId : "/espace/bibliotheque";
                avis.add(new Avis(learner, "grading_mission", title == null ? "Votre mission a été corrigée"
                        : "Votre mission « " + ExchangeRules.truncate(title, 70) + " » a été corrigée",
                        decision + score + " : lisez le retour de votre correcteur.", link, learner));
            }
            case "assessment.attempt_graded" -> {
                if (!data.path("wasPending").asBoolean(false)) break;
                String kind = data.path("kind").asText();
                UUID enrollmentId = uuid(data.path("enrollmentId"));
                String body = data.path("percent").isNumber() ? "Résultat : " + data.path("percent").asInt()
                        + " %. Consultez le détail par compétence." : "Consultez le détail par compétence.";
                boolean passage = "passage".equals(data.path("rule").asText(""));
                if (passage) body = "Consultez le résultat de chaque épreuve.";
                avis.add(new Avis(learner, "grading_exam", "midterm".equals(kind) ? "Votre bilan intermédiaire a été corrigé"
                        : passage ? "Votre examen de passage a été corrigé" : "Votre examen blanc a été corrigé", body,
                        enrollmentId != null && ("midterm".equals(kind) || "final".equals(kind))
                                ? "/espace/evaluation/" + enrollmentId + "/" + kind : "/espace/resultats", learner));
            }
            case "identity.teacher_assigned" -> teacherAssigned(avis, learner, uuid(data.path("teacherId")), lookup);
            // Inscription validée par l'administration avec un professeur référent (EVO-016) : aucun rattachement
            // n'est émis à l'activation, l'élève et le professeur sont prévenus comme pour un rattachement.
            case "identity.account_activated" -> {
                if ("signup".equals(data.path("source").asText("")) && "learner".equals(data.path("role").asText(""))) {
                    teacherAssigned(avis, learner, uuid(data.path("teacherId")), lookup);
                }
            }
            case "identity.reviewer_assigned" -> {
                UUID reviewer = uuid(data.path("reviewerId"));
                if (reviewer == null) break;
                String reviewerName = lookup.name(reviewer);
                String learnerName = lookup.name(learner);
                avis.add(new Avis(learner, "assignment_reviewer", reviewerName == null
                        ? "Un correcteur suit désormais vos productions" : reviewerName + " corrige désormais vos productions",
                        "Vos missions et vos enregistrements lui sont envoyés ; vous pouvez lui écrire depuis vos messages.",
                        "/espace/messages", learner));
                avis.add(new Avis(reviewer, "assignment_reviewer", learnerName == null ? "Un nouvel élève à corriger"
                        : "Nouvel élève à corriger : " + learnerName,
                        "Ses missions et ses enregistrements arrivent dans vos corrections.", "/espace/corrections", learner));
            }
            default -> { }
        }
        UUID actor = actor(data);
        if (actor != null) avis.removeIf(item -> actor.equals(item.recipientId()));
        return avis;
    }

    /** Nouveau professeur référent : l'élève et le professeur sont prévenus. */
    private static void teacherAssigned(List<Avis> avis, UUID learner, UUID teacher, Lookup lookup) {
        if (teacher == null) return;
        String teacherName = lookup.name(teacher);
        String learnerName = lookup.name(learner);
        avis.add(new Avis(learner, "assignment_teacher", teacherName == null ? "Un professeur vous accompagne désormais"
                : teacherName + " vous accompagne désormais",
                "Écrivez-lui depuis vos messages : questions, difficultés, bonnes nouvelles.", "/espace/messages", learner));
        avis.add(new Avis(teacher, "assignment_teacher", learnerName == null ? "Un nouvel élève vous a été confié"
                : "Nouvel élève : " + learnerName,
                (learnerName == null ? "Cet élève" : learnerName) + " fait désormais partie de vos élèves.",
                "/espace/eleves/" + learner, learner));
    }

    /**
     * Cours ou ressource du professeur ajouté au parcours, à la fin du niveau, ensuite ou dans une séance précise
     * (placement « before », EVO-014) : l'élève, si l'ajout n'est pas de lui. Le titre d'une ressource (texte du
     * professeur) n'est pas porté par l'événement.
     */
    private static void addition(List<Avis> avis, UUID learner, JsonNode data, Contacts contacts, Lookup lookup) {
        UUID actor = actor(data);
        if (actor == null || actor.equals(learner)) return;
        boolean resource = data.path("resource").asBoolean(false);
        boolean before = "before".equals(data.path("placement").asText(""));
        String title = resource ? null : lookup.title(uuid(data.path("sourceVersionId")), data.path("activityId").asText(null));
        String who = actor.equals(contacts.teacherId()) ? "Votre professeur" : ExchangeRules.TEAM_NAME;
        String where = before ? "à une de vos séances" : "à votre parcours";
        int minutes = data.path("minutes").asInt(0);
        String what = resource ? (minutes > 0 ? "Cette ressource de " + minutes + " min" : "Cette ressource")
                : (minutes > 0 ? "Ce cours de " + minutes + " min" : "Ce cours");
        String level = data.path("stepLevel").asText("");
        String headline = resource ? who + " a ajouté une ressource " + where
                : title == null ? who + " a ajouté un cours " + where
                : who + " a ajouté « " + ExchangeRules.truncate(title, 60) + " » " + where;
        String body = before ? what + (resource ? " est placée" : " est placé") + " au début de cette séance."
                : what + (level.isEmpty() ? " s’ajoute à votre parcours." : " s’ajoute à votre niveau " + level + ".");
        avis.add(new Avis(learner, "path_course_added", headline, body, "/espace/planning", learner));
    }

    /**
     * Séance modifiée par l'équipe (EVO-014, {@code path_adjusted} : date, retrait, ordre ou note) : l'élève, si la
     * modification n'est pas de lui. La note elle-même n'est jamais portée par l'événement ni citée.
     */
    private static void session(List<Avis> avis, UUID learner, JsonNode data, Contacts contacts) {
        UUID actor = actor(data);
        if (actor == null || actor.equals(learner)) return;
        String who = actor.equals(contacts.teacherId()) ? "Votre professeur" : ExchangeRules.TEAM_NAME;
        String day = date(data.path("date"));
        String to = date(data.path("toDate"));
        String session = day == null ? "une de vos séances" : "votre séance du " + day;
        String title;
        String body;
        switch (data.path("kind").asText("")) {
            case "note" -> {
                title = who + " a ajouté une note à " + (day == null ? "une de vos activités" : session);
                body = "Elle s’affiche au-dessus de l’activité, dans votre séance.";
            }
            case "move_session", "day" -> {
                title = day != null && to != null ? who + " a déplacé votre séance du " + day + " au " + to
                        : who + " a modifié " + session;
                body = "L’ordre de vos activités ne change pas : consultez votre planning.";
            }
            case "skip" -> {
                title = who + " a retiré une activité de " + session;
                body = "Elle reste disponible dans votre bibliothèque.";
            }
            case "order" -> {
                title = who + " a réorganisé " + (day == null ? "vos prochaines séances" : session);
                body = "Consultez votre planning pour voir le nouvel ordre de vos activités.";
            }
            default -> {
                title = who + " a modifié " + session;
                body = "Consultez votre planning pour voir la séance.";
            }
        }
        avis.add(new Avis(learner, "planning_session", title, body, "/espace/planning", learner));
    }

    /**
     * Cours proposé hors planning (EVO-014, {@code course_recommended}) : l'élève, si la proposition n'est pas de lui ;
     * titre porté par l'événement (cours, module ou ressource), sinon celui de l'activité s'il est connu ; note jamais
     * citée.
     */
    private static void recommended(List<Avis> avis, UUID learner, JsonNode data, Contacts contacts, Lookup lookup) {
        UUID actor = actor(data);
        if (actor == null || actor.equals(learner)) return;
        String who = actor.equals(contacts.teacherId()) ? "Votre professeur" : ExchangeRules.TEAM_NAME;
        String given = data.path("title").asText("").replaceAll("\\s+", " ").strip();
        String title = !given.isEmpty() ? given
                : lookup.title(uuid(data.path("trackVersionId")), data.path("activityId").asText(null));
        String headline = title != null ? who + " vous propose « " + ExchangeRules.truncate(title, 60) + " »"
                : who + " vous propose " + switch (data.path("targetKind").asText("")) {
                    case "module" -> "un module";
                    case "resource" -> "une ressource";
                    default -> "une activité";
                };
        avis.add(new Avis(learner, "path_proposed", headline,
                "Hors planning, sans effet sur vos séances : retrouvez cette proposition sur votre accueil.", "/espace",
                learner));
    }

    /** Planning mis à jour, pause ou reprise : l'élève si l'auteur est l'équipe, le professeur si l'auteur est l'élève. */
    private static void planning(List<Avis> avis, UUID learner, JsonNode data, Contacts contacts, Lookup lookup, String what) {
        UUID actor = actor(data);
        if (actor == null) return;
        String kind = "planning_" + what;
        String resume = date(data.path("resumeDate"));
        if (actor.equals(learner)) {
            if (contacts.teacherId() == null) return;
            String name = lookup.name(learner);
            String who = name == null ? "Un de vos élèves" : name;
            String link = "/espace/eleves/" + learner;
            switch (what) {
                case "updated" -> avis.add(new Avis(contacts.teacherId(), kind, who + " a modifié son planning",
                        "Son planning a été recalculé : consultez ses prochaines séances.", link, learner));
                case "paused" -> avis.add(new Avis(contacts.teacherId(), kind, who + " a mis son parcours en pause",
                        "Ses séances sont suspendues jusqu’à la reprise.", link, learner));
                default -> avis.add(new Avis(contacts.teacherId(), kind, resume == null ? who + " reprend son parcours"
                        : who + " reprendra son parcours le " + resume,
                        "Son planning de reprise sera recalculé à partir de cette date.", link, learner));
            }
            return;
        }
        boolean byTeacher = actor.equals(contacts.teacherId());
        String by = byTeacher ? "par votre professeur" : "par l’équipe LinguaCap";
        switch (what) {
            case "updated" -> avis.add(new Avis(learner, kind, "Votre planning a été mis à jour " + by,
                    "Vos prochaines séances tiennent compte de ce changement.", "/espace/planning", learner));
            case "paused" -> avis.add(new Avis(learner, kind, "Votre parcours a été mis en pause " + by,
                    "Vos séances reprendront avec votre parcours.", "/espace/planning", learner));
            default -> avis.add(new Avis(learner, kind, resume == null ? "Votre parcours reprend"
                    : "Reprise de votre parcours prévue le " + resume,
                    byTeacher ? "Décidée par votre professeur." : "Décidée par l’équipe LinguaCap.", "/espace/planning", learner));
        }
    }

    /**
     * Décision sur un contrat : l'auteur de la proposition est prévenu quand l'autre partie l'accepte ou la refuse (une
     * proposition retirée ou acceptée d'office l'est par son auteur : aucun avis).
     */
    private static void contract(List<Avis> avis, String decision, UUID learner, JsonNode data, Contacts contacts,
                                 Lookup lookup) {
        if (!"accepted".equals(decision) && !"rejected".equals(decision)) return;
        String proposedBy = data.path("proposedBy").asText("");
        UUID decidedBy = uuid(data.path("decidedBy"));
        if (decidedBy == null || proposedBy.isEmpty()) return;
        boolean learnerProposed = "learner".equals(proposedBy);
        boolean learnerDecided = decidedBy.equals(learner);
        if (learnerProposed == learnerDecided) return;
        boolean accepted = "accepted".equals(decision);
        if (learnerProposed) {
            boolean byTeacher = decidedBy.equals(contacts.teacherId());
            avis.add(new Avis(learner, "contract_" + decision, accepted ? "Votre proposition de contrat a été acceptée"
                    : "Votre proposition de contrat a été refusée",
                    accepted ? (byTeacher ? "Votre professeur l’a acceptée" : "L’équipe LinguaCap l’a acceptée")
                            + " : votre planning suit désormais ces conditions."
                            : "Consultez votre contrat : une autre proposition vous attend peut-être.",
                    "/espace/contrat", learner));
            return;
        }
        UUID proposer = uuid(data.path("proposerId"));
        if (proposer == null && "teacher".equals(proposedBy)) proposer = contacts.teacherId();
        if (proposer == null) return;
        String name = lookup.name(learner);
        String who = name == null ? "Votre élève" : name;
        avis.add(new Avis(proposer, "contract_" + decision, who + (accepted ? " a accepté" : " a refusé")
                + " votre proposition de contrat", accepted ? "Son planning suit désormais ces conditions."
                : "Consultez sa fiche : une contre-proposition vous attend peut-être.", "/espace/eleves/" + learner, learner));
    }

    /** Auteur de l'action (actorId, depuis 1.14.0), ou null : absent, illisible ou acteur technique. */
    static UUID actor(JsonNode data) {
        UUID actor = uuid(data.path("actorId"));
        return actor == null || actor.getMostSignificantBits() == 0 ? null : actor;
    }

    static UUID uuid(JsonNode node) {
        return node == null || !node.isTextual() ? null : ExchangeRules.uuidOrNull(node.asText());
    }

    /** Date française d'un jour ISO (« 1er décembre 2026 », « 14 décembre 2026 »), ou null. */
    static String date(JsonNode node) {
        if (node == null || !node.isTextual()) return null;
        try {
            LocalDate day = LocalDate.parse(node.asText());
            return (day.getDayOfMonth() == 1 ? "1er" : Integer.toString(day.getDayOfMonth())) + " " + DAY.format(day);
        } catch (java.time.format.DateTimeParseException error) {
            return null;
        }
    }

    @PreDestroy
    void close() {
        executor.shutdownNow();
    }
}
