package org.linguacap.learning;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;
import org.linguacap.common.HttpError;
import org.linguacap.common.Outbox;
import org.linguacap.learning.GameRules.Item;
import org.linguacap.learning.GameStore.RoundRow;
import org.linguacap.learning.LiveRaceRules.Decision;
import org.linguacap.learning.LiveRaceRules.Room;
import org.linguacap.learning.LiveRaceRules.Seat;

/**
 * Parties en direct des jeux d'Apprentissage (EVO-154) en base : salle verrouillée à chaque passage (lancement,
 * battement de l'attente toutes les 3 s, arrivée, départ, refus, avancement de la course), décision de
 * {@link LiveRaceRules}, manches créées au départ (une par joueur, mêmes éléments, même graine), et événements pour Suivi
 * (mêmes avis que les parties du quiz) :
 * <ul>
 *   <li>{@code learning.live_match_waiting} : invitations d'une partie rapide (connectés tout de suite, push après 30 s) ;</li>
 *   <li>{@code learning.live_duel_invited} : le camarade défié (avis, vignette, push sauf de 21 h à 8 h) ;</li>
 *   <li>{@code learning.live_duel_declined}, {@code learning.live_duel_missed} : le lanceur, qui peut envoyer un défi en
 *   différé.</li>
 * </ul>
 */
@ApplicationScoped
class LiveRaceStore {
    /** Réponses gardées avec une manche : 60 000 caractères au plus (la colonne en accepte 64 Kio). */
    static final int MAX_ANSWERS_TEXT = 60_000;

    @Inject GameStore store;

    /** Élève qui joue : nom court (« Prénom I. »), niveau en cours, langue. */
    record Learner(UUID id, String name, String level, String languageId) {}

    /** Camarade défié. */
    record Opponent(UUID id, String name) {}

    /** Tirage commun d'une partie : éléments (corrigé compris), clé du contenu de chaque élément, graine. */
    record Draw(List<Item> items, Map<String, String> sources, long seed) {}

    /** Salle après un passage ; invited : étape d'invitation déclenchée par ce passage (online, offline) ou null. */
    record Pass(Room room, boolean created, String invited) {}

    /** Course lue : salle, manche de chaque joueur (null pour le fantôme), déroulé des fantômes. */
    record Race(Room room, Map<UUID, RoundRow> rounds, Map<UUID, JsonNode> ghosts, List<Item> items) {}

    private static final String SELECT = """
            select id, kind, game, level_code, language_id, launcher_id, invitee_id, invitee_name, status, item_count,
                   created_at, filled_at, invited_online_at, invited_offline_at, decided_at, starts_at, ghost
            from learning.live_matches where id = ?
            """;

    // ---------------------------------------------------------------------------------------------------------------
    // Attente

    /**
     * Partie rapide : la salle déjà lancée avec ce clientId, ou celle où l'élève attend encore (même jeu) ; sinon la plus
     * ancienne salle en attente du jeu et du niveau avec une place (l'élève la rejoint) ; sinon une nouvelle salle avec le
     * tirage donné et l'invitation des élèves connectés du niveau. Sans tirage et sans salle à rejoindre : null
     * (l'appelant tire les éléments hors transaction et relance).
     */
    Pass launch(Learner learner, String game, Draw draw, UUID clientId, OffsetDateTime now) {
        return store.transaction("launch live race", connection -> {
            purge(connection, now);
            if (clientId != null) {
                UUID replayed = id(connection, "select id from learning.live_matches where launcher_id = ? and client_id = ?",
                        learner.id(), clientId);
                if (replayed != null) return settle(connection, room(connection, replayed, true), now, false);
            }
            UUID waiting = id(connection, """
                    select m.id from learning.live_matches m join learning.live_match_players p on p.match_id = m.id
                    where p.player_id = ? and m.status = 'waiting' and m.kind = 'quick' and m.game = ? and p.left_at is null
                      and p.seen_at > ?
                    order by m.created_at desc limit 1
                    """, learner.id(), game, now.minus(LiveRaceRules.SEEN_TTL));
            if (waiting != null) return settle(connection, touch(connection, room(connection, waiting, true), learner, now), now, false);
            List<UUID> open = new ArrayList<>();
            try (var query = connection.prepareStatement("""
                    select id from learning.live_matches
                    where status = 'waiting' and kind = 'quick' and game = ? and level_code = ? and language_id = ?
                      and created_at > ?
                    order by created_at limit 10 for update skip locked
                    """)) {
                query.setString(1, game);
                query.setString(2, learner.level());
                query.setString(3, learner.languageId());
                query.setObject(4, now.minus(LiveRaceRules.MAX_WAIT));
                try (var rows = query.executeQuery()) {
                    while (rows.next()) open.add(rows.getObject(1, UUID.class));
                }
            }
            for (UUID id : open) {
                Room room = room(connection, id, false);
                if (room.present(now) == 0 || room.present(now) >= LiveRaceRules.MAX_PLAYERS) continue;
                if (LiveRaceRules.decide(room, now) == Decision.EXPIRE) continue;
                return settle(connection, touch(connection, room, learner, now), now, false);
            }
            if (draw == null) return null;
            UUID id = insert(connection, LiveRaceRules.QUICK, game, learner.level(), learner, null, draw, clientId, now, now);
            seat(connection, id, learner, false, now);
            Room room = room(connection, id, false);
            invite(connection, room, "online");
            Pass settled = settle(connection, room, now, true);
            return new Pass(settled.room(), true, "online");
        });
    }

    /**
     * Défi en direct : la salle déjà lancée avec ce clientId, ou le défi en attente de ce lanceur à ce camarade ; 409 si
     * le lanceur attend déjà la réponse d'un autre camarade (tous jeux confondus, quiz à part) ; sinon une salle privée et
     * l'invitation du camarade.
     */
    Pass duel(Learner launcher, Opponent opponent, String game, String level, Draw draw, UUID clientId, OffsetDateTime now) {
        return store.transaction("launch live race duel", connection -> {
            purge(connection, now);
            if (clientId != null) {
                UUID replayed = id(connection, "select id from learning.live_matches where launcher_id = ? and client_id = ?",
                        launcher.id(), clientId);
                if (replayed != null) return settle(connection, room(connection, replayed, true), now, false);
            }
            List<UUID> pending = new ArrayList<>();
            try (var query = connection.prepareStatement("""
                    select id from learning.live_matches
                    where launcher_id = ? and kind = 'duel' and status = 'waiting' and created_at > ?
                    order by created_at desc for update
                    """)) {
                query.setObject(1, launcher.id());
                query.setObject(2, now.minus(LiveRaceRules.ACCEPT_WITHIN));
                try (var rows = query.executeQuery()) {
                    while (rows.next()) pending.add(rows.getObject(1, UUID.class));
                }
            }
            for (UUID id : pending) {
                Room room = settle(connection, room(connection, id, false), now, false).room();
                if (!room.waiting()) continue;
                if (opponent.id().equals(room.inviteeId()) && game.equals(room.game())) {
                    return settle(connection, touch(connection, room, launcher, now), now, false);
                }
                throw HttpError.conflict("Vous attendez déjà la réponse d’un camarade : annulez ce défi avant d’en lancer un autre.");
            }
            UUID id = insert(connection, LiveRaceRules.DUEL, game, level, launcher, opponent, draw, clientId, now, null);
            seat(connection, id, launcher, false, now);
            Room room = room(connection, id, false);
            ObjectNode data = GameStore.JSON.createObjectNode().put("matchId", id.toString()).put("game", game)
                    .put("levelCode", level).put("questionCount", room.itemCount())
                    .put("launcherId", launcher.id().toString()).put("launcherName", launcher.name())
                    .put("inviteeId", opponent.id().toString()).put("inviteeName", opponent.name())
                    .put("acceptBy", LiveRaceRules.acceptBy(room).toString());
            emit(connection, "learning.live_duel_invited", id, data);
            return new Pass(room, true, null);
        });
    }

    /** Battement de l'attente : présence notée, puis passage (départ, invitations push, expiration). */
    Pass heartbeat(UUID id, UUID playerId, OffsetDateTime now) {
        return store.transaction("wait live race", connection -> {
            Room room = member(connection, id, playerId);
            if (room.waiting()) {
                seen(connection, id, playerId, now);
                room = room(connection, id, false);
            }
            return settle(connection, room, now, false);
        });
    }

    /** Lecture par un joueur de la salle (même parti) ou par le camarade défié. */
    Room read(UUID id, UUID playerId, OffsetDateTime now) {
        return store.transaction("read live race", connection -> settle(connection, member(connection, id, playerId), now, false).room());
    }

    /** Salle telle que la voit une invitation ; 404 si elle n'existe plus. */
    Room invitation(UUID id) {
        return store.read("read live race invitation", connection -> {
            Room room = room(connection, id, false);
            if (room == null) throw HttpError.notFound(LiveRaceRules.NOT_FOUND);
            return room;
        });
    }

    /** Arrivée par une invitation (partie rapide : même niveau, place libre ; défi : le camarade, dans le délai). */
    Pass join(UUID id, Learner learner, OffsetDateTime now) {
        return store.transaction("join live race", connection -> {
            Room room = room(connection, id, true);
            if (room == null || !LiveRaceRules.party(room, learner.id())) throw HttpError.notFound(LiveRaceRules.NOT_FOUND);
            Seat seat = room.seat(learner.id());
            if (seat != null && seat.leftAt() == null && !room.waiting()) return new Pass(room, false, null);
            if (room.duel()) {
                settle(connection, room, now, false);
                room = room(connection, id, false);
                LiveRaceRules.accept(room, learner.id(), now);
            } else {
                LiveRaceRules.join(room, learner.level(), now);
            }
            seat(connection, id, learner, true, now);
            if (room.duel()) {
                try (var update = connection.prepareStatement("update learning.live_matches set decided_at = ? where id = ?")) {
                    update.setObject(1, now);
                    update.setObject(2, id);
                    update.executeUpdate();
                }
            }
            return settle(connection, room(connection, id, false), now, false);
        });
    }

    /** Refus d'un défi en direct : salle close (declined) et le lanceur prévenu. */
    Room decline(UUID id, UUID viewerId, String viewerName, OffsetDateTime now) {
        return store.transaction("decline live race duel", connection -> {
            Room room = room(connection, id, true);
            if (room == null) throw HttpError.notFound(LiveRaceRules.NOT_FOUND);
            LiveRaceRules.decline(room, viewerId);
            try (var update = connection.prepareStatement("""
                    update learning.live_matches set status = 'declined', decided_at = ?, ended_at = ?
                    where id = ? and status = 'waiting'
                    """)) {
                update.setObject(1, now);
                update.setObject(2, now);
                update.setObject(3, id);
                update.executeUpdate();
            }
            duelEvent(connection, room, "learning.live_duel_declined", viewerName);
            return room(connection, id, false);
        });
    }

    /**
     * Départ : pendant l'attente, la place est libérée (salle vide ou défi quitté par son lanceur : annulée) ; pendant la
     * course, le joueur quitte la partie (sa manche ouverte est abandonnée, les autres continuent).
     */
    Pass leave(UUID id, UUID playerId, OffsetDateTime now) {
        return store.transaction("leave live race", connection -> {
            Room room = member(connection, id, playerId);
            Seat seat = room.seat(playerId);
            if (seat != null && seat.leftAt() == null && (room.waiting() || room.started())) {
                try (var update = connection.prepareStatement("""
                        update learning.live_match_players set left_at = coalesce(left_at, ?) where match_id = ? and player_id = ?
                        """)) {
                    update.setObject(1, now);
                    update.setObject(2, id);
                    update.setObject(3, playerId);
                    update.executeUpdate();
                }
                if (room.started() && seat.roundId() != null) {
                    RoundRow round = GameStore.lockRound(connection, seat.roundId());
                    if (round != null && round.open()) GameStore.setStatus(connection, round.id(), "abandoned", now.toInstant());
                }
                room = room(connection, id, false);
            }
            return settle(connection, room, now, false);
        });
    }

    /**
     * Partie contre un parcours enregistré (après 2 minutes seul) : une manche terminée du même jeu, du même niveau et du
     * même nombre d'éléments (60 derniers jours, ni trop rapide ni d'un fantôme), d'un autre élève, au hasard parmi les 30
     * plus récentes ; son déroulé est copié (jamais son nom ni son identifiant). La course part avec le tirage de la salle.
     */
    Pass ghost(UUID id, UUID playerId, OffsetDateTime now) {
        return store.transaction("ghost live race", connection -> {
            Room room = member(connection, id, playerId);
            if (room.started()) return new Pass(room, false, null);
            Seat me = room.seat(playerId);
            if (!LiveRaceRules.ghostOffered(room, now) || me == null || !me.present(now)) {
                throw HttpError.conflict("La partie contre un joueur enregistré se propose après 2 minutes d’attente seul.");
            }
            RoundRow recorded = recorded(connection, room, playerId, now);
            if (recorded == null) {
                throw HttpError.conflict("Aucune partie enregistrée à ce niveau pour ce jeu pour le moment : patientez encore ou annulez.");
            }
            long duration = recorded.durationMs() == null ? 0 : recorded.durationMs();
            int score = recorded.score() == null ? 0 : recorded.score();
            int correct = recorded.correct() == null ? 0 : recorded.correct();
            List<LiveRaceRules.Step> steps = LiveRaceRules.timeline(room.game(), recorded.items(), recorded.answers(), score,
                    correct, duration);
            ObjectNode timeline = LiveRaceRules.timelineJson(steps, duration, score, correct);
            UUID ghostId = ghostId(room.id());
            try (var insert = connection.prepareStatement("""
                    insert into learning.live_match_players (match_id, player_id, display_name, joined_at, seen_at, ghost,
                        ghost_round_id, ghost_timeline)
                    values (?, ?, ?, ?, ?, true, ?, ?::jsonb) on conflict (match_id, player_id) do nothing
                    """)) {
                insert.setObject(1, room.id());
                insert.setObject(2, ghostId);
                insert.setString(3, ghostName(room.levelCode()));
                insert.setObject(4, now);
                insert.setObject(5, now);
                insert.setObject(6, recorded.id());
                insert.setString(7, timeline.toString());
                insert.executeUpdate();
            }
            try (var update = connection.prepareStatement("update learning.live_matches set ghost = true where id = ?")) {
                update.setObject(1, room.id());
                update.executeUpdate();
            }
            start(connection, room(connection, room.id(), false), now);
            return new Pass(room(connection, room.id(), false), false, null);
        });
    }

    /** Manche enregistrée du jeu, du niveau et de la longueur de la salle, au hasard parmi les plus récentes, ou null. */
    private static RoundRow recorded(Connection connection, Room room, UUID excluded, OffsetDateTime now) throws SQLException {
        List<UUID> candidates = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select id from learning.game_rounds
                where status = 'finished' and game = ? and level_code = ? and language_id = ? and learner_id <> ?
                  and jsonb_array_length(items) = ? and finished_at > ? and not ('too_fast' = any(flags))
                  and coalesce(correct, 0) > 0
                order by finished_at desc limit 30
                """)) {
            query.setString(1, room.game());
            query.setString(2, room.levelCode());
            query.setString(3, room.languageId());
            query.setObject(4, excluded);
            query.setInt(5, room.itemCount());
            query.setObject(6, now.minus(LiveRaceRules.RECORDED_WITHIN));
            try (var rows = query.executeQuery()) {
                while (rows.next()) candidates.add(rows.getObject(1, UUID.class));
            }
        }
        if (candidates.isEmpty()) return null;
        return GameStore.round(connection, candidates.get(ThreadLocalRandom.current().nextInt(candidates.size())));
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Course

    /** Course lue par un de ses joueurs : manches et déroulés ; les manches restées ouvertes après l'échéance sont closes. */
    Race race(UUID id, UUID playerId, OffsetDateTime now) {
        return store.transaction("read live race state", connection -> race(connection, member(connection, id, playerId), now));
    }

    /**
     * Avancement d'un joueur : présence notée et réponses gardées avec sa manche ouverte (sauf Phrase en désordre et les
     * jeux de classement d'EVO-158, vérifiés élément par élément), puis la course.
     */
    Race progress(UUID id, UUID playerId, JsonNode answers, OffsetDateTime now) {
        return store.transaction("live race progress", connection -> {
            Room room = member(connection, id, playerId);
            Seat seat = room.seat(playerId);
            if (room.started() && seat != null && seat.leftAt() == null) {
                seen(connection, id, playerId, now);
                if (seat.roundId() != null && answers != null && answers.isArray()
                        && !GameRules.checked(room.game())) {
                    LiveRaceRules.answers(answers);
                    if (answers.toString().length() > MAX_ANSWERS_TEXT) throw HttpError.badRequest("Réponses trop longues.");
                    RoundRow round = GameStore.lockRound(connection, seat.roundId());
                    if (round != null && round.open() && now.toInstant().isBefore(round.expiresAt().toInstant())) {
                        GameStore.saveAnswers(connection, round.id(), answers);
                    }
                }
                room = room(connection, id, false);
            }
            return race(connection, room, now);
        });
    }

    private Race race(Connection connection, Room room, OffsetDateTime now) throws SQLException {
        Map<UUID, RoundRow> rounds = new java.util.LinkedHashMap<>();
        Map<UUID, JsonNode> ghosts = new java.util.LinkedHashMap<>();
        for (Seat seat : room.seats()) {
            if (seat.ghost()) {
                ghosts.put(seat.playerId(), timeline(connection, room.id(), seat.playerId()));
                continue;
            }
            if (seat.roundId() == null) continue;
            RoundRow round = GameStore.round(connection, seat.roundId());
            if (round != null && round.open() && now.toInstant().isAfter(round.expiresAt().toInstant())) {
                GameStore.setStatus(connection, round.id(), "void", now.toInstant());
                round = GameStore.round(connection, seat.roundId());
            }
            if (round != null) rounds.put(seat.playerId(), round);
        }
        return new Race(room, rounds, ghosts, items(connection, room.id()));
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Passage

    private Pass settle(Connection connection, Room room, OffsetDateTime now, boolean created) throws SQLException {
        if (room == null) throw HttpError.notFound(LiveRaceRules.NOT_FOUND);
        if (!room.waiting()) return new Pass(room, created, null);
        OffsetDateTime filled = room.duel() ? room.filledAt() : LiveRaceRules.filledAt(room, now);
        if (!java.util.Objects.equals(filled, room.filledAt())) {
            try (var update = connection.prepareStatement("update learning.live_matches set filled_at = ? where id = ?")) {
                update.setObject(1, filled);
                update.setObject(2, room.id());
                update.executeUpdate();
            }
            room = room(connection, room.id(), false);
        }
        String invited = null;
        switch (LiveRaceRules.decide(room, now)) {
            case START -> start(connection, room, now);
            case INVITE_OFFLINE -> {
                try (var update = connection.prepareStatement("update learning.live_matches set invited_offline_at = ? where id = ?")) {
                    update.setObject(1, now);
                    update.setObject(2, room.id());
                    update.executeUpdate();
                }
                invite(connection, room, "offline");
                invited = "offline";
            }
            case EXPIRE -> close(connection, room.id(), LiveRaceRules.EXPIRED, now);
            case CANCEL -> close(connection, room.id(), LiveRaceRules.CANCELLED, now);
            case MISS -> {
                if (close(connection, room.id(), LiveRaceRules.MISSED, now)) {
                    duelEvent(connection, room, "learning.live_duel_missed", room.inviteeName());
                }
            }
            default -> {
                return new Pass(room, created, null);
            }
        }
        return new Pass(room(connection, room.id(), false), created, invited);
    }

    /**
     * Départ de la course : une manche par joueur présent (mêmes éléments, même graine), qui part pour tous après le
     * compte à rebours ; échéance : 60 s (jeu chronométré) ou 5 minutes, plus 15 s de grâce.
     */
    private void start(Connection connection, Room room, OffsetDateTime now) throws SQLException {
        List<Item> items = items(connection, room.id());
        long seed = seed(connection, room.id());
        OffsetDateTime startsAt = now.plus(LiveRaceRules.COUNTDOWN);
        java.time.Instant expiresAt = LiveRaceRules.expiresAt(room.game(), startsAt.toInstant());
        for (Seat seat : room.seats()) {
            if (!seat.present(now)) continue;
            RoundRow round = GameStore.insertRound(connection, seat.playerId(), room.game(), room.languageId(), null, null,
                    seed, items, startsAt.toInstant(), expiresAt, UUID.randomUUID(), room.id(), room.levelCode());
            try (var update = connection.prepareStatement("""
                    update learning.live_match_players set round_id = ?, seen_at = ? where match_id = ? and player_id = ?
                    """)) {
                update.setObject(1, round.id());
                update.setObject(2, now);
                update.setObject(3, room.id());
                update.setObject(4, seat.playerId());
                update.executeUpdate();
            }
        }
        try (var update = connection.prepareStatement("""
                update learning.live_matches set status = 'started', starts_at = ?, ended_at = ? where id = ? and status = 'waiting'
                """)) {
            update.setObject(1, startsAt);
            update.setObject(2, now);
            update.setObject(3, room.id());
            update.executeUpdate();
        }
    }

    private static boolean close(Connection connection, UUID matchId, String status, OffsetDateTime now) throws SQLException {
        try (var update = connection.prepareStatement("""
                update learning.live_matches set status = ?, ended_at = ?,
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

    /** Invitation d'une partie rapide : jeu, niveau, étape, nombre d'éléments, joueurs déjà dans la salle, sans nom. */
    private static void invite(Connection connection, Room room, String stage) throws SQLException {
        ObjectNode data = GameStore.JSON.createObjectNode().put("matchId", room.id().toString())
                .put("levelCode", room.levelCode()).put("stage", stage).put("launcherId", room.launcherId().toString())
                .put("game", room.game()).put("questionCount", room.itemCount());
        ArrayNode players = data.putArray("playerIds");
        room.seats().forEach(seat -> players.add(seat.playerId().toString()));
        emit(connection, "learning.live_match_waiting", room.id(), data);
    }

    /** Refus ou silence d'un défi en direct : le lanceur est prévenu (nom court du camarade, jamais de texte libre). */
    private static void duelEvent(Connection connection, Room room, String type, String inviteeName) throws SQLException {
        String name = inviteeName == null || inviteeName.isBlank() ? room.inviteeName() : inviteeName;
        ObjectNode data = GameStore.JSON.createObjectNode().put("matchId", room.id().toString()).put("game", room.game())
                .put("levelCode", room.levelCode()).put("questionCount", room.itemCount())
                .put("launcherId", room.launcherId().toString()).put("inviteeId", room.inviteeId().toString())
                .put("inviteeName", name == null ? "" : name);
        emit(connection, type, room.id(), data);
    }

    private static void emit(Connection connection, String type, UUID matchId, ObjectNode data) throws SQLException {
        Outbox.emit(connection, GameStore.OUTBOX, type, "live", matchId.toString(), null, null, data);
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Lecture, écriture

    private Room member(Connection connection, UUID id, UUID playerId) throws SQLException {
        Room room = room(connection, id, true);
        if (room == null) throw HttpError.notFound(LiveRaceRules.NOT_FOUND);
        Seat seat = room.seat(playerId);
        if ((seat == null || seat.ghost()) && !(room.duel() && playerId.equals(room.inviteeId()))) {
            throw HttpError.notFound(LiveRaceRules.NOT_FOUND);
        }
        return room;
    }

    private Room touch(Connection connection, Room room, Learner learner, OffsetDateTime now) throws SQLException {
        seat(connection, room.id(), learner, false, now);
        return room(connection, room.id(), false);
    }

    private static void seen(Connection connection, UUID id, UUID playerId, OffsetDateTime now) throws SQLException {
        try (var update = connection.prepareStatement("""
                update learning.live_match_players set seen_at = ? where match_id = ? and player_id = ? and left_at is null
                """)) {
            update.setObject(1, now);
            update.setObject(2, id);
            update.setObject(3, playerId);
            update.executeUpdate();
        }
    }

    private static void purge(Connection connection, OffsetDateTime now) throws SQLException {
        try (var purge = connection.prepareStatement("delete from learning.live_matches where ended_at < ?")) {
            purge.setObject(1, now.minus(LiveRaceRules.KEEP));
            purge.executeUpdate();
        }
    }

    private static UUID insert(Connection connection, String kind, String game, String level, Learner launcher,
                               Opponent invitee, Draw draw, UUID clientId, OffsetDateTime now, OffsetDateTime invitedOnline)
            throws SQLException {
        UUID id = UUID.randomUUID();
        try (var insert = connection.prepareStatement("""
                insert into learning.live_matches (id, kind, game, level_code, language_id, launcher_id, invitee_id,
                    invitee_name, seed, items, sources, item_count, client_id, created_at, invited_online_at)
                values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?::jsonb, ?, ?, ?, ?)
                """)) {
            insert.setObject(1, id);
            insert.setString(2, kind);
            insert.setString(3, game);
            insert.setString(4, level);
            insert.setString(5, launcher.languageId());
            insert.setObject(6, launcher.id());
            insert.setObject(7, invitee == null ? null : invitee.id());
            insert.setString(8, invitee == null ? null : GameStore.ExchangeText.cut(invitee.name(), 80));
            insert.setLong(9, draw.seed());
            insert.setString(10, GameStore.write(draw.items()));
            insert.setString(11, draw.sources() == null || draw.sources().isEmpty() ? null : GameStore.write(draw.sources()));
            insert.setInt(12, draw.items().size());
            insert.setObject(13, clientId);
            insert.setObject(14, now);
            insert.setObject(15, invitedOnline);
            insert.executeUpdate();
        }
        return id;
    }

    private static void seat(Connection connection, UUID matchId, Learner learner, boolean invited, OffsetDateTime now)
            throws SQLException {
        try (var upsert = connection.prepareStatement("""
                insert into learning.live_match_players (match_id, player_id, display_name, joined_at, seen_at, invited)
                values (?, ?, ?, ?, ?, ?)
                on conflict (match_id, player_id) do update set seen_at = excluded.seen_at, left_at = null,
                    invited = live_match_players.invited or excluded.invited
                """)) {
            upsert.setObject(1, matchId);
            upsert.setObject(2, learner.id());
            upsert.setString(3, name(learner.name()));
            upsert.setObject(4, now);
            upsert.setObject(5, now);
            upsert.setBoolean(6, invited);
            upsert.executeUpdate();
        }
    }

    private static String name(String value) {
        String cut = GameStore.ExchangeText.cut(value, 80);
        return cut.isEmpty() ? "Élève" : cut;
    }

    Room room(Connection connection, UUID id, boolean lock) throws SQLException {
        Room room = null;
        try (var query = connection.prepareStatement(SELECT + (lock ? " for update" : ""))) {
            query.setObject(1, id);
            try (var rows = query.executeQuery()) {
                if (rows.next()) room = room(rows, List.of());
            }
        }
        if (room == null) return null;
        List<Seat> seats = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select player_id, display_name, joined_at, seen_at, left_at, round_id, ghost from learning.live_match_players
                where match_id = ? order by joined_at, player_id
                """)) {
            query.setObject(1, id);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    seats.add(new Seat(rows.getObject("player_id", UUID.class), rows.getString("display_name"),
                            rows.getObject("joined_at", OffsetDateTime.class), rows.getObject("seen_at", OffsetDateTime.class),
                            rows.getObject("left_at", OffsetDateTime.class), rows.getObject("round_id", UUID.class),
                            rows.getBoolean("ghost")));
                }
            }
        }
        return new Room(room.id(), room.kind(), room.game(), room.levelCode(), room.languageId(), room.launcherId(),
                room.inviteeId(), room.inviteeName(), room.status(), room.itemCount(), room.createdAt(), room.filledAt(),
                room.invitedOnlineAt(), room.invitedOfflineAt(), room.decidedAt(), room.startsAt(), room.ghost(),
                List.copyOf(seats));
    }

    private static Room room(ResultSet rows, List<Seat> seats) throws SQLException {
        return new Room(rows.getObject("id", UUID.class), rows.getString("kind"), rows.getString("game"),
                rows.getString("level_code"), rows.getString("language_id"), rows.getObject("launcher_id", UUID.class),
                rows.getObject("invitee_id", UUID.class), rows.getString("invitee_name"), rows.getString("status"),
                rows.getInt("item_count"), rows.getObject("created_at", OffsetDateTime.class),
                rows.getObject("filled_at", OffsetDateTime.class), rows.getObject("invited_online_at", OffsetDateTime.class),
                rows.getObject("invited_offline_at", OffsetDateTime.class), rows.getObject("decided_at", OffsetDateTime.class),
                rows.getObject("starts_at", OffsetDateTime.class), rows.getBoolean("ghost"), seats);
    }

    private static List<Item> items(Connection connection, UUID matchId) throws SQLException {
        try (var query = connection.prepareStatement("select items::text from learning.live_matches where id = ?")) {
            query.setObject(1, matchId);
            try (var rows = query.executeQuery()) {
                if (!rows.next()) throw HttpError.notFound(LiveRaceRules.NOT_FOUND);
                return List.copyOf(GameStore.JSON.readValue(rows.getString(1), new TypeReference<List<Item>>() {}));
            } catch (JsonProcessingException error) {
                throw new SQLException("unreadable live race items", "XX000", error);
            }
        }
    }

    /** Clé du contenu de chaque élément (règle des révisions des jeux de cartes), vide sans tirage du cours. */
    static Map<String, String> sources(Connection connection, UUID matchId) throws SQLException {
        try (var query = connection.prepareStatement("select sources::text from learning.live_matches where id = ?")) {
            query.setObject(1, matchId);
            try (var rows = query.executeQuery()) {
                if (!rows.next() || rows.getString(1) == null) return Map.of();
                return Map.copyOf(GameStore.JSON.readValue(rows.getString(1), new TypeReference<Map<String, String>>() {}));
            } catch (JsonProcessingException error) {
                throw new SQLException("unreadable live race sources", "XX000", error);
            }
        }
    }

    private static long seed(Connection connection, UUID matchId) throws SQLException {
        try (var query = connection.prepareStatement("select seed from learning.live_matches where id = ?")) {
            query.setObject(1, matchId);
            try (var rows = query.executeQuery()) {
                return rows.next() ? rows.getLong(1) : 0;
            }
        }
    }

    private static JsonNode timeline(Connection connection, UUID matchId, UUID playerId) throws SQLException {
        try (var query = connection.prepareStatement(
                "select ghost_timeline::text from learning.live_match_players where match_id = ? and player_id = ?")) {
            query.setObject(1, matchId);
            query.setObject(2, playerId);
            try (var rows = query.executeQuery()) {
                return rows.next() ? GameStore.tree(rows.getString(1)) : null;
            }
        }
    }

    private static UUID id(Connection connection, String sql, Object... values) throws SQLException {
        try (var query = connection.prepareStatement(sql)) {
            for (int index = 0; index < values.length; index++) query.setObject(index + 1, values[index]);
            try (var rows = query.executeQuery()) {
                return rows.next() ? rows.getObject(1, UUID.class) : null;
            }
        }
    }

    /** Joueur « fantôme » : identifiant propre à la salle, jamais celui du joueur d'origine. */
    static UUID ghostId(UUID matchId) {
        return UUID.nameUUIDFromBytes(("live-race-ghost:" + matchId).getBytes(java.nio.charset.StandardCharsets.UTF_8));
    }

    /** Nom affiché d'un parcours rejoué : jamais le nom du joueur d'origine. */
    static String ghostName(String levelCode) {
        return "Un joueur du niveau " + levelCode;
    }

    /** Secondes écoulées depuis le départ (négatives pendant le compte à rebours). */
    static long elapsedMs(Room room, OffsetDateTime now) {
        return room.startsAt() == null ? 0 : Duration.between(room.startsAt(), now).toMillis();
    }
}
