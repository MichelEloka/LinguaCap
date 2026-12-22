package org.linguacap.tracking;

import com.fasterxml.jackson.databind.JsonNode;
import java.sql.Connection;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.linguacap.tracking.TrackingSync.Event;

/**
 * Invitations aux quiz « LinguaKlar » et aux parties rapides (EVO-140/141), à l'import des événements d'Évaluations
 * (NotificationFeed, même transaction que le curseur : rejouable sans doublon). Règles dans {@link LiveInviteRules}.
 * Destinataires : élèves dont un objectif en cours (tracking.goals actif) est de ce niveau, les plus récemment actifs
 * d'abord (présence, sinon dernière activité).
 */
final class LiveInvites {
    private LiveInvites() {}

    /** Avis créés pour cet événement (0 pour un autre type, un événement tardif ou sans destinataire). */
    static int apply(Connection connection, Event event, OffsetDateTime now) throws SQLException {
        JsonNode data = event.data();
        if (data == null || !LiveInviteRules.handles(event.type())) return 0;
        String level = data.path("levelCode").asText("");
        if (!level.matches("[ABC][12]")) return 0;
        if (LiveInviteRules.duel(event.type())) return duel(connection, event, level, now);
        return switch (event.type()) {
            case LiveInviteRules.LEVEL_OPENED -> levelOpened(connection, event, level, now);
            case LiveInviteRules.LEVEL_CANCELLED -> levelCancelled(connection, event, level);
            default -> "offline".equals(data.path("stage").asText()) ? matchOffline(connection, event, level, now)
                    : matchOnline(connection, event, level, now);
        };
    }

    /**
     * Défi en direct d'un camarade (EVO-151, EVO-154) : avis, vignette et notification sur l'appareil par la file commune
     * des avis. L'invitation va au camarade défié (rien si l'événement arrive après les 2 minutes) ; le refus et l'absence
     * de réponse vont au lanceur, avec le lien du défi en différé. De 21 h à 8 h (Paris), l'avis seul : rien sur
     * l'appareil.
     */
    private static int duel(Connection connection, Event event, String level, OffsetDateTime now) throws SQLException {
        JsonNode data = event.data();
        String matchId = data.path("matchId").asText("");
        UUID launcher = ExchangeRules.uuidOrNull(data.path("launcherId").asText(""));
        UUID invitee = ExchangeRules.uuidOrNull(data.path("inviteeId").asText(""));
        if (ExchangeRules.uuidOrNull(matchId) == null || launcher == null || invitee == null || launcher.equals(invitee)) return 0;
        String game = LiveInviteRules.game(data.path("game").asText(""));
        int questions = Math.max(1, data.path("questionCount").asInt(10));
        Map<UUID, UUID> created;
        if (LiveInviteRules.DUEL_INVITED.contains(event.type())) {
            if (!LiveInviteRules.fresh(event.type(), null, event.occurredAt(), null, now)) return 0;
            created = insert(connection, event.id(), List.of(invitee), LiveInviteRules.KIND_DUEL_INVITE,
                    LiveInviteRules.duelTitle(data.path("launcherName").asText("")),
                    LiveInviteRules.duelBody(game, level, questions), LiveInviteRules.matchLink(matchId, game));
        } else {
            boolean declined = LiveInviteRules.DUEL_DECLINED.contains(event.type());
            String name = data.path("inviteeName").asText("");
            created = insert(connection, event.id(), List.of(launcher),
                    declined ? LiveInviteRules.KIND_DUEL_DECLINED : LiveInviteRules.KIND_DUEL_MISSED,
                    declined ? LiveInviteRules.declinedTitle(name) : LiveInviteRules.missedTitle(name),
                    declined ? LiveInviteRules.declinedBody() : LiveInviteRules.missedBody(),
                    LiveInviteRules.delayedLink(invitee.toString(), game));
        }
        if (LiveInviteRules.quiet(now)) unqueue(connection, new ArrayList<>(created.values()));
        return created.size();
    }

    private static int levelOpened(Connection connection, Event event, String level, OffsetDateTime now) throws SQLException {
        JsonNode data = event.data();
        String gameId = data.path("gameId").asText("");
        OffsetDateTime startsAt = instant(data.path("startsAt").asText(""));
        if (gameId.isEmpty() || startsAt == null) return 0;
        if (!LiveInviteRules.fresh(event.type(), null, event.occurredAt(), startsAt, now)) return 0;
        List<UUID> learners = learners(connection, level, LiveInviteRules.LEVEL_RECIPIENTS * 2);
        Map<UUID, Set<String>> muted = Pushes.muted(connection, new LinkedHashSet<>(learners));
        List<UUID> recipients = LiveInviteRules.pick(learners.stream()
                .filter(id -> !LiveInviteRules.muted(muted.get(id))).toList(), Set.of(), LiveInviteRules.LEVEL_RECIPIENTS);
        Map<UUID, UUID> created = insert(connection, event.id(), recipients, LiveInviteRules.KIND_LEVEL,
                LiveInviteRules.levelTitle(startsAt), LiveInviteRules.levelBody(level, Math.max(1, data.path("questionCount").asInt(10))),
                LiveInviteRules.levelLink(gameId));
        // Push par la file commune des avis : les 200 élèves les plus récemment actifs (ordre des destinataires) qui ont un
        // appareil ; les autres gardent l'avis seul.
        Set<UUID> subscribed = subscribed(connection, created.keySet());
        List<UUID> keep = recipients.stream().filter(subscribed::contains).limit(LiveInviteRules.LEVEL_PUSHES).toList();
        List<UUID> dropped = new ArrayList<>();
        for (Map.Entry<UUID, UUID> entry : created.entrySet()) if (!keep.contains(entry.getKey())) dropped.add(entry.getValue());
        unqueue(connection, dropped);
        return created.size();
    }

    /** Quiz annulé après son annonce : avis aux élèves invités. */
    private static int levelCancelled(Connection connection, Event event, String level) throws SQLException {
        JsonNode data = event.data();
        String gameId = data.path("gameId").asText("");
        OffsetDateTime startsAt = instant(data.path("startsAt").asText(""));
        if (gameId.isEmpty() || startsAt == null || !data.path("announced").asBoolean(false)) return 0;
        List<UUID> invited = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select distinct recipient_id from tracking.notifications where kind = ? and link = ? limit ?
                """)) {
            query.setString(1, LiveInviteRules.KIND_LEVEL);
            query.setString(2, LiveInviteRules.levelLink(gameId));
            query.setInt(3, LiveInviteRules.LEVEL_RECIPIENTS);
            try (var rows = query.executeQuery()) {
                while (rows.next()) invited.add(rows.getObject(1, UUID.class));
            }
        }
        Map<UUID, UUID> created = insert(connection, event.id(), invited, LiveInviteRules.KIND_LEVEL_CANCELLED,
                "Quiz LinguaKlar annulé", LiveInviteRules.cancelledBody(level, startsAt), "/espace/jeux/quiz-linguaklar");
        unqueue(connection, new ArrayList<>(created.values()));
        return created.size();
    }

    /** Tout de suite : avis aux élèves du niveau connectés (sans push), jamais aux joueurs de la salle. */
    private static int matchOnline(Connection connection, Event event, String level, OffsetDateTime now) throws SQLException {
        String matchId = event.data().path("matchId").asText("");
        UUID match = ExchangeRules.uuidOrNull(matchId);
        if (match == null || !LiveInviteRules.fresh(event.type(), "online", event.occurredAt(), null, now)) return 0;
        List<UUID> connected = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select g.learner_id from tracking.goals g
                join tracking.presence s on s.user_id = g.learner_id
                where g.level_code = ? and g.goal_status = 'active' and s.online and s.seen_at >= ? and s.active_at >= ?
                group by g.learner_id order by max(s.active_at) desc limit ?
                """)) {
            query.setString(1, level);
            query.setObject(2, now.minus(PushRules.ONLINE_WINDOW));
            query.setObject(3, now.minus(PushRules.ACTIVE_WINDOW));
            query.setInt(4, LiveInviteRules.MATCH_ONLINE * 4);
            try (var rows = query.executeQuery()) {
                while (rows.next()) connected.add(rows.getObject(1, UUID.class));
            }
        }
        Set<UUID> excluded = excluded(connection, event, match, connected);
        List<UUID> recipients = LiveInviteRules.pick(connected, excluded, LiveInviteRules.MATCH_ONLINE);
        String game = LiveInviteRules.game(event.data().path("game").asText(""));
        Map<UUID, UUID> created = insert(connection, event.id(), recipients, LiveInviteRules.KIND_MATCH_APP,
                LiveInviteRules.matchAppTitle(),
                LiveInviteRules.matchAppBody(level, game, event.data().path("questionCount").asInt(10)),
                LiveInviteRules.matchLink(matchId, game));
        // Dans l'appli seulement : la personne connectée voit l'avis tout de suite (le push viendra, s'il le faut, à 30 s).
        unqueue(connection, new ArrayList<>(created.values()));
        record(connection, match, created.keySet(), "app", level, now);
        return created.size();
    }

    /** Après 30 s seul : push (sans avis) aux élèves du niveau non connectés qui ont un appareil. */
    private static int matchOffline(Connection connection, Event event, String level, OffsetDateTime now) throws SQLException {
        String matchId = event.data().path("matchId").asText("");
        UUID match = ExchangeRules.uuidOrNull(matchId);
        if (match == null || !LiveInviteRules.fresh(event.type(), "offline", event.occurredAt(), null, now)) return 0;
        if (LiveInviteRules.quiet(now)) return 0;
        List<UUID> candidates = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select g.learner_id from tracking.goals g
                left join tracking.presence s on s.user_id = g.learner_id
                where g.level_code = ? and g.goal_status = 'active'
                  and exists (select 1 from tracking.push_subscriptions d where d.user_id = g.learner_id)
                group by g.learner_id
                order by max(greatest(coalesce(s.seen_at, '-infinity'::timestamptz),
                                      coalesce(g.last_activity_at, '-infinity'::timestamptz))) desc
                limit ?
                """)) {
            query.setString(1, level);
            query.setInt(2, LiveInviteRules.MATCH_OFFLINE * 10);
            try (var rows = query.executeQuery()) {
                while (rows.next()) candidates.add(rows.getObject(1, UUID.class));
            }
        }
        Set<UUID> excluded = excluded(connection, event, match, candidates);
        excluded.addAll(Pushes.connected(connection, new LinkedHashSet<>(candidates), now));
        Map<UUID, Integer> sent = new LinkedHashMap<>();
        if (!candidates.isEmpty()) {
            try (var query = connection.prepareStatement("""
                    select recipient_id, count(*) from tracking.game_invitations
                    where channel = 'push' and recipient_id = any (?) and invited_at >= ? group by recipient_id
                    """)) {
                query.setArray(1, connection.createArrayOf("uuid", candidates.toArray()));
                query.setObject(2, LiveInviteRules.dayStart(now));
                try (var rows = query.executeQuery()) {
                    while (rows.next()) sent.put(rows.getObject(1, UUID.class), rows.getInt(2));
                }
            }
        }
        List<UUID> recipients = LiveInviteRules.pushable(candidates, sent, excluded, now);
        if (recipients.isEmpty()) return 0;
        String game = LiveInviteRules.game(event.data().path("game").asText(""));
        int questions = event.data().path("questionCount").asInt(10);
        try (var insert = connection.prepareStatement("""
                insert into tracking.push_queue (recipient_id, kind, title, body, link, ref_id) values (?, ?, ?, ?, ?, ?)
                """)) {
            for (UUID recipient : recipients) {
                insert.setObject(1, recipient);
                insert.setString(2, LiveInviteRules.KIND_MATCH_PUSH);
                insert.setString(3, LiveInviteRules.matchPushTitle());
                insert.setString(4, LiveInviteRules.matchPushBody(level, game, questions));
                insert.setString(5, LiveInviteRules.matchLink(matchId, game));
                insert.setObject(6, match);
                insert.addBatch();
            }
            insert.executeBatch();
        }
        record(connection, match, recipients, "push", level, now);
        // Aucun avis créé : le passage demande l'envoi immédiat lui-même (Pushes.dispatch) par le nombre rendu.
        return recipients.size();
    }

    /** Joueurs de la salle, déjà invités pour cette salle, et comptes qui ont masqué « Jeux et défis ». */
    private static Set<UUID> excluded(Connection connection, Event event, UUID match, List<UUID> candidates) throws SQLException {
        Set<UUID> excluded = new LinkedHashSet<>();
        for (JsonNode player : event.data().path("playerIds")) {
            UUID id = ExchangeRules.uuidOrNull(player.asText(""));
            if (id != null) excluded.add(id);
        }
        UUID launcher = ExchangeRules.uuidOrNull(event.data().path("launcherId").asText(""));
        if (launcher != null) excluded.add(launcher);
        try (var query = connection.prepareStatement("select recipient_id from tracking.game_invitations where match_id = ?")) {
            query.setObject(1, match);
            try (var rows = query.executeQuery()) {
                while (rows.next()) excluded.add(rows.getObject(1, UUID.class));
            }
        }
        Map<UUID, Set<String>> muted = Pushes.muted(connection, new LinkedHashSet<>(candidates));
        muted.forEach((id, categories) -> {
            if (LiveInviteRules.muted(categories)) excluded.add(id);
        });
        return excluded;
    }

    /** Élèves dont un objectif en cours est de ce niveau, les plus récemment actifs d'abord. */
    static List<UUID> learners(Connection connection, String level, int limit) throws SQLException {
        List<UUID> learners = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select g.learner_id from tracking.goals g
                left join tracking.presence s on s.user_id = g.learner_id
                where g.level_code = ? and g.goal_status = 'active'
                group by g.learner_id
                order by max(greatest(coalesce(s.seen_at, '-infinity'::timestamptz),
                                      coalesce(g.last_activity_at, '-infinity'::timestamptz))) desc
                limit ?
                """)) {
            query.setString(1, level);
            query.setInt(2, limit);
            try (var rows = query.executeQuery()) {
                while (rows.next()) learners.add(rows.getObject(1, UUID.class));
            }
        }
        return learners;
    }

    /** Avis créés (destinataire → avis), un par destinataire et par événement (rejoué : rien de plus). */
    private static Map<UUID, UUID> insert(Connection connection, UUID eventId, List<UUID> recipients, String kind,
                                         String title, String body, String link) throws SQLException {
        Map<UUID, UUID> created = new LinkedHashMap<>();
        if (recipients.isEmpty()) return created;
        try (var insert = connection.prepareStatement("""
                insert into tracking.notifications (recipient_id, kind, title, body, link, learner_id, source_event_id)
                select r, ?, ?, ?, ?, r, ? from unnest(?::uuid[]) as r
                on conflict (recipient_id, source_event_id) do nothing
                returning recipient_id, id
                """)) {
            insert.setString(1, kind);
            insert.setString(2, ExchangeRules.truncate(title, 120));
            insert.setString(3, ExchangeRules.truncate(body, 300));
            insert.setString(4, link);
            insert.setObject(5, eventId);
            insert.setArray(6, connection.createArrayOf("uuid", recipients.toArray()));
            try (var rows = insert.executeQuery()) {
                while (rows.next()) created.put(rows.getObject(1, UUID.class), rows.getObject(2, UUID.class));
            }
        }
        return created;
    }

    private static Set<UUID> subscribed(Connection connection, Set<UUID> users) throws SQLException {
        Set<UUID> found = new LinkedHashSet<>();
        if (users.isEmpty()) return found;
        try (var query = connection.prepareStatement(
                "select distinct user_id from tracking.push_subscriptions where user_id = any (?)")) {
            query.setArray(1, connection.createArrayOf("uuid", users.toArray()));
            try (var rows = query.executeQuery()) {
                while (rows.next()) found.add(rows.getObject(1, UUID.class));
            }
        }
        return found;
    }

    /** Avis sans push : leurs éléments de la file (mis par la base à l'insertion) sont retirés dans la même transaction. */
    private static void unqueue(Connection connection, List<UUID> notificationIds) throws SQLException {
        if (notificationIds.isEmpty()) return;
        try (var delete = connection.prepareStatement("delete from tracking.push_queue where notification_id = any (?)")) {
            delete.setArray(1, connection.createArrayOf("uuid", notificationIds.toArray()));
            delete.executeUpdate();
        }
    }

    private static void record(Connection connection, UUID match, java.util.Collection<UUID> recipients, String channel,
                               String level, OffsetDateTime now) throws SQLException {
        if (recipients.isEmpty()) return;
        try (var insert = connection.prepareStatement("""
                insert into tracking.game_invitations (match_id, recipient_id, channel, level_code, invited_at)
                select ?, r, ?, ?, ? from unnest(?::uuid[]) as r on conflict do nothing
                """)) {
            insert.setObject(1, match);
            insert.setString(2, channel);
            insert.setString(3, level);
            insert.setObject(4, now);
            insert.setArray(5, connection.createArrayOf("uuid", recipients.toArray()));
            insert.executeUpdate();
        }
    }

    /** Purge des invitations de plus de 7 jours (traitement de 15 minutes). */
    static int purge(Connection connection, OffsetDateTime now) throws SQLException {
        try (var delete = connection.prepareStatement("delete from tracking.game_invitations where invited_at < ?")) {
            delete.setObject(1, now.minus(LiveInviteRules.KEEP));
            return delete.executeUpdate();
        }
    }

    private static OffsetDateTime instant(String value) {
        try {
            return value.isEmpty() ? null : OffsetDateTime.parse(value);
        } catch (DateTimeParseException invalid) {
            return null;
        }
    }
}
