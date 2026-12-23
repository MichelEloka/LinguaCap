package org.linguacap.tracking;

import io.agroal.api.AgroalDataSource;
import jakarta.annotation.PreDestroy;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.sql.Array;
import java.sql.Connection;
import java.sql.SQLException;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.linguacap.tracking.PushRules.Item;
import org.linguacap.tracking.PushRules.Payload;

/**
 * Notifications push sur l'appareil (EVO-063, immédiates depuis EVO-078) : abonnements des appareils et envois. Règles
 * dans {@link PushRules}, chiffrement et VAPID dans {@link WebPush}. Sans clés VAPID valides dans la configuration, rien
 * n'est envoyé et la clé publique servie est nulle.
 *
 * <p>La base remplit une file ({@code tracking.push_queue}) à chaque avis ou message destiné à un compte qui a un
 * appareil. Un passage la vide ({@link #dispatch()} aussitôt après un message ou un import d'avis, ou à la demande de
 * l'interface ; le traitement périodique rattrape le reste) : éléments pris sans doublon, relus (encore non lus ?), puis
 * envoyés hors transaction (300 au plus par page, 60 s) ; un appareil que le service push ne connaît plus (404, 410) est
 * retiré, comme après 10 échecs de suite. Au mieux : un passage interrompu ne renvoie pas ce qu'il a pris.
 */
@ApplicationScoped
class Pushes {
    private static final Logger LOG = Logger.getLogger(Pushes.class);
    static final Duration SEND_WAIT = Duration.ofSeconds(60);
    static final Duration TOKEN_REUSE = Duration.ofHours(1);
    /** Pages de la file vidées au plus par passage. */
    static final int MAX_ROUNDS = 5;
    /** Vagues d'envois au plus par page de la file (EVO-140), de PushRules.MAX_SENDS appareils chacune. */
    static final int SEND_WAVES = 4;

    @Inject AgroalDataSource dataSource;
    @ConfigProperty(name = "lingua.push.public-key") Optional<String> publicKeyText;
    @ConfigProperty(name = "lingua.push.private-key") Optional<String> privateKeyText;
    @ConfigProperty(name = "lingua.push.subject", defaultValue = "https://linguaklar.emichfer.org") String subject;

    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5))
            .followRedirects(HttpClient.Redirect.NEVER).build();
    private final Map<String, Token> tokens = new ConcurrentHashMap<>();
    private volatile WebPush.Keys keys;
    private volatile boolean loaded;
    private final ExecutorService executor = Executors.newSingleThreadExecutor(task -> {
        Thread thread = new Thread(task, "push-dispatch");
        thread.setDaemon(true);
        return thread;
    });
    private CompletableFuture<Void> dispatching;
    private boolean again;

    private record Token(String value, Instant renewAt) {}

    /** Abonnement envoyé par l'appareil (PushSubscription.toJSON, sans expirationTime). */
    record Subscription(String endpoint, String p256dh, String auth) {}

    record Device(UUID id, UUID userId, String endpoint, String p256dh, String auth) {}

    /**
     * Éléments à annoncer par compte (ordre d'arrivée), appareils de ces comptes et envoi de chacun (EVO-135 : résumé de
     * sa rafale) ; un compte connecté n'y figure pas.
     */
    record Batch(Map<UUID, List<Item>> items, Map<UUID, List<Device>> devices, Map<UUID, Payload> payloads) {
        static final Batch EMPTY = new Batch(Map.of(), Map.of(), Map.of());

        Batch(Map<UUID, List<Item>> items, Map<UUID, List<Device>> devices) {
            this(items, devices, payloads(items));
        }

        private static Map<UUID, Payload> payloads(Map<UUID, List<Item>> items) {
            Map<UUID, Payload> payloads = new LinkedHashMap<>();
            for (Map.Entry<UUID, List<Item>> entry : items.entrySet()) {
                Payload payload = PushRules.payload(entry.getValue());
                if (payload != null) payloads.put(entry.getKey(), payload);
            }
            return payloads;
        }
    }

    record Outcome(UUID deviceId, String host, int status) {}

    @FunctionalInterface
    interface SqlWork<T> {
        T run(Connection connection) throws SQLException;
    }

    // --- Clés ---------------------------------------------------------------------------------------------------------

    WebPush.Keys keys() {
        if (!loaded) {
            synchronized (this) {
                if (!loaded) {
                    String publicText = publicKeyText.map(String::trim).orElse("");
                    String privateText = privateKeyText.map(String::trim).orElse("");
                    if (!publicText.isEmpty() && !privateText.isEmpty()) {
                        try {
                            keys = WebPush.keys(publicText, privateText);
                        } catch (IllegalArgumentException error) {
                            // Jamais la valeur des clés dans le journal.
                            LOG.errorf("Push keys rejected (%s): push notifications disabled", error.getMessage());
                        }
                    }
                    loaded = true;
                }
            }
        }
        return keys;
    }

    /** Clé publique VAPID (applicationServerKey de l'appareil), ou null si l'envoi n'est pas configuré. */
    String publicKey() {
        WebPush.Keys current = keys();
        return current == null ? null : current.publicKey();
    }

    // --- Abonnements --------------------------------------------------------------------------------------------------

    void subscribe(UUID userId, Subscription subscription) {
        transaction(connection -> {
            save(connection, userId, subscription);
            return null;
        });
    }

    void unsubscribe(UUID userId, String endpoint) {
        transaction(connection -> remove(connection, userId, endpoint));
    }

    /**
     * Abonnement vérifié : adresse d'un service push connu, clé P-256 de l'appareil et secret de 16 octets (base64url,
     * enregistrés sans remplissage). IllegalArgumentException avec un message pour l'utilisateur sinon.
     */
    static Subscription validated(String endpoint, String p256dh, String auth) {
        if (!WebPush.allowedEndpoint(endpoint)) {
            throw new IllegalArgumentException("Adresse d’envoi refusée : utilisez le navigateur de l’appareil.");
        }
        try {
            WebPush.deviceKey(p256dh);
            WebPush.deviceSecret(auth);
        } catch (IllegalArgumentException error) {
            throw new IllegalArgumentException("Clés de l’appareil illisibles : réactivez les notifications.");
        }
        return new Subscription(endpoint, p256dh.trim().replace("=", ""), auth.trim().replace("=", ""));
    }

    /**
     * Enregistre l'appareil pour ce compte (une adresse déjà connue change de compte et de clés), puis ne garde que les
     * 10 appareils les plus récents du compte. Les valeurs sont vérifiées par l'appelant.
     */
    static void save(Connection connection, UUID userId, Subscription subscription) throws SQLException {
        try (var upsert = connection.prepareStatement("""
                insert into tracking.push_subscriptions (user_id, endpoint, p256dh, auth) values (?, ?, ?, ?)
                on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh,
                    auth = excluded.auth, updated_at = now(), failures = 0
                """)) {
            upsert.setObject(1, userId);
            upsert.setString(2, subscription.endpoint());
            upsert.setString(3, subscription.p256dh());
            upsert.setString(4, subscription.auth());
            upsert.executeUpdate();
        }
        try (var trim = connection.prepareStatement("""
                delete from tracking.push_subscriptions where user_id = ? and id not in (
                    select id from tracking.push_subscriptions where user_id = ? order by updated_at desc, id limit ?)
                """)) {
            trim.setObject(1, userId);
            trim.setObject(2, userId);
            trim.setInt(3, PushRules.MAX_DEVICES);
            trim.executeUpdate();
        }
    }

    /** Retire l'appareil de ce compte (sans effet sur l'abonnement d'un autre compte). */
    static int remove(Connection connection, UUID userId, String endpoint) throws SQLException {
        try (var delete = connection.prepareStatement(
                "delete from tracking.push_subscriptions where user_id = ? and endpoint = ?")) {
            delete.setObject(1, userId);
            delete.setString(2, endpoint);
            return delete.executeUpdate();
        }
    }

    // --- Envois -------------------------------------------------------------------------------------------------------

    /**
     * Envoi immédiat (EVO-078) : message envoyé, avis importés, action dans l'interface. Un seul passage à la fois dans
     * l'instance ; une demande arrivée pendant un passage en relance un autre à la fin (rien n'est oublié). Renvoie le
     * passage en cours, à attendre dans la requête : hors requête, Cloud Run ralentit le processeur.
     */
    CompletableFuture<Void> dispatch() {
        if (keys() == null) return CompletableFuture.completedFuture(null);
        synchronized (this) {
            again = true;
            if (dispatching == null) {
                CompletableFuture<Void> next = new CompletableFuture<>();
                dispatching = next;
                executor.execute(() -> loop(next));
            }
            return dispatching;
        }
    }

    /** {@link #dispatch()} attendu au plus {@code wait} ; au-delà, le passage continue (le traitement rattrape sinon). */
    void dispatch(Duration wait) {
        try {
            dispatch().get(wait.toMillis(), TimeUnit.MILLISECONDS);
        } catch (TimeoutException | ExecutionException error) {
            // La file garde ce qui n'a pas été pris ; le passage suivant ou le traitement l'enverra.
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
        }
    }

    private void loop(CompletableFuture<Void> done) {
        try {
            while (true) {
                synchronized (this) {
                    if (!again) {
                        dispatching = null;
                        break;
                    }
                    again = false;
                }
                try {
                    run(OffsetDateTime.now());
                } catch (RuntimeException error) {
                    LOG.warnf("Push dispatch failed: %s", error.getClass().getSimpleName());
                }
            }
        } finally {
            done.complete(null);
        }
    }

    @PreDestroy
    void stop() {
        executor.shutdownNow();
    }

    /**
     * Vide la file (traitement périodique, envoi immédiat) ; renvoie le nombre d'envois acceptés par les services push.
     * À toute heure : les rappels, seuls à attendre leurs heures, ne sont créés que dans leurs plages.
     */
    int run(OffsetDateTime now) {
        WebPush.Keys current = keys();
        if (current == null) return 0;
        int sent = 0;
        for (int round = 0; round < MAX_ROUNDS; round++) {
            Taken taken;
            try {
                taken = transaction(connection -> collect(connection, now));
            } catch (RuntimeException error) {
                LOG.warnf("Push collect failed: %s", error.getMessage());
                return sent;
            }
            if (!taken.batch().items().isEmpty()) sent += send(current, taken.batch());
            if (taken.taken() < PushRules.QUEUE_PAGE) break;
        }
        return sent;
    }

    /** Éléments pris dans la file par un passage, et ce qui en part. */
    record Taken(int taken, Batch batch) {}

    /**
     * Prend jusqu'à {@link PushRules#QUEUE_PAGE} éléments de la file (verrous sautés : un passage concurrent prend les
     * suivants, jamais les mêmes), puis garde ceux qui sont encore à annoncer : avis non lus d'une catégorie affichée,
     * messages non masqués et non lus, de moins de 12 heures. Les éléments pris sortent de la file à la validation.
     */
    static Taken collect(Connection connection, OffsetDateTime now) throws SQLException {
        record Queued(long id, UUID recipient, UUID notification, UUID message, boolean toLearner, Item direct,
                      String kind, UUID ref) {}
        List<Queued> queued = new ArrayList<>();
        try (var take = connection.prepareStatement("""
                delete from tracking.push_queue where id in (
                    select id from tracking.push_queue order by id limit ? for update skip locked)
                returning id, recipient_id, notification_id, message_id, to_learner, queued_at, title, body, link, kind,
                    ref_id
                """)) {
            take.setInt(1, PushRules.QUEUE_PAGE);
            try (var rows = take.executeQuery()) {
                OffsetDateTime earliest = now.minus(PushRules.WINDOW);
                // EVO-138 : début d'un quiz en direct, sans intérêt au-delà de 30 minutes (PushRules.ttl).
                while (rows.next()) {
                    OffsetDateTime queuedAt = rows.getObject("queued_at", OffsetDateTime.class);
                    String kind = rows.getString("kind");
                    // EVO-141 : invitation à une partie rapide, sans objet au-delà de 3 minutes.
                    Duration brief = PushRules.ttl(kind);
                    if (queuedAt.isBefore(earliest) || brief != null && queuedAt.isBefore(now.minus(brief))) {
                        queued.add(new Queued(rows.getLong("id"), null, null, null, false, null, null, null));
                        continue;
                    }
                    // EVO-135 : élément sans avis (question, message entre élèves, « À traiter ») : contenu dans la file.
                    String title = rows.getString("title");
                    Item direct = title == null ? null
                            : PushRules.direct(rows.getLong("id"), kind, title, rows.getString("body"), rows.getString("link"));
                    queued.add(new Queued(rows.getLong("id"), rows.getObject("recipient_id", UUID.class),
                            rows.getObject("notification_id", UUID.class), rows.getObject("message_id", UUID.class),
                            rows.getBoolean("to_learner"), direct, kind, rows.getObject("ref_id", UUID.class)));
                }
            }
        }
        if (queued.isEmpty()) return new Taken(0, Batch.EMPTY);
        int taken = queued.size();
        queued.sort((left, right) -> Long.compare(left.id(), right.id()));

        // EVO-138 : élément sans avis d'une catégorie masquée par son destinataire (jeux, parcours) : rien ne part ; message
        // d'un groupe déjà lu, masqué, supprimé, ou destinataire sorti du groupe : rien non plus.
        Set<UUID> directRecipients = new LinkedHashSet<>();
        List<UUID[]> groupPairs = new ArrayList<>();
        for (Queued item : queued) {
            if (item.direct() == null || item.recipient() == null) continue;
            if (item.kind() != null) directRecipients.add(item.recipient());
            if (GROUP_MESSAGE.equals(item.kind()) && item.ref() != null) groupPairs.add(new UUID[] {item.recipient(), item.ref()});
        }
        Map<UUID, Set<String>> mutedOf = muted(connection, directRecipients);
        Set<String> groupStill = groupMessagesStill(connection, groupPairs);
        queued.removeIf(item -> item.direct() != null && item.recipient() != null
                && (PushRules.muted(item.kind(), mutedOf.get(item.recipient()))
                    || GROUP_MESSAGE.equals(item.kind()) && item.ref() != null
                       && !groupStill.contains(item.recipient() + ":" + item.ref())));

        List<UUID> notificationIds = new ArrayList<>();
        for (Queued item : queued) if (item.notification() != null) notificationIds.add(item.notification());
        Map<UUID, Item> notifications = new LinkedHashMap<>();
        if (!notificationIds.isEmpty()) {
            try (var query = connection.prepareStatement("""
                    select n.id, n.kind, n.title, n.body, n.link from tracking.notifications n
                    where n.id = any(?) and n.read_at is null
                      and (n.kind <> 'game_linguaklar' or n.created_at > now() - interval '30 minutes')
                      and not exists (select 1 from tracking.notification_settings t where t.user_id = n.recipient_id
                                      and split_part(n.kind, '_', 1) = any(t.muted))
                    """)) {
                query.setArray(1, connection.createArrayOf("uuid", notificationIds.toArray()));
                try (var rows = query.executeQuery()) {
                    while (rows.next()) {
                        UUID id = rows.getObject("id", UUID.class);
                        notifications.put(id, PushRules.notification(id, rows.getString("kind"), rows.getString("title"),
                                rows.getString("body"), rows.getString("link")));
                    }
                }
            }
        }

        List<Queued> messageRows = queued.stream().filter(item -> item.message() != null).toList();
        Map<String, Item> messages = new LinkedHashMap<>();
        if (!messageRows.isEmpty()) {
            record Message(UUID id, UUID recipient, String channel, UUID author, boolean toLearner, UUID learner,
                           UUID follower) {}
            List<Message> found = new ArrayList<>();
            try (var query = connection.prepareStatement("""
                    select q.recipient, e.id, e.channel, e.author_id, q.to_learner, e.learner_id, e.follower_id
                    from unnest(?::uuid[], ?::uuid[], ?::boolean[]) as q(recipient, message_id, to_learner)
                    join tracking.encouragements e on e.id = q.message_id
                    where e.hidden_at is null
                      and not exists (select 1 from tracking.message_reads r where e.channel <> 'follower'
                                      and r.learner_id = e.learner_id and r.channel = e.channel and r.reader_id = q.recipient
                                      and r.read_until >= e.sent_at)
                      and not exists (select 1 from tracking.follower_message_reads r where e.channel = 'follower'
                                      and r.learner_id = e.learner_id and r.follower_id = e.follower_id
                                      and r.reader_id = q.recipient and r.read_until >= e.sent_at)
                    """)) {
                query.setArray(1, connection.createArrayOf("uuid", messageRows.stream().map(Queued::recipient).toArray()));
                query.setArray(2, connection.createArrayOf("uuid", messageRows.stream().map(Queued::message).toArray()));
                query.setArray(3, connection.createArrayOf("boolean",
                        messageRows.stream().map(Queued::toLearner).toArray()));
                try (var rows = query.executeQuery()) {
                    while (rows.next()) {
                        found.add(new Message(rows.getObject("id", UUID.class), rows.getObject("recipient", UUID.class),
                                rows.getString("channel"), rows.getObject("author_id", UUID.class),
                                rows.getBoolean("to_learner"), rows.getObject("learner_id", UUID.class),
                                rows.getObject("follower_id", UUID.class)));
                    }
                }
            }
            Set<UUID> authors = new LinkedHashSet<>();
            for (Message message : found) authors.add(message.author());
            Map<UUID, ExchangeStore.Person> people = ExchangeStore.people(connection, authors);
            for (Message message : found) {
                ExchangeStore.Person author = people.get(message.author());
                // EVO-145 : l'envoi ouvre la conversation elle-même.
                messages.put(message.recipient() + ":" + message.id(), PushRules.message(message.id(), message.channel(),
                        message.toLearner(), author == null ? null : author.name(),
                        PushRules.threadLink(message.learner(), message.channel(), message.follower())));
            }
        }

        Map<UUID, List<Item>> items = new LinkedHashMap<>();
        for (Queued item : queued) {
            if (item.recipient() == null) continue;
            Item found = item.direct() != null ? item.direct()
                    : item.notification() != null ? notifications.get(item.notification())
                    : messages.get(item.recipient() + ":" + item.message());
            if (found != null) items.computeIfAbsent(item.recipient(), key -> new ArrayList<>()).add(found);
        }
        // EVO-135 : un compte qui utilise LinguaKlar en ce moment voit déjà sa cloche : rien sur ses appareils.
        items.keySet().removeAll(connected(connection, items.keySet(), now));
        if (items.isEmpty()) return new Taken(taken, Batch.EMPTY);
        return new Taken(taken, new Batch(items, devices(connection, items.keySet()), group(connection, items, now)));
    }

    /** Genre de la file d'un message de groupe (EVO-138). */
    static final String GROUP_MESSAGE = "group_message";

    /** Catégories d'avis masquées par chacun de ces comptes (EVO-138 : éléments sans avis de la file). */
    static Map<UUID, Set<String>> muted(Connection connection, Set<UUID> users) throws SQLException {
        Map<UUID, Set<String>> muted = new LinkedHashMap<>();
        if (users.isEmpty()) return muted;
        try (var query = connection.prepareStatement(
                "select user_id, muted from tracking.notification_settings where user_id = any(?)")) {
            query.setArray(1, connection.createArrayOf("uuid", users.toArray()));
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    Set<String> categories = new LinkedHashSet<>();
                    Array values = rows.getArray("muted");
                    if (values != null) for (Object category : (Object[]) values.getArray()) categories.add((String) category);
                    muted.put(rows.getObject("user_id", UUID.class), categories);
                }
            }
        }
        return muted;
    }

    /**
     * Messages de groupe encore à annoncer (EVO-138), « destinataire:message » : message de texte ni masqué ni supprimé,
     * destinataire toujours membre du groupe et qui ne l'a pas encore lu.
     */
    static Set<String> groupMessagesStill(Connection connection, List<UUID[]> pairs) throws SQLException {
        Set<String> still = new LinkedHashSet<>();
        if (pairs.isEmpty()) return still;
        try (var query = connection.prepareStatement("""
                select q.recipient, g.id
                from unnest(?::uuid[], ?::uuid[]) as q(recipient, message_id)
                join tracking.chat_group_messages g on g.id = q.message_id
                join tracking.chat_group_members m on m.group_id = g.group_id and m.member_id = q.recipient
                where g.kind = 'text' and g.hidden_at is null and g.deleted_at is null
                  and (m.read_until is null or m.read_until < g.sent_at)
                """)) {
            query.setArray(1, connection.createArrayOf("uuid", pairs.stream().map(pair -> pair[0]).toArray()));
            query.setArray(2, connection.createArrayOf("uuid", pairs.stream().map(pair -> pair[1]).toArray()));
            try (var rows = query.executeQuery()) {
                while (rows.next()) still.add(rows.getObject(1, UUID.class) + ":" + rows.getObject(2, UUID.class));
            }
        }
        return still;
    }

    /** Comptes connectés parmi ceux-ci (LinguaKlar ouvert et utilisé depuis moins de 2 minutes, EVO-135). */
    static Set<UUID> connected(Connection connection, Set<UUID> users, OffsetDateTime now) throws SQLException {
        Set<UUID> connected = new LinkedHashSet<>();
        if (users.isEmpty()) return connected;
        try (var query = connection.prepareStatement(
                "select user_id, online, seen_at, active_at from tracking.presence where user_id = any(?)")) {
            query.setArray(1, connection.createArrayOf("uuid", users.toArray()));
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    if (PushRules.connected(rows.getBoolean("online"), rows.getObject("seen_at", OffsetDateTime.class),
                            rows.getObject("active_at", OffsetDateTime.class), now)) {
                        connected.add(rows.getObject("user_id", UUID.class));
                    }
                }
            }
        }
        return connected;
    }

    /**
     * Envoi de chaque compte dans sa rafale (EVO-135) : rafales lues sous verrou, puis gardées (début, dernier envoi,
     * nombre et derniers titres) pour que l'envoi suivant, s'il arrive moins de 2 minutes après, les résume.
     */
    static Map<UUID, Payload> group(Connection connection, Map<UUID, List<Item>> items, OffsetDateTime now)
            throws SQLException {
        Map<UUID, PushRules.Burst> bursts = new LinkedHashMap<>();
        try (var query = connection.prepareStatement("""
                select user_id, started_at, last_sent_at, items, titles from tracking.push_bursts
                where user_id = any(?) for update
                """)) {
            query.setArray(1, connection.createArrayOf("uuid", items.keySet().toArray()));
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    List<String> titles = new ArrayList<>();
                    for (Object title : (Object[]) rows.getArray("titles").getArray()) titles.add((String) title);
                    bursts.put(rows.getObject("user_id", UUID.class), new PushRules.Burst(
                            rows.getObject("started_at", OffsetDateTime.class),
                            rows.getObject("last_sent_at", OffsetDateTime.class), rows.getInt("items"), titles));
                }
            }
        }
        Map<UUID, Payload> payloads = new LinkedHashMap<>();
        try (var upsert = connection.prepareStatement("""
                insert into tracking.push_bursts (user_id, started_at, last_sent_at, items, titles) values (?, ?, ?, ?, ?)
                on conflict (user_id) do update set started_at = excluded.started_at, last_sent_at = excluded.last_sent_at,
                    items = excluded.items, titles = excluded.titles
                """)) {
            for (Map.Entry<UUID, List<Item>> entry : items.entrySet()) {
                PushRules.Grouped grouped = PushRules.group(entry.getValue(), bursts.get(entry.getKey()), now);
                if (grouped == null) continue;
                payloads.put(entry.getKey(), grouped.payload());
                upsert.setObject(1, entry.getKey());
                upsert.setObject(2, grouped.burst().startedAt());
                upsert.setObject(3, grouped.burst().lastSentAt());
                upsert.setInt(4, grouped.burst().items());
                upsert.setArray(5, connection.createArrayOf("text", grouped.burst().titles().toArray()));
                upsert.addBatch();
            }
            upsert.executeBatch();
        }
        return payloads;
    }

    /**
     * « À traiter » d'un événement d'un autre service (EVO-135, {@link PushRules#todo}) : un élément par destinataire qui a
     * un appareil, dans la file vidée par le passage suivant. Renvoie le nombre d'éléments ajoutés.
     */
    static int queueTodo(Connection connection, List<PushRules.Todo> todos) throws SQLException {
        int queued = 0;
        for (PushRules.Todo todo : todos) {
            // EVO-138 : aussi le principal d'une école active (school), jamais l'auteur de l'action (exclude).
            try (var insert = connection.prepareStatement("""
                    insert into tracking.push_queue (recipient_id, kind, title, body, link)
                    select r.id, ?, ?, ?, ? from (
                        select p.id from tracking.people p where ? and p.role = 'admin'
                        union select ?::uuid where ?::uuid is not null
                        union select s.principal_id from tracking.schools s
                              where s.id = ?::uuid and s.status = 'active' and s.principal_id is not null) r
                    where r.id is distinct from ?::uuid
                      and exists (select 1 from tracking.push_subscriptions s where s.user_id = r.id)
                    """)) {
                insert.setString(1, todo.kind());
                insert.setString(2, ExchangeRules.truncate(todo.title(), 120));
                insert.setString(3, ExchangeRules.truncate(todo.body(), 300));
                insert.setString(4, todo.link());
                insert.setBoolean(5, todo.admins());
                insert.setObject(6, todo.recipient());
                insert.setObject(7, todo.recipient());
                insert.setObject(8, todo.school());
                insert.setObject(9, todo.exclude());
                queued += insert.executeUpdate();
            }
        }
        return queued;
    }

    /** Appareils abonnés de ces personnes, le plus récent d'abord. */
    static Map<UUID, List<Device>> devices(Connection connection, Set<UUID> users) throws SQLException {
        Map<UUID, List<Device>> devices = new LinkedHashMap<>();
        if (users.isEmpty()) return devices;
        try (var query = connection.prepareStatement("""
                select id, user_id, endpoint, p256dh, auth from tracking.push_subscriptions
                where user_id = any(?) order by user_id, updated_at desc, id
                """)) {
            Array ids = connection.createArrayOf("uuid", users.toArray());
            query.setArray(1, ids);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    Device device = new Device(rows.getObject("id", UUID.class), rows.getObject("user_id", UUID.class),
                            rows.getString("endpoint"), rows.getString("p256dh"), rows.getString("auth"));
                    devices.computeIfAbsent(device.userId(), key -> new ArrayList<>()).add(device);
                }
            }
        }
        return devices;
    }

    /** Envoi prêt : appareil, contenu chiffrable, priorité et garde. */
    private record Send(Device device, byte[] content, Payload payload) {}

    private int send(WebPush.Keys current, Batch batch) {
        // EVO-140 : envois par vagues de MAX_SENDS appareils (SEND_WAVES vagues au plus), chaque vague attendue avant la
        // suivante : une invitation à tout un niveau ne fait plus sauter les autres envois de la page.
        List<Send> sends = new ArrayList<>();
        for (Map.Entry<UUID, List<Item>> entry : batch.items().entrySet()) {
            Payload payload = batch.payloads().get(entry.getKey());
            if (payload == null) continue;
            byte[] content = PushRules.json(payload);
            for (Device device : batch.devices().getOrDefault(entry.getKey(), List.of())) sends.add(new Send(device, content, payload));
        }
        int budget = PushRules.MAX_SENDS * SEND_WAVES;
        if (sends.size() > budget) LOG.warnf("Push budget reached: %d devices skipped this pass", sends.size() - budget);
        List<CompletableFuture<Outcome>> calls = new ArrayList<>();
        for (int from = 0; from < Math.min(budget, sends.size()); from += PushRules.MAX_SENDS) {
            List<CompletableFuture<Outcome>> wave = new ArrayList<>();
            for (Send send : sends.subList(from, Math.min(Math.min(budget, sends.size()), from + PushRules.MAX_SENDS))) {
                wave.add(sendOne(current, send.device(), send.content(), send.payload().urgent(), send.payload().keep()));
            }
            calls.addAll(wave);
            try {
                CompletableFuture.allOf(wave.toArray(CompletableFuture[]::new)).get(SEND_WAIT.toMillis(), TimeUnit.MILLISECONDS);
            } catch (InterruptedException error) {
                Thread.currentThread().interrupt();
                break;
            } catch (ExecutionException | TimeoutException error) {
                // Les envois terminés sont comptés ; les autres restent sans suite (au mieux).
            }
        }
        List<Outcome> outcomes = new ArrayList<>();
        for (CompletableFuture<Outcome> call : calls) if (call.isDone() && !call.isCompletedExceptionally()) outcomes.add(call.join());
        int[] counts = record(outcomes);
        LOG.infof("Push pass: %d sent, %d failed, %d devices removed", counts[0], counts[1], counts[2]);
        return counts[0];
    }

    private CompletableFuture<Outcome> sendOne(WebPush.Keys current, Device device, byte[] content, boolean urgent,
                                               Duration keep) {
        if (!WebPush.allowedEndpoint(device.endpoint())) {
            return CompletableFuture.completedFuture(new Outcome(device.id(), "refused", 410));
        }
        String audience = WebPush.audience(device.endpoint());
        byte[] body;
        try {
            body = WebPush.encrypt(content, WebPush.deviceKey(device.p256dh()), WebPush.deviceSecret(device.auth()));
        } catch (IllegalArgumentException error) {
            return CompletableFuture.completedFuture(new Outcome(device.id(), audience, 410));
        }
        HttpRequest request = HttpRequest.newBuilder(URI.create(device.endpoint()))
                .timeout(Duration.ofSeconds(10))
                .header("TTL", String.valueOf(keep.toSeconds()))
                // Haute : livré tout de suite, même téléphone en veille (Android retient sinon les envois « normal »).
                .header("Urgency", urgent ? "high" : "normal")
                .header("Content-Encoding", "aes128gcm")
                .header("Content-Type", "application/octet-stream")
                .header("Authorization", WebPush.authorization(current, token(current, audience)))
                .POST(HttpRequest.BodyPublishers.ofByteArray(body))
                .build();
        return http.sendAsync(request, HttpResponse.BodyHandlers.discarding())
                .handle((response, error) -> new Outcome(device.id(), audience, error == null ? response.statusCode() : -1));
    }

    private String token(WebPush.Keys current, String audience) {
        Instant now = Instant.now();
        Token token = tokens.get(audience);
        if (token == null || now.isAfter(token.renewAt())) {
            token = new Token(WebPush.token(current, audience, now.plus(PushRules.TTL), subject), now.plus(TOKEN_REUSE));
            tokens.put(audience, token);
        }
        return token.value();
    }

    /** Suites des envois : succès, appareil inconnu du service push (retiré), échec compté. {envoyés, échecs, retirés}. */
    private int[] record(List<Outcome> outcomes) {
        int[] counts = new int[3];
        if (outcomes.isEmpty()) return counts;
        try {
            transaction(connection -> {
                for (Outcome outcome : outcomes) {
                    if (outcome.status() >= 200 && outcome.status() < 300) {
                        counts[0]++;
                        execute(connection, "update tracking.push_subscriptions set last_success_at = now(), failures = 0"
                                + " where id = ?", outcome.deviceId());
                    } else if (outcome.status() == 404 || outcome.status() == 410) {
                        counts[2]++;
                        execute(connection, "delete from tracking.push_subscriptions where id = ?", outcome.deviceId());
                    } else {
                        counts[1]++;
                        // Adresse jamais journalisée (elle vaut autorisation d'envoi) : seulement le service et le code.
                        LOG.warnf("Push refused by %s (HTTP %d)", outcome.host(), outcome.status());
                        execute(connection, "update tracking.push_subscriptions set failures = failures + 1 where id = ?",
                                outcome.deviceId());
                    }
                }
                try (var purge = connection.prepareStatement(
                        "delete from tracking.push_subscriptions where failures >= ?")) {
                    purge.setInt(1, PushRules.MAX_FAILURES);
                    counts[2] += purge.executeUpdate();
                }
                return null;
            });
        } catch (RuntimeException error) {
            LOG.warnf("Push outcomes not recorded: %s", error.getMessage());
        }
        return counts;
    }

    private static void execute(Connection connection, String sql, UUID id) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            statement.setObject(1, id);
            statement.executeUpdate();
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
