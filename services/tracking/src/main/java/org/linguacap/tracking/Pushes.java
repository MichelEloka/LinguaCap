package org.linguacap.tracking;

import io.agroal.api.AgroalDataSource;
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
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.linguacap.tracking.PushRules.Item;
import org.linguacap.tracking.PushRules.Payload;

/**
 * Notifications push sur l'appareil (EVO-063) : abonnements des appareils et envois du traitement périodique
 * ({@code jobs/sync}, après les rappels). Règles dans {@link PushRules}, chiffrement et VAPID dans {@link WebPush}.
 * Sans clés VAPID valides dans la configuration, rien n'est envoyé et la clé publique servie est nulle.
 *
 * <p>Un passage : verrou du curseur unique ({@code tracking.push_cursor}, un passage concurrent n'envoie rien), lecture
 * des avis et des messages arrivés depuis, curseur avancé, puis envois hors transaction (300 au plus, 60 s) ; un appareil
 * que le service push ne connaît plus (404, 410) est retiré, comme après 10 échecs de suite. Au mieux : un passage
 * interrompu ne renvoie pas ce qu'il a lu.
 */
@ApplicationScoped
class Pushes {
    private static final Logger LOG = Logger.getLogger(Pushes.class);
    static final Duration SEND_WAIT = Duration.ofSeconds(60);
    static final Duration TOKEN_REUSE = Duration.ofHours(1);

    @Inject AgroalDataSource dataSource;
    @ConfigProperty(name = "lingua.push.public-key") Optional<String> publicKeyText;
    @ConfigProperty(name = "lingua.push.private-key") Optional<String> privateKeyText;
    @ConfigProperty(name = "lingua.push.subject", defaultValue = "https://linguacap.emichfer.org") String subject;

    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5))
            .followRedirects(HttpClient.Redirect.NEVER).build();
    private final Map<String, Token> tokens = new ConcurrentHashMap<>();
    private volatile WebPush.Keys keys;
    private volatile boolean loaded;

    private record Token(String value, Instant renewAt) {}

    /** Abonnement envoyé par l'appareil (PushSubscription.toJSON, sans expirationTime). */
    record Subscription(String endpoint, String p256dh, String auth) {}

    record Device(UUID id, UUID userId, String endpoint, String p256dh, String auth) {}

    /** Éléments à annoncer par compte (ordre d'arrivée) et appareils de ces comptes. */
    record Batch(Map<UUID, List<Item>> items, Map<UUID, List<Device>> devices) {
        static final Batch EMPTY = new Batch(Map.of(), Map.of());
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

    /** Un passage du traitement périodique ; renvoie le nombre d'envois acceptés par les services push. */
    int run(OffsetDateTime now) {
        WebPush.Keys current = keys();
        if (current == null || PushRules.quiet(now.atZoneSameInstant(SummaryRules.PILOT_ZONE))) return 0;
        Batch batch;
        try {
            batch = transaction(connection -> collect(connection, now));
        } catch (RuntimeException error) {
            LOG.warnf("Push collect failed: %s", error.getMessage());
            return 0;
        }
        if (batch.items().isEmpty()) return 0;
        return send(current, batch);
    }

    /**
     * Verrouille le curseur, lit les avis et messages arrivés dans ]curseur, maintenant − 2 min] (12 h au plus) pour les
     * comptes qui ont un appareil, avance le curseur. Curseur déjà pris par un autre passage : rien.
     */
    static Batch collect(Connection connection, OffsetDateTime now) throws SQLException {
        OffsetDateTime cursor;
        try (var lock = connection.prepareStatement(
                "select pushed_until from tracking.push_cursor where id = 1 for update skip locked");
             var rows = lock.executeQuery()) {
            if (!rows.next()) return Batch.EMPTY;
            cursor = rows.getObject(1, OffsetDateTime.class);
        }
        OffsetDateTime to = now.minus(PushRules.LAG);
        if (!to.isAfter(cursor)) return Batch.EMPTY;
        OffsetDateTime earliest = to.minus(PushRules.WINDOW);
        OffsetDateTime from = cursor.isBefore(earliest) ? earliest : cursor;

        record Timed(OffsetDateTime at, UUID recipient, Item item) {}
        List<Timed> found = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select n.id, n.recipient_id, n.title, n.body, n.link, n.created_at from tracking.notifications n
                where n.created_at > ? and n.created_at <= ? and n.read_at is null
                  and exists (select 1 from tracking.push_subscriptions s where s.user_id = n.recipient_id)
                  and not exists (select 1 from tracking.notification_settings t where t.user_id = n.recipient_id
                                  and split_part(n.kind, '_', 1) = any(t.muted))
                order by n.created_at, n.id limit 2000
                """)) {
            query.setObject(1, from);
            query.setObject(2, to);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    found.add(new Timed(rows.getObject("created_at", OffsetDateTime.class),
                            rows.getObject("recipient_id", UUID.class), new Item(rows.getObject("id", UUID.class),
                            rows.getString("title"), rows.getString("body"), rows.getString("link"), false)));
                }
            }
        }
        record Message(UUID id, UUID recipient, String channel, UUID author, boolean toLearner, OffsetDateTime at) {}
        List<Message> messages = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                with m as (
                    select e.id, e.learner_id, e.channel, e.follower_id, e.author_id, e.sent_at,
                           e.learner_id as recipient, true as to_learner
                    from tracking.encouragements e
                    where e.sent_at > ? and e.sent_at <= ? and e.hidden_at is null and e.author_role <> 'learner'
                    union all
                    select e.id, e.learner_id, e.channel, e.follower_id, e.author_id, e.sent_at,
                           case e.channel when 'teacher' then c.teacher_id when 'reviewer' then c.reviewer_id
                                          else e.follower_id end, false
                    from tracking.encouragements e
                    left join tracking.learner_contacts c on c.learner_id = e.learner_id
                    where e.sent_at > ? and e.sent_at <= ? and e.hidden_at is null and e.author_role = 'learner'
                      and e.channel in ('teacher', 'reviewer', 'follower')
                    union all
                    select e.id, e.learner_id, e.channel, e.follower_id, e.author_id, e.sent_at, p.id, false
                    from tracking.encouragements e
                    join tracking.people p on p.role = 'admin'
                    where e.sent_at > ? and e.sent_at <= ? and e.hidden_at is null and e.author_role = 'learner'
                      and e.channel = 'team'
                )
                select m.id, m.recipient, m.channel, m.author_id, m.to_learner, m.sent_at from m
                where m.recipient is not null and m.recipient <> m.author_id
                  and exists (select 1 from tracking.push_subscriptions s where s.user_id = m.recipient)
                  and not exists (select 1 from tracking.message_reads r where m.channel <> 'follower'
                                  and r.learner_id = m.learner_id and r.channel = m.channel and r.reader_id = m.recipient
                                  and r.read_until >= m.sent_at)
                  and not exists (select 1 from tracking.follower_message_reads r where m.channel = 'follower'
                                  and r.learner_id = m.learner_id and r.follower_id = m.follower_id
                                  and r.reader_id = m.recipient and r.read_until >= m.sent_at)
                order by m.sent_at, m.id limit 2000
                """)) {
            for (int pair = 0; pair < 3; pair++) {
                query.setObject(pair * 2 + 1, from);
                query.setObject(pair * 2 + 2, to);
            }
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    messages.add(new Message(rows.getObject("id", UUID.class), rows.getObject("recipient", UUID.class),
                            rows.getString("channel"), rows.getObject("author_id", UUID.class),
                            rows.getBoolean("to_learner"), rows.getObject("sent_at", OffsetDateTime.class)));
                }
            }
        }
        Set<UUID> authors = new LinkedHashSet<>();
        for (Message message : messages) authors.add(message.author());
        Map<UUID, ExchangeStore.Person> people = ExchangeStore.people(connection, authors);
        for (Message message : messages) {
            ExchangeStore.Person author = people.get(message.author());
            found.add(new Timed(message.at(), message.recipient(), PushRules.message(message.id(), message.channel(),
                    message.toLearner(), author == null ? null : author.name())));
        }

        try (var advance = connection.prepareStatement(
                "update tracking.push_cursor set pushed_until = ?, updated_at = now() where id = 1")) {
            advance.setObject(1, to);
            advance.executeUpdate();
        }
        if (found.isEmpty()) return Batch.EMPTY;
        found.sort((left, right) -> left.at().compareTo(right.at()));
        Map<UUID, List<Item>> items = new LinkedHashMap<>();
        for (Timed timed : found) items.computeIfAbsent(timed.recipient(), key -> new ArrayList<>()).add(timed.item());
        return new Batch(items, devices(connection, items.keySet()));
    }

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

    private int send(WebPush.Keys current, Batch batch) {
        List<CompletableFuture<Outcome>> calls = new ArrayList<>();
        int skipped = 0;
        for (Map.Entry<UUID, List<Item>> entry : batch.items().entrySet()) {
            Payload payload = PushRules.payload(entry.getValue());
            if (payload == null) continue;
            byte[] content = PushRules.json(payload);
            for (Device device : batch.devices().getOrDefault(entry.getKey(), List.of())) {
                if (calls.size() >= PushRules.MAX_SENDS) {
                    skipped++;
                    continue;
                }
                calls.add(sendOne(current, device, content));
            }
        }
        if (skipped > 0) LOG.warnf("Push budget reached: %d devices skipped this pass", skipped);
        try {
            CompletableFuture.allOf(calls.toArray(CompletableFuture[]::new)).get(SEND_WAIT.toMillis(), TimeUnit.MILLISECONDS);
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
        } catch (ExecutionException | TimeoutException error) {
            // Les envois terminés sont comptés ; les autres restent sans suite (au mieux).
        }
        List<Outcome> outcomes = new ArrayList<>();
        for (CompletableFuture<Outcome> call : calls) if (call.isDone() && !call.isCompletedExceptionally()) outcomes.add(call.join());
        int[] counts = record(outcomes);
        LOG.infof("Push pass: %d sent, %d failed, %d devices removed", counts[0], counts[1], counts[2]);
        return counts[0];
    }

    private CompletableFuture<Outcome> sendOne(WebPush.Keys current, Device device, byte[] content) {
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
                .header("TTL", String.valueOf(PushRules.TTL.toSeconds()))
                .header("Urgency", "normal")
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
