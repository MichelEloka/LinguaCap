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
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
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
import org.linguacap.common.Parallel;
import org.linguacap.common.ServiceClient;
import org.linguacap.tracking.TrackingSync.Event;

/**
 * Import des avis (EVO-011) : faits passés tirés des tables de sortie d'Identités, d'Apprentissage et d'Évaluations,
 * avec des curseurs propres ({@code tracking.notification_cursors}, indépendants de {@code tracking.checkpoints} : les
 * projections du Suivi ne changent pas), un avis par destinataire et par événement.
 *
 * <ul>
 *   <li><b>À la lecture</b> ({@code GET /notifications/summary} et {@code GET /notifications}) : un passage si le dernier
 *   date de plus de 2 s, un seul à la fois (verrou consultatif {@code pg_try_advisory_xact_lock}), 200 événements par
 *   producteur ; la lecture l'attend au plus un court instant, le passage continue sinon en arrière-plan.</li>
 *   <li><b>Par le traitement</b> ({@code jobs/sync}, {@code jobs/notifications}) : passages successifs jusqu'au bout des
 *   tables de sortie, puis purge des avis de plus de 90 jours.</li>
 * </ul>
 * Les événements d'Identités tiennent à jour l'équipe de chaque élève ({@code tracking.learner_contacts}) : destinataires
 * des avis sans appel à Identités. Aucun avis pour un événement antérieur à la mise en service des curseurs ; un
 * producteur injoignable garde son curseur (failures, last_error) et le passage suivant reprend sans perte ni doublon.
 *
 * <p>Suiveurs (EVO-022) : les liens actifs de chaque élève ({@code learner_contacts.follower_ids}) sont tirés des
 * événements {@code identity.follower_linked} et {@code follower_unlinked} ; le traitement du lundi (heure de Paris)
 * envoie une fois par semaine à chaque suiveur la synthèse de la semaine passée de chaque élève suivi
 * ({@code tracking.follower_digests}).
 */
@ApplicationScoped
class NotificationFeed {
    private static final Logger LOG = Logger.getLogger(NotificationFeed.class);
    /**
     * Fraîcheur des avis à la lecture : 2 s (temps réel, EVO-065 ; 10 s avant). Au-delà, un import n'a lieu que si une
     * table de sortie a un événement en attente ({@code lingua_realtime.outbox_pending}).
     */
    static final Duration FRESH = Duration.ofSeconds(2);
    static final int PAGE = Outbox.MAX_BATCH;
    static final int JOB_PASSES = 20;
    static final List<String> PRODUCERS = List.of("identity", "learning", "assessment");
    static final String LOCK_KEY = "tracking.notification_feed";
    /** Attente du relevé des « À traiter » par le traitement périodique (EVO-138). */
    static final Duration JOB_WATCH_WAIT = Duration.ofSeconds(30);
    private static final String CONTRACT_PROPOSED = "learning.contract_proposed";
    /**
     * Causes d'un planning recalculé qui ne créent pas d'avis de planning : la décision sur un contrat (l'avis du contrat
     * suffit) et une action de l'équipe sur le parcours (séance modifiée, cours ou ressource ajoutés : leur avis suffit).
     */
    static final Set<String> SILENT_PLAN_CAUSES = Set.of("contract", "adjustment");
    private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("MMMM yyyy", Locale.FRENCH);

    @Inject AgroalDataSource dataSource;
    @Inject ServiceClient services;
    @Inject Reminders reminders;
    @Inject Pushes pushes;
    @Inject AttentionWatch watch;

    @ConfigProperty(name = "lingua.services.identity") String identityUrl;
    @ConfigProperty(name = "lingua.services.learning") String learningUrl;
    @ConfigProperty(name = "lingua.services.assessment") String assessmentUrl;
    @ConfigProperty(name = "lingua.services.catalogue") String catalogueUrl;

    private final ExecutorService executor = Executors.newVirtualThreadPerTaskExecutor();
    private final AtomicReference<CompletableFuture<Result>> running = new AtomicReference<>();
    /**
     * Jusqu'à quand (horloge {@code System.nanoTime}) les producteurs sont tenus pour lus : posé après un passage ou une
     * vérification en base, il évite une requête à chaque lecture du résumé.
     */
    private volatile long freshUntil = System.nanoTime();

    /** Passage : busy (un autre import tenait le verrou), événements lus, avis créés, lot plein (suite au passage suivant). */
    public record Result(boolean busy, int imported, int created, boolean more, Map<String, String> errors) {
        static final Result BUSY = new Result(true, 0, 0, false, Map.of());
        /** Rien à faire : chaque producteur avait été lu il y a moins de 2 s (ou rien n’attendait). */
        static final Result FRESH = new Result(false, 0, 0, false, Map.of());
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

        /** Niveau d'un objectif (inscription), ou null s'il est inconnu. */
        default String level(UUID enrollmentId) {
            return null;
        }

        /**
         * Famille d'examen du certificat du dernier contrat accepté avant le contrat {@code number} de ce parcours :
         * vide si ce contrat ne visait aucun certificat, absent s'il est inconnu.
         */
        default Optional<String> previousCertificate(UUID pathId, int number) {
            return Optional.empty();
        }

        /** Élèves actifs d'une école (défis d'école, lot B : GameNotices) ; vide s'ils sont inconnus. */
        default List<UUID> schoolLearners(UUID schoolId) {
            return List.of();
        }

        /** EVO-146 : nom d'une école (projection des écoles), ou null s'il est inconnu. */
        default String schoolName(UUID schoolId) {
            return null;
        }

        /** EVO-146 : principal d'une école, ou null s'il est inconnu. */
        default UUID principal(UUID schoolId) {
            return null;
        }

        /** EVO-146 : membres actifs d'une école (principal, professeurs, élèves) ; vide s'ils sont inconnus. */
        default List<UUID> schoolMembers(UUID schoolId) {
            return List.of();
        }
    }

    /** Équipe d'un élève tirée des événements d'Identités : professeur référent, correcteur désigné, suiveurs actifs. */
    record Contacts(UUID teacherId, UUID reviewerId, List<UUID> followerIds) {
        static final Contacts NONE = new Contacts(null, null);

        Contacts {
            followerIds = followerIds == null ? List.of() : List.copyOf(followerIds);
        }

        Contacts(UUID teacherId, UUID reviewerId) {
            this(teacherId, reviewerId, List.of());
        }
    }

    /** Avis à créer pour un destinataire. */
    record Avis(UUID recipientId, String kind, String title, String body, String link, UUID learnerId) {}

    // --- Déclenchement ------------------------------------------------------------------------------------------

    /**
     * Import à la lecture : rien si chaque producteur a été lu il y a moins de 2 s ou si rien n'attend ; sinon un passage (un seul à la fois
     * dans l'instance, et entre instances par le verrou consultatif), attendu au plus {@code wait}.
     */
    void refresh(Duration wait) {
        await(start(), wait);
    }

    /**
     * Lance l'import à la lecture sans l'attendre (la lecture fait son propre travail pendant ce temps) : null si les
     * producteurs ont été lus il y a moins de 2 s, d'après la mémoire de l'instance sans appel à la base.
     */
    CompletableFuture<Result> start() {
        CompletableFuture<Result> task = running.get();
        if (task != null && !task.isDone()) return task;
        if (System.nanoTime() - freshUntil < 0) return null;
        CompletableFuture<Result> next = new CompletableFuture<>();
        if (!running.compareAndSet(task, next)) return running.get();
        executor.execute(() -> {
            try {
                Result result = fresh() ? Result.FRESH : pass(true);
                next.complete(result);
                // Après un passage, la fraîcheur réelle (un producteur sauté peut être lu plus tôt) est relue et retenue.
                if (result != Result.FRESH && !result.busy()) fresh();
            } catch (RuntimeException error) {
                next.completeExceptionally(error);
            }
        });
        return next;
    }

    /** Attend l'import lancé par {@link #start()} au plus {@code wait} ; au-delà, il continue en arrière-plan. */
    static void await(CompletableFuture<Result> task, Duration wait) {
        if (task == null) return;
        try {
            task.get(wait.toMillis(), TimeUnit.MILLISECONDS);
        } catch (TimeoutException | ExecutionException error) {
            // La lecture sert les avis déjà importés ; le passage continue ou sera relancé à la lecture suivante.
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
        }
    }

    /**
     * Traitement (jobs/sync, jobs/notifications) : passages jusqu'au bout des tables de sortie, synthèses des suiveurs
     * (lundi), rappels automatiques (EVO-062, {@link Reminders}), puis purge à 90 jours.
     */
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
        OffsetDateTime now = OffsetDateTime.now();
        created += digests(now);
        created += reminders.run(now);
        // EVO-138 : nouveaux « À traiter » du personnel hors connexion (mineurs à l'échéance compris), puis la file.
        try {
            if (watch != null) watch.request(JOB_WATCH_WAIT, true);
        } catch (RuntimeException error) {
            LOG.warnf("Attention sweep failed: %s", error.getClass().getSimpleName());
        }
        // Notifications push (EVO-063, EVO-078) : ce que la file garde encore, rappels compris.
        try {
            pushes.run(now);
        } catch (RuntimeException error) {
            LOG.warnf("Push pass failed: %s", error.getClass().getSimpleName());
        }
        purge();
        realtime();
        return new Result(false, imported, created, more, errors);
    }

    /**
     * Temps réel (EVO-065) : pose la politique du canal privé de chaque compte dès que Realtime a créé sa table (en local,
     * il peut la créer après les migrations). Sans effet ensuite ; une erreur est notée sans bloquer le traitement.
     */
    private void realtime() {
        try (Connection connection = dataSource.getConnection();
             var query = connection.prepareStatement("select lingua_realtime.ensure()");
             var rows = query.executeQuery()) {
            if (rows.next() && !rows.getBoolean(1)) LOG.debug("Realtime policy not installed yet");
        } catch (SQLException error) {
            LOG.warnf("Realtime policy check failed (SQLSTATE %s)", error.getSQLState());
        }
    }

    /** Synthèse hebdomadaire des suiveurs, le lundi (Paris) seulement ; une erreur est notée sans bloquer le traitement. */
    private int digests(OffsetDateTime now) {
        if (now.atZoneSameInstant(SummaryRules.PILOT_ZONE).getDayOfWeek() != DayOfWeek.MONDAY) return 0;
        try (Connection connection = dataSource.getConnection()) {
            connection.setAutoCommit(false);
            try {
                int created = digests(connection, now);
                connection.commit();
                if (created > 0) LOG.infof("Sent %d follower weekly digests", created);
                return created;
            } catch (SQLException | RuntimeException error) {
                connection.rollback();
                throw error;
            } finally {
                connection.setAutoCommit(true);
            }
        } catch (SQLException | RuntimeException error) {
            LOG.warnf("Follower digests failed: %s", error instanceof SQLException sql ? "SQLSTATE " + sql.getSQLState()
                    : error.getClass().getSimpleName());
            return 0;
        }
    }

    /**
     * Synthèse de la semaine passée (lundi au dimanche, Paris) de chaque élève à chacun de ses suiveurs actifs, une seule
     * fois par semaine grâce à {@code tracking.follower_digests} : minutes de pratique et séances faites. Renvoie le
     * nombre d'avis créés.
     */
    static int digests(Connection connection, OffsetDateTime now) throws SQLException {
        LocalDate today = now.atZoneSameInstant(SummaryRules.PILOT_ZONE).toLocalDate();
        LocalDate weekStart = today.with(DayOfWeek.MONDAY).minusWeeks(1);
        OffsetDateTime from = weekStart.atStartOfDay(SummaryRules.PILOT_ZONE).toOffsetDateTime();
        OffsetDateTime to = weekStart.plusWeeks(1).atStartOfDay(SummaryRules.PILOT_ZONE).toOffsetDateTime();
        Map<UUID, List<UUID>> followers = new LinkedHashMap<>();
        try (var query = connection.prepareStatement("""
                select learner_id, follower_ids from tracking.learner_contacts where cardinality(follower_ids) > 0
                """); var rows = query.executeQuery()) {
            while (rows.next()) {
                List<UUID> ids = new ArrayList<>();
                for (Object id : (Object[]) rows.getArray(2).getArray()) ids.add((UUID) id);
                followers.put(rows.getObject(1, UUID.class), ids);
            }
        }
        DbLookup lookup = new DbLookup(connection, versionId -> null);
        int created = 0;
        for (Map.Entry<UUID, List<UUID>> entry : followers.entrySet()) {
            UUID learner = entry.getKey();
            long minutes = FollowerStore.practiceSeconds(connection, learner, from, to) / 60;
            int sessions = FollowerStore.sessionsDone(connection, learner, from, to);
            Avis digest = digest(learner, lookup.name(learner), minutes, sessions);
            for (UUID follower : entry.getValue()) {
                try (var claim = connection.prepareStatement("""
                        insert into tracking.follower_digests (follower_id, learner_id, week_start) values (?, ?, ?)
                        on conflict do nothing
                        """)) {
                    claim.setObject(1, follower);
                    claim.setObject(2, learner);
                    claim.setObject(3, weekStart);
                    if (claim.executeUpdate() == 0) continue;
                }
                UUID source = UUID.nameUUIDFromBytes(("follower-digest:" + follower + ":" + learner + ":" + weekStart)
                        .getBytes(java.nio.charset.StandardCharsets.UTF_8));
                created += insert(connection, source, List.of(new Avis(follower, digest.kind(), digest.title(),
                        digest.body(), digest.link(), learner)));
            }
        }
        return created;
    }

    /** Avis de la synthèse hebdomadaire d'un élève (destinataire fixé à l'envoi). */
    static Avis digest(UUID learner, String learnerName, long minutes, int sessions) {
        String who = learnerName == null || learnerName.isBlank() ? "votre élève" : learnerName;
        String body = minutes == 0 && sessions == 0
                ? "Pas d’activité la semaine dernière : un mot d’encouragement peut l’aider."
                : minutes + " min de pratique et " + sessions + (sessions > 1 ? " séances faites" : " séance faite")
                + " la semaine dernière.";
        return new Avis(null, "follow_digest", "La semaine de " + who, body, "/espace/suivi", learner);
    }

    /**
     * Un passage dans une transaction. À la lecture ({@code onlyStale}), le verrou est tenté (un autre import en cours :
     * rien) et seuls les producteurs lus il y a plus de 2 s le sont ; le traitement attend le verrou et lit tout.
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
                // EVO-078 : les avis créés partent aussitôt sur les appareils (file remplie par la base).
                if (result.created() > 0) pushes.dispatch();
                // EVO-138 : des événements importés peuvent ajouter des « À traiter » (corrections, demandes…).
                if (result.imported() > 0 && watch != null) watch.request();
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

    /**
     * Chaque producteur a-t-il été lu il y a moins de 2 s, ou aucun événement n'attend-il ? (en cas de doute : oui, la
     * lecture n'attend rien) Si oui, l'instance retient jusqu'à quand, sans redemander à la base.
     */
    private boolean fresh() {
        try (Connection connection = dataSource.getConnection();
             var query = connection.prepareStatement("""
                     select count(*) as cursors, count(*) filter (where pulled_at is null) as never,
                            coalesce(floor(extract(epoch from min(pulled_at) + interval '2 seconds' - now()) * 1000), 0)::bigint
                                as remaining_ms
                     from tracking.notification_cursors
                     """);
             var rows = query.executeQuery()) {
            rows.next();
            long remaining = rows.getLong("cursors") == 0 ? FRESH.toMillis()
                    : rows.getLong("never") > 0 ? 0 : rows.getLong("remaining_ms");
            if (remaining <= 0) {
                // Rien en attente dans les tables de sortie : l'import n'apporterait rien (EVO-065).
                if (rows.getLong("never") > 0 || pending(connection)) return false;
                remaining = FRESH.toMillis();
            }
            freshUntil = System.nanoTime() + Math.min(remaining, FRESH.toMillis()) * 1_000_000;
            return true;
        } catch (SQLException error) {
            return true;
        }
    }

    /** Un événement attend-il l'import ? Oui en cas de doute (fonction absente, erreur) : l'import décide. */
    static boolean pending(Connection connection) {
        try (var query = connection.prepareStatement("select lingua_realtime.outbox_pending()");
             var rows = query.executeQuery()) {
            return !rows.next() || rows.getBoolean(1);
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
        // Journal « qui a fait quoi » gardé 12 mois (décision du 16/12/2026, politique de confidentialité).
        try (Connection connection = dataSource.getConnection();
             var delete = connection.prepareStatement(JOURNAL_PURGE)) {
            int purged = delete.executeUpdate();
            if (purged > 0) LOG.infof("Purged %d journal entries older than 12 months", purged);
        } catch (SQLException error) {
            LOG.warnf("Journal purge failed (SQLSTATE %s)", error.getSQLState());
        }
        // EVO-141 : invitations aux parties rapides gardées 7 jours.
        try (Connection connection = dataSource.getConnection()) {
            int purged = LiveInvites.purge(connection, OffsetDateTime.now());
            if (purged > 0) LOG.infof("Purged %d game invitations older than 7 days", purged);
        } catch (SQLException error) {
            LOG.warnf("Game invitation purge failed (SQLSTATE %s)", error.getSQLState());
        }
    }

    /** Entrées du journal de plus de 12 mois. */
    static final String JOURNAL_PURGE = "delete from tracking.activity_log where occurred_at < now() - interval '12 months'";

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
     *
     * <p>Les lots des producteurs sont lus en parallèle (lectures sans effet chez eux), puis traités dans l'ordre : un
     * lot d'Apprentissage ou d'Évaluations lu pendant qu'Identités est en retard est simplement relu au passage suivant.
     */
    static Result pass(Connection connection, Source source, Tracks tracks, boolean onlyStale) throws SQLException {
        int imported = 0;
        int created = 0;
        boolean more = false;
        boolean contactsBehind = false;
        Map<String, String> errors = new LinkedHashMap<>();
        DbLookup lookup = new DbLookup(connection, tracks);
        List<Due> due = new ArrayList<>();
        for (String producer : PRODUCERS) {
            try (var query = connection.prepareStatement("""
                    select last_tx, last_sequence, created_at,
                           pulled_at is not null and pulled_at > now() - interval '2 seconds' as fresh
                    from tracking.notification_cursors where producer = ? for update
                    """)) {
                query.setString(1, producer);
                try (var rows = query.executeQuery()) {
                    if (!rows.next()) continue;
                    if (onlyStale && rows.getBoolean("fresh")) continue;
                    due.add(new Due(producer, new Outbox.Cursor(rows.getLong("last_tx"), rows.getLong("last_sequence")),
                            rows.getObject("created_at", OffsetDateTime.class)));
                }
            }
        }
        List<Fetched> fetched = Parallel.map(due, item -> {
            try {
                return new Fetched(source.page(item.producer(), item.from(), PAGE), null);
            } catch (RuntimeException error) {
                return new Fetched(null, error);
            }
        }, PRODUCERS.size());
        for (int index = 0; index < due.size(); index++) {
            String producer = due.get(index).producer();
            Outbox.Cursor from = due.get(index).from();
            OffsetDateTime since = due.get(index).since();
            if (contactsBehind) {
                more = true;
                continue;
            }
            Savepoint savepoint = connection.setSavepoint();
            try {
                if (fetched.get(index).error() != null) throw fetched.get(index).error();
                JsonNode page = fetched.get(index).page();
                JsonNode items = page == null ? null : page.path("items");
                if (items == null || !items.isArray()) throw new IllegalStateException("Lot d’événements illisible");
                Outbox.Cursor next = TrackingSync.nextCursor(from, page);
                for (JsonNode item : items) {
                    Event event = event(item.path("event"));
                    imported++;
                    if ("identity".equals(producer)) updateContacts(connection, event);
                    if (event.occurredAt().isBefore(since)) continue;
                    Contacts contacts = contacts(connection, event.learnerId());
                    List<Avis> avis = avis(event, contacts, lookup);
                    created += insert(connection, event.id(), avis);
                    // EVO-140/141 : invitations aux quiz LinguaKlar et aux parties rapides (avis, push sans avis) ;
                    // EVO-154 : parties en direct des autres jeux et défis en direct (Apprentissage).
                    if ("assessment".equals(producer) || "learning".equals(producer)) created += invitations(connection, event);
                    // EVO-135 : « À traiter » sans avis (inscription, compte invité, demande de suivi) annoncé sur l'appareil ;
                    // EVO-138 : contrat à décider, demande pour rejoindre une école, exercices ou Ciné-club proposés.
                    if (event.occurredAt().isAfter(OffsetDateTime.now().minus(PushRules.WINDOW))) {
                        String learnerName = CONTRACT_PROPOSED.equals(event.type()) && event.learnerId() != null
                                ? lookup.name(event.learnerId()) : null;
                        Pushes.queueTodo(connection, PushRules.todo(event, contacts, learnerName));
                    }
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

    /** Producteur à lire dans ce passage : curseur et mise en service (pas d'avis pour un événement antérieur). */
    private record Due(String producer, Outbox.Cursor from, OffsetDateTime since) {}

    /** Lot lu chez un producteur, ou l'erreur de sa lecture (traitée à son tour, comme si elle venait d'arriver). */
    private record Fetched(JsonNode page, RuntimeException error) {}

    /**
     * Invitations aux quiz LinguaKlar et aux parties rapides (EVO-140/141), au mieux : une erreur n'arrête jamais
     * l'import (point de sauvegarde annulé, événement passé ; les avis des autres événements partent).
     */
    private static int invitations(Connection connection, Event event) throws SQLException {
        boolean daily = DailyNotices.handles(event.type());
        if (!daily && !LiveInviteRules.handles(event.type())) return 0;
        var savepoint = connection.setSavepoint();
        try {
            // EVO-161 : défi LinguaKlar du jour et défis de l'équipe (ouverture, annulation, résultats).
            int created = daily ? DailyNotices.apply(connection, event, OffsetDateTime.now())
                    : LiveInvites.apply(connection, event, OffsetDateTime.now());
            connection.releaseSavepoint(savepoint);
            return created;
        } catch (SQLException | RuntimeException error) {
            connection.rollback(savepoint);
            LOG.warnf("Game invitations skipped for %s: %s", event.type(), error.getClass().getSimpleName());
            return 0;
        }
    }

    static Event event(JsonNode envelope) {
        UUID id = UUID.fromString(envelope.path("eventId").asText());
        UUID learnerId = envelope.hasNonNull("learnerId") ? UUID.fromString(envelope.path("learnerId").asText()) : null;
        // Auteur de l'enveloppe (EVO-146) : jamais destinataire des avis qui le lisent (ClassNotices, EventNotices).
        return new Event(id, envelope.path("type").asText(), OffsetDateTime.parse(envelope.path("occurredAt").asText()),
                learnerId, envelope.path("data"), uuid(envelope.path("subject").path("id")),
                uuid(envelope.path("actor").path("id")));
    }

    /** Équipe d'un élève d'après les événements d'Identités : activation, professeur référent, correcteur désigné. */
    static void updateContacts(Connection connection, Event event) throws SQLException {
        UUID learnerId = event.learnerId();
        if (learnerId == null) return;
        JsonNode data = event.data();
        if ("identity.follower_linked".equals(event.type()) || "identity.follower_unlinked".equals(event.type())) {
            UUID followerId = uuid(data.path("followerId"));
            if (followerId == null) return;
            boolean linked = "identity.follower_linked".equals(event.type());
            try (var upsert = connection.prepareStatement(linked ? """
                    insert into tracking.learner_contacts (learner_id, follower_ids) values (?, array[?::uuid])
                    on conflict (learner_id) do update
                    set follower_ids = case when ?::uuid = any(learner_contacts.follower_ids) then learner_contacts.follower_ids
                                            else array_append(learner_contacts.follower_ids, ?::uuid) end,
                        updated_at = now()
                    """ : """
                    update tracking.learner_contacts
                    set follower_ids = array_remove(follower_ids, ?::uuid), updated_at = now()
                    where learner_id = ? and ?::uuid = any(follower_ids)
                    """)) {
                if (linked) {
                    upsert.setObject(1, learnerId);
                    upsert.setObject(2, followerId);
                    upsert.setObject(3, followerId);
                    upsert.setObject(4, followerId);
                } else {
                    upsert.setObject(1, followerId);
                    upsert.setObject(2, learnerId);
                    upsert.setObject(3, followerId);
                }
                upsert.executeUpdate();
            }
            return;
        }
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
                "select teacher_id, reviewer_id, follower_ids from tracking.learner_contacts where learner_id = ?")) {
            query.setObject(1, learnerId);
            try (var rows = query.executeQuery()) {
                if (!rows.next()) return Contacts.NONE;
                List<UUID> followers = new ArrayList<>();
                for (Object id : (Object[]) rows.getArray(3).getArray()) followers.add((UUID) id);
                return new Contacts(rows.getObject(1, UUID.class), rows.getObject(2, UUID.class), followers);
            }
        }
    }

    /** Enregistre les avis d'un événement (un par destinataire, sans doublon au rejeu). */
    static int insert(Connection connection, UUID sourceEventId, List<Avis> avis) throws SQLException {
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
                insert.setObject(7, sourceEventId);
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
        public List<UUID> schoolLearners(UUID schoolId) {
            try {
                return GameBoardStore.schoolLearners(connection, schoolId);
            } catch (SQLException error) {
                throw new IllegalStateException(error);
            }
        }

        @Override
        public String schoolName(UUID schoolId) {
            if (schoolId == null) return null;
            try (var query = connection.prepareStatement("select name from tracking.schools where id = ?")) {
                query.setObject(1, schoolId);
                try (var rows = query.executeQuery()) {
                    return rows.next() ? rows.getString(1) : null;
                }
            } catch (SQLException error) {
                throw new IllegalStateException(error);
            }
        }

        @Override
        public UUID principal(UUID schoolId) {
            if (schoolId == null) return null;
            try (var query = connection.prepareStatement("select principal_id from tracking.schools where id = ?")) {
                query.setObject(1, schoolId);
                try (var rows = query.executeQuery()) {
                    return rows.next() ? rows.getObject(1, UUID.class) : null;
                }
            } catch (SQLException error) {
                throw new IllegalStateException(error);
            }
        }

        @Override
        public List<UUID> schoolMembers(UUID schoolId) {
            if (schoolId == null) return List.of();
            try {
                return SchoolStore.activeMembers(connection, schoolId).stream().map(SchoolRules.MemberRow::profileId).toList();
            } catch (SQLException error) {
                throw new IllegalStateException(error);
            }
        }

        @Override
        public String level(UUID enrollmentId) {
            if (enrollmentId == null) return null;
            try (var query = connection.prepareStatement("select level_code from tracking.goals where enrollment_id = ?")) {
                query.setObject(1, enrollmentId);
                try (var rows = query.executeQuery()) {
                    return rows.next() ? rows.getString(1) : null;
                }
            } catch (SQLException error) {
                throw new IllegalStateException(error);
            }
        }

        @Override
        public Optional<String> previousCertificate(UUID pathId, int number) {
            if (pathId == null) return Optional.empty();
            try (var query = connection.prepareStatement("""
                    select coalesce(data ->> 'targetCertificateFormat', '') from tracking.event_log
                    where producer = 'learning' and type = 'learning.contract_accepted' and subject_id like ?
                      and (data ->> 'number') ~ '^[0-9]+$' and (data ->> 'number')::int < ?
                    order by (data ->> 'number')::int desc, occurred_at desc limit 1
                    """)) {
                query.setString(1, pathId + ":%");
                query.setInt(2, number);
                try (var rows = query.executeQuery()) {
                    return rows.next() ? Optional.of(rows.getString(1)) : Optional.empty();
                }
            } catch (SQLException error) {
                throw new IllegalStateException(error);
            }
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
     *   validée avec un professeur référent, {@code source} « signup ») : l'élève et son nouveau titulaire ; un
     *   rattachement issu d'une demande de l'annuaire ({@code source} « request ») ne prévient que le professeur, l'élève
     *   recevant l'avis de la demande acceptée ;</li>
     *   <li>contract ({@code contract_accepted} d'un avenant qui change le certificat visé, EVO-021) : l'élève, s'il n'a
     *   pas décidé lui-même ; ({@code contract_proposed} de relais, {@code proposedBy} « system », état
     *   {@code pending_teacher}, après une demande de l'annuaire acceptée, EVO-023) : le professeur référent seul ;</li>
     *   <li>grading ({@code mock_graded}, examen blanc corrigé par un humain) : l'élève ;</li>
     *   <li>follow (EVO-022) : nouveau lien ou fin d'un lien actif ({@code follower_linked}, {@code follower_unlinked},
     *   jamais pour un effacement) : l'élève et le suiveur ; suiveur proposé ({@code follower_invited}) par l'équipe :
     *   l'élève, et le suiveur s'il a déjà un compte ; jalons (niveau validé, objectif atteint, examen blanc fait) : les
     *   suiveurs actifs de l'élève ;</li>
     *   <li>directory (EVO-023, {@code teacher_request_accepted|declined|expired|withdrawn}) : l'élève ; demande d'avis
     *   ({@code review_requested}, EVO-074) : l'élève ; avis donné ou modifié ({@code teacher_reviewed}) : le
     *   professeur ;</li>
     *   <li>tester (EVO-058, {@code tester_granted}, compte marqué testeur par l'administration ou activé depuis
     *   l'invitation d'un testeur) : le compte, quel que soit son rôle (sujet de l'événement) ; {@code testing_changed}
     *   (audit) : aucun avis ;</li>
     *   <li>account (EVO-102, jamais masquable) : rappel d'un élève de moins de 15 ans sans suiveur accepté
     *   ({@code minor_follower_reminder}) : l'élève et son professeur référent ; élève supprimé faute de suiveur
     *   ({@code minor_deleted_without_follower}) : son ancien référent, sans nom ni lien vers l'élève ; pièce d'identité
     *   vérifiée, refusée ou expirée ({@code identity_check_verified|refused|expired}, sans élève) : le suiveur, sans le
     *   motif d'un refus (lu dans son espace).</li>
     *   <li>school (EVO-106) : voir {@link #school} ; élève confié au principal au départ de son professeur
     *   ({@code teacher_assigned}, {@code cause} « teacher_left ») : l'élève seul ({@code school_referent_changed}).</li>
     *   <li>certificats et professeurs certifiés (EVO-108 à EVO-111, catégories {@code certificate_*} et
     *   {@code teacher_*} jamais masquables) : voir {@link #certification} ; élève devenu professeur (source ou motif
     *   « became_teacher ») : l'ancien référent, les suiveurs et le principal de son école, jamais l'intéressé.</li>
     *   <li>meeting (EVO-137, {@code learning.meeting_*}) : voir {@link MeetingNotices}.</li>
     *   <li>game (EVO-160, {@code learning.word_report_accepted|refused}) : voir {@link LexiconNotices}.</li>
     * </ul>
     * Un avis n'est jamais adressé à l'auteur de l'action ({@code actorId}).
     */
    static List<Avis> avis(Event event, Contacts contacts, Lookup lookup) {
        List<Avis> avis = new ArrayList<>(known(event, contacts, lookup));
        // EVO-146 : avis des événements qui n'en avaient pas encore ; un seul par destinataire (l'avis existant l'emporte).
        for (Avis extra : EventNotices.avis(event, contacts, lookup)) {
            if (avis.stream().noneMatch(item -> extra.recipientId().equals(item.recipientId()))) avis.add(extra);
        }
        return avis;
    }

    /** Avis d'un événement selon les règles établies avant EVO-146 (voir {@link #avis}). */
    private static List<Avis> known(Event event, Contacts contacts, Lookup lookup) {
        if (TESTER_GRANTED.equals(event.type())) return testerGranted(event);
        if (SIGNUP_APPROVED.equals(event.type())) return signupApproved(event);
        if (event.type().startsWith(INVITED_ACCOUNT)) return invitedAccount(event);
        if (event.type().startsWith(IDENTITY_CHECK)) return identityCheck(event);
        if (event.type().startsWith(SCHOOL_EVENT)) return school(event, lookup);
        if (event.type().startsWith(ClassNotices.CLASS_EVENT)) return ClassNotices.avis(event);
        if (event.type().startsWith(GameNotices.PREFIX)) return GameNotices.avis(event, lookup);
        // EVO-160 : décision de l'équipe sur un mot signalé « ce mot existe » (élèves qui l'avaient signalé).
        if (LexiconNotices.handles(event)) return LexiconNotices.avis(event);
        // EVO-137 : rencontres en ligne prof-élève (catégorie meeting), avec l'équipe projetée pour les rappels.
        if (MeetingNotices.handles(event)) return MeetingNotices.avis(event, contacts, lookup);
        if (CERTIFICATION_EVENTS.contains(event.type())) return certification(event, lookup);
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
            case "learning.contract_accepted", "learning.contract_rejected", "learning.contract_withdrawn" -> {
                contract(avis, event.type().substring("learning.contract_".length()), learner, data, contacts, lookup);
                if ("learning.contract_accepted".equals(event.type())) certificate(avis, learner, data, lookup);
            }
            case "learning.contract_proposed" -> handover(avis, learner, data, contacts, lookup);
            case "learning.path_completed" -> milestone(avis, learner, contacts, lookup, "objective",
                    data.path("targetLevel").asText(""));
            case "assessment.mock_submitted" -> milestone(avis, learner, contacts, lookup, "mock",
                    familyLabel(data.path("family").asText("")));
            case "assessment.mock_graded" -> {
                if (!"self".equals(data.path("graderRole").asText(""))) {
                    avis.add(new Avis(learner, "grading_mock", "Votre examen blanc a été corrigé",
                            "Consultez le résultat de chaque épreuve.", "/espace/exercices", learner));
                }
            }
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
                // Niveau validé (examen de fin de niveau ou de passage) : jalon des suiveurs, corrigé ou non par un humain.
                if (!contacts.followerIds().isEmpty() && "validated".equals(data.path("decision").asText(""))
                        && ("final".equals(data.path("kind").asText("")) || "passage".equals(data.path("rule").asText("")))) {
                    milestone(avis, learner, contacts, lookup, "level", lookup.level(uuid(data.path("enrollmentId"))));
                }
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
            case "identity.teacher_assigned" -> {
                UUID teacher = uuid(data.path("teacherId"));
                // EVO-106 : professeur parti de l'école, élève confié au principal : l'élève est prévenu ; le nouveau
                // professeur reçoit un avis groupé (school_member_left), pas un avis par élève.
                if (TEACHER_LEFT_SCHOOL.equals(data.path("cause").asText(""))) {
                    referentChanged(avis, learner, teacher, data, lookup);
                    break;
                }
                teacherAssigned(avis, learner, teacher, lookup);
                // Fin de l'accompagnement (EVO-072) : l'autre personne est prévenue (l'auteur est retiré plus bas).
                if (teacher == null) accompanimentEnded(avis, learner, uuid(data.path("previousTeacherId")),
                        data.path("source").asText(""), lookup);
                // Demande de l'annuaire acceptée (EVO-023) : l'élève reçoit l'avis de la demande, pas celui du rattachement.
                if ("request".equals(data.path("source").asText(""))) {
                    avis.removeIf(item -> learner.equals(item.recipientId()));
                }
            }
            case "identity.follower_invited" -> followerInvited(avis, learner, data, lookup);
            case "identity.follower_linked" -> followerLink(avis, learner, data, lookup, true);
            case "identity.follower_unlinked" -> followerLink(avis, learner, data, lookup, false);
            case "identity.teacher_request_accepted", "identity.teacher_request_declined",
                 "identity.teacher_request_expired", "identity.teacher_request_withdrawn" ->
                    directory(avis, event.type().substring("identity.teacher_request_".length()), learner, data, lookup);
            case "identity.review_requested" -> reviewRequested(avis, learner, data, lookup);
            case "identity.teacher_reviewed" -> teacherReviewed(avis, learner, data, lookup);
            // Inscription validée par l'administration avec un professeur référent (EVO-016) : aucun rattachement
            // n'est émis à l'activation, l'élève et le professeur sont prévenus comme pour un rattachement.
            case "identity.account_activated" -> {
                if ("signup".equals(data.path("source").asText("")) && "learner".equals(data.path("role").asText(""))) {
                    teacherAssigned(avis, learner, uuid(data.path("teacherId")), lookup);
                }
            }
            // EVO-102 : élève de moins de 15 ans sans suiveur accepté (rappels, suppression à l'échéance).
            case "identity.minor_follower_reminder" -> minorReminder(avis, learner, data, contacts, lookup);
            case "identity.minor_deleted_without_follower" -> {
                UUID teacher = uuid(data.path("teacherId"));
                if (teacher != null) {
                    avis.add(new Avis(teacher, "account_minor_deleted", "Un élève a été supprimé faute de suiveur",
                            "Son compte de moins de 15 ans n’avait aucun suiveur accepté à l’échéance : ses données ont "
                                    + "été effacées.", "/espace/eleves", null));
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

    // --- Écoles (EVO-106) ---------------------------------------------------------------------------------------------

    static final String SCHOOL_EVENT = "identity.school_";
    static final String TEACHER_LEFT_SCHOOL = "teacher_left";
    private static final String SCHOOL_LINK = "/espace/ecole";

    /**
     * Avis des écoles (catégorie school), jamais à l'auteur ({@code by} ou {@code actorId}), sans nommer l'auteur :
     * <ul>
     *   <li>{@code school_member_joined} via « teacher » : l'élève ({@code school_joined_with_teacher}) ;</li>
     *   <li>{@code school_learners_attached} : le professeur et le principal ({@code school_learners_attached}) ;</li>
     *   <li>{@code school_member_left} d'un élève parti par la fin de l'accompagnement : le principal et l'ancien
     *   professeur ({@code school_learner_left}) ; d'un professeur dont les élèves sont confiés : le nouveau professeur et
     *   le principal ({@code school_referent_changed}, avis groupé) ;</li>
     *   <li>invitation d'un professeur inscrit ({@code school_teacher_invitation_created|resent}, kind
     *   existing_teacher) : le professeur ({@code school_teacher_invitation}) ; rappels
     *   ({@code school_teacher_invitation_reminder}) ; invitation échue, acceptée, déclinée : le principal
     *   ({@code school_teacher_invitation_expired|accepted|declined}) ; compte ouvert par l'invitation (kind
     *   new_account, {@code adminIds}) : l'administration qui gère les écoles ({@code school_teacher_invited}) ;</li>
     *   <li>{@code school_requests_reminder} : le principal ({@code school_requests_reminder}).</li>
     * </ul>
     */
    static List<Avis> school(Event event, Lookup lookup) {
        JsonNode data = event.data();
        if (data == null) return List.of();
        String school = schoolLabel(data);
        UUID principal = uuid(data.path("principalId"));
        UUID teacher = uuid(data.path("teacherId"));
        List<Avis> avis = new ArrayList<>();
        switch (event.type()) {
            case "identity.school_member_joined" -> {
                UUID learner = uuid(data.path("memberId"));
                if (learner == null || !"teacher".equals(data.path("via").asText(""))) break;
                String teacherName = name(lookup, teacher, 40);
                avis.add(new Avis(learner, "school_joined_with_teacher", "Vous faites partie de " + school,
                        teacherName == null ? "Votre professeur en est membre : vous suivez désormais vos cours dans l’école."
                                : "Votre professeur " + teacherName + " en est membre : vous suivez désormais vos cours "
                                        + "dans l’école.", SCHOOL_LINK, learner));
            }
            case "identity.school_learners_attached" -> {
                int count = data.path("count").asInt(0);
                if (count <= 0) break;
                if (teacher != null) {
                    avis.add(new Avis(teacher, "school_learners_attached", count == 1 ? "Votre élève a rejoint " + school
                            : "Vos " + count + " élèves ont rejoint " + school,
                            (count == 1 ? "Il fait" : "Ils font") + " désormais partie de l’école avec vous.", SCHOOL_LINK,
                            null));
                }
                if (principal != null) {
                    String teacherName = name(lookup, teacher, 40);
                    String who = count == 1 ? "Un élève" : count + " élèves";
                    avis.add(new Avis(principal, "school_learners_attached", who + (teacherName == null ? "" : " de "
                            + teacherName) + (count == 1 ? " a rejoint l’école" : " ont rejoint l’école"),
                            (count == 1 ? "Il suit son professeur" : "Ils suivent leur professeur") + " dans " + school + ".",
                            SCHOOL_LINK, null));
                }
            }
            case "identity.school_member_left" -> memberLeft(avis, data, school, principal, teacher, lookup);
            case "identity.school_teacher_invitation_created", "identity.school_teacher_invitation_resent" -> {
                if (teacher == null || !"existing_teacher".equals(data.path("kind").asText(""))) break;
                String principalName = name(lookup, principal, 40);
                avis.add(new Avis(teacher, "school_teacher_invitation", school + " vous invite à rejoindre l’école",
                        (principalName == null ? "Le principal" : principalName + ", principal,") + " vous invite à "
                                + "enseigner dans l’école. Si vous acceptez, vos élèves vous y suivront ; répondez sous "
                                + "14 jours.", SCHOOL_LINK, null));
            }
            case "identity.school_teacher_invitation_reminder" -> {
                if (teacher == null) break;
                String day = deadlineDay(data.path("expiresAt"));
                avis.add(new Avis(teacher, "school_teacher_invitation_reminder", "Rappel : " + school
                        + " attend votre réponse", day == null ? "Acceptez ou refusez l’invitation à rejoindre l’école."
                        : "L’invitation à rejoindre l’école vaut jusqu’au " + day + " : acceptez-la ou refusez-la.",
                        SCHOOL_LINK, null));
            }
            case "identity.school_teacher_invitation_expired" -> {
                if (principal == null) break;
                String teacherName = name(lookup, teacher, 60);
                avis.add(new Avis(principal, "school_teacher_invitation_expired", teacherName == null
                        ? "Une invitation de professeur a expiré" : "L’invitation de " + teacherName + " a expiré",
                        "Sans réponse sous 14 jours, elle est close. Vous pouvez la renvoyer depuis « Mon école ».",
                        SCHOOL_LINK, null));
            }
            case "identity.school_teacher_invitation_accepted" -> {
                boolean opened = "new_account".equals(data.path("kind").asText(""));
                String teacherName = name(lookup, teacher, 60);
                if (principal != null) {
                    avis.add(new Avis(principal, "school_teacher_invitation_accepted", (teacherName == null
                            ? "Le professeur invité" : teacherName) + " a rejoint l’école",
                            opened ? "Son compte vient d’être ouvert par votre invitation : il fait partie de " + school + "."
                                    : "Il fait désormais partie de " + school + ", avec ses élèves.", SCHOOL_LINK, null));
                }
                UUID schoolId = uuid(data.path("schoolId"));
                if (opened && schoolId != null && data.path("adminIds").isArray()) {
                    for (JsonNode id : data.path("adminIds")) {
                        UUID admin = uuid(id);
                        if (admin == null) continue;
                        avis.add(new Avis(admin, "school_teacher_invited", "Nouveau professeur dans " + school,
                                "Un compte professeur a été ouvert par l’invitation du principal, sans validation "
                                        + "d’inscription. Vous pouvez le retirer de l’école.",
                                "/espace/ecoles?ecole=" + schoolId, null));
                    }
                }
            }
            case "identity.school_teacher_invitation_declined" -> {
                if (principal == null) break;
                String who = name(lookup, teacher, 60);
                who = who == null ? "Le professeur invité" : who;
                boolean elsewhere = "joined_other_school".equals(data.path("reason").asText(""));
                avis.add(new Avis(principal, "school_teacher_invitation_declined",
                        who + (elsewhere ? " a rejoint une autre école" : " a décliné votre invitation"),
                        "Son invitation à " + school + " est close.", SCHOOL_LINK, null));
            }
            case "identity.school_requests_reminder" -> {
                int pending = data.path("pending").asInt(0);
                int late = data.path("late").asInt(0);
                if (principal == null || late <= 0) break;
                avis.add(new Avis(principal, "school_requests_reminder", "Des demandes d’adhésion attendent votre réponse",
                        pending <= 1 ? "Une demande attend depuis plus de 3 jours dans " + school + "."
                                : pending + " demandes attendent dans " + school + ", dont " + late
                                        + " depuis plus de 3 jours.", SCHOOL_LINK, null));
            }
            default -> { }
        }
        UUID by = uuid(data.path("by"));
        UUID actor = actor(data);
        avis.removeIf(item -> item.recipientId().equals(by) || item.recipientId().equals(actor));
        // Un seul avis par destinataire (le principal peut être aussi le professeur concerné).
        Set<UUID> seen = new HashSet<>();
        avis.removeIf(item -> !seen.add(item.recipientId()));
        return avis;
    }

    /**
     * Départ d'un membre : élève sorti par la fin de l'accompagnement (principal et ancien professeur) ; professeur dont
     * les élèves sont confiés au principal ou au plus ancien professeur (nouveau professeur et principal, avis groupé).
     */
    private static void memberLeft(List<Avis> avis, JsonNode data, String school, UUID principal, UUID teacher,
                                   Lookup lookup) {
        UUID member = uuid(data.path("memberId"));
        if (member == null) return;
        String role = data.path("role").asText("");
        String reason = data.path("reason").asText("");
        // EVO-111 : élève devenu professeur, son adhésion d'élève prend fin ; le principal est prévenu.
        if ("learner".equals(role) && BECAME_TEACHER.equals(reason)) {
            if (principal == null) return;
            String learnerName = name(lookup, member, 60);
            avis.add(new Avis(principal, "school_learner_left", (learnerName == null ? "Un élève" : learnerName)
                    + " a quitté l’école", "Il est devenu professeur sur LinguaKlar : il ne fait plus partie des élèves de "
                    + school + ".", SCHOOL_LINK, null));
            return;
        }
        if ("learner".equals(role) && "accompaniment_ended".equals(reason)) {
            String learnerName = name(lookup, member, 60);
            String title = (learnerName == null ? "Un élève" : learnerName) + " a quitté l’école";
            String body = "L’accompagnement de son professeur a pris fin : il ne fait plus partie de " + school + ".";
            if (principal != null) avis.add(new Avis(principal, "school_learner_left", title, body, SCHOOL_LINK, null));
            if (teacher != null) avis.add(new Avis(teacher, "school_learner_left", title, body, SCHOOL_LINK, null));
            return;
        }
        int learners = data.path("learners").asInt(0);
        UUID heir = uuid(data.path("heirId"));
        if ("learner".equals(role) || learners <= 0 || heir == null) return;
        // Un compte effacé n'est jamais nommé.
        String leaver = "account_deleted".equals(reason) ? null : name(lookup, member, 40);
        String of = leaver == null ? "" : " de " + leaver;
        avis.add(new Avis(heir, "school_referent_changed", learners == 1 ? "Un élève" + of + " vous est confié"
                : learners + " élèves" + of + " vous sont confiés",
                "Leur professeur a quitté " + school + " : vous êtes désormais leur professeur dans l’école.",
                "/espace/eleves", null));
        if (principal != null && !principal.equals(heir)) {
            String heirName = name(lookup, heir, 40);
            avis.add(new Avis(principal, "school_referent_changed", (learners == 1 ? "Un élève" + of + " confié à "
                    : learners + " élèves" + of + " confiés à ") + (heirName == null ? "un professeur de l’école" : heirName),
                    "Leur professeur a quitté " + school + " : ils restent dans l’école.", SCHOOL_LINK, null));
        }
    }

    /** Élève confié au principal (ou au plus ancien professeur) au départ de son professeur de l'école. */
    private static void referentChanged(List<Avis> avis, UUID learner, UUID teacher, JsonNode data, Lookup lookup) {
        if (teacher == null) return;
        String teacherName = name(lookup, teacher, 40);
        avis.add(new Avis(learner, "school_referent_changed", (teacherName == null ? "Un nouveau professeur"
                : teacherName) + " est maintenant votre professeur dans " + schoolLabel(data),
                "Votre professeur a quitté l’école ; vous y restez, avec un nouveau professeur référent.", SCHOOL_LINK,
                learner));
    }

    /** « Nom de l'école » entre guillemets (60 caractères au plus), ou « l’école ». */
    static String schoolLabel(JsonNode data) {
        String name = data == null ? "" : data.path("schoolName").asText("").strip();
        return name.isEmpty() ? "l’école" : "« " + ExchangeRules.truncate(name, 60) + " »";
    }

    /** Nom affiché tronqué, ou null s'il est inconnu. */
    private static String name(Lookup lookup, UUID id, int max) {
        if (id == null) return null;
        String name = lookup.name(id);
        return name == null || name.isBlank() ? null : ExchangeRules.truncate(name.strip(), max);
    }

    // --- Certificats et professeurs certifiés (EVO-108 à EVO-111) ----------------------------------------------------

    /** Cause portée par les événements existants quand un élève devient professeur (« Devenir professeur »). */
    static final String BECAME_TEACHER = "became_teacher";
    /** Lien des avis sur les certificats : onglet des certificats du profil (le lien d'un avis reste dans l'espace). */
    static final String CERTIFICATES_LINK = "/espace/profil?onglet=certificats";
    /** Motif d'un refus cité dans l'avis, au plus (le corps d'un avis tient en 300 caractères). */
    static final int REASON_MAX = 180;
    /**
     * Événements d'Identités qui donnent un avis de certification. Le dépôt ou le retrait d'un certificat externe
     * ({@code language_certificate_submitted|withdrawn}) et la demande « Devenir professeur »
     * ({@code teacher_application_submitted}) n'en donnent aucun : l'administration les voit dans « À traiter ».
     */
    static final Set<String> CERTIFICATION_EVENTS = Set.of("identity.certificate_issued", "identity.certificate_revoked",
            "identity.language_certificate_verified", "identity.language_certificate_refused",
            "identity.teacher_application_approved", "identity.teacher_application_refused",
            "identity.teacher_certificate_required", "identity.teacher_certificate_expired",
            "identity.teacher_certificate_exempted", "identity.teacher_certificate_exemption_revoked",
            "identity.teacher_title_pending", "identity.teacher_title_acquired");
    /** Lien des avis du titre du professeur adressés à l'élève : son contrat, où figure son professeur (EVO-142). */
    static final String TEACHER_TITLE_LINK = "/espace/contrat";
    private static final java.util.regex.Pattern LEVEL = java.util.regex.Pattern.compile("[ABC][12]");
    private static final java.util.regex.Pattern CODE =
            java.util.regex.Pattern.compile("LK-(A1|A2|B1|B2)-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}");

    /**
     * Avis des certificats et des professeurs certifiés (catégories {@code certificate} et {@code teacher}, jamais
     * masquables, comme {@code account}) ; jamais à l'auteur ({@code by} ou {@code actorId}) :
     * <ul>
     *   <li>{@code certificate_issued} : le titulaire (code de vérification) et son professeur référent ;</li>
     *   <li>{@code certificate_revoked} : le titulaire, sans le motif (lu dans son profil) ;</li>
     *   <li>{@code language_certificate_verified|refused} : le titulaire du certificat externe
     *   ({@code teacher_certificate_verified}, niveau enseignable ; {@code teacher_certificate_refused}, avec le
     *   motif) ;</li>
     *   <li>{@code teacher_application_approved|refused} : l'auteur de la demande « Devenir professeur » (refus : avec
     *   le motif) ;</li>
     *   <li>{@code teacher_certificate_required} : le professeur sans certificat vérifié (compte neuf, ou rappel du
     *   délai de 30 jours avec sa date) ; {@code teacher_certificate_expired} : délai passé ;</li>
     *   <li>EVO-142 : {@code teacher_certificate_exempted} et {@code teacher_certificate_exemption_revoked} au
     *   professeur exempté du certificat, ou dont l'exemption est retirée (sans le motif, interne à l'administration) ;
     *   {@code teacher_title_pending} à l'élève rattaché à un professeur sans titre (« Professeur en attente de
     *   certificat ») et {@code teacher_title_acquired} à chaque élève actuel quand le titre est acquis.</li>
     * </ul>
     */
    static List<Avis> certification(Event event, Lookup lookup) {
        JsonNode data = event.data();
        if (data == null) return List.of();
        List<Avis> avis = new ArrayList<>();
        String level = level(data.path("levelCode"));
        switch (event.type()) {
            case "identity.certificate_issued" -> {
                UUID holder = uuid(data.path("holderId"));
                if (holder == null) holder = event.learnerId();
                if (holder == null) break;
                String code = code(data.path("code"));
                String of = level == null ? "" : " " + level;
                avis.add(new Avis(holder, "certificate_issued", "Votre certificat LinguaKlar" + of + " est délivré",
                        "Bravo, vous avez réussi l’examen de passage" + of + ". " + (code == null
                                ? "Retrouvez votre certificat dans votre profil." : "Code de vérification : " + code
                                + ", à partager pour prouver votre niveau."), CERTIFICATES_LINK, holder));
                UUID teacher = uuid(data.path("teacherId"));
                if (teacher != null && !teacher.equals(holder)) {
                    String learnerName = name(lookup, holder, 60);
                    avis.add(new Avis(teacher, "certificate_issued", (learnerName == null ? "Votre élève" : learnerName)
                            + " a obtenu le certificat LinguaKlar" + of, "Il a réussi l’examen de passage" + of
                            + (code == null ? "." : " ; son certificat se vérifie avec le code " + code + "."),
                            "/espace/eleves/" + holder, holder));
                }
            }
            case "identity.certificate_revoked" -> {
                UUID holder = uuid(data.path("holderId"));
                if (holder == null) holder = event.learnerId();
                if (holder == null) break;
                String code = code(data.path("code"));
                avis.add(new Avis(holder, "certificate_revoked", "Votre certificat LinguaKlar" + (level == null ? ""
                        : " " + level) + " a été retiré", (code == null ? "L’équipe LinguaKlar a retiré ce certificat."
                        : "L’équipe LinguaKlar a retiré le certificat " + code + ".") + " Le motif figure dans votre "
                        + "profil ; écrivez à l’équipe depuis vos messages pour toute question.", CERTIFICATES_LINK,
                        event.learnerId()));
            }
            case "identity.language_certificate_verified" -> {
                UUID user = uuid(data.path("userId"));
                if (user == null) break;
                String upTo = level(data.path("teachableUpTo"));
                avis.add(new Avis(user, "teacher_certificate_verified", "Votre certificat " + external(data, level)
                        + " est vérifié", (upTo == null ? "Vous pouvez désormais accueillir des élèves."
                        : "Vous pouvez enseigner jusqu’au niveau " + upTo + ".") + " Le scan a été effacé.",
                        CERTIFICATES_LINK, null));
            }
            case "identity.language_certificate_refused" -> {
                UUID user = uuid(data.path("userId"));
                if (user == null) break;
                avis.add(new Avis(user, "teacher_certificate_refused", "Votre certificat " + external(data, level)
                        + " n’a pas été accepté", motive(data) + "Le scan a été effacé ; vous pouvez envoyer un autre "
                        + "certificat.", CERTIFICATES_LINK, null));
            }
            case "identity.teacher_application_approved" -> {
                UUID user = uuid(data.path("userId"));
                if (user == null) user = event.learnerId();
                if (user == null) break;
                avis.add(new Avis(user, "teacher_application_approved", "Vous êtes désormais professeur sur LinguaKlar",
                        "Complétez votre profil enseignant (langues, niveaux, présentation) pour accueillir vos premiers "
                                + "élèves. Vos certificats et votre historique sont conservés.", "/espace/profil", null));
            }
            case "identity.teacher_application_refused" -> {
                UUID user = uuid(data.path("userId"));
                if (user == null) user = event.learnerId();
                if (user == null) break;
                avis.add(new Avis(user, "teacher_application_refused",
                        "Votre demande pour devenir professeur n’a pas été acceptée", motive(data)
                                + "Vous restez élève et gardez votre parcours.", CERTIFICATES_LINK, user));
            }
            case "identity.teacher_certificate_required" -> {
                UUID teacher = uuid(data.path("teacherId"));
                if (teacher == null) teacher = event.subjectId();
                if (teacher == null) break;
                String day = deadlineDay(data.path("deadline"));
                if (day == null) {
                    avis.add(new Avis(teacher, "teacher_certificate_required", "Ajoutez votre certificat de langue",
                            "Pour accueillir des élèves, ajoutez un certificat de niveau B1 au moins : certificat "
                                    + "LinguaKlar, ou Goethe, telc, ÖSD, TestDaF ou DSH vérifié par l’équipe LinguaKlar.",
                            CERTIFICATES_LINK, null));
                    break;
                }
                int left = data.path("daysLeft").isIntegralNumber() ? data.path("daysLeft").asInt() : -1;
                String title = left > 1 ? "Il vous reste " + left + " jours pour ajouter votre certificat de langue"
                        : left == 1 ? "Il vous reste 1 jour pour ajouter votre certificat de langue"
                        : "Ajoutez votre certificat de langue d’ici le " + day;
                avis.add(new Avis(teacher, "teacher_certificate_required", title, "Sans certificat de niveau B1 au "
                        + "moins vérifié d’ici le " + day + ", vous garderez vos élèves actuels mais quitterez l’annuaire "
                        + "et n’en accueillerez plus de nouveaux.", CERTIFICATES_LINK, null));
            }
            case "identity.teacher_certificate_expired" -> {
                UUID teacher = uuid(data.path("teacherId"));
                if (teacher == null) teacher = event.subjectId();
                if (teacher == null) break;
                avis.add(new Avis(teacher, "teacher_certificate_expired",
                        "Le délai pour ajouter votre certificat de langue est passé", "Vous gardez vos élèves actuels, "
                                + "mais vous n’apparaissez plus dans l’annuaire et n’en accueillez plus de nouveaux. "
                                + "Ajoutez un certificat de niveau B1 au moins pour retrouver votre place.",
                        CERTIFICATES_LINK, null));
            }
            case "identity.teacher_certificate_exempted" -> {
                UUID teacher = uuid(data.path("teacherId"));
                if (teacher == null) teacher = event.subjectId();
                if (teacher == null) break;
                String upTo = level(data.path("teachableUpTo"));
                if (upTo == null) upTo = level;
                avis.add(new Avis(teacher, "teacher_certificate_exempted", "Vous êtes exempté du certificat de langue",
                        "L’équipe LinguaKlar vous a exempté du certificat : votre titre de professeur est acquis"
                                + (upTo == null ? "." : " et vous pouvez enseigner " + span(upTo) + "."),
                        CERTIFICATES_LINK, null));
            }
            case "identity.teacher_certificate_exemption_revoked" -> {
                UUID teacher = uuid(data.path("teacherId"));
                if (teacher == null) teacher = event.subjectId();
                if (teacher == null) break;
                boolean pending = data.path("titlePending").asBoolean(true);
                String day = deadlineDay(data.path("deadline"));
                String body;
                if (!pending) {
                    body = "Votre certificat vérifié vous permet toujours d’enseigner.";
                } else if (day != null) {
                    body = "Ajoutez un certificat de niveau B1 au moins vérifié d’ici le " + day + " : vous gardez vos "
                            + "élèves actuels, qui voient « Professeur en attente de certificat ».";
                } else {
                    body = "Ajoutez un certificat de niveau B1 au moins vérifié : vous gardez vos élèves actuels, qui "
                            + "voient « Professeur en attente de certificat ».";
                }
                avis.add(new Avis(teacher, "teacher_certificate_exemption_revoked",
                        "Votre exemption du certificat de langue a été retirée", body
                                + " Écrivez à l’équipe depuis vos messages pour toute question.", CERTIFICATES_LINK,
                        null));
            }
            case "identity.teacher_title_pending" -> {
                UUID learner = uuid(data.path("learnerId"));
                if (learner == null) learner = event.learnerId();
                if (learner == null) break;
                String teacherName = name(lookup, uuid(data.path("teacherId")), 60);
                String day = deadlineDay(data.path("deadline"));
                avis.add(new Avis(learner, "teacher_title_pending", "Votre professeur est en attente de certificat",
                        (teacherName == null ? "Votre professeur" : teacherName) + " vous accompagne en attendant la "
                                + "vérification de son certificat de langue" + (day == null ? "" : ", prévue d’ici le "
                                + day) + ". Vous serez prévenu dès qu’il aura obtenu son titre de professeur.",
                        TEACHER_TITLE_LINK, learner));
            }
            case "identity.teacher_title_acquired" -> {
                UUID learner = uuid(data.path("learnerId"));
                if (learner == null) learner = event.learnerId();
                if (learner == null) break;
                String teacherName = name(lookup, uuid(data.path("teacherId")), 60);
                avis.add(new Avis(learner, "teacher_title_acquired", "Votre professeur a obtenu son titre",
                        (teacherName == null ? "Votre professeur" : teacherName) + " a désormais son titre de "
                                + "professeur LinguaKlar : la mention « Professeur en attente de certificat » disparaît.",
                        TEACHER_TITLE_LINK, learner));
            }
            default -> { }
        }
        UUID by = uuid(data.path("by"));
        UUID actor = actor(data);
        avis.removeIf(item -> item.recipientId().equals(by) || item.recipientId().equals(actor));
        return avis;
    }

    /** « les niveaux A1 à B1 », ou « le niveau A1 » pour une exemption jusqu’au A1. */
    private static String span(String upTo) {
        return "A1".equals(upTo) ? "le niveau A1" : "les niveaux A1 à " + upTo;
    }

    /** Niveau du cadre européen (A1 à C2) lu dans l'événement, ou null. */
    private static String level(JsonNode node) {
        String value = node == null ? "" : node.asText("").strip();
        return LEVEL.matcher(value).matches() ? value : null;
    }

    /** Code d'un certificat LinguaKlar de forme valide, ou null. */
    private static String code(JsonNode node) {
        String value = node == null ? "" : node.asText("").strip();
        return CODE.matcher(value).matches() ? value : null;
    }

    /** « Goethe-Institut B2 », « de langue C1 » : organisme (intitulé de l'événement ou connu) et niveau. */
    static String external(JsonNode data, String level) {
        String label = data.path("organizationLabel").asText("").strip().replaceAll("\\s+", " ");
        if (label.isEmpty()) {
            label = switch (data.path("organization").asText("")) {
                case "goethe" -> "Goethe-Institut";
                case "telc" -> "telc";
                case "osd" -> "ÖSD";
                case "testdaf" -> "TestDaF";
                case "dsh" -> "DSH";
                default -> "de langue";
            };
        }
        return ExchangeRules.truncate(label, 40) + (level == null ? "" : " " + level);
    }

    /** « Motif : … » d'un refus (espaces réduits, tronqué), suivi d'une espace ; vide sans motif. */
    static String motive(JsonNode data) {
        String reason = data.path("reason").asText("").strip().replaceAll("\\s+", " ");
        if (reason.isEmpty()) return "";
        String text = ExchangeRules.truncate(reason, REASON_MAX);
        return "Motif : " + text + (text.endsWith(".") || text.endsWith("…") || text.endsWith("!") || text.endsWith("?")
                ? " " : ". ");
    }

    // --- Mineurs et suiveurs (EVO-102) --------------------------------------------------------------------------------

    static final String IDENTITY_CHECK = "identity.identity_check_";

    /**
     * Rappel du compte à rebours : l'élève (« Mes suiveurs ») et son professeur référent (fiche de l'élève), avec la
     * date de l'échéance ; jamais masquable (catégorie account).
     */
    private static void minorReminder(List<Avis> avis, UUID learner, JsonNode data, Contacts contacts, Lookup lookup) {
        String day = deadlineDay(data.path("deadline"));
        String until = day == null ? "à l’échéance" : "d’ici le " + day;
        avis.add(new Avis(learner, "account_minor_reminder", "Votre compte a besoin d’un suiveur",
                "Sans parent ou tuteur qui accepte de vous suivre " + until + ", votre compte sera supprimé. "
                        + "Invitez-le depuis « Mes suiveurs ».", "/espace/profil?onglet=suiveurs", learner));
        UUID teacher = uuid(data.path("teacherId"));
        if (teacher == null) teacher = contacts.teacherId();
        if (teacher == null) return;
        String name = lookup.name(learner);
        avis.add(new Avis(teacher, "account_minor_reminder", name == null || name.isBlank()
                ? "Un élève de moins de 15 ans n’a pas de suiveur" : ExchangeRules.truncate(name, 60)
                        + " n’a pas encore de suiveur",
                "Sans suiveur accepté " + until + ", son compte sera supprimé. Vous pouvez en inviter un depuis sa fiche.",
                "/espace/eleves/" + learner, learner));
    }

    /** Pièce d'identité vérifiée, refusée ou expirée : le suiveur (sujet de l'événement), sans le motif d'un refus. */
    private static List<Avis> identityCheck(Event event) {
        JsonNode data = event.data();
        UUID follower = data == null ? null : uuid(data.path("followerId"));
        if (follower == null || follower.equals(actor(data))) return List.of();
        String link = "/espace/profil?onglet=identite";
        return switch (event.type()) {
            case "identity.identity_check_verified" -> List.of(new Avis(follower, "account_identity_verified",
                    "Votre identité est vérifiée", "L’équipe LinguaKlar a vérifié votre pièce d’identité ; le fichier "
                            + "a été effacé.", link, null));
            case "identity.identity_check_refused" -> List.of(new Avis(follower, "account_identity_refused",
                    "Votre pièce d’identité n’a pas été acceptée", "Lisez le motif dans votre espace ; le fichier a été "
                            + "effacé et vous pouvez en envoyer une autre.", link, null));
            case "identity.identity_check_expired" -> List.of(new Avis(follower, "account_identity_expired",
                    "Votre pièce d’identité n’a pas été vérifiée à temps", "Le fichier a été effacé au bout de 30 jours ; "
                            + "vous pouvez en envoyer une nouvelle.", link, null));
            default -> List.of();
        };
    }

    /** Jour français d'une échéance ISO (date et heure), au fuseau de Paris, ou null. */
    static String deadlineDay(JsonNode node) {
        if (node == null || !node.isTextual()) return null;
        try {
            // Date et heure ISO, lue à l'heure de Paris ; ou jour seul (AAAA-MM-JJ), déjà un jour de Paris : c'est ce
            // qu'Identités envoie pour le délai du certificat d'un professeur (teacher_certificate_required).
            String text = node.asText();
            LocalDate day = text.length() == 10 ? LocalDate.parse(text) : java.time.OffsetDateTime.parse(text)
                    .atZoneSameInstant(java.time.ZoneId.of("Europe/Paris")).toLocalDate();
            return (day.getDayOfMonth() == 1 ? "1er" : Integer.toString(day.getDayOfMonth())) + " " + DAY.format(day);
        } catch (java.time.format.DateTimeParseException error) {
            return null;
        }
    }

    // --- Comptes invités validés par l'administration (EVO-134) ------------------------------------------------------

    static final String INVITED_ACCOUNT = "identity.invited_account_";

    /**
     * Décision sur un compte invité (catégorie account, jamais masquable) :
     * <ul>
     *   <li>{@code invited_account_approved} : l'invité ({@code account_approved}) ; l'invitant et, pour un suiveur
     *   invité par le professeur, l'élève suivi ({@code account_invitation_approved}) ;</li>
     *   <li>{@code invited_account_rejected} (refus de l'administration, ou {@code reason} « withdrawn » : retrait par la
     *   personne) : l'invitant et l'élève suivi ({@code account_invitation_rejected|withdrawn}).</li>
     * </ul>
     * Le nom de l'invité vient de l'événement (un compte refusé est effacé aussitôt) ; jamais l'administrateur auteur.
     */
    static List<Avis> invitedAccount(Event event) {
        JsonNode data = event.data();
        if (data == null) return List.of();
        boolean approved = event.type().endsWith("approved");
        boolean withdrawn = "withdrawn".equals(data.path("reason").asText(""));
        String kind = data.path("kind").asText("");
        String role = data.path("role").asText("");
        String name = data.path("name").asText("").strip();
        String who = name.isEmpty() ? "la personne invitée" : name;
        UUID invitee = uuid(data.path("userId"));
        UUID inviter = uuid(data.path("inviterId"));
        UUID learner = uuid(data.path("learnerId"));
        String link = switch (kind) {
            case "school" -> SCHOOL_LINK;
            case "follower" -> "/espace/profil?onglet=suiveurs";
            case "tester" -> "/espace/tests";
            default -> "/espace/eleves";
        };
        List<Avis> avis = new ArrayList<>();
        if (approved && invitee != null) {
            avis.add(new Avis(invitee, "account_approved", "Votre compte est validé",
                    "follower".equals(role) ? "Bienvenue sur LinguaKlar : acceptez de suivre l’élève qui vous a invité."
                            : "Bienvenue sur LinguaKlar : votre espace est ouvert.", "/espace", null));
        }
        String title = approved ? "Le compte de " + who + " est validé"
                : withdrawn ? who + " a retiré son compte" : "Le compte de " + who + " n’a pas été validé";
        String body;
        if (approved) {
            body = switch (kind) {
                case "school" -> "teacher".equals(role) ? "Ce professeur fait désormais partie de l’école."
                        : "Cet élève fait désormais partie de l’école.";
                case "follower" -> "Il pourra suivre les progrès de l’élève dès qu’il aura accepté.";
                case "tester" -> "Ce compte de test est ouvert.";
                default -> "Votre élève peut commencer son parcours.";
            };
        } else {
            body = withdrawn ? "La personne a retiré sa demande : son compte a été effacé."
                    : "L’équipe LinguaKlar n’a pas ouvert ce compte : ses informations ont été effacées.";
        }
        String precision = approved ? "account_invitation_approved"
                : withdrawn ? "account_invitation_withdrawn" : "account_invitation_rejected";
        if (inviter != null && !inviter.equals(invitee)) avis.add(new Avis(inviter, precision, title, body, link, null));
        if (learner != null && !learner.equals(inviter) && !learner.equals(invitee)) {
            avis.add(new Avis(learner, precision, title, body, "/espace/profil?onglet=suiveurs", learner));
        }
        UUID by = uuid(data.path("by"));
        UUID actor = actor(data);
        avis.removeIf(item -> item.recipientId().equals(by) || item.recipientId().equals(actor));
        return avis;
    }

    // --- Inscription validée par l'administration (EVO-149) -------------------------------------------------------

    static final String SIGNUP_APPROVED = "identity.signup_approved";

    /**
     * Inscription validée (catégorie account, jamais masquable) : le titulaire du compte ({@code account_approved}, même
     * genre qu'un compte invité validé). {@code opened} faux : compte déjà ouvert par l'accès immédiat, qui ne risque
     * plus d'être supprimé ; vrai : l'espace vient de s'ouvrir. Jamais l'administrateur auteur.
     */
    static List<Avis> signupApproved(Event event) {
        JsonNode data = event.data();
        UUID account = data == null ? null : uuid(data.path("userId"));
        if (account == null) account = event.subjectId();
        if (account == null || data == null) return List.of();
        UUID by = uuid(data.path("by"));
        if (account.equals(by) || account.equals(actor(data))) return List.of();
        boolean opened = data.path("opened").asBoolean(false);
        return List.of(new Avis(account, "account_approved", "Votre compte est validé", opened
                ? "Bienvenue sur LinguaKlar : votre espace est ouvert."
                : "L’équipe LinguaKlar a vérifié votre inscription : votre compte est définitivement ouvert.",
                "/espace", null));
    }

    // --- Testeurs (EVO-058) -------------------------------------------------------------------------------------------

    static final String TESTER_GRANTED = "identity.tester_granted";

    /**
     * Compte devenu testeur ({@code by} « admin » : marqué par l'administration ; « invitation » : activé depuis
     * l'invitation d'un testeur) : avis au compte, sujet de l'événement (l'élève de l'événement à défaut) ; jamais à
     * l'auteur de l'action.
     */
    private static List<Avis> testerGranted(Event event) {
        UUID account = event.subjectId() != null ? event.subjectId() : event.learnerId();
        if (account == null) return List.of();
        UUID actor = event.data() == null ? null : actor(event.data());
        if (account.equals(actor)) return List.of();
        return List.of(new Avis(account, "tester_granted", "Vous êtes testeur de LinguaKlar",
                "Un espace « Tests » s’ajoute à votre menu : vérifiez chaque fonctionnalité et donnez votre avis.",
                "/espace/tests", null));
    }

    // --- Suiveurs (EVO-022), certificat (EVO-021), annuaire (EVO-023) -----------------------------------------------

    /**
     * Jalon d'un élève pour chacun de ses suiveurs actifs : niveau validé ({@code level}, détail : le niveau), objectif
     * atteint ({@code objective}, détail : le niveau visé), examen blanc fait ({@code mock}, détail : le format).
     */
    private static void milestone(List<Avis> avis, UUID learner, Contacts contacts, Lookup lookup, String what,
                                  String detail) {
        if (contacts.followerIds().isEmpty()) return;
        String name = lookup.name(learner);
        String who = name == null || name.isBlank() ? "L’élève que vous suivez" : name;
        boolean known = detail != null && !detail.isBlank();
        String title;
        String body;
        switch (what) {
            case "level" -> {
                title = who + (known ? " a validé le niveau " + detail : " a validé son niveau");
                body = "Félicitations ! Le niveau suivant s’ouvre dans son parcours.";
            }
            case "objective" -> {
                title = who + " a atteint son objectif" + (known ? " : niveau " + detail : "");
                body = "Son parcours est terminé : un beau moment pour le féliciter.";
            }
            default -> {
                title = who + " a passé un examen blanc";
                body = known ? "Format " + detail + " : retrouvez ses résultats par épreuve dans votre suivi."
                        : "Retrouvez ses résultats par épreuve dans votre suivi.";
            }
        }
        for (UUID follower : contacts.followerIds()) {
            avis.add(new Avis(follower, "follow_milestone", title, body, "/espace/suivi", learner));
        }
    }

    /**
     * Lien de suivi ouvert ou fermé : l'élève (« Claire suit désormais vos progrès ») et le suiveur (« Vous suivez
     * désormais les progrès de Léa »), sauf l'auteur. Fermeture : seulement d'un lien qui était actif (une invitation
     * refusée ou expirée n'est pas un suivi qui s'arrête), jamais pour un effacement de compte.
     */
    private static void followerLink(List<Avis> avis, UUID learner, JsonNode data, Lookup lookup, boolean linked) {
        UUID follower = uuid(data.path("followerId"));
        if (follower == null) return;
        if (!linked) {
            if ("erasure".equals(data.path("reason").asText(""))) return;
            String previous = data.path("previousStatus").asText("");
            if (!"active".equals(previous) && !"suspended".equals(previous)) return;
        }
        String followerName = lookup.name(follower);
        String learnerName = lookup.name(learner);
        String someone = followerName == null || followerName.isBlank() ? null : followerName;
        String learnerWho = learnerName == null || learnerName.isBlank() ? "l’élève" : learnerName;
        // EVO-111 : élève devenu professeur, ses liens de suivi prennent fin ; seul le suiveur est prévenu (l'intéressé
        // reçoit l'avis de sa demande acceptée).
        if (!linked && BECAME_TEACHER.equals(data.path("reason").asText(""))) {
            String who = learnerName == null || learnerName.isBlank() ? "L’élève que vous suiviez"
                    : ExchangeRules.truncate(learnerName.strip(), 60);
            avis.add(new Avis(follower, "follow_unlinked", who + " est devenu professeur",
                    "Son parcours d’élève est clos : ce suivi prend fin. Vos échanges restent dans vos messages.",
                    "/espace/suivi", learner));
            return;
        }
        if (linked) {
            avis.add(new Avis(learner, "follow_linked", someone == null ? "Un suiveur suit désormais vos progrès"
                    : someone + " suit désormais vos progrès",
                    "Il voit votre avancement, sans vos réponses ni vos copies, et peut vous écrire.",
                    "/espace/profil?onglet=suiveurs", learner));
            avis.add(new Avis(follower, "follow_linked", "Vous suivez désormais les progrès de " + learnerWho,
                    "Sa synthèse et vos échanges sont dans votre espace de suivi.", "/espace/suivi", learner));
        } else {
            avis.add(new Avis(learner, "follow_unlinked", someone == null ? "Un suiveur ne suit plus vos progrès"
                    : someone + " ne suit plus vos progrès", "Vos échanges restent consultables dans vos messages.",
                    "/espace/profil?onglet=suiveurs", learner));
            avis.add(new Avis(follower, "follow_unlinked", "Vous ne suivez plus les progrès de " + learnerWho,
                    "Ce suivi a pris fin.", "/espace/suivi", learner));
        }
    }

    /**
     * Suiveur proposé par le professeur ou l'administration : l'élève est prévenu (lien imposé à un élève de moins de 15
     * ans : désigné) ; le suiveur, s'il a déjà un compte, voit l'invitation dans son espace (sauf s'il en est l'auteur).
     */
    private static void followerInvited(List<Avis> avis, UUID learner, JsonNode data, Lookup lookup) {
        String actorRole = data.path("actorRole").asText("");
        UUID follower = uuid(data.path("followerId"));
        String followerName = follower == null ? null : lookup.name(follower);
        if ("teacher".equals(actorRole) || "admin".equals(actorRole)) {
            String who = "teacher".equals(actorRole) ? "Votre professeur" : ExchangeRules.TEAM_NAME;
            String whom = followerName == null || followerName.isBlank() ? "un suiveur" : followerName;
            boolean imposed = data.path("imposed").asBoolean(false);
            avis.add(new Avis(learner, "follow_invited", imposed ? who + " a désigné " + whom + " pour suivre vos progrès"
                    : who + " propose " + whom + " comme suiveur",
                    imposed ? "Ce suivi commencera dès que l’invitation sera acceptée."
                            : "Vous pourrez accepter ou refuser ce suivi depuis votre profil.",
                    "/espace/profil?onglet=suiveurs", learner));
        }
        if (follower != null) {
            String learnerName = lookup.name(learner);
            avis.add(new Avis(follower, "follow_invited", learnerName == null || learnerName.isBlank()
                    ? "Nouvelle invitation à suivre un élève" : "Invitation à suivre les progrès de " + learnerName,
                    "Acceptez-la depuis votre espace de suivi.", "/espace/suivi", learner));
        }
    }

    /**
     * Avenant accepté qui change le certificat visé (EVO-021) : l'élève, s'il n'a pas décidé lui-même. Son propre
     * avis d'acceptation (proposition de l'élève) est remplacé par celui-ci (un avis par destinataire et par événement).
     */
    private static void certificate(List<Avis> avis, UUID learner, JsonNode data, Lookup lookup) {
        int number = data.path("number").asInt(0);
        UUID decidedBy = uuid(data.path("decidedBy"));
        if (number <= 1 || learner.equals(decidedBy) || !data.has("targetCertificateFormat")) return;
        String format = data.path("targetCertificateFormat").asText("");
        Optional<String> previous = lookup.previousCertificate(pathId(data), number);
        if (previous.isEmpty() || previous.get().equals(format)) return;
        String level = data.path("targetLevel").asText("");
        boolean accepted = avis.removeIf(item -> learner.equals(item.recipientId()));
        String title = format.isEmpty() ? "Votre objectif ne vise plus de certificat"
                : "Votre objectif vise maintenant un certificat " + familyLabel(format) + (level.isEmpty() ? "" : " " + level);
        String body = accepted ? "Votre proposition a été acceptée : votre planning suit désormais ces conditions."
                : format.isEmpty() ? "Votre niveau visé ne change pas : consultez votre contrat."
                : "Vos examens blancs suivent désormais ce format : consultez votre contrat.";
        avis.add(new Avis(learner, "contract_certificate", title, body, "/espace/contrat", learner));
    }

    /**
     * Contrat de relais (EVO-023, §8.6) : la demande de l'annuaire acceptée, Apprentissage soumet au nouveau professeur
     * référent le contrat en vigueur ; lui seul est prévenu (l'élève n'a rien proposé).
     */
    private static void handover(List<Avis> avis, UUID learner, JsonNode data, Contacts contacts, Lookup lookup) {
        if (!"system".equals(data.path("proposedBy").asText("")) || !"pending_teacher".equals(data.path("status").asText(""))
                || contacts.teacherId() == null) {
            return;
        }
        String name = lookup.name(learner);
        String who = name == null || name.isBlank() ? "votre nouvel élève" : name;
        avis.add(new Avis(contacts.teacherId(), "contract_handover", "Contrat de " + who + " à valider",
                "Son contrat en cours vous est soumis après votre accord : acceptez-le, refusez-le ou proposez d’autres"
                        + " conditions.", "/espace/contrats", learner));
    }

    private static UUID pathId(JsonNode data) {
        return uuid(data.path("pathId"));
    }

    /** Nom d'une famille d'examens (formats imités, jamais copiés). */
    static String familyLabel(String family) {
        return switch (family) {
            case "goethe" -> "Goethe";
            case "telc" -> "telc";
            case "osd" -> "ÖSD";
            case "testdaf" -> "TestDaF";
            case "linguacap" -> "LinguaKlar";
            default -> family;
        };
    }

    /** Demande de suivi d'un professeur de l'annuaire, décidée, expirée ou retirée : l'élève (motif du refus en clair). */
    private static void directory(List<Avis> avis, String outcome, UUID learner, JsonNode data, Lookup lookup) {
        String teacherName = lookup.name(uuid(data.path("teacherId")));
        String who = teacherName == null || teacherName.isBlank() ? null : teacherName;
        switch (outcome) {
            case "accepted" -> avis.add(new Avis(learner, "directory_request_accepted",
                    who == null ? "Un professeur a accepté de vous accompagner" : who + " a accepté de vous accompagner",
                    "Il vous accompagne désormais : écrivez-lui depuis vos messages.", "/espace/messages", learner));
            case "declined" -> avis.add(new Avis(learner, "directory_request_declined",
                    who == null ? "Votre demande de suivi a été refusée" : who + " a refusé votre demande de suivi",
                    declineReason(data.path("reason").asText("")) + " Choisissez un autre professeur dans l’annuaire.",
                    "/espace/professeurs", learner));
            case "expired" -> avis.add(new Avis(learner, "directory_request_expired", "Votre demande de suivi a expiré",
                    (who == null ? "Le professeur" : who) + " n’a pas répondu dans les 7 jours : choisissez un autre"
                            + " professeur dans l’annuaire.", "/espace/professeurs", learner));
            case "withdrawn" -> avis.add(new Avis(learner, "directory_request_withdrawn", "Votre demande de suivi a été retirée",
                    "Ce professeur n’est plus disponible : choisissez-en un autre dans l’annuaire.", "/espace/professeurs",
                    learner));
            default -> { }
        }
    }

    /** Demande d'avis du professeur (EVO-074) : l'élève, invité à noter son professeur depuis son contrat. */
    private static void reviewRequested(List<Avis> avis, UUID learner, JsonNode data, Lookup lookup) {
        UUID teacher = uuid(data.path("teacherId"));
        if (teacher == null || learner.equals(actor(data))) return;
        String teacherName = lookup.name(teacher);
        avis.add(new Avis(learner, "directory_review_requested", teacherName == null || teacherName.isBlank()
                ? "Votre professeur aimerait votre avis" : teacherName + " aimerait votre avis",
                "Donnez une note de 1 à 5 étoiles et, si vous voulez, un commentaire : il aide les autres élèves à choisir.",
                "/espace/contrat?avis=1", learner));
    }

    /**
     * Avis d'un élève sur son professeur, donné ou modifié (EVO-074) : le professeur, sans la note ni le commentaire,
     * qu'il lit sur son profil.
     */
    private static void teacherReviewed(List<Avis> avis, UUID learner, JsonNode data, Lookup lookup) {
        UUID teacher = uuid(data.path("teacherId"));
        if (teacher == null || teacher.equals(actor(data))) return;
        String learnerName = lookup.name(learner);
        boolean created = data.path("created").asBoolean(true);
        String who = learnerName == null || learnerName.isBlank() ? "Un élève" : learnerName;
        avis.add(new Avis(teacher, "directory_review_received", created ? who + " vous a donné son avis"
                : who + " a modifié son avis", "Lisez-le sur votre profil, avec la note moyenne de vos élèves.",
                "/espace/profil#avis", learner));
    }

    /** Motif d'un refus de demande, en clair. */
    static String declineReason(String reason) {
        return switch (reason) {
            case "full" -> "Motif : il n’a plus de place pour un nouvel élève.";
            case "levels" -> "Motif : il n’enseigne pas votre niveau.";
            case "availability" -> "Motif : ses disponibilités ne correspondent pas à votre rythme.";
            default -> "Motif : autre raison.";
        };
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
     * Fin de l'accompagnement (EVO-072) : l'élève qui quitte son professeur le prévient ; le professeur qui laisse un
     * élève le prévient. Un retour à l'autonomie décidé par l'administration reste sans avis, comme avant.
     */
    private static void accompanimentEnded(List<Avis> avis, UUID learner, UUID previousTeacher, String source, Lookup lookup) {
        if (previousTeacher == null) return;
        if (BECAME_TEACHER.equals(source)) {
            // EVO-111 : l'élève est devenu professeur ; seul l'ancien référent est prévenu.
            String learnerName = lookup.name(learner);
            avis.add(new Avis(previousTeacher, "assignment_teacher", (learnerName == null || learnerName.isBlank()
                    ? "Votre élève" : ExchangeRules.truncate(learnerName.strip(), 60))
                    + " est devenu professeur : votre accompagnement prend fin",
                    "Son parcours d’élève est clos ; vos échanges passés restent dans vos messages.", "/espace/eleves",
                    learner));
        } else if ("learner_left".equals(source)) {
            String learnerName = lookup.name(learner);
            avis.add(new Avis(previousTeacher, "assignment_teacher", learnerName == null ? "Un élève a quitté votre accompagnement"
                    : learnerName + " a quitté votre accompagnement",
                    "Son suivi ne vous est plus accessible ; vos échanges passés restent dans vos messages.", "/espace/eleves", learner));
        } else if ("teacher_left".equals(source)) {
            String teacherName = lookup.name(previousTeacher);
            avis.add(new Avis(learner, "assignment_teacher", teacherName == null ? "Votre professeur ne vous accompagne plus"
                    : teacherName + " ne vous accompagne plus",
                    "Votre parcours continue en autonomie. Choisissez un autre professeur quand vous voulez.",
                    "/espace/professeurs", learner));
        }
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
        // Genre écrit en entier (EVO-146 : relevé par infra/ci/check-notifications.mjs).
        String kind = switch (what) {
            case "updated" -> "planning_updated";
            case "paused" -> "planning_paused";
            default -> "planning_resumed";
        };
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
        String by = byTeacher ? "par votre professeur" : "par l’équipe LinguaKlar";
        switch (what) {
            case "updated" -> avis.add(new Avis(learner, kind, "Votre planning a été mis à jour " + by,
                    "Vos prochaines séances tiennent compte de ce changement.", "/espace/planning", learner));
            case "paused" -> avis.add(new Avis(learner, kind, "Votre parcours a été mis en pause " + by,
                    "Vos séances reprendront avec votre parcours.", "/espace/planning", learner));
            default -> avis.add(new Avis(learner, kind, resume == null ? "Votre parcours reprend"
                    : "Reprise de votre parcours prévue le " + resume,
                    byTeacher ? "Décidée par votre professeur." : "Décidée par l’équipe LinguaKlar.", "/espace/planning", learner));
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
            avis.add(new Avis(learner, accepted ? "contract_accepted" : "contract_rejected", accepted ? "Votre proposition de contrat a été acceptée"
                    : "Votre proposition de contrat a été refusée",
                    accepted ? (byTeacher ? "Votre professeur l’a acceptée" : "L’équipe LinguaKlar l’a acceptée")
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
        avis.add(new Avis(proposer, accepted ? "contract_accepted" : "contract_rejected", who + (accepted ? " a accepté" : " a refusé")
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
