package org.linguacap.learning;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.linguacap.learning.GameStore.BestRow;
import org.linguacap.learning.GameStore.ChallengeRow;
import org.linguacap.learning.GameStore.EntryRow;

/**
 * Chiffres d'un camarade servis à Suivi pour son profil (EVO-151), sans base ni service : issue des défis en différé
 * échangés entre deux élèves, vue par l'élève qui regarde, et meilleurs scores aux jeux côte à côte. Suivi décide qui
 * voit quoi (camarades d'école ou de classe, élève retiré du classement) ; ces règles ne font que compter.
 */
final class ClassmateRules {
    /** Défis récents montrés sur le profil. */
    static final int RECENT = 5;
    /** Défis lus pour le bilan (les plus récents d'abord). */
    static final int READ_LIMIT = 200;

    static final String SENT = "sent";
    static final String RECEIVED = "received";

    static final String WON = "won";
    static final String LOST = "lost";
    static final String EVEN = "even";
    static final String PLAYED = "played";
    static final String PENDING = "pending";
    static final String DECLINED = "declined";
    static final String EXPIRED = "expired";
    static final String CANCELLED = "cancelled";

    private ClassmateRules() {}

    /**
     * Défi entre l'élève qui regarde et son camarade : sens (sent, lancé par celui qui regarde ; received, reçu), issue
     * vue par celui qui regarde, son score et celui du camarade (null tant qu'inconnus).
     */
    record Duel(UUID id, String game, String direction, String outcome, Integer myScore, Integer theirScore,
                Integer targetScore, String createdAt, String dueAt) {}

    /** Bilan : total, gagnés, perdus, à égalité, relevés sans score à battre, en cours. */
    record Tally(int total, int won, int lost, int even, int played, int open, List<Duel> recent) {}

    /** Meilleur score de tous les temps à un jeu : celui du camarade (best) et celui de l'élève qui regarde (mine). */
    record GameBest(String game, Integer best, Integer mine) {}

    /**
     * Issue d'un défi de camarade à camarade vue par l'élève qui regarde (viewerIsAuthor : il l'a lancé). L'objectif est
     * le score de l'auteur ; le destinataire gagne s'il le bat strictement (won), l'auteur gagne si le destinataire a
     * joué sans le battre (égalité si les scores sont égaux) ; sans objectif, le défi est seulement relevé (played).
     */
    static String outcome(ChallengeRow challenge, EntryRow entry, boolean viewerIsAuthor, Instant now) {
        if ("cancelled".equals(challenge.status())) return CANCELLED;
        boolean open = ChallengeRules.open(challenge.status(), challenge.dueAt(), now);
        if (entry == null) return open ? PENDING : EXPIRED;
        switch (entry.status()) {
            case ChallengeRules.PENDING:
                return open ? PENDING : EXPIRED;
            case ChallengeRules.DECLINED:
                return DECLINED;
            case ChallengeRules.EXPIRED:
                return EXPIRED;
            case ChallengeRules.WON:
                return viewerIsAuthor ? LOST : WON;
            default:
                Integer target = challenge.targetScore();
                Integer best = entry.bestScore();
                if (target == null || best == null) return PLAYED;
                if (best.intValue() == target.intValue()) return EVEN;
                return viewerIsAuthor ? WON : LOST;
        }
    }

    /** Un défi vu par l'élève qui regarde (viewerId), avec son issue et les scores des deux côtés. */
    static Duel duel(ChallengeRow challenge, EntryRow entry, UUID viewerId, Instant now) {
        boolean author = viewerId.equals(challenge.authorId());
        Integer recipientScore = entry == null ? null : entry.bestScore();
        Integer authorScore = challenge.targetScore();
        return new Duel(challenge.id(), challenge.game(), author ? SENT : RECEIVED,
                outcome(challenge, entry, author, now), author ? authorScore : recipientScore,
                author ? recipientScore : authorScore, challenge.targetScore(), challenge.createdAt().toString(),
                challenge.dueAt().toString());
    }

    /** Bilan des défis (déjà triés du plus récent au plus ancien) ; les refusés, échus et annulés comptent au total. */
    static Tally tally(List<Duel> duels) {
        int won = 0;
        int lost = 0;
        int even = 0;
        int played = 0;
        int open = 0;
        for (Duel duel : duels) {
            switch (duel.outcome()) {
                case WON -> won++;
                case LOST -> lost++;
                case EVEN -> even++;
                case PLAYED -> played++;
                case PENDING -> open++;
                default -> { }
            }
        }
        return new Tally(duels.size(), won, lost, even, played, open,
                List.copyOf(duels.subList(0, Math.min(RECENT, duels.size()))));
    }

    /** Meilleurs scores de tous les temps, jeu par jeu (ordre des jeux), seulement ceux que l'un des deux a joués. */
    static List<GameBest> bests(Map<String, BestRow> theirs, Map<String, BestRow> mine) {
        List<GameBest> list = new ArrayList<>();
        for (String game : GameRules.GAMES) {
            BestRow their = theirs.get(game);
            BestRow my = mine.get(game);
            if (their == null && my == null) continue;
            list.add(new GameBest(game, their == null ? null : their.score(), my == null ? null : my.score()));
        }
        return list;
    }
}
