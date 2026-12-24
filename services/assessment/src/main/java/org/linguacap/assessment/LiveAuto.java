package org.linguacap.assessment;

import com.fasterxml.jackson.databind.node.ObjectNode;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;
import org.linguacap.assessment.LiveRules.Auto;
import org.linguacap.assessment.LiveRules.Game;
import org.linguacap.assessment.LiveRules.Player;
import org.linguacap.assessment.LiveRules.Question;

/**
 * Parties sans animateur (EVO-140 quiz « LinguaKlar », rejeux ; EVO-141 parties rapides), sans base : les étapes
 * avancent seules, à des heures fixées par la partie (jamais par l'arrivée de la lecture qui les constate) :
 * <ul>
 *   <li>salle d'attente jusqu'au début prévu (startsAt) ;</li>
 *   <li>question : jusqu'à l'échéance plus le délai de grâce (1,5 s), ou dès que tous les joueurs ont répondu ;</li>
 *   <li>révélation : {@link #REVEAL} ; classement : {@link #BOARD} (sauté pour un joueur seul) ; puis question
 *   suivante, ou fin (podium).</li>
 * </ul>
 * Une lecture tardive rattrape toutes les étapes échues d'un coup (heures prévues, pas l'heure de la lecture).
 */
final class LiveAuto {
    static final Duration REVEAL = Duration.ofSeconds(5);
    static final Duration BOARD = Duration.ofSeconds(5);
    /** Compte à rebours d'une partie rapide ou d'un rejeu avant la première question. */
    static final Duration COUNTDOWN = Duration.ofSeconds(5);
    /** Marge après la fin prévue : au-delà, la partie est close (finished) même sans lecture. */
    static final Duration END_MARGIN = Duration.ofMinutes(15);
    /** Rejeu possible pendant 7 jours après la fin du direct (EVO-140). */
    static final Duration REPLAY_WINDOW = Duration.ofDays(7);
    /** Étapes rattrapées au plus par lecture (quatre par question, plus la salle et la fin). */
    static final int MAX_STEPS = 4 * LiveRules.MAX_QUESTIONS + 4;
    static final String HOST = "linguaklar";

    private LiveAuto() {}

    /** Animateur technique propre à la partie (jamais un compte) : l'index « une partie ouverte par animateur » tient. */
    static UUID hostId(UUID gameId) {
        return UUID.nameUUIDFromBytes(("linguaklar-host:" + gameId).getBytes(StandardCharsets.UTF_8));
    }

    /** Joueur « fantôme » d'une partie contre un parcours enregistré : identifiant propre à la partie, jamais le joueur. */
    static UUID ghostId(UUID gameId) {
        return UUID.nameUUIDFromBytes(("linguaklar-ghost:" + gameId).getBytes(StandardCharsets.UTF_8));
    }

    /** Nom affiché du parcours rejoué : jamais le nom du joueur d'origine. */
    static String ghostName(String levelCode) {
        return "Un joueur du niveau " + levelCode;
    }

    /** Durée prévue du déroulé : chaque question, son délai de grâce, la révélation et le classement. */
    static Duration length(List<Question> questions, int defaultSeconds) {
        Duration total = Duration.ZERO;
        for (Question question : questions) {
            total = total.plusSeconds(question.duration(defaultSeconds)).plus(LiveRules.GRACE).plus(REVEAL).plus(BOARD);
        }
        return total;
    }

    /** Échéance d'une partie sans animateur : fin prévue plus {@link #END_MARGIN}. */
    static OffsetDateTime expiresAt(OffsetDateTime startsAt, List<Question> questions, int defaultSeconds) {
        return startsAt.plus(length(questions, defaultSeconds)).plus(END_MARGIN);
    }

    /** Étape suivante calculée : état, question, ouverture et échéance de la question, fin de l'étape minutée. */
    record Next(String status, int index, OffsetDateTime openedAt, OffsetDateTime deadline, OffsetDateTime stepUntil) {}

    /**
     * Étape suivante si l'étape en cours est échue à cet instant, sinon null. humans : joueurs actifs qui répondent
     * eux-mêmes (le parcours rejoué n'attend personne) ; answered : ceux d'entre eux qui ont répondu à la question en
     * cours ; active : joueurs actifs, fantôme compris (classement sauté pour un joueur seul).
     */
    static Next due(Game game, int humans, int answered, int active, OffsetDateTime now) {
        Auto auto = game.auto();
        if (auto == null || game.ended()) return null;
        return switch (game.status()) {
            case LiveRules.LOBBY -> auto.startsAt() != null && !now.isBefore(auto.startsAt()) ? open(game, 0, auto.startsAt()) : null;
            case LiveRules.QUESTION -> {
                OffsetDateTime end = game.deadline().plus(LiveRules.GRACE);
                boolean everyone = humans > 0 && answered >= humans;
                if (!everyone && now.isBefore(end)) yield null;
                OffsetDateTime at = now.isBefore(end) ? now : end;
                yield new Next(LiveRules.REVEAL, game.index(), game.openedAt(), game.deadline(), at.plus(REVEAL));
            }
            case LiveRules.REVEAL -> {
                if (auto.stepUntil() == null || now.isBefore(auto.stepUntil())) yield null;
                yield active > 1
                        ? new Next(LiveRules.LEADERBOARD, game.index(), game.openedAt(), game.deadline(), auto.stepUntil().plus(BOARD))
                        : after(game, auto.stepUntil());
            }
            case LiveRules.LEADERBOARD -> auto.stepUntil() == null || now.isBefore(auto.stepUntil()) ? null
                    : after(game, auto.stepUntil());
            default -> null;
        };
    }

    /** Après la révélation ou le classement terminé à {@code at} : question suivante ouverte à cette heure, ou fin. */
    static Next after(Game game, OffsetDateTime at) {
        if (game.index() + 1 < game.count()) return open(game, game.index() + 1, at);
        return new Next(LiveRules.FINISHED, game.index(), game.openedAt(), game.deadline(), null);
    }

    private static Next open(Game game, int index, OffsetDateTime at) {
        int seconds = game.questions().get(index).duration(game.defaultSeconds());
        return new Next(LiveRules.QUESTION, index, at, at.plusSeconds(seconds), null);
    }

    /** La partie après l'étape (même seq : la lecture qui l'écrit l'incrémente une fois). */
    static Game advanced(Game game, Next next) {
        Auto auto = game.auto();
        Auto moved = new Auto(auto.startsAt(), next.stepUntil(), auto.slotAt(), auto.announcedAt(), auto.replayOf(),
                auto.ghostGameId(), auto.ghostPlayerId(), auto.createdBy());
        OffsetDateTime started = game.startedAt() == null && LiveRules.QUESTION.equals(next.status()) ? next.openedAt()
                : game.startedAt();
        return new Game(game.id(), game.quizId(), game.hostId(), game.scopeKind(), game.scopeId(), game.scopeName(),
                game.schoolId(), game.title(), game.levelCode(), game.code(), next.status(), next.index(), next.openedAt(),
                next.deadline(), game.questions(), game.roster(), game.seq(), game.maxPlayers(), game.defaultSeconds(),
                game.createdAt(), started, game.finishedAt(), game.expiresAt(), game.hostSeenAt(), game.publicState(), moved);
    }

    /**
     * Compléments de l'état public d'une partie sans animateur : {@code auto: true, host: "linguaklar", kind (level |
     * match), replay, startsAt, stepUntil} (compte à rebours de la salle, fin de la révélation ou du classement).
     */
    static ObjectNode decorate(ObjectNode state, Game game) {
        Auto auto = game.auto();
        if (auto == null) return state;
        state.put("auto", true).put("host", HOST).put("kind", game.scopeKind()).put("replay", auto.replayOf() != null);
        if (auto.startsAt() != null) state.put("startsAt", auto.startsAt().toString()); else state.putNull("startsAt");
        String status = state.path("status").asText(game.status());
        boolean timed = LiveRules.REVEAL.equals(status) || LiveRules.LEADERBOARD.equals(status);
        if (timed && auto.stepUntil() != null) state.put("stepUntil", auto.stepUntil().toString()); else state.putNull("stepUntil");
        return state;
    }

    /** Fin de la période de rejeu d'un quiz terminé, ou null. */
    static OffsetDateTime replayUntil(OffsetDateTime finishedAt) {
        return finishedAt == null ? null : finishedAt.plus(REPLAY_WINDOW);
    }

    /** Rejeu encore ouvert à cet instant (quiz terminé depuis moins de 7 jours). */
    static boolean replayOpen(OffsetDateTime finishedAt, OffsetDateTime now) {
        OffsetDateTime until = replayUntil(finishedAt);
        return until != null && now.isBefore(until);
    }

    /** Ligne d'un classement : rang, nom court, score ; me : le compte qui lit. */
    record Row(int rank, String name, int score, int correct, boolean me) {}

    /** Classement : nombre de joueurs classés, les premiers, et la ligne du compte qui lit (null s'il n'y figure pas). */
    record Ranking(int players, List<Row> top, Row me) {}

    /**
     * Classement d'un ensemble de joueurs (le direct d'un quiz, ou tous ses rejeux : jamais mêlés), joueurs retirés et
     * fantômes exclus ; à score égal, le plus de bonnes réponses devant ; ex aequo au même rang ; à égalité, l'arrivée la
     * plus ancienne d'abord.
     */
    static Ranking ranking(List<Player> players, java.util.Set<UUID> excluded, UUID viewerId, int top) {
        List<Player> ranked = LiveRules.ranked(players.stream().filter(player -> !player.removed()
                && !excluded.contains(player.id())).toList()).stream()
                .sorted(Comparator.comparing(Player::rank, Comparator.nullsLast(Comparator.naturalOrder()))
                        .thenComparing(Player::joinedAt, Comparator.nullsLast(Comparator.naturalOrder())))
                .toList();
        List<Row> rows = ranked.stream().limit(top).map(player -> row(player, viewerId)).toList();
        Row me = ranked.stream().filter(player -> player.id().equals(viewerId)).findFirst().map(player -> row(player, viewerId))
                .orElse(null);
        return new Ranking(ranked.size(), rows, me);
    }

    private static Row row(Player player, UUID viewerId) {
        return new Row(player.rank() == null ? 0 : player.rank(), player.name(), player.score(), player.correct(),
                player.id().equals(viewerId));
    }
}
