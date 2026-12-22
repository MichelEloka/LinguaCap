package org.linguacap.tracking;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.ws.rs.WebApplicationException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.linguacap.tracking.ExchangeRules.Caller;
import org.linguacap.tracking.ExchangeStore.Person;

/**
 * Assemblage d'un classement de jeu (EVO-121, lot B) : élèves du périmètre (noms et photos de Suivi, à défaut
 * d'Identités), réglage « retiré du classement » (EVO-101), records lus chez Apprentissage, rangs.
 */
@ApplicationScoped
class GameBoards {
    @Inject ExchangeDirectory directory;
    @Inject ExchangeStore exchanges;
    @Inject SchoolStore schools;
    @Inject LearningGames games;

    GameBoard board(Caller caller, String kind, UUID scopeId, String scopeName, List<UUID> learners, String gameValue,
                    String periodValue) {
        String game = GameBoardRules.game(gameValue);
        String period = GameBoardRules.period(periodValue);
        OffsetDateTime now = OffsetDateTime.now();
        List<GameBoardRules.Candidate> candidates = candidates(learners);
        Map<UUID, LearningGames.Best> bests = learners.isEmpty() ? Map.of() : games.bests(learners, game, period);
        List<GameBoardRules.Row> rows = GameBoardRules.rank(candidates, bests, caller.id());
        boolean hidden = candidates.stream().anyMatch(candidate -> candidate.learnerId().equals(caller.id()) && candidate.hidden());
        GameBoardRules.Row me = rows.stream().filter(GameBoardRules.Row::me).findFirst().orElse(null);
        return new GameBoard(new BoardScope(kind, scopeId, scopeName), game, period,
                GameBoardRules.periodStart(period, now).toString(), hidden, rows, me);
    }

    private List<GameBoardRules.Candidate> candidates(List<UUID> learners) {
        if (learners.isEmpty()) return List.of();
        Map<UUID, Person> people = exchanges.people(learners);
        Map<UUID, String> names = new HashMap<>();
        people.forEach((id, person) -> names.put(id, person.name()));
        List<UUID> unnamed = learners.stream().filter(id -> names.get(id) == null || names.get(id).isBlank()).toList();
        if (!unnamed.isEmpty()) {
            try {
                names.putAll(directory.learnerNames(unnamed));
            } catch (WebApplicationException error) {
                // Noms manquants : le classement reste servi.
            }
        }
        Set<UUID> hidden = schools.hidden(learners);
        List<GameBoardRules.Candidate> candidates = new ArrayList<>();
        for (UUID learner : learners) {
            Person person = people.get(learner);
            candidates.add(new GameBoardRules.Candidate(learner, names.getOrDefault(learner, ""),
                    person == null ? null : person.photoUrl(), hidden.contains(learner)));
        }
        return candidates;
    }

    public record BoardScope(String kind, UUID id, String name) {}

    /** hidden : l'appelant s'est retiré du classement (il s'y voit toujours) ; me : sa ligne, null sans record. */
    public record GameBoard(BoardScope scope, String game, String period, String periodStart, boolean hidden,
                            List<GameBoardRules.Row> rows, GameBoardRules.Row me) {}
}
