package org.linguacap.assessment;

import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.linguacap.common.HttpError;

/**
 * Parties rapides entre élèves du même niveau (EVO-141), défis en direct d'un camarade et quiz en solo (EVO-154), longueur
 * des quiz (EVO-155), sans base. Trois sortes de salle ({@code kind}) :
 * <ul>
 *   <li>{@link #QUICK} (partie rapide) : 2 à 4 joueurs du même niveau ;
 *     <ul>
 *       <li>0 s : un élève lance ; s'il attend seul, les élèves du niveau connectés sont invités dans l'appli (Suivi) ;</li>
 *       <li>dès le 2e joueur, courte attente d'un 3e et d'un 4e ({@link #FILL_WAIT}), puis début (tout de suite à 4) ;</li>
 *       <li>30 s seul ({@link #OFFLINE_AFTER}) : les élèves du niveau non connectés sont invités par notification push ;</li>
 *       <li>2 min seul ({@link #GHOST_AFTER}) : l'élève peut jouer contre le parcours enregistré d'un vrai joueur (même
 *       longueur), ou annuler ;</li>
 *       <li>un élève qui lance rejoint d'abord une salle en attente de son niveau, quelle que soit sa longueur : la
 *       longueur est celle de la salle rejointe.</li>
 *     </ul></li>
 *   <li>{@link #DUEL} (défi en direct) : salle privée du lanceur et d'un camarade (même école ou classe commune), au
 *   niveau le plus bas des deux ; le camarade a {@link #ACCEPT_WITHIN} pour accepter ({@code join}) ou refuser
 *   ({@code decline}) ; la partie part dès que les deux sont là. Refus : {@link #DECLINED} ; délai passé :
 *   {@link #MISSED} (le lanceur est prévenu et peut envoyer un défi en différé). Ni invitation du niveau, ni fantôme.</li>
 *   <li>{@link #SOLO} : quiz seul, créé déjà commencé (aucune attente).</li>
 * </ul>
 * Un joueur sans nouvelles depuis 20 s ({@link #SEEN_TTL}) a quitté la salle ; salle vide (ou lanceur parti d'un défi) :
 * annulée ; 10 minutes sans partie ({@link #MAX_WAIT}) : expirée. Longueur : 5, 10 (défaut) ou 20 questions de 15 s.
 */
final class MatchRules {
    static final String WAITING = "waiting";
    static final String STARTED = "started";
    static final String CANCELLED = "cancelled";
    static final String EXPIRED = "expired";
    static final String DECLINED = "declined";
    static final String MISSED = "missed";
    static final String QUICK = "quick";
    static final String DUEL = "duel";
    static final String SOLO = "solo";
    static final int MIN_PLAYERS = 2;
    static final int MAX_PLAYERS = 4;
    static final int DUEL_PLAYERS = 2;
    static final int QUESTIONS = 10;
    /** EVO-155 : court, normal, long. */
    static final List<Integer> LENGTHS = List.of(5, 10, 20);
    static final int SECONDS = 15;
    static final Duration FILL_WAIT = Duration.ofSeconds(10);
    static final Duration OFFLINE_AFTER = Duration.ofSeconds(30);
    static final Duration GHOST_AFTER = Duration.ofMinutes(2);
    /** Défi en direct : délai laissé au camarade pour accepter. */
    static final Duration ACCEPT_WITHIN = Duration.ofMinutes(2);
    static final Duration SEEN_TTL = Duration.ofSeconds(20);
    static final Duration MAX_WAIT = Duration.ofMinutes(10);
    /** Salles terminées gardées 7 jours (purge paresseuse au lancement d'une salle). */
    static final Duration KEEP = Duration.ofDays(7);
    /** Parcours enregistrés : parties terminées depuis moins de 60 jours, réponses à la moitié des questions au moins. */
    static final Duration RECORDED_WITHIN = Duration.ofDays(60);
    /** Défis en direct en attente lancés par un même élève (anti-harcèlement : un camarade à la fois). */
    static final int OPEN_DUELS = 1;

    private MatchRules() {}

    /** Longueur demandée (null : {@link #QUESTIONS}) ; 400 hors de 5, 10 et 20. */
    static int length(Integer requested) {
        if (requested == null) return QUESTIONS;
        if (!LENGTHS.contains(requested)) throw HttpError.badRequest("Longueur du quiz : 5, 10 ou 20 questions.");
        return requested;
    }

    /** Niveau d'un défi en direct : le plus bas des deux (A1 < A2 < B1 …), pour que chacun puisse répondre. */
    static String duelLevel(String first, String second) {
        int a = first == null ? -1 : LiveLearners.LEVELS.indexOf(first);
        int b = second == null ? -1 : LiveLearners.LEVELS.indexOf(second);
        if (a < 0) return second;
        if (b < 0) return first;
        return a <= b ? first : second;
    }

    /** Place d'un joueur dans la salle. */
    record Seat(UUID playerId, String name, OffsetDateTime joinedAt, OffsetDateTime seenAt, OffsetDateTime leftAt) {
        boolean present(OffsetDateTime now) {
            return leftAt == null && seenAt != null && !seenAt.isBefore(now.minus(SEEN_TTL));
        }
    }

    /**
     * Salle telle que lue en base. kind : quick, duel ou solo ; inviteeId et inviteeName : camarade défié (duel) ;
     * questionCount : 5, 10 ou 20 ; decidedAt : acceptation, refus ou délai passé d'un défi.
     */
    record Room(UUID id, String levelCode, UUID launcherId, String status, OffsetDateTime createdAt, OffsetDateTime filledAt,
                OffsetDateTime invitedOnlineAt, OffsetDateTime invitedOfflineAt, UUID gameId, boolean ghost,
                List<Seat> seats, String kind, UUID inviteeId, String inviteeName, int questionCount,
                OffsetDateTime decidedAt) {
        /** Partie rapide de 10 questions (salles d'EVO-141). */
        Room(UUID id, String levelCode, UUID launcherId, String status, OffsetDateTime createdAt, OffsetDateTime filledAt,
             OffsetDateTime invitedOnlineAt, OffsetDateTime invitedOfflineAt, UUID gameId, boolean ghost, List<Seat> seats) {
            this(id, levelCode, launcherId, status, createdAt, filledAt, invitedOnlineAt, invitedOfflineAt, gameId, ghost,
                    seats, QUICK, null, null, QUESTIONS, null);
        }

        int present(OffsetDateTime now) {
            return (int) seats.stream().filter(seat -> seat.present(now)).count();
        }

        Seat seat(UUID playerId) {
            return playerId == null ? null : seats.stream().filter(seat -> seat.playerId().equals(playerId)).findFirst().orElse(null);
        }

        boolean waiting() {
            return WAITING.equals(status);
        }

        boolean duel() {
            return DUEL.equals(kind);
        }

        int maxPlayers() {
            return duel() ? DUEL_PLAYERS : SOLO.equals(kind) ? 1 : MAX_PLAYERS;
        }

        /** Le camarade défié a-t-il accepté (place prise, pas repartie) ? */
        boolean accepted() {
            Seat invitee = seat(inviteeId);
            return invitee != null && invitee.leftAt() == null;
        }
    }

    /** Décision d'un passage sur la salle verrouillée. */
    enum Decision { NONE, START, INVITE_OFFLINE, EXPIRE, CANCEL, MISS }

    /** Ce que la salle doit faire à cet instant (présents : joueurs encore là). */
    static Decision decide(Room room, OffsetDateTime now) {
        if (!room.waiting()) return Decision.NONE;
        int present = room.present(now);
        if (room.duel()) {
            Seat launcher = room.seat(room.launcherId());
            if (launcher == null || !launcher.present(now)) return Decision.CANCEL;
            if (present >= DUEL_PLAYERS) return Decision.START;
            // Pas accepté à temps, ou parti après avoir accepté sans que la partie parte : délai passé.
            if (!now.isBefore(room.createdAt().plus(ACCEPT_WITHIN))) return Decision.MISS;
            return Decision.NONE;
        }
        if (present == 0) return Decision.CANCEL;
        if (!now.isBefore(room.createdAt().plus(MAX_WAIT))) return Decision.EXPIRE;
        if (present >= MAX_PLAYERS) return Decision.START;
        if (present >= MIN_PLAYERS && room.filledAt() != null && !now.isBefore(room.filledAt().plus(FILL_WAIT))) {
            return Decision.START;
        }
        if (present == 1 && room.invitedOfflineAt() == null && !now.isBefore(room.createdAt().plus(OFFLINE_AFTER))) {
            return Decision.INVITE_OFFLINE;
        }
        return Decision.NONE;
    }

    /** Heure où la salle se remplit (2e joueur présent), gardée ; remise à vide si un seul joueur reste. */
    static OffsetDateTime filledAt(Room room, OffsetDateTime now) {
        int present = room.present(now);
        if (present < MIN_PLAYERS) return null;
        return room.filledAt() == null ? now : room.filledAt();
    }

    /** Début prévu de la partie quand la salle compte 2 joueurs (courte attente des suivants), sinon null. */
    static OffsetDateTime startsAt(Room room, OffsetDateTime now) {
        if (room.duel()) return room.waiting() && room.present(now) >= DUEL_PLAYERS ? now : null;
        return room.waiting() && room.present(now) >= MIN_PLAYERS && room.filledAt() != null
                ? room.filledAt().plus(FILL_WAIT) : null;
    }

    /** Partie contre un parcours enregistré proposée : partie rapide en attente, un seul joueur, depuis 2 minutes. */
    static boolean ghostOffered(Room room, OffsetDateTime now) {
        return QUICK.equals(room.kind()) && room.waiting() && room.present(now) == 1
                && !now.isBefore(room.createdAt().plus(GHOST_AFTER));
    }

    /** Heure où la partie contre un parcours enregistré sera proposée (partie rapide en attente), sinon null. */
    static OffsetDateTime ghostAt(Room room) {
        return QUICK.equals(room.kind()) && room.waiting() ? room.createdAt().plus(GHOST_AFTER) : null;
    }

    /** Fin du délai d'acceptation d'un défi en direct en attente, sinon null. */
    static OffsetDateTime acceptBy(Room room) {
        return room.duel() && room.waiting() ? room.createdAt().plus(ACCEPT_WITHIN) : null;
    }

    /**
     * Étape de l'attente, pour l'écran : filling (2 joueurs ou plus : début imminent), ghost (proposition), offline
     * (invitations push parties), online (élèves connectés invités), searching ; invited pour un défi en attente du
     * camarade ; l'état final pour une salle close (started, cancelled, expired, declined, missed).
     */
    static String stage(Room room, OffsetDateTime now) {
        if (!room.waiting()) return room.status();
        if (room.duel()) return room.present(now) >= DUEL_PLAYERS ? "filling" : "invited";
        if (room.present(now) >= MIN_PLAYERS) return "filling";
        if (ghostOffered(room, now)) return "ghost";
        if (room.invitedOfflineAt() != null) return "offline";
        if (room.invitedOnlineAt() != null) return "online";
        return "searching";
    }

    /** Compte autorisé à voir une salle de défi : son lanceur et le camarade défié (les autres : 404). */
    static boolean party(Room room, UUID viewerId) {
        return !room.duel() || room.launcherId().equals(viewerId) || viewerId.equals(room.inviteeId());
    }

    /**
     * Invitation reçue (lien d'un avis ou d'une notification) : open (place libre, salle en attente), full (4 joueurs),
     * ended (partie commencée sans lui, annulée, expirée, refusée ou délai passé) ; joined pour un joueur déjà dans la salle.
     */
    static String invitation(Room room, UUID viewerId, OffsetDateTime now) {
        Seat seat = room.seat(viewerId);
        if (seat != null && seat.leftAt() == null && (room.waiting() || STARTED.equals(room.status()))) return "joined";
        Decision decision = decide(room, now);
        if (!room.waiting() || decision == Decision.EXPIRE || decision == Decision.CANCEL || decision == Decision.MISS) {
            return "ended";
        }
        return room.present(now) >= room.maxPlayers() ? "full" : "open";
    }

    /** Arrivée dans une partie rapide : en attente, place libre, même niveau (sinon 409, messages affichés tels quels). */
    static void join(Room room, String viewerLevel, OffsetDateTime now) {
        if (!room.waiting() || decide(room, now) == Decision.EXPIRE || decide(room, now) == Decision.CANCEL) {
            throw HttpError.conflict("Cette partie rapide est terminée : lancez-en une autre.");
        }
        if (!room.levelCode().equals(viewerLevel)) {
            throw HttpError.conflict("Cette partie rapide est réservée aux élèves du niveau " + room.levelCode() + ".");
        }
        if (room.present(now) >= MAX_PLAYERS) {
            throw HttpError.conflict("Cette partie rapide est complète : lancez-en une autre.");
        }
    }

    /** Acceptation d'un défi en direct : le camarade défié seulement (404 sinon), salle en attente et délai non passé. */
    static void accept(Room room, UUID viewerId, OffsetDateTime now) {
        if (!viewerId.equals(room.inviteeId())) throw HttpError.notFound(LiveMatchStore.NOT_FOUND);
        Decision decision = decide(room, now);
        if (!room.waiting() || decision == Decision.CANCEL || decision == Decision.MISS) {
            throw HttpError.conflict(DECLINED.equals(room.status()) ? "Vous avez refusé ce défi en direct."
                    : "Ce défi en direct est terminé : il n’attend plus de réponse.");
        }
    }

    /** Refus d'un défi en direct : le camarade défié seulement (404 sinon), salle encore en attente (409 sinon). */
    static void decline(Room room, UUID viewerId) {
        if (!viewerId.equals(room.inviteeId())) throw HttpError.notFound(LiveMatchStore.NOT_FOUND);
        if (!room.waiting()) throw HttpError.conflict("Ce défi en direct est déjà terminé.");
    }
}
