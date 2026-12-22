package org.linguacap.assessment;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.linguacap.assessment.LiveRules.Game;
import org.linguacap.assessment.LiveRules.Member;
import org.linguacap.assessment.LiveRules.Question;
import org.linguacap.assessment.MatchRules.Decision;
import org.linguacap.assessment.MatchRules.Room;
import org.linguacap.assessment.MatchRules.Seat;
import org.linguacap.common.HttpError;
import org.linguacap.common.Outbox;

/**
 * Parties rapides (EVO-141), défis en direct et quiz en solo (EVO-154), longueur des quiz (EVO-155) en base : salle
 * d'attente verrouillée à chaque passage (lancement, battement de l'écran d'attente toutes les 3 secondes, arrivée,
 * départ, refus), décision de MatchRules, partie créée au départ (LiveStore), et événements pour Suivi :
 * <ul>
 *   <li>{@code assessment.live_match_waiting} : invitations d'une partie rapide (connectés tout de suite, push après 30 s) ;</li>
 *   <li>{@code assessment.live_duel_invited} : le camarade défié (avis, vignette, push sauf de 21 h à 8 h) ;</li>
 *   <li>{@code assessment.live_duel_declined}, {@code assessment.live_duel_missed} : le lanceur, qui peut envoyer un
 *   défi en différé.</li>
 * </ul>
 */
@ApplicationScoped
class LiveMatchStore {
    static final String NOT_FOUND = "Cette partie rapide est introuvable.";
    static final String SCOPE_NAME = "Partie rapide";
    static final String DUEL_NAME = "Défi en direct";
    static final String SOLO_NAME = "Quiz en solo";

    @Inject LiveStore store;
    @Inject ObjectMapper json;

    /** Salle après un passage ; invited : étape d'invitation déclenchée par ce passage (online, offline) ou null. */
    record Pass(Room room, boolean created, String invited) {}

    /** Camarade défié : identifiant et nom court (« Prénom I. »), lu chez Identités par l'appelant. */
    record Opponent(UUID id, String name) {}

    /**
     * Lancement d'une partie rapide : la salle déjà lancée avec ce clientId, ou celle où l'élève attend encore ; sinon la
     * plus ancienne salle en attente du niveau avec une place, quelle que soit sa longueur (l'élève la rejoint) ; sinon une
     * nouvelle salle de {@code length} questions (tirées par l'appelant) et l'invitation des élèves connectés du niveau.
     * Sans questions et sans salle à rejoindre : null (l'appelant les tire et relance).
     */
    Pass launch(LiveLearners.Learner learner, List<Question> questions, UUID clientId, OffsetDateTime now) {
        return store.transaction("launch quick match", connection -> {
            purge(connection, now);
            if (clientId != null) {
                UUID replayed = id(connection, "select id from assessment.live_matches where launcher_id = ? and client_id = ?",
                        learner.id(), clientId);
                if (replayed != null) return settle(connection, room(connection, replayed, true), now, false);
            }
            UUID waiting = id(connection, """
                    select m.id from assessment.live_matches m join assessment.live_match_players p on p.match_id = m.id
                    where p.player_id = ? and m.status = 'waiting' and m.kind = 'quick' and p.left_at is null
                      and p.seen_at > ?::timestamptz
                    order by m.created_at desc limit 1
                    """, learner.id(), now.minus(MatchRules.SEEN_TTL));
            if (waiting != null) return settle(connection, touch(connection, room(connection, waiting, true), learner, now), now, false);
            List<UUID> open = new ArrayList<>();
            try (var query = connection.prepareStatement("""
                    select id from assessment.live_matches
                    where status = 'waiting' and kind = 'quick' and level_code = ? and created_at > ?
                    order by created_at limit 10 for update skip locked
                    """)) {
                query.setString(1, learner.level());
                query.setObject(2, now.minus(MatchRules.MAX_WAIT));
                try (var rows = query.executeQuery()) {
                    while (rows.next()) open.add(rows.getObject(1, UUID.class));
                }
            }
            for (UUID id : open) {
                Room room = room(connection, id, false);
                if (room.present(now) == 0 || room.present(now) >= MatchRules.MAX_PLAYERS) continue;
                if (MatchRules.decide(room, now) == Decision.EXPIRE) continue;
                return settle(connection, touch(connection, room, learner, now), now, false);
            }
            // Aucune salle à rejoindre : l'appelant tire les questions puis relance (aucun appel au Catalogue en transaction).
            if (questions == null) return null;
            UUID id = insert(connection, MatchRules.QUICK, learner.level(), learner.id(), null, questions, clientId, now, now);
            seat(connection, id, learner, false, now);
            Room room = room(connection, id, false);
            invite(connection, room, "online");
            Pass settled = settle(connection, room, now, true);
            return new Pass(settled.room(), true, "online");
        });
    }

    /**
     * Défi en direct (EVO-154) : la salle déjà lancée avec ce clientId, ou le défi encore en attente de ce lanceur à ce
     * camarade ; 409 si le lanceur attend déjà la réponse d'un autre camarade ; sinon une salle privée au niveau donné et
     * l'événement d'invitation du camarade.
     */
    Pass duel(LiveLearners.Learner launcher, Opponent opponent, String level, List<Question> questions, UUID clientId,
              OffsetDateTime now) {
        return store.transaction("launch live duel", connection -> {
            purge(connection, now);
            if (clientId != null) {
                UUID replayed = id(connection, "select id from assessment.live_matches where launcher_id = ? and client_id = ?",
                        launcher.id(), clientId);
                if (replayed != null) return settle(connection, room(connection, replayed, true), now, false);
            }
            List<UUID> pending = new ArrayList<>();
            try (var query = connection.prepareStatement("""
                    select id from assessment.live_matches
                    where launcher_id = ? and kind = 'duel' and status = 'waiting' and created_at > ?
                    order by created_at desc for update
                    """)) {
                query.setObject(1, launcher.id());
                query.setObject(2, now.minus(MatchRules.ACCEPT_WITHIN));
                try (var rows = query.executeQuery()) {
                    while (rows.next()) pending.add(rows.getObject(1, UUID.class));
                }
            }
            for (UUID id : pending) {
                Room room = settle(connection, room(connection, id, false), now, false).room();
                if (!room.waiting()) continue;
                if (opponent.id().equals(room.inviteeId())) return settle(connection, touch(connection, room, launcher, now), now, false);
                throw HttpError.conflict("Vous attendez déjà la réponse d’un autre camarade : annulez ce défi avant d’en lancer un autre.");
            }
            UUID id = insert(connection, MatchRules.DUEL, level, launcher.id(), opponent, questions, clientId, now, null);
            seat(connection, id, launcher, false, now);
            Room room = room(connection, id, false);
            ObjectNode data = json.createObjectNode().put("matchId", id.toString()).put("game", "quiz")
                    .put("levelCode", level).put("questionCount", questions.size())
                    .put("launcherId", launcher.id().toString()).put("launcherName", launcher.name())
                    .put("inviteeId", opponent.id().toString()).put("inviteeName", opponent.name())
                    .put("acceptBy", MatchRules.acceptBy(room).toString());
            Outbox.emit(connection, "assessment.outbox_events", "assessment.live_duel_invited", "live", id.toString(), null,
                    null, data);
            return new Pass(room, true, null);
        });
    }

    /** Quiz en solo (EVO-155) : salle déjà commencée, partie de l'élève seul avec compte à rebours ; clientId rejouable. */
    Pass solo(LiveLearners.Learner learner, List<Question> questions, UUID clientId, OffsetDateTime now) {
        return store.transaction("start solo quiz", connection -> {
            if (clientId != null) {
                UUID replayed = id(connection, "select id from assessment.live_matches where launcher_id = ? and client_id = ?",
                        learner.id(), clientId);
                if (replayed != null) return new Pass(room(connection, replayed, false), false, null);
            }
            UUID id = insert(connection, MatchRules.SOLO, learner.level(), learner.id(), null, questions, clientId, now, null);
            seat(connection, id, learner, false, now);
            LiveStore.AutoGame spec = new LiveStore.AutoGame(null, "match", id, SOLO_NAME, SOLO_NAME, learner.level(),
                    questions, List.of(new Member(learner.id(), learner.name())), 1, now.plus(LiveAuto.COUNTDOWN), null, true,
                    null, null, null, null);
            Game game = store.insertAuto(connection, spec, now);
            LiveStore.addPlayer(connection, game.id(), learner.id(), learner.name(), false, now);
            started(connection, id, game.id(), false, now);
            return new Pass(room(connection, id, false), true, null);
        });
    }

    /** Battement de l'écran d'attente : présence notée, puis passage (début, invitations push, expiration). */
    Pass heartbeat(UUID id, UUID playerId, OffsetDateTime now) {
        return store.transaction("wait quick match", connection -> {
            Room room = member(connection, id, playerId);
            if (room.waiting()) {
                try (var update = connection.prepareStatement("""
                        update assessment.live_match_players set seen_at = ? where match_id = ? and player_id = ? and left_at is null
                        """)) {
                    update.setObject(1, now);
                    update.setObject(2, id);
                    update.setObject(3, playerId);
                    update.executeUpdate();
                }
                room = room(connection, id, false);
            }
            return settle(connection, room, now, false);
        });
    }

    /** Lecture de la salle par un de ses joueurs, ou par le camarade défié (sans battement). */
    Room read(UUID id, UUID playerId, OffsetDateTime now) {
        return store.transaction("read quick match", connection -> settle(connection, member(connection, id, playerId), now, false).room());
    }

    /** Salle telle que la voit une invitation (sans joueur ni nom) ; 404 si elle n'existe plus. */
    Room invitation(UUID id) {
        return store.read("read quick match invitation", connection -> {
            Room room = room(connection, id, false);
            if (room == null) throw HttpError.notFound(NOT_FOUND);
            return room;
        });
    }

    /**
     * Arrivée par une invitation : partie rapide en attente, même niveau, place libre ; défi en direct : le camarade défié,
     * dans le délai (sinon 409, l'écran propose d'en lancer une).
     */
    Pass join(UUID id, LiveLearners.Learner learner, OffsetDateTime now) {
        return store.transaction("join quick match", connection -> {
            Room room = room(connection, id, true);
            if (room == null || !MatchRules.party(room, learner.id()) || MatchRules.SOLO.equals(room.kind())) {
                throw HttpError.notFound(NOT_FOUND);
            }
            Seat seat = room.seat(learner.id());
            if (seat != null && seat.leftAt() == null && !room.waiting()) return new Pass(room, false, null);
            if (room.duel()) {
                settle(connection, room, now, false);
                room = room(connection, id, false);
                MatchRules.accept(room, learner.id(), now);
            } else {
                MatchRules.join(room, learner.level(), now);
            }
            seat(connection, id, learner, true, now);
            if (room.duel()) {
                try (var update = connection.prepareStatement("update assessment.live_matches set decided_at = ? where id = ?")) {
                    update.setObject(1, now);
                    update.setObject(2, id);
                    update.executeUpdate();
                }
            }
            return settle(connection, room(connection, id, false), now, false);
        });
    }

    /** Refus d'un défi en direct par le camarade défié : salle close (declined) et le lanceur prévenu. */
    Room decline(UUID id, UUID viewerId, String viewerName, OffsetDateTime now) {
        return store.transaction("decline live duel", connection -> {
            Room room = room(connection, id, true);
            if (room == null) throw HttpError.notFound(NOT_FOUND);
            MatchRules.decline(room, viewerId);
            try (var update = connection.prepareStatement("""
                    update assessment.live_matches set status = 'declined', decided_at = ?, ended_at = ?
                    where id = ? and status = 'waiting'
                    """)) {
                update.setObject(1, now);
                update.setObject(2, now);
                update.setObject(3, id);
                update.executeUpdate();
            }
            duelEvent(connection, room, "assessment.live_duel_declined", viewerName);
            return room(connection, id, false);
        });
    }

    /** Départ de la salle (annuler) ; la salle vide, ou le défi quitté par son lanceur, est annulée. */
    Pass leave(UUID id, UUID playerId, OffsetDateTime now) {
        return store.transaction("leave quick match", connection -> {
            Room room = member(connection, id, playerId);
            if (room.waiting() && room.seat(playerId) != null) {
                try (var update = connection.prepareStatement("""
                        update assessment.live_match_players set left_at = coalesce(left_at, ?) where match_id = ? and player_id = ?
                        """)) {
                    update.setObject(1, now);
                    update.setObject(2, id);
                    update.setObject(3, playerId);
                    update.executeUpdate();
                }
                room = room(connection, id, false);
            }
            return settle(connection, room, now, false);
        });
    }

    /**
     * Partie contre un parcours enregistré (après 2 minutes seul) : une partie terminée du même niveau et de la même
     * longueur (60 derniers jours, sans fantôme elle-même), d'un vrai joueur qui n'est pas l'élève et qui a répondu à la
     * moitié des questions au moins ; tirée au hasard parmi les 30 plus récentes. Mêmes questions, réponses et temps du
     * joueur rejoués ; jamais son nom.
     */
    Pass ghost(UUID id, UUID playerId, OffsetDateTime now) {
        return store.transaction("ghost quick match", connection -> {
            Room room = member(connection, id, playerId);
            if (STARTED(room)) return new Pass(room, false, null);
            if (!MatchRules.ghostOffered(room, now) || room.seat(playerId) == null || !room.seat(playerId).present(now)) {
                throw HttpError.conflict("La partie contre un joueur enregistré se propose après 2 minutes d’attente seul.");
            }
            UUID[] source = recorded(connection, room.levelCode(), room.questionCount(), playerId, now);
            if (source == null) {
                throw HttpError.conflict("Aucune partie enregistrée à ce niveau pour le moment : patientez encore ou annulez.");
            }
            Game recorded = store.game(connection, source[0], false);
            Seat me = room.seat(playerId);
            LiveStore.AutoGame spec = new LiveStore.AutoGame(null, "match", room.id(), SCOPE_NAME, SCOPE_NAME,
                    room.levelCode(), recorded.questions(), List.of(new Member(playerId, me.name())), MatchRules.MAX_PLAYERS,
                    now.plus(LiveAuto.COUNTDOWN), null, true, null, recorded.id(), source[1], null);
            Game game = store.insertAuto(connection, spec, now);
            LiveStore.addPlayer(connection, game.id(), playerId, me.name(), false, now);
            LiveStore.addPlayer(connection, game.id(), LiveAuto.ghostId(game.id()), LiveAuto.ghostName(room.levelCode()), true,
                    now.plusNanos(1000));
            started(connection, room.id(), game.id(), true, now);
            return new Pass(room(connection, room.id(), false), false, null);
        });
    }

    private static boolean STARTED(Room room) {
        return MatchRules.STARTED.equals(room.status());
    }

    /** Partie et joueur d'un parcours enregistré du niveau et de la longueur, au hasard parmi les plus récents, ou null. */
    private static UUID[] recorded(Connection connection, String level, int length, UUID excluded, OffsetDateTime now)
            throws SQLException {
        List<UUID[]> candidates = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select g.id, p.player_id from assessment.live_games g
                join assessment.live_players p on p.game_id = g.id
                where g.mode = 'auto' and g.status = 'finished' and g.ghost_game_id is null and g.level_code = ?
                  and jsonb_array_length(g.questions) = ?
                  and g.finished_at > ? and not p.ghost and p.removed_at is null and p.player_id <> ?
                  and (select count(*) from assessment.live_answers a where a.game_id = g.id and a.player_id = p.player_id)
                      * 2 >= jsonb_array_length(g.questions)
                order by g.finished_at desc limit 30
                """)) {
            query.setString(1, level);
            query.setInt(2, length);
            query.setObject(3, now.minus(MatchRules.RECORDED_WITHIN));
            query.setObject(4, excluded);
            try (var rows = query.executeQuery()) {
                while (rows.next()) candidates.add(new UUID[] {rows.getObject(1, UUID.class), rows.getObject(2, UUID.class)});
            }
        }
        if (candidates.isEmpty()) return null;
        return candidates.get(java.util.concurrent.ThreadLocalRandom.current().nextInt(candidates.size()));
    }

    // ——— Passage ———

    /** Décision de MatchRules appliquée à la salle verrouillée ; created : salle tout juste lancée (invitations faites). */
    private Pass settle(Connection connection, Room room, OffsetDateTime now, boolean created) throws SQLException {
        if (room == null) throw HttpError.notFound(NOT_FOUND);
        if (!room.waiting()) return new Pass(room, created, null);
        OffsetDateTime filled = room.duel() ? room.filledAt() : MatchRules.filledAt(room, now);
        if (!java.util.Objects.equals(filled, room.filledAt())) {
            try (var update = connection.prepareStatement("update assessment.live_matches set filled_at = ? where id = ?")) {
                update.setObject(1, filled);
                update.setObject(2, room.id());
                update.executeUpdate();
            }
            room = room(connection, room.id(), false);
        }
        String invited = null;
        switch (MatchRules.decide(room, now)) {
            case START -> start(connection, room, now);
            case INVITE_OFFLINE -> {
                try (var update = connection.prepareStatement("update assessment.live_matches set invited_offline_at = ? where id = ?")) {
                    update.setObject(1, now);
                    update.setObject(2, room.id());
                    update.executeUpdate();
                }
                invite(connection, room, "offline");
                invited = "offline";
            }
            case EXPIRE -> close(connection, room.id(), MatchRules.EXPIRED, now);
            case CANCEL -> close(connection, room.id(), MatchRules.CANCELLED, now);
            case MISS -> {
                if (close(connection, room.id(), MatchRules.MISSED, now)) {
                    duelEvent(connection, room, "assessment.live_duel_missed", room.inviteeName());
                }
            }
            default -> {
                return new Pass(room, created, null);
            }
        }
        return new Pass(room(connection, room.id(), false), created, invited);
    }

    /** Départ : partie de la longueur de la salle (questions de 15 s) pour les joueurs présents, compte à rebours de 5 s. */
    private void start(Connection connection, Room room, OffsetDateTime now) throws SQLException {
        List<Question> questions = questions(connection, room.id());
        List<Member> roster = room.seats().stream().filter(seat -> seat.present(now))
                .map(seat -> new Member(seat.playerId(), seat.name())).toList();
        String name = room.duel() ? DUEL_NAME : SCOPE_NAME;
        LiveStore.AutoGame spec = new LiveStore.AutoGame(null, "match", room.id(), name, name, room.levelCode(),
                questions, roster, room.maxPlayers(), now.plus(LiveAuto.COUNTDOWN), null, true, null, null, null, null);
        Game game = store.insertAuto(connection, spec, now);
        int order = 0;
        for (Member member : roster) LiveStore.addPlayer(connection, game.id(), member.id(), member.name(), false, now.plusNanos(1000L * order++));
        started(connection, room.id(), game.id(), false, now);
    }

    private static void started(Connection connection, UUID matchId, UUID gameId, boolean ghost, OffsetDateTime now)
            throws SQLException {
        try (var update = connection.prepareStatement("""
                update assessment.live_matches set status = 'started', game_id = ?, ghost = ?, ended_at = ? where id = ?
                """)) {
            update.setObject(1, gameId);
            update.setBoolean(2, ghost);
            update.setObject(3, now);
            update.setObject(4, matchId);
            update.executeUpdate();
        }
    }

    /** Salle close (rien si elle ne l'attendait plus) ; vrai si cette écriture l'a close. */
    private static boolean close(Connection connection, UUID matchId, String status, OffsetDateTime now) throws SQLException {
        try (var update = connection.prepareStatement("""
                update assessment.live_matches set status = ?, ended_at = ?,
                    decided_at = case when ? = 'missed' then coalesce(decided_at, ?) else decided_at end
                where id = ? and status = 'waiting'
                """)) {
            update.setString(1, status);
            update.setObject(2, now);
            update.setString(3, status);
            update.setObject(4, now);
            update.setObject(5, matchId);
            return update.executeUpdate() > 0;
        }
    }

    /** Événement d'invitation : niveau, étape, longueur, joueurs déjà dans la salle (jamais invités), sans nom. */
    private void invite(Connection connection, Room room, String stage) throws SQLException {
        ObjectNode data = json.createObjectNode().put("matchId", room.id().toString()).put("levelCode", room.levelCode())
                .put("stage", stage).put("launcherId", room.launcherId().toString()).put("game", "quiz")
                .put("questionCount", room.questionCount());
        ArrayNode players = data.putArray("playerIds");
        room.seats().forEach(seat -> players.add(seat.playerId().toString()));
        Outbox.emit(connection, "assessment.outbox_events", "assessment.live_match_waiting", "live", room.id().toString(),
                null, null, data);
    }

    /** Refus ou délai passé d'un défi en direct : le lanceur est prévenu (nom court du camarade, jamais de texte libre). */
    private void duelEvent(Connection connection, Room room, String type, String inviteeName) throws SQLException {
        String name = inviteeName == null || inviteeName.isBlank() ? room.inviteeName() : inviteeName;
        ObjectNode data = json.createObjectNode().put("matchId", room.id().toString()).put("game", "quiz")
                .put("levelCode", room.levelCode()).put("questionCount", room.questionCount())
                .put("launcherId", room.launcherId().toString()).put("inviteeId", room.inviteeId().toString())
                .put("inviteeName", name == null ? "" : name);
        Outbox.emit(connection, "assessment.outbox_events", type, "live", room.id().toString(), null, null, data);
    }

    // ——— Lecture ———

    /** Salle d'un joueur qui y est entré (même parti), ou d'un défi pour son lanceur et le camarade défié ; 404 sinon. */
    private Room member(Connection connection, UUID id, UUID playerId) throws SQLException {
        Room room = room(connection, id, true);
        if (room == null) throw HttpError.notFound(NOT_FOUND);
        if (room.seat(playerId) == null && !(room.duel() && playerId.equals(room.inviteeId()))) throw HttpError.notFound(NOT_FOUND);
        return room;
    }

    private Room touch(Connection connection, Room room, LiveLearners.Learner learner, OffsetDateTime now) throws SQLException {
        seat(connection, room.id(), learner, false, now);
        return room(connection, room.id(), false);
    }

    private static void purge(Connection connection, OffsetDateTime now) throws SQLException {
        try (var purge = connection.prepareStatement("delete from assessment.live_matches where ended_at < ?")) {
            purge.setObject(1, now.minus(MatchRules.KEEP));
            purge.executeUpdate();
        }
    }

    private UUID insert(Connection connection, String kind, String level, UUID launcherId, Opponent invitee,
                        List<Question> questions, UUID clientId, OffsetDateTime now, OffsetDateTime invitedOnline)
            throws SQLException {
        UUID id = UUID.randomUUID();
        ArrayNode stored = LiveRules.questionsJson(json, questions, true);
        try (var insert = connection.prepareStatement("""
                insert into assessment.live_matches (id, level_code, launcher_id, questions, client_id, created_at,
                    invited_online_at, kind, invitee_id, question_count, invitee_name)
                values (?, ?, ?, ?::jsonb, ?, ?, ?, ?, ?, ?, ?)
                """)) {
            insert.setObject(1, id);
            insert.setString(2, level);
            insert.setObject(3, launcherId);
            insert.setString(4, stored.toString());
            insert.setObject(5, clientId);
            insert.setObject(6, now);
            insert.setObject(7, invitedOnline);
            insert.setString(8, kind);
            insert.setObject(9, invitee == null ? null : invitee.id());
            insert.setInt(10, questions.size());
            insert.setString(11, invitee == null ? null : LiveStore.truncate(invitee.name(), 80));
            insert.executeUpdate();
        }
        return id;
    }

    private static void seat(Connection connection, UUID matchId, LiveLearners.Learner learner, boolean invited,
                             OffsetDateTime now) throws SQLException {
        try (var upsert = connection.prepareStatement("""
                insert into assessment.live_match_players (match_id, player_id, display_name, joined_at, seen_at, invited)
                values (?, ?, ?, ?, ?, ?)
                on conflict (match_id, player_id) do update set seen_at = excluded.seen_at, left_at = null,
                    invited = live_match_players.invited or excluded.invited
                """)) {
            upsert.setObject(1, matchId);
            upsert.setObject(2, learner.id());
            upsert.setString(3, LiveStore.truncate(learner.name(), 80));
            upsert.setObject(4, now);
            upsert.setObject(5, now);
            upsert.setBoolean(6, invited);
            upsert.executeUpdate();
        }
    }

    Room room(Connection connection, UUID id, boolean lock) throws SQLException {
        Room room = null;
        try (var query = connection.prepareStatement("""
                select id, level_code, launcher_id, status, created_at, filled_at, invited_online_at, invited_offline_at,
                       game_id, ghost, kind, invitee_id, invitee_name, question_count, decided_at
                from assessment.live_matches where id = ?
                """ + (lock ? " for update" : ""))) {
            query.setObject(1, id);
            try (var rows = query.executeQuery()) {
                if (rows.next()) room = room(rows, List.of());
            }
        }
        if (room == null) return null;
        List<Seat> seats = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select player_id, display_name, joined_at, seen_at, left_at from assessment.live_match_players
                where match_id = ? order by joined_at, player_id
                """)) {
            query.setObject(1, id);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    seats.add(new Seat(rows.getObject("player_id", UUID.class), rows.getString("display_name"),
                            rows.getObject("joined_at", OffsetDateTime.class), rows.getObject("seen_at", OffsetDateTime.class),
                            rows.getObject("left_at", OffsetDateTime.class)));
                }
            }
        }
        return new Room(room.id(), room.levelCode(), room.launcherId(), room.status(), room.createdAt(), room.filledAt(),
                room.invitedOnlineAt(), room.invitedOfflineAt(), room.gameId(), room.ghost(), List.copyOf(seats), room.kind(),
                room.inviteeId(), room.inviteeName(), room.questionCount(), room.decidedAt());
    }

    private static Room room(ResultSet rows, List<Seat> seats) throws SQLException {
        return new Room(rows.getObject("id", UUID.class), rows.getString("level_code"), rows.getObject("launcher_id", UUID.class),
                rows.getString("status"), rows.getObject("created_at", OffsetDateTime.class),
                rows.getObject("filled_at", OffsetDateTime.class), rows.getObject("invited_online_at", OffsetDateTime.class),
                rows.getObject("invited_offline_at", OffsetDateTime.class), rows.getObject("game_id", UUID.class),
                rows.getBoolean("ghost"), seats, rows.getString("kind"), rows.getObject("invitee_id", UUID.class),
                rows.getString("invitee_name"), rows.getInt("question_count"), rows.getObject("decided_at", OffsetDateTime.class));
    }

    private List<Question> questions(Connection connection, UUID matchId) throws SQLException {
        try (var query = connection.prepareStatement("select questions::text from assessment.live_matches where id = ?")) {
            query.setObject(1, matchId);
            try (var rows = query.executeQuery()) {
                if (!rows.next()) throw HttpError.notFound(NOT_FOUND);
                try {
                    JsonNode list = json.readTree(rows.getString(1));
                    return LiveRules.questions(list);
                } catch (com.fasterxml.jackson.core.JsonProcessingException error) {
                    throw new SQLException("Questions illisibles", "XX000", error);
                }
            }
        }
    }

    private static UUID id(Connection connection, String sql, Object first, Object second) throws SQLException {
        try (var query = connection.prepareStatement(sql)) {
            query.setObject(1, first);
            query.setObject(2, second);
            try (var rows = query.executeQuery()) {
                return rows.next() ? rows.getObject(1, UUID.class) : null;
            }
        }
    }
}
