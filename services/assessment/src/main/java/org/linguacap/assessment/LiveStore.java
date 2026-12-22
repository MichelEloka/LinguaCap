package org.linguacap.assessment;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import io.agroal.api.AgroalDataSource;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.security.SecureRandom;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.assessment.LiveRules.Answer;
import org.linguacap.assessment.LiveRules.Game;
import org.linguacap.assessment.LiveRules.Member;
import org.linguacap.assessment.LiveRules.Player;
import org.linguacap.assessment.LiveRules.Question;
import org.linguacap.assessment.LiveRules.Step;
import org.linguacap.common.HttpError;

/**
 * Quiz en direct (EVO-122, EVO-126) en base : quiz et leur historique, parties, joueurs et réponses. Chaque étape d'une
 * partie se calcule sur la ligne verrouillée (LiveRules) ; une réponse verrouille la partie en partage, si bien que la
 * révélation voit toutes les réponses acceptées. Aucun événement de sortie : la partie ne passe pas par Suivi.
 */
@ApplicationScoped
class LiveStore {
    private static final Logger LOG = Logger.getLogger(LiveStore.class);
    private static final SecureRandom RANDOM = new SecureRandom();

    @Inject AgroalDataSource dataSource;
    @Inject ObjectMapper json;

    @FunctionalInterface
    interface Work<T> {
        T run(Connection connection) throws SQLException;
    }

    // ——— Quiz ———

    record Quiz(UUID id, UUID ownerId, UUID schoolId, String title, String languageId, String levelCode, String source,
                int questionSeconds, int version, OffsetDateTime createdAt, OffsetDateTime updatedAt, UUID updatedBy,
                OffsetDateTime sharedAt, OffsetDateTime archivedAt, int questionCount, List<Question> questions) {
        LiveRules.QuizRef ref() {
            return new LiveRules.QuizRef(ownerId, schoolId);
        }
    }

    record Revision(int version, UUID editedBy, OffsetDateTime editedAt, String change, List<String> fields) {}

    /** Contenu d'un quiz à écrire. */
    record Content(String title, String levelCode, String source, int questionSeconds, List<Question> questions) {}

    /** Création : le quiz, et faux s'il existait déjà (clientId rejoué). */
    record Created(Quiz quiz, boolean created) {}

    List<Quiz> quizzesOf(UUID ownerId, UUID schoolId) {
        return read("list live quizzes", connection -> quizzes(connection, """
                select q.*, (select count(*) from assessment.live_quiz_questions x where x.quiz_id = q.id) as question_count
                from assessment.live_quizzes q
                where q.owner_id = ? and q.archived_at is null and (q.school_id is null or q.school_id = ?)
                order by q.updated_at desc limit 300
                """, ownerId, schoolId));
    }

    List<Quiz> schoolQuizzes(UUID schoolId) {
        return read("list school quizzes", connection -> quizzes(connection, """
                select q.*, (select count(*) from assessment.live_quiz_questions x where x.quiz_id = q.id) as question_count
                from assessment.live_quizzes q
                where q.school_id = ? and q.archived_at is null and ?::uuid is null
                order by q.updated_at desc limit 300
                """, schoolId, null));
    }

    Quiz quiz(UUID id) {
        return read("read live quiz", connection -> {
            Quiz quiz = quiz(connection, id, false);
            if (quiz == null) throw HttpError.notFound("Quiz introuvable.");
            return quiz;
        });
    }

    Created create(UUID ownerId, UUID schoolId, Content content, UUID clientId, String change) {
        return transaction("create live quiz", connection -> create(connection, ownerId, schoolId, content, clientId, change));
    }

    Created create(Connection connection, UUID ownerId, UUID schoolId, Content content, UUID clientId, String change)
            throws SQLException {
        if (clientId != null) {
            try (var query = connection.prepareStatement(
                    "select id from assessment.live_quizzes where owner_id = ? and client_id = ?")) {
                query.setObject(1, ownerId);
                query.setObject(2, clientId);
                try (var rows = query.executeQuery()) {
                    if (rows.next()) return new Created(quiz(connection, rows.getObject(1, UUID.class), false), false);
                }
            }
        }
        UUID id;
        try (var insert = connection.prepareStatement("""
                insert into assessment.live_quizzes (owner_id, school_id, title, level_code, source, question_seconds,
                    client_id, updated_by, shared_at, shared_by)
                values (?, ?, ?, ?, ?, ?, ?, ?, case when ?::uuid is null then null else now() end, ?)
                returning id
                """)) {
            insert.setObject(1, ownerId);
            insert.setObject(2, schoolId);
            insert.setString(3, content.title());
            insert.setString(4, content.levelCode());
            insert.setString(5, content.source());
            insert.setInt(6, content.questionSeconds());
            insert.setObject(7, clientId);
            insert.setObject(8, ownerId);
            insert.setObject(9, schoolId);
            insert.setObject(10, schoolId == null ? null : ownerId);
            try (var rows = insert.executeQuery()) {
                rows.next();
                id = rows.getObject(1, UUID.class);
            }
        }
        writeQuestions(connection, id, content.questions());
        Quiz quiz = quiz(connection, id, true);
        revision(connection, quiz, ownerId, change, List.of());
        return new Created(quiz, true);
    }

    /**
     * Modification sur la ligne verrouillée : 409 si la version lue n'est plus la dernière. content null : seul le partage
     * change (schoolId) ; change : edited, shared, unshared.
     */
    Quiz update(UUID id, UUID editorId, int expectedVersion, Content content, UUID schoolId, boolean shareChanged,
                String change, List<String> fields) {
        return transaction("update live quiz", connection -> {
            Quiz current = quiz(connection, id, true, true);
            if (current == null) throw HttpError.notFound("Quiz introuvable.");
            if (current.archivedAt() != null) throw HttpError.conflict("Ce quiz est archivé : dupliquez-le pour le modifier.");
            if (current.version() != expectedVersion) throw HttpError.conflict(LiveRules.VERSION_CONFLICT);
            Content next = content == null ? new Content(current.title(), current.levelCode(), current.source(),
                    current.questionSeconds(), current.questions()) : content;
            try (var update = connection.prepareStatement("""
                    update assessment.live_quizzes set title = ?, level_code = ?, question_seconds = ?, school_id = ?,
                        version = version + 1, updated_at = now(), updated_by = ?,
                        shared_at = case when ? then (case when ?::uuid is null then null else now() end) else shared_at end,
                        shared_by = case when ? then ?::uuid else shared_by end
                    where id = ?
                    """)) {
                update.setString(1, next.title());
                update.setString(2, next.levelCode());
                update.setInt(3, next.questionSeconds());
                update.setObject(4, shareChanged ? schoolId : current.schoolId());
                update.setObject(5, editorId);
                update.setBoolean(6, shareChanged);
                update.setObject(7, schoolId);
                update.setBoolean(8, shareChanged);
                update.setObject(9, schoolId == null ? null : editorId);
                update.setObject(10, id);
                update.executeUpdate();
            }
            if (content != null) {
                try (var delete = connection.prepareStatement("delete from assessment.live_quiz_questions where quiz_id = ?")) {
                    delete.setObject(1, id);
                    delete.executeUpdate();
                }
                writeQuestions(connection, id, content.questions());
            }
            Quiz quiz = quiz(connection, id, true);
            revision(connection, quiz, editorId, change, fields);
            return quiz;
        });
    }

    Quiz archive(UUID id, UUID editorId) {
        return transaction("archive live quiz", connection -> {
            Quiz current = quiz(connection, id, true, true);
            if (current == null) throw HttpError.notFound("Quiz introuvable.");
            if (current.archivedAt() != null) return current;
            try (var update = connection.prepareStatement("""
                    update assessment.live_quizzes set archived_at = now(), archived_by = ?, version = version + 1,
                        updated_at = now(), updated_by = ? where id = ?
                    """)) {
                update.setObject(1, editorId);
                update.setObject(2, editorId);
                update.setObject(3, id);
                update.executeUpdate();
            }
            Quiz quiz = quiz(connection, id, true);
            revision(connection, quiz, editorId, "archived", List.of());
            return quiz;
        });
    }

    List<Revision> history(UUID id) {
        return read("read live quiz history", connection -> {
            List<Revision> revisions = new ArrayList<>();
            try (var query = connection.prepareStatement("""
                    select version, edited_by, edited_at, change, fields from assessment.live_quiz_revisions
                    where quiz_id = ? order by version desc limit 200
                    """)) {
                query.setObject(1, id);
                try (var rows = query.executeQuery()) {
                    while (rows.next()) {
                        revisions.add(new Revision(rows.getInt("version"), rows.getObject("edited_by", UUID.class),
                                rows.getObject("edited_at", OffsetDateTime.class), rows.getString("change"),
                                texts(rows.getArray("fields"))));
                    }
                }
            }
            return revisions;
        });
    }

    private void writeQuestions(Connection connection, UUID quizId, List<Question> questions) throws SQLException {
        try (var insert = connection.prepareStatement("""
                insert into assessment.live_quiz_questions (quiz_id, position, kind, prompt, options, correct_ids, seconds,
                    points, explanation, source_ref)
                values (?, ?, ?, ?, ?::jsonb, ?, ?, ?, ?, ?)
                """)) {
            int position = 0;
            for (Question question : questions) {
                ArrayNode options = json.createArrayNode();
                question.options().forEach(option -> options.addObject().put("id", option.id()).put("label", option.label()));
                insert.setObject(1, quizId);
                insert.setInt(2, position++);
                insert.setString(3, question.kind());
                insert.setString(4, question.prompt());
                insert.setString(5, options.toString());
                insert.setArray(6, connection.createArrayOf("text", question.correctIds().toArray()));
                insert.setObject(7, question.seconds());
                insert.setString(8, question.points());
                insert.setString(9, question.explanation());
                insert.setString(10, question.sourceRef());
                insert.addBatch();
            }
            insert.executeBatch();
        }
    }

    private void revision(Connection connection, Quiz quiz, UUID editorId, String change, List<String> fields)
            throws SQLException {
        ObjectNode snapshot = json.createObjectNode().put("title", quiz.title()).put("levelCode", quiz.levelCode())
                .put("questionSeconds", quiz.questionSeconds()).put("shared", quiz.schoolId() != null);
        snapshot.set("questions", LiveRules.questionsJson(json, quiz.questions(), true));
        try (var insert = connection.prepareStatement("""
                insert into assessment.live_quiz_revisions (quiz_id, version, edited_by, change, fields, snapshot)
                values (?, ?, ?, ?, ?, ?::jsonb)
                """)) {
            insert.setObject(1, quiz.id());
            insert.setInt(2, quiz.version());
            insert.setObject(3, editorId);
            insert.setString(4, change);
            insert.setArray(5, connection.createArrayOf("text", fields.toArray()));
            insert.setString(6, snapshot.toString());
            insert.executeUpdate();
        }
    }

    private Quiz quiz(Connection connection, UUID id, boolean withQuestions) throws SQLException {
        return quiz(connection, id, withQuestions, false);
    }

    private Quiz quiz(Connection connection, UUID id, boolean withQuestions, boolean lock) throws SQLException {
        List<Quiz> found = quizzes(connection, """
                select q.*, (select count(*) from assessment.live_quiz_questions x where x.quiz_id = q.id) as question_count
                from assessment.live_quizzes q where q.id = ? and ?::uuid is null
                """ + (lock ? " for update of q" : ""), id, null);
        if (found.isEmpty()) return null;
        // Les questions sont toujours lues (quelques dizaines de lignes au plus) : withQuestions sert à la lisibilité.
        return withQuestions || lock ? withQuestions(connection, found.get(0)) : withQuestions(connection, found.get(0));
    }

    private Quiz withQuestions(Connection connection, Quiz quiz) throws SQLException {
        ArrayNode list = json.createArrayNode();
        try (var query = connection.prepareStatement("""
                select kind, prompt, options::text as options, correct_ids, seconds, points, explanation, source_ref
                from assessment.live_quiz_questions where quiz_id = ? order by position
                """)) {
            query.setObject(1, quiz.id());
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    ObjectNode item = list.addObject().put("kind", rows.getString("kind")).put("prompt", rows.getString("prompt"))
                            .put("points", rows.getString("points")).put("explanation", rows.getString("explanation"));
                    item.set("options", node(rows.getString("options")));
                    ArrayNode correct = item.putArray("correctIds");
                    texts(rows.getArray("correct_ids")).forEach(correct::add);
                    int seconds = rows.getInt("seconds");
                    if (rows.wasNull()) item.putNull("seconds"); else item.put("seconds", seconds);
                    String source = rows.getString("source_ref");
                    if (source == null) item.putNull("sourceRef"); else item.put("sourceRef", source);
                }
            }
        }
        List<Question> questions = list.isEmpty() ? List.of() : LiveRules.questions(list);
        return new Quiz(quiz.id(), quiz.ownerId(), quiz.schoolId(), quiz.title(), quiz.languageId(), quiz.levelCode(),
                quiz.source(), quiz.questionSeconds(), quiz.version(), quiz.createdAt(), quiz.updatedAt(), quiz.updatedBy(),
                quiz.sharedAt(), quiz.archivedAt(), questions.size(), questions);
    }

    private static List<Quiz> quizzes(Connection connection, String sql, UUID first, UUID second) throws SQLException {
        List<Quiz> list = new ArrayList<>();
        try (var query = connection.prepareStatement(sql)) {
            query.setObject(1, first);
            query.setObject(2, second);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    list.add(new Quiz(rows.getObject("id", UUID.class), rows.getObject("owner_id", UUID.class),
                            rows.getObject("school_id", UUID.class), rows.getString("title"), rows.getString("language_id"),
                            rows.getString("level_code"), rows.getString("source"), rows.getInt("question_seconds"),
                            rows.getInt("version"), rows.getObject("created_at", OffsetDateTime.class),
                            rows.getObject("updated_at", OffsetDateTime.class), rows.getObject("updated_by", UUID.class),
                            rows.getObject("shared_at", OffsetDateTime.class), rows.getObject("archived_at", OffsetDateTime.class),
                            rows.getInt("question_count"), List.of()));
                }
            }
        }
        return list;
    }

    // ——— Parties ———

    /** Nouvelle partie (figée) ; la partie déjà ouverte par le même clientId est rendue telle quelle. */
    record NewGame(UUID quizId, UUID hostId, LiveRules.Scope scope, String title, String levelCode, List<Question> questions,
                   List<Member> roster, int maxPlayers, UUID clientId) {}

    record Opened(Game game, boolean created) {}

    Opened open(NewGame request, OffsetDateTime now) {
        for (int attempt = 0; ; attempt++) {
            try {
                return transaction("open live game", connection -> open(connection, request, now));
            } catch (CodeTaken taken) {
                if (attempt >= 8) throw HttpError.unavailable("Aucun code de partie libre pour le moment : réessayez.");
            }
        }
    }

    /** Code déjà pris par une autre partie en cours : nouveau tirage. */
    static final class CodeTaken extends RuntimeException {
        CodeTaken() {
            super(null, null, false, false);
        }
    }

    Opened open(Connection connection, NewGame request, OffsetDateTime now) throws SQLException {
        if (request.clientId() != null) {
            Game replayed = gameWhere(connection, "host_id = ? and client_id = ?", request.hostId(), request.clientId(), false);
            if (replayed != null) return new Opened(replayed, false);
        }
        // Purge paresseuse : parties terminées depuis plus de 12 mois (joueurs et réponses avec elles).
        try (var purge = connection.prepareStatement("""
                delete from assessment.live_games where finished_at < now() - interval '12 months'
                """)) {
            purge.executeUpdate();
        }
        Game active = gameWhere(connection, "host_id = ? and status not in ('finished', 'cancelled') and ?::uuid is null",
                request.hostId(), null, true);
        if (active != null) {
            String ended = LiveRules.expiry(active, now);
            if (ended == null) {
                throw HttpError.conflict("Une partie est déjà en cours : terminez-la ou annulez-la avant d’en lancer une autre.");
            }
            finish(connection, active, ended, now);
        }
        ArrayNode roster = json.createArrayNode();
        request.roster().forEach(member -> roster.addObject().put("id", member.id().toString()).put("name", member.name()));
        String code = LiveRules.code(RANDOM);
        Game draft = new Game(null, request.quizId(), request.hostId(), request.scope().kind(), request.scope().id(),
                request.scope().name(), request.scope().schoolId(), request.title(), request.levelCode(), code,
                LiveRules.LOBBY, -1, null, null, request.questions(), request.roster(), 1, request.maxPlayers(),
                LiveRules.DEFAULT_SECONDS, now, null, null, now.plus(LiveRules.LOBBY_TTL), now, null);
        ObjectNode state = LiveRules.publicState(json, draft, 1, LiveRules.LOBBY, -1, null, null, List.of(), Map.of(), now);
        var savepoint = connection.setSavepoint();
        UUID id;
        try (var insert = connection.prepareStatement("""
                insert into assessment.live_games (quiz_id, host_id, scope_kind, scope_id, scope_name, school_id, title,
                    level_code, code, status, questions, roster, public_state, seq, max_players, client_id, created_at,
                    expires_at, host_seen_at)
                values (?, ?, ?, ?, ?, ?, ?, ?, ?, 'lobby', ?::jsonb, ?::jsonb, ?::jsonb, 1, ?, ?, ?, ?, ?)
                returning id
                """)) {
            insert.setObject(1, request.quizId());
            insert.setObject(2, request.hostId());
            insert.setString(3, request.scope().kind());
            insert.setObject(4, request.scope().id());
            insert.setString(5, truncate(request.scope().name(), 160));
            insert.setObject(6, request.scope().schoolId());
            insert.setString(7, request.title());
            insert.setString(8, request.levelCode());
            insert.setString(9, code);
            insert.setString(10, LiveRules.questionsJson(json, request.questions(), true).toString());
            insert.setString(11, roster.toString());
            insert.setString(12, state.toString());
            insert.setInt(13, request.maxPlayers());
            insert.setObject(14, request.clientId());
            insert.setObject(15, now);
            insert.setObject(16, now.plus(LiveRules.LOBBY_TTL));
            insert.setObject(17, now);
            try (var rows = insert.executeQuery()) {
                rows.next();
                id = rows.getObject(1, UUID.class);
            }
        } catch (SQLException error) {
            connection.rollback(savepoint);
            if ("23505".equals(error.getSQLState()) && String.valueOf(error.getMessage()).contains("live_games_open_code_idx")) {
                throw new CodeTaken();
            }
            if ("23505".equals(error.getSQLState())) {
                throw HttpError.conflict("Une partie est déjà en cours : terminez-la ou annulez-la avant d’en lancer une autre.");
            }
            throw error;
        }
        return new Opened(game(connection, id, false), true);
    }

    Game game(UUID id) {
        return read("read live game", connection -> {
            Game game = game(connection, id, false);
            if (game == null) throw HttpError.notFound("Partie introuvable.");
            return game;
        });
    }

    /** Partie non terminée d'un code, ou null. */
    Game byCode(String code) {
        return read("read live game code", connection ->
                gameWhere(connection, "code = ? and status not in ('finished', 'cancelled') and ?::uuid is null", code, null, false));
    }

    List<Player> players(UUID gameId) {
        return read("read live players", connection -> players(connection, gameId));
    }

    Map<UUID, Answer> answers(UUID gameId, int index) {
        return read("read live answers", connection -> answers(connection, gameId, index));
    }

    /** Parties ouvertes dont l'élève est sur la liste (bandeau « Quiz en direct »). */
    List<Game> currentFor(UUID learnerId) {
        return read("read current live games", connection -> games(connection, """
                select * from assessment.live_games
                where status not in ('finished', 'cancelled') and roster @> ?::jsonb
                order by created_at desc limit 10
                """, json.createArrayNode().add(json.createObjectNode().put("id", learnerId.toString())).toString()));
    }

    /** Parties animées par le compte ou d'un de ses périmètres, les plus récentes d'abord. */
    List<Game> gamesFor(UUID hostId, List<LiveRules.Scope> scopes, String scopeKind, UUID scopeId, String status, boolean all) {
        return read("list live games", connection -> {
            StringBuilder sql = new StringBuilder("select * from assessment.live_games where mode = 'hosted'");
            List<Object> params = new ArrayList<>();
            if (!all) {
                sql.append(" and (host_id = ?");
                params.add(hostId);
                for (LiveRules.Scope scope : scopes) {
                    sql.append(" or scope_kind = ? and scope_id = ?");
                    params.add(scope.kind());
                    params.add(scope.id());
                }
                sql.append(")");
            }
            if (scopeKind != null) {
                sql.append(" and scope_kind = ?");
                params.add(scopeKind);
            }
            if (scopeId != null) {
                sql.append(" and scope_id = ?");
                params.add(scopeId);
            }
            if ("active".equals(status)) sql.append(" and status not in ('finished', 'cancelled')");
            if ("finished".equals(status)) sql.append(" and status = 'finished'");
            if ("cancelled".equals(status)) sql.append(" and status = 'cancelled'");
            sql.append(" order by created_at desc limit 100");
            List<Game> games = new ArrayList<>();
            try (var query = connection.prepareStatement(sql.toString())) {
                for (int index = 0; index < params.size(); index++) query.setObject(index + 1, params.get(index));
                try (var rows = query.executeQuery()) {
                    while (rows.next()) games.add(game(rows));
                }
            }
            return games;
        });
    }

    /** Joueurs inscrits (retirés compris) de chaque partie listée. */
    Map<UUID, Integer> playerCounts(List<UUID> gameIds) {
        if (gameIds.isEmpty()) return Map.of();
        return read("count live players", connection -> {
            Map<UUID, Integer> counts = new LinkedHashMap<>();
            try (var query = connection.prepareStatement("""
                    select game_id, count(*) from assessment.live_players where game_id = any (?) group by game_id
                    """)) {
                query.setArray(1, connection.createArrayOf("uuid", gameIds.toArray()));
                try (var rows = query.executeQuery()) {
                    while (rows.next()) counts.put(rows.getObject(1, UUID.class), rows.getInt(2));
                }
            }
            return counts;
        });
    }

    /** Arrivée d'un joueur par le code (partie verrouillée) : la partie et le joueur inscrit. */
    record Joined(Game game, Player player) {}

    Joined join(String code, UUID playerId, OffsetDateTime now) {
        return transaction("join live game", connection -> {
            Game game = gameWhere(connection, "code = ? and status not in ('finished', 'cancelled') and ?::uuid is null",
                    code, null, true);
            if (game == null) throw HttpError.notFound(LiveRules.NO_GAME);
            String ended = LiveRules.expiry(game, now);
            if (ended != null) {
                finish(connection, game, ended, now);
                throw new Committed(HttpError.notFound(LiveRules.NO_GAME));
            }
            List<Player> players = players(connection, game.id());
            Player existing = players.stream().filter(player -> player.id().equals(playerId)).findFirst().orElse(null);
            int active = (int) players.stream().filter(player -> !player.removed()).count();
            Member member = LiveRules.join(game, playerId, existing, active);
            if (existing == null) {
                try (var insert = connection.prepareStatement("""
                        insert into assessment.live_players (game_id, player_id, display_name, joined_at)
                        values (?, ?, ?, ?) on conflict do nothing
                        """)) {
                    insert.setObject(1, game.id());
                    insert.setObject(2, playerId);
                    insert.setString(3, member.name());
                    insert.setObject(4, now);
                    insert.executeUpdate();
                }
                existing = new Player(playerId, member.name(), now, 0, 0, 0, null, false);
            }
            return new Joined(game, existing);
        });
    }

    /** Réponse reçue : la réponse enregistrée (la même si clientId est rejoué) ; 409 pour un doublon. */
    Answer answer(UUID gameId, UUID playerId, int index, String optionId, UUID clientId, OffsetDateTime now) {
        return transaction("answer live game", connection -> {
            Game game = gameWhere(connection, "id = ? and ?::uuid is null", gameId, null, false, " for share");
            if (game == null) throw HttpError.notFound("Partie introuvable.");
            Player player = players(connection, gameId).stream().filter(item -> item.id().equals(playerId)).findFirst()
                    .orElse(null);
            if (player != null && !player.removed()) {
                try (var query = connection.prepareStatement("""
                        select option_id, answered_at, elapsed_ms, correct, points, client_id from assessment.live_answers
                        where game_id = ? and question_index = ? and player_id = ?
                        """)) {
                    query.setObject(1, gameId);
                    query.setInt(2, index);
                    query.setObject(3, playerId);
                    try (var rows = query.executeQuery()) {
                        if (rows.next()) {
                            if (clientId != null && clientId.equals(rows.getObject("client_id", UUID.class))) {
                                return new Answer(playerId, rows.getString("option_id"),
                                        rows.getObject("answered_at", OffsetDateTime.class), rows.getLong("elapsed_ms"),
                                        rows.getBoolean("correct"), rows.getInt("points"));
                            }
                            throw HttpError.conflict("Vous avez déjà répondu à cette question.");
                        }
                    }
                }
            }
            Answer answer = LiveRules.answer(game, player, index, optionId, now);
            try (var insert = connection.prepareStatement("""
                    insert into assessment.live_answers (game_id, question_index, player_id, option_id, answered_at,
                        elapsed_ms, correct, points, client_id)
                    values (?, ?, ?, ?, ?, ?, ?, ?, ?) on conflict do nothing
                    """)) {
                insert.setObject(1, gameId);
                insert.setInt(2, index);
                insert.setObject(3, playerId);
                insert.setString(4, optionId);
                insert.setObject(5, now);
                insert.setInt(6, (int) Math.min(Integer.MAX_VALUE, answer.elapsedMs()));
                insert.setBoolean(7, answer.correct());
                insert.setInt(8, answer.points());
                insert.setObject(9, clientId);
                if (insert.executeUpdate() == 0) throw HttpError.conflict("Vous avez déjà répondu à cette question.");
            }
            return answer;
        });
    }

    /** Action de l'animateur sur la partie verrouillée. */
    enum Action { START, NEXT, CANCEL }

    Game act(UUID gameId, UUID hostId, Action action, boolean force, OffsetDateTime now) {
        return transaction("drive live game", connection -> {
            Game game = gameWhere(connection, "id = ? and ?::uuid is null", gameId, null, true);
            if (game == null) throw HttpError.notFound("Partie introuvable.");
            if (!game.hostId().equals(hostId)) throw HttpError.forbidden("Seul l’animateur de la partie la conduit.");
            String ended = LiveRules.expiry(game, now);
            if (ended != null) {
                Game finished = finish(connection, game, ended, now);
                if (action == Action.CANCEL) return finished;
                throw new Committed(HttpError.conflict("Cette partie est terminée."));
            }
            if (action == Action.CANCEL) {
                if (game.ended()) return game;
                return finish(connection, game, LiveRules.CANCELLED, now);
            }
            if (game.ended()) throw HttpError.conflict("Cette partie est terminée.");
            List<Player> players = players(connection, gameId);
            Map<UUID, Answer> answers = game.index() >= 0 ? answers(connection, gameId, game.index()) : Map.of();
            Step step = action == Action.START ? LiveRules.start(game, players, now)
                    : LiveRules.next(game, players, answers, force, now);
            if (LiveRules.FINISHED.equals(step.status())) return finish(connection, game, LiveRules.FINISHED, now);
            savePlayers(connection, gameId, players, step.players());
            Map<UUID, Answer> stateAnswers = step.index() == game.index() ? answers : Map.of();
            return apply(connection, game, step, stateAnswers, now);
        });
    }

    /** Retrait d'un joueur par l'animateur : ses réponses suivantes sont refusées, il sort du classement. */
    Game remove(UUID gameId, UUID hostId, UUID playerId, OffsetDateTime now) {
        return transaction("remove live player", connection -> {
            Game game = gameWhere(connection, "id = ? and ?::uuid is null", gameId, null, true);
            if (game == null) throw HttpError.notFound("Partie introuvable.");
            if (!game.hostId().equals(hostId)) throw HttpError.forbidden("Seul l’animateur de la partie la conduit.");
            if (game.ended()) throw HttpError.conflict("Cette partie est terminée.");
            try (var update = connection.prepareStatement("""
                    update assessment.live_players set removed_at = coalesce(removed_at, ?), rank = null
                    where game_id = ? and player_id = ?
                    """)) {
                update.setObject(1, now);
                update.setObject(2, gameId);
                update.setObject(3, playerId);
                if (update.executeUpdate() == 0) throw HttpError.notFound("Ce joueur ne participe pas à la partie.");
            }
            touch(connection, gameId, now);
            return game(connection, gameId, false);
        });
    }

    /** Lecture d'une partie : échéance appliquée (fin ou annulation) et présence de l'animateur notée. */
    Game settle(UUID gameId, UUID viewerId, OffsetDateTime now) {
        return transaction("settle live game", connection -> {
            Game game = game(connection, gameId, false);
            if (game == null) throw HttpError.notFound("Partie introuvable.");
            if (game.ended()) return game;
            // EVO-140/141 : partie sans animateur, étapes échues rattrapées par cette lecture.
            if (game.automatic()) return advance(connection, game, now);
            if (LiveRules.expiry(game, now) != null) {
                Game locked = gameWhere(connection, "id = ? and ?::uuid is null", gameId, null, true);
                String ended = LiveRules.expiry(locked, now);
                return ended == null ? locked : finish(connection, locked, ended, now);
            }
            if (game.hostId().equals(viewerId)) touch(connection, gameId, now);
            return game;
        });
    }

    // ——— Parties sans animateur (EVO-140, EVO-141) ———

    /**
     * Après une réponse : étapes échues d'une partie sans animateur (révélation dès la dernière réponse attendue) ; EVO-154 :
     * dans une partie entre élèves encore à la même question, l'état public est réécrit (seq + 1) pour annoncer à tous qui
     * a répondu et en combien de temps (canal « live: »), jamais si c'est juste.
     */
    void settleAuto(UUID gameId, OffsetDateTime now) {
        transaction("settle automatic live game", connection -> {
            Game game = game(connection, gameId, false);
            if (game == null || !game.automatic() || game.ended()) return game;
            Game after = advance(connection, game, now);
            if (after == game && LiveRules.QUESTION.equals(game.status()) && LiveRules.lively(game)) {
                return announceAnswers(connection, gameId, now);
            }
            return after;
        });
    }

    /** Réécrit l'état public de la question en cours avec les réponses reçues (ligne verrouillée, lectures validées). */
    private Game announceAnswers(Connection connection, UUID gameId, OffsetDateTime now) throws SQLException {
        Game locked = gameWhere(connection, "id = ? and ?::uuid is null", gameId, null, true);
        if (locked == null || locked.ended() || !LiveRules.QUESTION.equals(locked.status())) return locked;
        List<Player> players = players(connection, gameId);
        Map<UUID, Answer> answers = answers(connection, gameId, locked.index());
        int seq = locked.seq() + 1;
        ObjectNode state = LiveAuto.decorate(LiveRules.publicState(json, locked, seq, locked.status(), locked.index(),
                locked.openedAt(), locked.deadline(), players, answers, now), locked);
        try (var update = connection.prepareStatement("update assessment.live_games set seq = ?, public_state = ?::jsonb where id = ?")) {
            update.setInt(1, seq);
            update.setString(2, state.toString());
            update.setObject(3, gameId);
            update.executeUpdate();
        }
        return game(connection, gameId, false);
    }

    /** Partie sans animateur à créer : quiz LinguaKlar, rejeu ou partie rapide (liste des joueurs pour ces deux derniers). */
    record AutoGame(UUID id, String scopeKind, UUID scopeId, String scopeName, String title, String levelCode,
                    List<Question> questions, List<Member> roster, int maxPlayers, OffsetDateTime startsAt,
                    OffsetDateTime slotAt, boolean announced, UUID replayOf, UUID ghostGameId, UUID ghostPlayerId,
                    UUID createdBy) {}

    /** Créneau du calendrier déjà pris par un autre passage (quiz déjà créé pour ce niveau). */
    static final class SlotTaken extends RuntimeException {
        SlotTaken() {
            super(null, null, false, false);
        }
    }

    /**
     * Nouvelle partie sans animateur dans la transaction en cours : animateur technique propre à la partie, salle
     * d'attente jusqu'au début prévu, échéance à la fin prévue plus 15 minutes ; code tiré de nouveau s'il est pris.
     */
    Game insertAuto(Connection connection, AutoGame spec, OffsetDateTime now) throws SQLException {
        UUID id = spec.id() == null ? UUID.randomUUID() : spec.id();
        UUID host = LiveAuto.hostId(id);
        OffsetDateTime expires = LiveAuto.expiresAt(spec.startsAt(), spec.questions(), LiveRules.DEFAULT_SECONDS);
        LiveRules.Auto auto = new LiveRules.Auto(spec.startsAt(), null, spec.slotAt(), spec.announced() ? now : null,
                spec.replayOf(), spec.ghostGameId(), spec.ghostPlayerId(), spec.createdBy());
        ArrayNode roster = json.createArrayNode();
        spec.roster().forEach(member -> roster.addObject().put("id", member.id().toString()).put("name", member.name()));
        for (int attempt = 0; ; attempt++) {
            String code = LiveRules.code(RANDOM);
            Game draft = new Game(id, null, host, spec.scopeKind(), spec.scopeId(), spec.scopeName(), null, spec.title(),
                    spec.levelCode(), code, LiveRules.LOBBY, -1, null, null, spec.questions(), spec.roster(), 1,
                    spec.maxPlayers(), LiveRules.DEFAULT_SECONDS, now, null, null, expires, expires, null, auto);
            ObjectNode state = LiveAuto.decorate(LiveRules.publicState(json, draft, 1, LiveRules.LOBBY, -1, null, null,
                    List.of(), Map.of(), now), draft);
            var savepoint = connection.setSavepoint();
            try (var insert = connection.prepareStatement("""
                    insert into assessment.live_games (id, host_id, scope_kind, scope_id, scope_name, title, level_code, code,
                        status, questions, roster, public_state, seq, max_players, created_at, expires_at, host_seen_at, mode,
                        starts_at, slot_at, announced_at, replay_of, ghost_game_id, ghost_player_id, created_by)
                    values (?, ?, ?, ?, ?, ?, ?, ?, 'lobby', ?::jsonb, ?::jsonb, ?::jsonb, 1, ?, ?, ?, ?, 'auto', ?, ?, ?, ?, ?,
                        ?, ?)
                    """)) {
                insert.setObject(1, id);
                insert.setObject(2, host);
                insert.setString(3, spec.scopeKind());
                insert.setObject(4, spec.scopeId());
                insert.setString(5, truncate(spec.scopeName(), 160));
                insert.setString(6, truncate(spec.title(), 80));
                insert.setString(7, spec.levelCode());
                insert.setString(8, code);
                insert.setString(9, LiveRules.questionsJson(json, spec.questions(), true).toString());
                insert.setString(10, roster.toString());
                insert.setString(11, state.toString());
                insert.setInt(12, spec.maxPlayers());
                insert.setObject(13, now);
                insert.setObject(14, expires);
                // Animateur technique : sa « présence » vaut l'échéance (aucune version ne close la partie faute d'animateur).
                insert.setObject(15, expires);
                insert.setObject(16, spec.startsAt());
                insert.setObject(17, spec.slotAt());
                insert.setObject(18, spec.announced() ? now : null);
                insert.setObject(19, spec.replayOf());
                insert.setObject(20, spec.ghostGameId());
                insert.setObject(21, spec.ghostPlayerId());
                insert.setObject(22, spec.createdBy());
                insert.executeUpdate();
                connection.releaseSavepoint(savepoint);
            } catch (SQLException error) {
                connection.rollback(savepoint);
                String message = String.valueOf(error.getMessage());
                if ("23505".equals(error.getSQLState()) && message.contains("live_games_open_code_idx") && attempt < 8) continue;
                if ("23505".equals(error.getSQLState()) && message.contains("live_games_slot_idx")) throw new SlotTaken();
                throw error;
            }
            return game(connection, id, false);
        }
    }

    /** Joueur inscrit dans la transaction en cours (fantôme d'un parcours enregistré compris). */
    static void addPlayer(Connection connection, UUID gameId, UUID playerId, String name, boolean ghost, OffsetDateTime now)
            throws SQLException {
        try (var insert = connection.prepareStatement("""
                insert into assessment.live_players (game_id, player_id, display_name, joined_at, ghost)
                values (?, ?, ?, ?, ?) on conflict do nothing
                """)) {
            insert.setObject(1, gameId);
            insert.setObject(2, playerId);
            insert.setString(3, truncate(name, 80));
            insert.setObject(4, now);
            insert.setBoolean(5, ghost);
            insert.executeUpdate();
        }
    }

    /**
     * Étapes échues d'une partie sans animateur, sur la ligne verrouillée ; une lecture concurrente qui tient déjà le
     * verrou fait le travail (verrou sauté : cette lecture rend l'état qu'elle a lu, le canal envoie le suivant).
     */
    Game advance(Connection connection, Game snapshot, OffsetDateTime now) throws SQLException {
        if (!due(connection, snapshot, now)) return snapshot;
        Game locked = gameWhere(connection, "id = ? and ?::uuid is null", snapshot.id(), null, true, " for update skip locked");
        if (locked == null) return snapshot;
        return run(connection, locked, now);
    }

    /** Une étape (ou l'échéance) est-elle échue ? Lecture simple, sans verrou. */
    private boolean due(Connection connection, Game game, OffsetDateTime now) throws SQLException {
        if (game.ended()) return false;
        if (LiveRules.expiry(game, now) != null) return true;
        if (!LiveRules.QUESTION.equals(game.status())) return LiveAuto.due(game, 0, 0, 2, now) != null;
        if (!now.isBefore(game.deadline().plus(LiveRules.GRACE))) return true;
        Count count = count(connection, game);
        return LiveAuto.due(game, count.humans(), count.answered(), count.humans(), now) != null;
    }

    private record Count(int humans, int answered) {}

    private static Count count(Connection connection, Game game) throws SQLException {
        try (var query = connection.prepareStatement("""
                select count(*) filter (where not p.ghost) as humans,
                       count(a.player_id) filter (where not p.ghost) as answered
                from assessment.live_players p
                left join assessment.live_answers a on a.game_id = p.game_id and a.player_id = p.player_id
                     and a.question_index = ?
                where p.game_id = ? and p.removed_at is null
                """)) {
            query.setInt(1, game.index());
            query.setObject(2, game.id());
            try (var rows = query.executeQuery()) {
                rows.next();
                return new Count(rows.getInt("humans"), rows.getInt("answered"));
            }
        }
    }

    /** Rattrapage sur la ligne verrouillée : toutes les étapes échues, points comptés à chaque révélation, une écriture. */
    private Game run(Connection connection, Game game, OffsetDateTime now) throws SQLException {
        String ended = LiveRules.expiry(game, now);
        if (ended != null) return finish(connection, game, ended, now);
        List<Player> before = players(connection, game.id());
        List<Player> players = before;
        UUID ghost = game.auto().ghostGameId() != null ? LiveAuto.ghostId(game.id()) : null;
        Map<UUID, Answer> answers = game.index() >= 0 ? answers(connection, game.id(), game.index()) : Map.of();
        Game current = game;
        boolean moved = false;
        for (int guard = 0; guard < LiveAuto.MAX_STEPS; guard++) {
            List<Player> active = players.stream().filter(player -> !player.removed()).toList();
            int humans = (int) active.stream().filter(player -> !player.id().equals(ghost)).count();
            Map<UUID, Answer> given = answers;
            int answered = LiveRules.QUESTION.equals(current.status())
                    ? (int) active.stream().filter(player -> !player.id().equals(ghost) && given.containsKey(player.id())).count()
                    : 0;
            LiveAuto.Next next = LiveAuto.due(current, humans, answered, active.size(), now);
            if (next == null) break;
            moved = true;
            if (LiveRules.REVEAL.equals(next.status())) {
                if (ghost != null) answers = withGhost(connection, current, ghost, players, answers);
                players = LiveRules.reveal(players, answers);
            }
            if (LiveRules.FINISHED.equals(next.status())) {
                savePlayers(connection, game.id(), before, players);
                return finish(connection, current, LiveRules.FINISHED, now);
            }
            if (LiveRules.QUESTION.equals(next.status())) answers = Map.of();
            current = LiveAuto.advanced(current, next);
        }
        if (!moved) return game;
        savePlayers(connection, game.id(), before, players);
        int seq = game.seq() + 1;
        ObjectNode state = LiveAuto.decorate(LiveRules.publicState(json, current, seq, current.status(), current.index(),
                current.openedAt(), current.deadline(), players, answers, now), current);
        try (var update = connection.prepareStatement("""
                update assessment.live_games set status = ?, question_index = ?, question_opened_at = ?,
                    question_deadline = ?, step_until = ?, seq = ?, public_state = ?::jsonb,
                    started_at = coalesce(started_at, ?)
                where id = ?
                """)) {
            update.setString(1, current.status());
            update.setInt(2, current.index());
            update.setObject(3, current.openedAt());
            update.setObject(4, current.deadline());
            update.setObject(5, current.auto().stepUntil());
            update.setInt(6, seq);
            update.setString(7, state.toString());
            update.setObject(8, current.startedAt());
            update.setObject(9, game.id());
            update.executeUpdate();
        }
        return game(connection, game.id(), false);
    }

    /**
     * Réponse du parcours enregistré à la question qui se révèle : même réponse et même temps que le joueur d'origine,
     * points recalculés avec la série du fantôme (sans réponse d'origine : pas de réponse).
     */
    private Map<UUID, Answer> withGhost(Connection connection, Game game, UUID ghost, List<Player> players,
                                        Map<UUID, Answer> answers) throws SQLException {
        LiveRules.Auto auto = game.auto();
        Player phantom = players.stream().filter(player -> player.id().equals(ghost)).findFirst().orElse(null);
        if (phantom == null || phantom.removed() || answers.containsKey(ghost) || auto.ghostPlayerId() == null) return answers;
        Answer source = answers(connection, auto.ghostGameId(), game.index()).get(auto.ghostPlayerId());
        if (source == null) return answers;
        Question question = game.current();
        if (question.options().stream().noneMatch(option -> option.id().equals(source.optionId()))) return answers;
        long elapsed = Math.min(source.elapsedMs(), question.duration(game.defaultSeconds()) * 1000L);
        boolean correct = question.correctIds().contains(source.optionId());
        LiveRules.Score score = LiveRules.score(correct, question, game.defaultSeconds(), elapsed, phantom.streak());
        OffsetDateTime at = game.openedAt().plusNanos(elapsed * 1_000_000L);
        try (var insert = connection.prepareStatement("""
                insert into assessment.live_answers (game_id, question_index, player_id, option_id, answered_at, elapsed_ms,
                    correct, points)
                values (?, ?, ?, ?, ?, ?, ?, ?) on conflict do nothing
                """)) {
            insert.setObject(1, game.id());
            insert.setInt(2, game.index());
            insert.setObject(3, ghost);
            insert.setString(4, source.optionId());
            insert.setObject(5, at);
            insert.setInt(6, (int) elapsed);
            insert.setBoolean(7, correct);
            insert.setInt(8, score.points());
            insert.executeUpdate();
        }
        Map<UUID, Answer> merged = new LinkedHashMap<>(answers);
        merged.put(ghost, new Answer(ghost, source.optionId(), at, elapsed, correct, score.points()));
        return merged;
    }

    private void touch(Connection connection, UUID gameId, OffsetDateTime now) throws SQLException {
        try (var update = connection.prepareStatement("""
                update assessment.live_games set host_seen_at = ? where id = ? and host_seen_at < ? - interval '5 seconds'
                """)) {
            update.setObject(1, now);
            update.setObject(2, gameId);
            update.setObject(3, now);
            update.executeUpdate();
        }
    }

    /** Fin (finished) ou annulation : liste vidée, état final (podium) envoyé. */
    private Game finish(Connection connection, Game game, String status, OffsetDateTime now) throws SQLException {
        List<Player> players = LiveRules.ranked(players(connection, game.id()));
        savePlayers(connection, game.id(), null, players);
        Map<UUID, Answer> answers = game.index() >= 0 && !LiveRules.QUESTION.equals(game.status())
                ? answers(connection, game.id(), game.index()) : Map.of();
        int seq = game.seq() + 1;
        ObjectNode state = LiveAuto.decorate(LiveRules.publicState(json, game, seq, status, game.index(), game.openedAt(),
                game.deadline(), players, answers, now), game);
        try (var update = connection.prepareStatement("""
                update assessment.live_games set status = ?, seq = ?, public_state = ?::jsonb, finished_at = ?,
                    roster = '[]'::jsonb, host_seen_at = ? where id = ?
                """)) {
            update.setString(1, status);
            update.setInt(2, seq);
            update.setString(3, state.toString());
            update.setObject(4, now);
            update.setObject(5, now);
            update.setObject(6, game.id());
            update.executeUpdate();
        }
        return game(connection, game.id(), false);
    }

    private Game apply(Connection connection, Game game, Step step, Map<UUID, Answer> answers, OffsetDateTime now)
            throws SQLException {
        int seq = game.seq() + 1;
        List<Player> players = step.players();
        ObjectNode state = LiveRules.publicState(json, game, seq, step.status(), step.index(), step.openedAt(),
                step.deadline(), players, answers, now);
        try (var update = connection.prepareStatement("""
                update assessment.live_games set status = ?, question_index = ?, question_opened_at = ?,
                    question_deadline = ?, seq = ?, public_state = ?::jsonb, expires_at = ?, host_seen_at = ?,
                    started_at = coalesce(started_at, case when ? then ?::timestamptz end)
                where id = ?
                """)) {
            update.setString(1, step.status());
            update.setInt(2, step.index());
            update.setObject(3, step.openedAt());
            update.setObject(4, step.deadline());
            update.setInt(5, seq);
            update.setString(6, state.toString());
            update.setObject(7, step.expiresAt());
            update.setObject(8, now);
            update.setBoolean(9, LiveRules.LOBBY.equals(game.status()));
            update.setObject(10, now);
            update.setObject(11, game.id());
            update.executeUpdate();
        }
        return game(connection, game.id(), false);
    }

    /** Points, bonnes réponses, série et rang des joueurs qui ont changé (tous si before est null). */
    private static void savePlayers(Connection connection, UUID gameId, List<Player> before, List<Player> after)
            throws SQLException {
        Map<UUID, Player> previous = new LinkedHashMap<>();
        if (before != null) before.forEach(player -> previous.put(player.id(), player));
        try (var update = connection.prepareStatement("""
                update assessment.live_players set score = ?, correct = ?, streak = ?, rank = ?
                where game_id = ? and player_id = ?
                """)) {
            int batched = 0;
            for (Player player : after) {
                if (player.equals(previous.get(player.id()))) continue;
                update.setInt(1, player.score());
                update.setInt(2, player.correct());
                update.setInt(3, player.streak());
                update.setObject(4, player.rank());
                update.setObject(5, gameId);
                update.setObject(6, player.id());
                update.addBatch();
                batched++;
            }
            if (batched > 0) update.executeBatch();
        }
    }

    static List<Player> players(Connection connection, UUID gameId) throws SQLException {
        List<Player> players = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select player_id, display_name, joined_at, score, correct, streak, rank, removed_at
                from assessment.live_players where game_id = ? order by joined_at, player_id
                """)) {
            query.setObject(1, gameId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    int rank = rows.getInt("rank");
                    Integer value = rows.wasNull() ? null : rank;
                    players.add(new Player(rows.getObject("player_id", UUID.class), rows.getString("display_name"),
                            rows.getObject("joined_at", OffsetDateTime.class), rows.getInt("score"), rows.getInt("correct"),
                            rows.getInt("streak"), value, rows.getObject("removed_at", OffsetDateTime.class) != null));
                }
            }
        }
        return players;
    }

    static Map<UUID, Answer> answers(Connection connection, UUID gameId, int index) throws SQLException {
        Map<UUID, Answer> answers = new LinkedHashMap<>();
        try (var query = connection.prepareStatement("""
                select player_id, option_id, answered_at, elapsed_ms, correct, points from assessment.live_answers
                where game_id = ? and question_index = ?
                """)) {
            query.setObject(1, gameId);
            query.setInt(2, index);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    UUID player = rows.getObject("player_id", UUID.class);
                    answers.put(player, new Answer(player, rows.getString("option_id"),
                            rows.getObject("answered_at", OffsetDateTime.class), rows.getLong("elapsed_ms"),
                            rows.getBoolean("correct"), rows.getInt("points")));
                }
            }
        }
        return answers;
    }

    /** Réponses de toute la partie par question (résultats de l'animateur). */
    Map<Integer, Map<UUID, Answer>> allAnswers(UUID gameId) {
        return read("read live results", connection -> {
            Map<Integer, Map<UUID, Answer>> all = new LinkedHashMap<>();
            try (var query = connection.prepareStatement("""
                    select question_index, player_id, option_id, answered_at, elapsed_ms, correct, points
                    from assessment.live_answers where game_id = ? order by question_index
                    """)) {
                query.setObject(1, gameId);
                try (var rows = query.executeQuery()) {
                    while (rows.next()) {
                        UUID player = rows.getObject("player_id", UUID.class);
                        all.computeIfAbsent(rows.getInt("question_index"), ignored -> new LinkedHashMap<>())
                                .put(player, new Answer(player, rows.getString("option_id"),
                                        rows.getObject("answered_at", OffsetDateTime.class), rows.getLong("elapsed_ms"),
                                        rows.getBoolean("correct"), rows.getInt("points")));
                    }
                }
            }
            return all;
        });
    }

    Game game(Connection connection, UUID id, boolean lock) throws SQLException {
        return gameWhere(connection, "id = ? and ?::uuid is null", id, null, lock);
    }

    private Game gameWhere(Connection connection, String where, Object first, Object second, boolean lock)
            throws SQLException {
        return gameWhere(connection, where, first, second, lock, " for update");
    }

    Game gameWhere(Connection connection, String where, Object first, Object second, boolean lock, String mode)
            throws SQLException {
        String sql = "select * from assessment.live_games where " + where + " limit 1" + (lock || mode.equals(" for share") ? mode : "");
        try (var query = connection.prepareStatement(sql)) {
            query.setObject(1, first);
            query.setObject(2, second);
            try (var rows = query.executeQuery()) {
                return rows.next() ? game(rows) : null;
            }
        }
    }

    private List<Game> games(Connection connection, String sql, String parameter) throws SQLException {
        List<Game> games = new ArrayList<>();
        try (var query = connection.prepareStatement(sql)) {
            query.setString(1, parameter);
            try (var rows = query.executeQuery()) {
                while (rows.next()) games.add(game(rows));
            }
        }
        return games;
    }

    Game game(ResultSet rows) throws SQLException {
        JsonNode questions = node(rows.getString("questions"));
        List<Member> roster = new ArrayList<>();
        for (JsonNode item : node(rows.getString("roster"))) {
            UUID id = LiveRules.uuid(item.path("id").asText(null));
            if (id != null) roster.add(new Member(id, item.path("name").asText("")));
        }
        return new Game(rows.getObject("id", UUID.class), rows.getObject("quiz_id", UUID.class),
                rows.getObject("host_id", UUID.class), rows.getString("scope_kind"), rows.getObject("scope_id", UUID.class),
                rows.getString("scope_name"), rows.getObject("school_id", UUID.class), rows.getString("title"),
                rows.getString("level_code"), rows.getString("code"), rows.getString("status"), rows.getInt("question_index"),
                rows.getObject("question_opened_at", OffsetDateTime.class),
                rows.getObject("question_deadline", OffsetDateTime.class), LiveRules.questions(questions),
                List.copyOf(roster), rows.getInt("seq"), rows.getInt("max_players"), LiveRules.DEFAULT_SECONDS,
                rows.getObject("created_at", OffsetDateTime.class), rows.getObject("started_at", OffsetDateTime.class),
                rows.getObject("finished_at", OffsetDateTime.class), rows.getObject("expires_at", OffsetDateTime.class),
                rows.getObject("host_seen_at", OffsetDateTime.class), node(rows.getString("public_state")), auto(rows));
    }

    /** Déroulé d'une partie sans animateur (EVO-140/141), null pour une partie animée. */
    private static LiveRules.Auto auto(ResultSet rows) throws SQLException {
        if (!"auto".equals(rows.getString("mode"))) return null;
        return new LiveRules.Auto(rows.getObject("starts_at", OffsetDateTime.class),
                rows.getObject("step_until", OffsetDateTime.class), rows.getObject("slot_at", OffsetDateTime.class),
                rows.getObject("announced_at", OffsetDateTime.class), rows.getObject("replay_of", UUID.class),
                rows.getObject("ghost_game_id", UUID.class), rows.getObject("ghost_player_id", UUID.class),
                rows.getObject("created_by", UUID.class));
    }

    // ——— Effacement et export ———

    /**
     * Part du quiz en direct dans l'effacement d'un compte : quiz personnels supprimés (E) ; quiz d'école, historique et
     * parties animées gardés (G), une partie en cours annulée et sa liste vidée ; joueur et réponses supprimés (E), retiré
     * des listes des parties en cours et des podiums gardés.
     */
    static Map<String, Integer> erase(Connection connection, UUID userId) throws SQLException {
        Map<String, Integer> counts = new LinkedHashMap<>();
        counts.put("assessment.live_quizzes", update(connection,
                "delete from assessment.live_quizzes where owner_id = ? and school_id is null", userId));
        counts.put("assessment.live_games", update(connection, """
                update assessment.live_games set status = 'cancelled', finished_at = now(), roster = '[]'::jsonb, seq = seq + 1,
                    public_state = case when public_state is null then null
                                        else public_state || jsonb_build_object('status', 'cancelled') end
                where host_id = ? and status not in ('finished', 'cancelled')
                """, userId));
        counts.put("assessment.live_answers", update(connection,
                "delete from assessment.live_answers where player_id = ?", userId));
        counts.put("assessment.live_players", update(connection,
                "delete from assessment.live_players where player_id = ?", userId));
        try (var update = connection.prepareStatement("""
                update assessment.live_games g set
                    roster = coalesce((select jsonb_agg(m) from jsonb_array_elements(g.roster) as m where m ->> 'id' <> ?),
                                      '[]'::jsonb),
                    public_state = case when g.public_state is null then null else jsonb_set(
                        case when jsonb_typeof(g.public_state -> 'results') = 'object'
                             then jsonb_set(g.public_state, '{results}', (g.public_state -> 'results') - ?)
                             else g.public_state end,
                        '{top}', coalesce((select jsonb_agg(t) from jsonb_array_elements(
                            case when jsonb_typeof(g.public_state -> 'top') = 'array' then g.public_state -> 'top'
                                 else '[]'::jsonb end) as t where t ->> 'playerId' <> ?), '[]'::jsonb)) end
                where g.roster @> ?::jsonb
                   or (g.public_state -> 'results') ->> ? is not null
                   or exists (select 1 from jsonb_array_elements(case when jsonb_typeof(g.public_state -> 'top') = 'array'
                              then g.public_state -> 'top' else '[]'::jsonb end) as t where t ->> 'playerId' = ?)
                """)) {
            String id = userId.toString();
            update.setString(1, id);
            update.setString(2, id);
            update.setString(3, id);
            update.setString(4, "[{\"id\":\"" + id + "\"}]");
            update.setString(5, id);
            update.setString(6, id);
            counts.put("assessment.live_games.players", update.executeUpdate());
        }
        // EVO-140/141 : salles des parties rapides (lancées : E ; places : E) ; auteur d'un quiz LinguaKlar programmé et
        // parcours rejoué d'un joueur effacé : A (le fantôme ne répond plus).
        counts.put("assessment.live_matches", update(connection,
                "delete from assessment.live_matches where launcher_id = ?", userId));
        // EVO-154 : défis en direct adressés au compte (salle et nom court du camarade défié) : E.
        counts.put("assessment.live_matches.invitee", update(connection,
                "delete from assessment.live_matches where invitee_id = ?", userId));
        counts.put("assessment.live_match_players", update(connection,
                "delete from assessment.live_match_players where player_id = ?", userId));
        counts.put("assessment.live_games.created_by", update(connection,
                "update assessment.live_games set created_by = null where created_by = ?", userId));
        counts.put("assessment.live_games.ghost_player_id", update(connection,
                "update assessment.live_games set ghost_player_id = null where ghost_player_id = ?", userId));
        return counts;
    }

    /** Export : quiz de l'auteur (questions comprises) et parties jouées (rang, points, réponses). */
    static void export(Connection connection, ObjectMapper json, UUID userId, ObjectNode data) throws SQLException {
        ArrayNode quizzes = data.putArray("liveQuizzes");
        try (var query = connection.prepareStatement("""
                select q.id, q.title, q.level_code, q.source, q.school_id is not null as shared, q.created_at, q.updated_at,
                       q.archived_at,
                       coalesce((select jsonb_agg(jsonb_build_object('kind', x.kind, 'prompt', x.prompt, 'options', x.options,
                           'correctIds', to_jsonb(x.correct_ids), 'points', x.points, 'explanation', x.explanation)
                           order by x.position) from assessment.live_quiz_questions x where x.quiz_id = q.id), '[]'::jsonb)::text
                           as questions
                from assessment.live_quizzes q where q.owner_id = ? order by q.created_at limit 2000
                """)) {
            query.setObject(1, userId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    ObjectNode item = quizzes.addObject().put("title", rows.getString("title"))
                            .put("levelCode", rows.getString("level_code")).put("source", rows.getString("source"))
                            .put("shared", rows.getBoolean("shared")).put("createdAt", rows.getString("created_at"))
                            .put("updatedAt", rows.getString("updated_at")).put("archivedAt", rows.getString("archived_at"));
                    item.set("questions", tree(json, rows.getString("questions")));
                }
            }
        }
        ArrayNode games = data.putArray("liveGames");
        try (var query = connection.prepareStatement("""
                select g.title, g.level_code, g.scope_kind, g.created_at, g.finished_at, p.display_name, p.score, p.correct,
                       p.rank, p.removed_at,
                       coalesce((select jsonb_agg(jsonb_build_object('question', a.question_index + 1, 'optionId', a.option_id,
                           'correct', a.correct, 'points', a.points, 'answeredAt', a.answered_at) order by a.question_index)
                           from assessment.live_answers a where a.game_id = g.id and a.player_id = p.player_id),
                           '[]'::jsonb)::text as answers
                from assessment.live_players p join assessment.live_games g on g.id = p.game_id
                where p.player_id = ? order by g.created_at limit 2000
                """)) {
            query.setObject(1, userId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    ObjectNode item = games.addObject().put("title", rows.getString("title"))
                            .put("levelCode", rows.getString("level_code")).put("scopeKind", rows.getString("scope_kind"))
                            .put("playedAt", rows.getString("created_at")).put("finishedAt", rows.getString("finished_at"))
                            .put("name", rows.getString("display_name")).put("score", rows.getInt("score"))
                            .put("correct", rows.getInt("correct")).put("removed", rows.getString("removed_at") != null);
                    int rank = rows.getInt("rank");
                    if (rows.wasNull()) item.putNull("rank"); else item.put("rank", rank);
                    item.set("answers", tree(json, rows.getString("answers")));
                }
            }
        }
        // EVO-141 : salles d'attente des parties rapides où le compte est entré (lancées ou rejointes).
        ArrayNode matches = data.putArray("liveMatches");
        try (var query = connection.prepareStatement("""
                select m.level_code, m.status, m.created_at, m.ended_at, m.ghost, m.launcher_id = p.player_id as launched,
                       p.display_name, p.joined_at, p.left_at, p.invited, m.kind, m.question_count
                from assessment.live_match_players p join assessment.live_matches m on m.id = p.match_id
                where p.player_id = ? order by p.joined_at limit 2000
                """)) {
            query.setObject(1, userId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    matches.addObject().put("levelCode", rows.getString("level_code")).put("status", rows.getString("status"))
                            .put("launched", rows.getBoolean("launched")).put("invited", rows.getBoolean("invited"))
                            .put("againstRecordedRun", rows.getBoolean("ghost")).put("name", rows.getString("display_name"))
                            .put("createdAt", rows.getString("created_at")).put("joinedAt", rows.getString("joined_at"))
                            .put("leftAt", rows.getString("left_at")).put("endedAt", rows.getString("ended_at"))
                            .put("kind", rows.getString("kind")).put("questionCount", rows.getInt("question_count"));
                }
            }
        }
        // EVO-154 : défis en direct reçus (acceptés ou non) : état, longueur, dates ; jamais l'identifiant du lanceur.
        ArrayNode duels = data.putArray("liveDuelInvitations");
        try (var query = connection.prepareStatement("""
                select level_code, status, question_count, created_at, decided_at, invitee_name from assessment.live_matches
                where invitee_id = ? order by created_at limit 2000
                """)) {
            query.setObject(1, userId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    duels.addObject().put("levelCode", rows.getString("level_code")).put("status", rows.getString("status"))
                            .put("questionCount", rows.getInt("question_count")).put("name", rows.getString("invitee_name"))
                            .put("createdAt", rows.getString("created_at")).put("decidedAt", rows.getString("decided_at"));
                }
            }
        }
        // EVO-140 : quiz LinguaKlar programmés par le compte (administration).
        ArrayNode scheduled = data.putArray("liveLinguaKlarScheduled");
        try (var query = connection.prepareStatement("""
                select title, level_code, status, starts_at, created_at from assessment.live_games
                where created_by = ? order by created_at limit 2000
                """)) {
            query.setObject(1, userId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    scheduled.addObject().put("title", rows.getString("title")).put("levelCode", rows.getString("level_code"))
                            .put("status", rows.getString("status")).put("startsAt", rows.getString("starts_at"))
                            .put("createdAt", rows.getString("created_at"));
                }
            }
        }
        ArrayNode hosted = data.putArray("liveGamesHosted");
        try (var query = connection.prepareStatement("""
                select title, level_code, scope_kind, status, created_at, finished_at,
                       (select count(*) from assessment.live_players p where p.game_id = g.id) as players
                from assessment.live_games g where host_id = ? order by created_at limit 2000
                """)) {
            query.setObject(1, userId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    hosted.addObject().put("title", rows.getString("title")).put("levelCode", rows.getString("level_code"))
                            .put("scopeKind", rows.getString("scope_kind")).put("status", rows.getString("status"))
                            .put("createdAt", rows.getString("created_at")).put("finishedAt", rows.getString("finished_at"))
                            .put("players", rows.getInt("players"));
                }
            }
        }
    }

    private static int update(Connection connection, String sql, UUID userId) throws SQLException {
        try (var update = connection.prepareStatement(sql)) {
            update.setObject(1, userId);
            return update.executeUpdate();
        }
    }

    private static JsonNode tree(ObjectMapper json, String value) throws SQLException {
        try {
            return json.readTree(value);
        } catch (JsonProcessingException error) {
            throw new SQLException("Donnée JSON illisible", "XX000", error);
        }
    }

    // ——— Outils ———

    private JsonNode node(String value) throws SQLException {
        if (value == null) return json.nullNode();
        return tree(json, value);
    }

    private static List<String> texts(java.sql.Array array) throws SQLException {
        if (array == null) return List.of();
        try {
            Object[] values = (Object[]) array.getArray();
            List<String> list = new ArrayList<>();
            for (Object value : values) list.add(String.valueOf(value));
            return List.copyOf(list);
        } finally {
            array.free();
        }
    }

    static String truncate(String value, int length) {
        if (value == null) return "";
        return value.length() > length ? value.substring(0, length) : value;
    }

    /**
     * Erreur à renvoyer après avoir gardé l'écriture faite (partie close par son échéance) : la transaction est validée
     * avant que l'erreur parte.
     */
    static final class Committed extends RuntimeException {
        final RuntimeException error;

        Committed(RuntimeException error) {
            super(null, null, false, false);
            this.error = error;
        }
    }

    <T> T read(String operation, Work<T> work) {
        try (Connection connection = dataSource.getConnection()) {
            return work.run(connection);
        } catch (SQLException error) {
            throw failure(operation, error);
        }
    }

    <T> T transaction(String operation, Work<T> work) {
        try (Connection connection = dataSource.getConnection()) {
            connection.setAutoCommit(false);
            try {
                T result = work.run(connection);
                connection.commit();
                return result;
            } catch (Committed committed) {
                connection.commit();
                throw committed.error;
            } catch (SQLException | RuntimeException error) {
                connection.rollback();
                throw error;
            } finally {
                connection.setAutoCommit(true);
            }
        } catch (SQLException error) {
            if ("23505".equals(error.getSQLState())) throw HttpError.conflict("Cette action vient d’être faite : rechargez la page.");
            throw failure(operation, error);
        }
    }

    private static RuntimeException failure(String operation, SQLException error) {
        LOG.errorf("Assessment database operation '%s' failed (SQLSTATE %s)", operation, error.getSQLState());
        return HttpError.unavailable("Le quiz en direct est temporairement indisponible.");
    }
}
