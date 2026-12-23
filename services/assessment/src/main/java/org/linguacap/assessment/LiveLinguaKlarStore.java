package org.linguacap.assessment;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.sql.Connection;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.linguacap.assessment.LiveRules.Game;
import org.linguacap.assessment.LiveRules.Member;
import org.linguacap.assessment.LiveRules.Player;
import org.linguacap.assessment.LiveRules.Question;
import org.linguacap.common.HttpError;
import org.linguacap.common.Outbox;

/**
 * Quiz « LinguaKlar » d'un niveau (EVO-140) en base : création du calendrier (une partie par niveau et par créneau),
 * annonce 15 minutes avant (événement assessment.live_level_opened, invitations de Suivi), arrivée des élèves du niveau,
 * rejeu solitaire pendant 7 jours (classement à part), programmation et annulation par l'administration.
 */
@ApplicationScoped
class LiveLinguaKlarStore {
    static final String NOT_FOUND = "Ce quiz LinguaKlar est introuvable.";
    /** Quiz du niveau listés : à venir, en cours, et terminés depuis moins de 7 jours (rejeu). */
    static final int LISTED = 20;
    static final int TOP = 10;

    @Inject LiveStore store;
    @Inject ObjectMapper json;

    // ——— Calendrier et annonces ———

    /** Quiz du créneau pour ce niveau : créé s'il manque (rattrapage sans doublon), sinon celui qui existe. */
    Game ensureSlot(String level, OffsetDateTime slot, List<Question> questions, OffsetDateTime now) {
        return store.transaction("create linguaklar quiz", connection -> {
            Game existing = slotGame(connection, level, slot);
            if (existing != null) return existing;
            OffsetDateTime startsAt = LiveSchedule.startFor(slot, now);
            try {
                Game game = store.insertAuto(connection, levelGame(level, LiveSchedule.title(level), questions, startsAt, slot,
                        null), now);
                announceDue(connection, now);
                return game(connection, game.id());
            } catch (LiveStore.SlotTaken taken) {
                return slotGame(connection, level, slot);
            }
        });
    }

    /** Le créneau de ce niveau a-t-il déjà son quiz ? (lecture simple, avant d'interroger le Catalogue) */
    boolean slotTaken(String level, OffsetDateTime slot) {
        return store.read("read linguaklar slot", connection -> slotGame(connection, level, slot) != null);
    }

    private Game slotGame(Connection connection, String level, OffsetDateTime slot) throws SQLException {
        return store.gameWhere(connection, "level_code = ? and slot_at = ?", level, slot, false, "");
    }

    static LiveStore.AutoGame levelGame(String level, String title, List<Question> questions, OffsetDateTime startsAt,
                                        OffsetDateTime slot, UUID createdBy) {
        return new LiveStore.AutoGame(null, "level", LiveLearners.levelScope(level), "Niveau " + level, title, level,
                questions, List.of(), LiveRules.MAX_PLAYERS_LEVEL, startsAt, slot, false, null, null, null, createdBy);
    }

    /** Annonces dues (15 minutes avant le début) : salle ouverte, événement pour les invitations ; nombre d'annonces. */
    int announceDue(OffsetDateTime now) {
        return store.transaction("announce linguaklar quizzes", connection -> announceDue(connection, now));
    }

    private int announceDue(Connection connection, OffsetDateTime now) throws SQLException {
        List<Game> due = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select * from assessment.live_games
                where scope_kind = 'level' and replay_of is null and announced_at is null and status = 'lobby'
                  and starts_at <= ? order by starts_at limit 50 for update skip locked
                """)) {
            query.setObject(1, now.plus(LiveSchedule.OPEN_BEFORE));
            try (var rows = query.executeQuery()) {
                while (rows.next()) due.add(store.game(rows));
            }
        }
        for (Game game : due) {
            try (var update = connection.prepareStatement("update assessment.live_games set announced_at = ? where id = ?")) {
                update.setObject(1, now);
                update.setObject(2, game.id());
                update.executeUpdate();
            }
            ObjectNode data = json.createObjectNode().put("gameId", game.id().toString()).put("levelCode", game.levelCode())
                    .put("title", game.title()).put("startsAt", game.auto().startsAt().toString())
                    .put("questionCount", game.count()).put("scheduled", game.auto().slotAt() != null);
            Outbox.emit(connection, "assessment.outbox_events", "assessment.live_level_opened", "live", game.id().toString(),
                    null, null, data);
        }
        return due.size();
    }

    // ——— Lecture du niveau ———

    /** Quiz du niveau : à venir et en cours, puis terminés depuis moins de 7 jours ; les plus proches d'abord. */
    List<Game> levelGames(String level, OffsetDateTime now) {
        return store.read("list linguaklar quizzes", connection -> {
            List<Game> games = new ArrayList<>();
            try (var query = connection.prepareStatement("""
                    select * from assessment.live_games
                    where scope_kind = 'level' and replay_of is null and level_code = ?
                      and (status not in ('finished', 'cancelled') or status = 'finished' and finished_at > ?)
                    order by starts_at desc limit ?
                    """)) {
                query.setString(1, level);
                query.setObject(2, now.minus(LiveAuto.REPLAY_WINDOW));
                query.setInt(3, LISTED);
                try (var rows = query.executeQuery()) {
                    while (rows.next()) games.add(store.game(rows));
                }
            }
            return games;
        });
    }

    /**
     * Questions de la banque du niveau (EVO-156, références « bank:… ») posées dans les quiz LinguaKlar du niveau créés
     * depuis since : le tirage suivant les fait passer après les autres (rotation).
     */
    Set<String> recentBankRefs(String level, OffsetDateTime since) {
        return store.read("read linguaklar bank rotation", connection -> {
            Set<String> refs = new java.util.HashSet<>();
            try (var query = connection.prepareStatement("""
                    select distinct q ->> 'sourceRef' as ref
                    from assessment.live_games g cross join lateral jsonb_array_elements(g.questions) q
                    where g.scope_kind = 'level' and g.replay_of is null and g.level_code = ? and g.created_at > ?
                      and q ->> 'sourceRef' like 'bank:%'
                    """)) {
                query.setString(1, level);
                query.setObject(2, since);
                try (var rows = query.executeQuery()) {
                    while (rows.next()) refs.add(rows.getString("ref"));
                }
            }
            return refs;
        });
    }

    /** Ce que l'élève a fait de ces quiz : joué en direct, et son rejeu (partie) s'il existe. */
    record Mine(Set<UUID> played, Map<UUID, Game> replays) {}

    Mine mine(List<UUID> gameIds, UUID learnerId) {
        if (gameIds.isEmpty()) return new Mine(Set.of(), Map.of());
        return store.read("read my linguaklar quizzes", connection -> {
            Set<UUID> played = new LinkedHashSet<>();
            try (var query = connection.prepareStatement("""
                    select game_id from assessment.live_players
                    where player_id = ? and game_id = any (?) and removed_at is null
                    """)) {
                query.setObject(1, learnerId);
                query.setArray(2, connection.createArrayOf("uuid", gameIds.toArray()));
                try (var rows = query.executeQuery()) {
                    while (rows.next()) played.add(rows.getObject(1, UUID.class));
                }
            }
            Map<UUID, Game> replays = new LinkedHashMap<>();
            try (var query = connection.prepareStatement("""
                    select g.* from assessment.live_games g join assessment.live_players p on p.game_id = g.id
                    where g.replay_of = any (?) and p.player_id = ?
                    """)) {
                query.setArray(1, connection.createArrayOf("uuid", gameIds.toArray()));
                query.setObject(2, learnerId);
                try (var rows = query.executeQuery()) {
                    while (rows.next()) {
                        Game replay = store.game(rows);
                        replays.put(replay.auto().replayOf(), replay);
                    }
                }
            }
            return new Mine(played, replays);
        });
    }

    /** Quiz LinguaKlar (direct, pas un rejeu) ; 404 sinon. */
    Game quiz(UUID id) {
        Game game = store.read("read linguaklar quiz", connection -> game(connection, id));
        if (game == null || !"level".equals(game.scopeKind()) || game.auto() == null || game.auto().replayOf() != null) {
            throw HttpError.notFound(NOT_FOUND);
        }
        return game;
    }

    private Game game(Connection connection, UUID id) throws SQLException {
        return store.game(connection, id, false);
    }

    // ——— Arrivée et rejeu ———

    /**
     * Arrivée d'un élève du niveau dans le direct (partie verrouillée) : salle ouverte (15 minutes avant), partie non
     * terminée, avant la dernière question, place libre ; un élève déjà inscrit revient.
     */
    LiveStore.Joined join(UUID gameId, LiveLearners.Learner learner, OffsetDateTime now) {
        return store.transaction("join linguaklar quiz", connection -> {
            Game game = store.gameWhere(connection, "id = ? and ?::uuid is null", gameId, null, true, " for update");
            if (game == null || !"level".equals(game.scopeKind()) || game.auto() == null || game.auto().replayOf() != null) {
                throw HttpError.notFound(NOT_FOUND);
            }
            if (!game.levelCode().equals(learner.level())) {
                throw HttpError.forbidden("Ce quiz LinguaKlar est réservé aux élèves du niveau " + game.levelCode() + ".");
            }
            Game settled = store.advance(connection, game, now);
            if (settled.ended()) {
                throw new LiveStore.Committed(HttpError.conflict("Ce quiz LinguaKlar est terminé : rejouez-le depuis la page des quiz."));
            }
            List<Player> players = LiveStore.players(connection, gameId);
            Player existing = players.stream().filter(player -> player.id().equals(learner.id())).findFirst().orElse(null);
            if (existing != null) {
                if (existing.removed()) throw HttpError.forbidden("Vous avez quitté ce quiz.");
                return new LiveStore.Joined(settled, existing);
            }
            if (settled.auto().announcedAt() == null && !LiveSchedule.announceDue(settled.auto().startsAt(), now)) {
                throw new LiveStore.Committed(HttpError.conflict("La salle ouvre 15 minutes avant le début du quiz."));
            }
            int active = (int) players.stream().filter(player -> !player.removed()).count();
            if (!LiveRules.LOBBY.equals(settled.status()) && settled.index() >= settled.count() - 1) {
                throw new LiveStore.Committed(HttpError.conflict("La dernière question a commencé : rejouez ce quiz après la fin."));
            }
            if (active >= settled.maxPlayers()) {
                throw new LiveStore.Committed(HttpError.conflict("Le quiz est complet : rejouez-le après la fin."));
            }
            LiveStore.addPlayer(connection, gameId, learner.id(), learner.name(), false, now);
            return new LiveStore.Joined(settled, new Player(learner.id(), learner.name(), now, 0, 0, 0, null, false));
        });
    }

    /**
     * Rejeu solitaire d'un quiz terminé depuis moins de 7 jours, par un élève du niveau qui ne l'a pas joué en direct :
     * même questions, compte à rebours de 5 s, classement des rejeux à part. Un rejeu déjà lancé est rendu ; un rejeu
     * terminé ne se refait pas.
     */
    LiveStore.Joined replay(UUID sourceId, LiveLearners.Learner learner, OffsetDateTime now) {
        return store.transaction("replay linguaklar quiz", connection -> {
            Game source = store.gameWhere(connection, "id = ? and ?::uuid is null", sourceId, null, false, "");
            if (source == null || !"level".equals(source.scopeKind()) || source.auto() == null
                    || source.auto().replayOf() != null) {
                throw HttpError.notFound(NOT_FOUND);
            }
            if (!source.levelCode().equals(learner.level())) {
                throw HttpError.forbidden("Ce quiz LinguaKlar est réservé aux élèves du niveau " + source.levelCode() + ".");
            }
            source = store.advance(connection, source, now);
            if (!LiveRules.FINISHED.equals(source.status())) {
                throw new LiveStore.Committed(HttpError.conflict(LiveRules.CANCELLED.equals(source.status())
                        ? "Ce quiz LinguaKlar a été annulé." : "Ce quiz se rejoue une fois terminé."));
            }
            if (!LiveAuto.replayOpen(source.finishedAt(), now)) {
                throw HttpError.conflict("Ce quiz se rejouait pendant 7 jours : attendez le prochain quiz LinguaKlar.");
            }
            boolean played = LiveStore.players(connection, sourceId).stream()
                    .anyMatch(player -> player.id().equals(learner.id()) && !player.removed());
            if (played) throw HttpError.conflict("Vous avez joué ce quiz en direct : votre résultat compte au classement du direct.");
            Game existing = null;
            try (var query = connection.prepareStatement("""
                    select g.* from assessment.live_games g join assessment.live_players p on p.game_id = g.id
                    where g.replay_of = ? and p.player_id = ? limit 1
                    """)) {
                query.setObject(1, sourceId);
                query.setObject(2, learner.id());
                try (var rows = query.executeQuery()) {
                    if (rows.next()) existing = store.game(rows);
                }
            }
            if (existing != null) {
                if (existing.ended()) throw HttpError.conflict("Vous avez déjà rejoué ce quiz : votre résultat est au classement des rejeux.");
                Player me = LiveStore.players(connection, existing.id()).stream()
                        .filter(player -> player.id().equals(learner.id())).findFirst().orElse(null);
                return new LiveStore.Joined(existing, me);
            }
            LiveStore.AutoGame spec = new LiveStore.AutoGame(null, "level", source.scopeId(), source.scopeName(),
                    source.title(), source.levelCode(), source.questions(), List.of(new Member(learner.id(), learner.name())),
                    1, now.plus(LiveAuto.COUNTDOWN), null, true, sourceId, null, null, null);
            Game replay = store.insertAuto(connection, spec, now);
            LiveStore.addPlayer(connection, replay.id(), learner.id(), learner.name(), false, now);
            return new LiveStore.Joined(replay, new Player(learner.id(), learner.name(), now, 0, 0, 0, null, false));
        });
    }

    /** Joueurs du direct et de tous les rejeux d'un quiz (deux classements, jamais mêlés). */
    record Boards(List<Player> live, List<Player> replays, Set<UUID> ghosts) {}

    Boards boards(UUID sourceId) {
        return store.read("read linguaklar rankings", connection -> {
            List<Player> live = LiveStore.players(connection, sourceId);
            List<Player> replays = new ArrayList<>();
            try (var query = connection.prepareStatement("""
                    select p.player_id, p.display_name, p.joined_at, p.score, p.correct, p.streak, p.removed_at
                    from assessment.live_players p join assessment.live_games g on g.id = p.game_id
                    where g.replay_of = ? and g.status = 'finished' and not p.ghost
                    """)) {
                query.setObject(1, sourceId);
                try (var rows = query.executeQuery()) {
                    while (rows.next()) {
                        replays.add(new Player(rows.getObject("player_id", UUID.class), rows.getString("display_name"),
                                rows.getObject("joined_at", OffsetDateTime.class), rows.getInt("score"), rows.getInt("correct"),
                                rows.getInt("streak"), null, rows.getObject("removed_at", OffsetDateTime.class) != null));
                    }
                }
            }
            return new Boards(live, replays, Set.of());
        });
    }

    // ——— Administration ———

    /** Quiz LinguaKlar à venir, en cours et des 30 derniers jours, tous niveaux. */
    List<Game> adminGames(OffsetDateTime now) {
        return store.read("list linguaklar quizzes for admin", connection -> {
            List<Game> games = new ArrayList<>();
            try (var query = connection.prepareStatement("""
                    select * from assessment.live_games
                    where scope_kind = 'level' and replay_of is null
                      and (status not in ('finished', 'cancelled') or coalesce(finished_at, created_at) > ?)
                    order by starts_at desc limit 100
                    """)) {
                query.setObject(1, now.minusDays(30));
                try (var rows = query.executeQuery()) {
                    while (rows.next()) games.add(store.game(rows));
                }
            }
            return games;
        });
    }

    /** Nombre de rejeux terminés de chaque quiz. */
    Map<UUID, Integer> replayCounts(List<UUID> gameIds) {
        if (gameIds.isEmpty()) return Map.of();
        return store.read("count linguaklar replays", connection -> {
            Map<UUID, Integer> counts = new LinkedHashMap<>();
            try (var query = connection.prepareStatement("""
                    select replay_of, count(*) from assessment.live_games
                    where replay_of = any (?) and status = 'finished' group by replay_of
                    """)) {
                query.setArray(1, connection.createArrayOf("uuid", gameIds.toArray()));
                try (var rows = query.executeQuery()) {
                    while (rows.next()) counts.put(rows.getObject(1, UUID.class), rows.getInt(2));
                }
            }
            return counts;
        });
    }

    /** Quiz programmé par l'administration (le même clientId rend le quiz déjà créé). */
    record Scheduled(Game game, boolean created) {}

    Scheduled schedule(String level, String title, List<Question> questions, OffsetDateTime startsAt, UUID organizerId,
                       UUID clientId, OffsetDateTime now) {
        return store.transaction("schedule linguaklar quiz", connection -> {
            UUID id = clientId == null ? null
                    : UUID.nameUUIDFromBytes(("linguaklar-admin:" + organizerId + ":" + clientId).getBytes(java.nio.charset.StandardCharsets.UTF_8));
            if (id != null) {
                Game replayed = game(connection, id);
                if (replayed != null) return new Scheduled(replayed, false);
            }
            LiveStore.AutoGame spec = levelGame(level, title, questions, startsAt, null, organizerId);
            Game game = store.insertAuto(connection, new LiveStore.AutoGame(id, spec.scopeKind(), spec.scopeId(),
                    spec.scopeName(), spec.title(), spec.levelCode(), spec.questions(), spec.roster(), spec.maxPlayers(),
                    spec.startsAt(), null, false, null, null, null, organizerId), now);
            // Journal « qui a fait quoi » : la programmation (l'annonce, plus tard, est un traitement).
            ObjectNode data = json.createObjectNode().put("gameId", game.id().toString()).put("levelCode", level)
                    .put("title", game.title()).put("startsAt", startsAt.toString()).put("questionCount", game.count());
            Outbox.emit(connection, "assessment.outbox_events", "assessment.live_level_scheduled", "live",
                    game.id().toString(), null, null, data);
            announceDue(connection, now);
            return new Scheduled(game(connection, game.id()), true);
        });
    }

    /** Annulation par l'administration, avant le début seulement ; événement pour le journal. */
    Game cancel(UUID id, OffsetDateTime now) {
        return store.transaction("cancel linguaklar quiz", connection -> {
            Game game = store.gameWhere(connection, "id = ? and ?::uuid is null", id, null, true, " for update");
            if (game == null || !"level".equals(game.scopeKind()) || game.auto() == null || game.auto().replayOf() != null) {
                throw HttpError.notFound(NOT_FOUND);
            }
            if (LiveRules.CANCELLED.equals(game.status())) return game;
            if (!LiveRules.LOBBY.equals(game.status()) || !now.isBefore(game.auto().startsAt())) {
                throw HttpError.conflict("Ce quiz a commencé : il ne s’annule plus.");
            }
            try (var update = connection.prepareStatement("""
                    update assessment.live_games set status = 'cancelled', finished_at = ?, seq = seq + 1,
                        public_state = case when public_state is null then null
                                            else public_state || jsonb_build_object('status', 'cancelled') end
                    where id = ?
                    """)) {
                update.setObject(1, now);
                update.setObject(2, id);
                update.executeUpdate();
            }
            ObjectNode data = json.createObjectNode().put("gameId", id.toString()).put("levelCode", game.levelCode())
                    .put("title", game.title()).put("startsAt", game.auto().startsAt().toString())
                    .put("announced", game.auto().announcedAt() != null);
            Outbox.emit(connection, "assessment.outbox_events", "assessment.live_level_cancelled", "live", id.toString(), null,
                    null, data);
            return game(connection, id);
        });
    }
}
