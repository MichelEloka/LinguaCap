package org.linguacap.assessment;

import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

/**
 * Parties rapides entre élèves du même niveau (EVO-141), sans base : 2 à 4 joueurs, 10 questions de 15 secondes au
 * déroulé du quiz en direct (LiveAuto). Salle d'attente :
 * <ul>
 *   <li>0 s : un élève lance ; s'il attend seul, les élèves du niveau connectés sont invités dans l'appli (Suivi) ;</li>
 *   <li>dès le 2e joueur, courte attente d'un 3e et d'un 4e ({@link #FILL_WAIT}), puis début (tout de suite à 4) ;</li>
 *   <li>30 s seul ({@link #OFFLINE_AFTER}) : les élèves du niveau non connectés sont invités par notification push ;</li>
 *   <li>2 min seul ({@link #GHOST_AFTER}) : l'élève peut jouer contre le parcours enregistré d'un vrai joueur, ou
 *   annuler ;</li>
 *   <li>un joueur sans nouvelles depuis 20 s ({@link #SEEN_TTL}) a quitté la salle ; salle vide : annulée ; 10 minutes
 *   sans partie ({@link #MAX_WAIT}) : expirée.</li>
 * </ul>
 */
final class MatchRules {
    static final String WAITING = "waiting";
    static final String STARTED = "started";
    static final String CANCELLED = "cancelled";
    static final String EXPIRED = "expired";
    static final int MIN_PLAYERS = 2;
    static final int MAX_PLAYERS = 4;
    static final int QUESTIONS = 10;
    static final int SECONDS = 15;
    static final Duration FILL_WAIT = Duration.ofSeconds(10);
    static final Duration OFFLINE_AFTER = Duration.ofSeconds(30);
    static final Duration GHOST_AFTER = Duration.ofMinutes(2);
    static final Duration SEEN_TTL = Duration.ofSeconds(20);
    static final Duration MAX_WAIT = Duration.ofMinutes(10);
    /** Salles terminées gardées 7 jours (purge paresseuse au lancement d'une salle). */
    static final Duration KEEP = Duration.ofDays(7);
    /** Parcours enregistrés : parties terminées depuis moins de 60 jours, réponses à la moitié des questions au moins. */
    static final Duration RECORDED_WITHIN = Duration.ofDays(60);

    private MatchRules() {}

    /** Place d'un joueur dans la salle. */
    record Seat(UUID playerId, String name, OffsetDateTime joinedAt, OffsetDateTime seenAt, OffsetDateTime leftAt) {
        boolean present(OffsetDateTime now) {
            return leftAt == null && seenAt != null && !seenAt.isBefore(now.minus(SEEN_TTL));
        }
    }

    /** Salle d'attente telle que lue en base. */
    record Room(UUID id, String levelCode, UUID launcherId, String status, OffsetDateTime createdAt, OffsetDateTime filledAt,
                OffsetDateTime invitedOnlineAt, OffsetDateTime invitedOfflineAt, UUID gameId, boolean ghost,
                List<Seat> seats) {
        int present(OffsetDateTime now) {
            return (int) seats.stream().filter(seat -> seat.present(now)).count();
        }

        Seat seat(UUID playerId) {
            return seats.stream().filter(seat -> seat.playerId().equals(playerId)).findFirst().orElse(null);
        }

        boolean waiting() {
            return WAITING.equals(status);
        }
    }

    /** Décision d'un passage sur la salle verrouillée. */
    enum Decision { NONE, START, INVITE_OFFLINE, EXPIRE, CANCEL }

    /** Ce que la salle doit faire à cet instant (présents : joueurs encore là). */
    static Decision decide(Room room, OffsetDateTime now) {
        if (!room.waiting()) return Decision.NONE;
        int present = room.present(now);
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
        return room.waiting() && room.present(now) >= MIN_PLAYERS && room.filledAt() != null
                ? room.filledAt().plus(FILL_WAIT) : null;
    }

    /** Partie contre un parcours enregistré proposée : salle en attente, un seul joueur, depuis 2 minutes. */
    static boolean ghostOffered(Room room, OffsetDateTime now) {
        return room.waiting() && room.present(now) == 1 && !now.isBefore(room.createdAt().plus(GHOST_AFTER));
    }

    /** Heure où la partie contre un parcours enregistré sera proposée (salle en attente), sinon null. */
    static OffsetDateTime ghostAt(Room room) {
        return room.waiting() ? room.createdAt().plus(GHOST_AFTER) : null;
    }

    /**
     * Étape de l'attente, pour l'écran : filling (2 joueurs ou plus : début imminent), ghost (proposition), offline
     * (invitations push parties), online (élèves connectés invités), sinon searching ; l'état final pour une salle close.
     */
    static String stage(Room room, OffsetDateTime now) {
        if (!room.waiting()) return room.status();
        if (room.present(now) >= MIN_PLAYERS) return "filling";
        if (ghostOffered(room, now)) return "ghost";
        if (room.invitedOfflineAt() != null) return "offline";
        if (room.invitedOnlineAt() != null) return "online";
        return "searching";
    }

    /**
     * Invitation reçue (lien d'un avis ou d'une notification) : open (place libre, salle en attente), full (4 joueurs),
     * ended (partie commencée, annulée ou expirée) ; joined pour un joueur déjà dans la salle.
     */
    static String invitation(Room room, UUID viewerId, OffsetDateTime now) {
        Seat seat = room.seat(viewerId);
        if (seat != null && seat.leftAt() == null && (room.waiting() || STARTED.equals(room.status()))) return "joined";
        if (!room.waiting() || decide(room, now) == Decision.EXPIRE || decide(room, now) == Decision.CANCEL) return "ended";
        return room.present(now) >= MAX_PLAYERS ? "full" : "open";
    }

    /** Arrivée dans la salle : en attente, place libre, même niveau (sinon 409, messages affichés tels quels). */
    static void join(Room room, String viewerLevel, OffsetDateTime now) {
        if (!room.waiting() || decide(room, now) == Decision.EXPIRE || decide(room, now) == Decision.CANCEL) {
            throw org.linguacap.common.HttpError.conflict("Cette partie rapide est terminée : lancez-en une autre.");
        }
        if (!room.levelCode().equals(viewerLevel)) {
            throw org.linguacap.common.HttpError.conflict("Cette partie rapide est réservée aux élèves du niveau " + room.levelCode() + ".");
        }
        if (room.present(now) >= MAX_PLAYERS) {
            throw org.linguacap.common.HttpError.conflict("Cette partie rapide est complète : lancez-en une autre.");
        }
    }
}
