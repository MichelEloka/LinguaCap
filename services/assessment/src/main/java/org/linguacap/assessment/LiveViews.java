package org.linguacap.assessment;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.time.OffsetDateTime;
import org.linguacap.assessment.LiveGameResource.Me;
import org.linguacap.assessment.LiveGameResource.MyAnswer;
import org.linguacap.assessment.LiveGameResource.PlayerView;
import org.linguacap.assessment.LiveRules.Answer;
import org.linguacap.assessment.LiveRules.Game;
import org.linguacap.assessment.LiveRules.Player;

/**
 * Vue du joueur d'une partie (quiz en direct d'une classe, quiz LinguaKlar, rejeu, partie rapide) : état public relu
 * avec l'heure du serveur, sa réponse à la question en cours, ses points et son rang.
 */
@ApplicationScoped
class LiveViews {
    @Inject LiveStore store;
    @Inject ObjectMapper json;

    PlayerView player(Game game, Player player, OffsetDateTime now) {
        MyAnswer answered = null;
        if (game.index() >= 0 && (LiveRules.QUESTION.equals(game.status()) || LiveRules.REVEAL.equals(game.status()))) {
            Answer answer = store.answers(game.id(), game.index()).get(player.id());
            if (answer != null) answered = new MyAnswer(game.index(), answer.optionId(), answer.answeredAt().toString());
        }
        return new PlayerView(game.id(), "player", game.title(), game.levelCode(), game.status(), LiveGameResource.scope(game),
                game.count(), state(game, now), new Me(player.id(), player.name(), player.score(), player.correct(),
                player.rank(), player.removed(), answered));
    }

    /** État public relu, avec l'heure du serveur de cette réponse (décalage d'horloge du client). */
    JsonNode state(Game game, OffsetDateTime now) {
        ObjectNode state = game.publicState() != null && game.publicState().isObject()
                ? ((ObjectNode) game.publicState()).deepCopy() : json.createObjectNode();
        state.put("serverTime", now.toString());
        return state;
    }
}
