package org.linguacap.assessment;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import jakarta.ws.rs.WebApplicationException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.assessment.MatchRules.Decision;
import org.linguacap.assessment.MatchRules.Room;
import org.linguacap.assessment.MatchRules.Seat;

/**
 * Parties rapides (EVO-141), sans base : invitations progressives (0 s dans l'appli, 30 s par push, 2 min : parcours
 * enregistré), départ à 2 joueurs après une courte attente ou tout de suite à 4, départs, salle vide, expiration,
 * invitation périmée (complète ou terminée) et arrivée refusée.
 */
class MatchRulesTest {
    static final OffsetDateTime T0 = LiveRulesTest.T0;
    static final UUID LEA = LiveRulesTest.LEA;
    static final UUID NORA = LiveRulesTest.NORA;
    static final UUID TOM = LiveRulesTest.TOM;
    static final UUID ZOE = UUID.fromString("00000000-0000-4000-8000-000000000d04");
    static final UUID MAX = UUID.fromString("00000000-0000-4000-8000-000000000d05");

    static Seat seat(UUID id, OffsetDateTime seen) {
        return new Seat(id, "Élève", T0, seen, null);
    }

    static Room room(String status, OffsetDateTime filledAt, OffsetDateTime online, OffsetDateTime offline, List<Seat> seats) {
        return new Room(UUID.randomUUID(), "A2", LEA, status, T0, filledAt, online, offline, null, false, seats);
    }

    static Room alone(OffsetDateTime now, OffsetDateTime offline) {
        return room(MatchRules.WAITING, null, T0, offline, List.of(seat(LEA, now)));
    }

    static String conflict(Runnable action) {
        WebApplicationException error = assertThrows(WebApplicationException.class, action::run);
        assertEquals(409, error.getResponse().getStatus());
        return ((Map<?, ?>) error.getResponse().getEntity()).get("message").toString();
    }

    @Test
    void aloneTheLauncherIsOfferedOnlineThenPushThenRecordedRun() {
        Room start = alone(T0, null);
        assertEquals(Decision.NONE, MatchRules.decide(start, T0));
        assertEquals("online", MatchRules.stage(start, T0), "0 s : élèves connectés invités");
        Room searching = room(MatchRules.WAITING, null, null, null, List.of(seat(LEA, T0)));
        assertEquals("searching", MatchRules.stage(searching, T0));

        OffsetDateTime thirty = T0.plus(MatchRules.OFFLINE_AFTER);
        assertEquals(Decision.NONE, MatchRules.decide(alone(thirty, null), thirty.minusSeconds(1)));
        assertEquals(Decision.INVITE_OFFLINE, MatchRules.decide(alone(thirty, null), thirty), "30 s : push");
        Room pushed = alone(thirty, thirty);
        assertEquals(Decision.NONE, MatchRules.decide(pushed, thirty.plusSeconds(5)), "une seule vague de push");
        assertEquals("offline", MatchRules.stage(pushed, thirty));

        OffsetDateTime two = T0.plus(MatchRules.GHOST_AFTER);
        assertFalse(MatchRules.ghostOffered(alone(two, thirty), two.minusSeconds(1)));
        assertTrue(MatchRules.ghostOffered(alone(two, thirty), two), "2 min : parcours enregistré");
        assertEquals("ghost", MatchRules.stage(alone(two, thirty), two));
        assertEquals(two, MatchRules.ghostAt(alone(two, thirty)));
    }

    @Test
    void secondPlayerStartsAShortWaitAndFourStartAtOnce() {
        OffsetDateTime now = T0.plusSeconds(12);
        Room two = room(MatchRules.WAITING, null, T0, null, List.of(seat(LEA, now), seat(NORA, now)));
        assertEquals(now, MatchRules.filledAt(two, now), "la salle se remplit à l'arrivée du 2e");
        assertEquals(Decision.NONE, MatchRules.decide(two, now), "pas encore d'heure de remplissage");
        assertEquals("filling", MatchRules.stage(two, now));

        Room filled = room(MatchRules.WAITING, now, T0, null, two.seats());
        assertEquals(now, MatchRules.filledAt(filled, now.plusSeconds(3)), "heure gardée");
        assertEquals(now.plus(MatchRules.FILL_WAIT), MatchRules.startsAt(filled, now));
        OffsetDateTime go = now.plus(MatchRules.FILL_WAIT);
        Room seen = room(MatchRules.WAITING, now, T0, null, List.of(seat(LEA, go), seat(NORA, go)));
        assertEquals(Decision.NONE, MatchRules.decide(seen, go.minusSeconds(1)));
        assertEquals(Decision.START, MatchRules.decide(seen, go), "10 s après le 2e joueur");
        assertEquals(Decision.NONE, MatchRules.decide(alone(go, null), go.minusSeconds(30)), "un joueur seul ne part pas");

        Room four = room(MatchRules.WAITING, now, T0, null,
                List.of(seat(LEA, now), seat(NORA, now), seat(TOM, now), seat(ZOE, now)));
        assertEquals(Decision.START, MatchRules.decide(four, now), "4 joueurs : tout de suite");
        OffsetDateTime later = T0.plus(MatchRules.GHOST_AFTER);
        Room pair = room(MatchRules.WAITING, now, T0, null, List.of(seat(LEA, later), seat(NORA, later)));
        assertFalse(MatchRules.ghostOffered(pair, later), "pas de parcours à deux");
    }

    @Test
    void leaversAreDroppedAndAnEmptyRoomIsCancelledOrExpires() {
        OffsetDateTime now = T0.plusSeconds(40);
        Seat gone = seat(NORA, now.minus(MatchRules.SEEN_TTL).minusSeconds(1));
        Seat left = new Seat(TOM, "Tom G.", T0, now, now);
        Room room = room(MatchRules.WAITING, T0.plusSeconds(5), T0, null, List.of(seat(LEA, now), gone, left));
        assertEquals(1, room.present(now), "sans nouvelles depuis 20 s, ou parti");
        assertNull(MatchRules.filledAt(room, now), "remise à vide avec un seul joueur");
        assertNull(MatchRules.startsAt(room, now));

        Room empty = room(MatchRules.WAITING, null, T0, null, List.of(gone));
        assertEquals(Decision.CANCEL, MatchRules.decide(empty, now));
        OffsetDateTime expiry = T0.plus(MatchRules.MAX_WAIT);
        assertEquals(Decision.EXPIRE, MatchRules.decide(alone(expiry, T0.plusSeconds(30)), expiry));
        assertEquals(Decision.NONE, MatchRules.decide(room(MatchRules.STARTED, null, T0, null, List.of()), now));
        assertEquals(MatchRules.CANCELLED, MatchRules.stage(room(MatchRules.CANCELLED, null, T0, null, List.of()), now));
        assertNull(MatchRules.ghostAt(room(MatchRules.STARTED, null, T0, null, List.of())));
    }

    @Test
    void staleInvitationSaysFullOrEndedNeverAGhostGame() {
        OffsetDateTime now = T0.plusSeconds(20);
        Room open = room(MatchRules.WAITING, null, T0, null, List.of(seat(LEA, now)));
        assertEquals("open", MatchRules.invitation(open, NORA, now));
        assertEquals("joined", MatchRules.invitation(open, LEA, now));

        List<Seat> four = new ArrayList<>(List.of(seat(LEA, now), seat(NORA, now), seat(TOM, now), seat(ZOE, now)));
        Room full = room(MatchRules.WAITING, now, T0, null, four);
        assertEquals("full", MatchRules.invitation(full, MAX, now));
        assertEquals("Cette partie rapide est complète : lancez-en une autre.",
                conflict(() -> MatchRules.join(full, "A2", now)));

        for (String status : List.of(MatchRules.STARTED, MatchRules.CANCELLED, MatchRules.EXPIRED)) {
            Room ended = room(status, null, T0, null, List.of(seat(LEA, now)));
            assertEquals("ended", MatchRules.invitation(ended, NORA, now), status);
            assertEquals("Cette partie rapide est terminée : lancez-en une autre.",
                    conflict(() -> MatchRules.join(ended, "A2", now)));
        }
        Room started = room(MatchRules.STARTED, null, T0, null, List.of(seat(LEA, now), seat(NORA, now)));
        assertEquals("joined", MatchRules.invitation(started, NORA, now), "joueur de la partie : vers la partie");

        Room abandoned = room(MatchRules.WAITING, null, T0, null, List.of(seat(LEA, now.minusMinutes(1))));
        assertEquals("ended", MatchRules.invitation(abandoned, NORA, now), "salle vide : pas de partie fantôme");
        OffsetDateTime late = T0.plus(MatchRules.MAX_WAIT);
        assertEquals("ended", MatchRules.invitation(alone(late, T0), NORA, late));

        assertEquals("Cette partie rapide est réservée aux élèves du niveau A2.",
                conflict(() -> MatchRules.join(open, "B1", now)));
        MatchRules.join(open, "A2", now);
    }

    // ——— EVO-154 : défi en direct ; EVO-155 : longueur ———

    static Room duel(String status, List<Seat> seats) {
        return new Room(UUID.randomUUID(), "A2", LEA, status, T0, null, null, null, null, false, seats, MatchRules.DUEL, NORA,
                "Nora L.", 5, null);
    }

    @Test
    void lengthIsFiveTenOrTwentyAndTheDuelPlaysAtTheLowerLevel() {
        assertEquals(10, MatchRules.length(null));
        assertEquals(5, MatchRules.length(5));
        assertEquals(20, MatchRules.length(20));
        WebApplicationException refused = assertThrows(WebApplicationException.class, () -> MatchRules.length(12));
        assertEquals(400, refused.getResponse().getStatus());
        assertEquals("A2", MatchRules.duelLevel("B1", "A2"));
        assertEquals("A1", MatchRules.duelLevel("A1", "B2"));
        assertEquals("B1", MatchRules.duelLevel("B1", "B1"));
        assertEquals("B1", MatchRules.duelLevel(null, "B1"));
    }

    @Test
    void duelWaitsTwoMinutesForTheClassmateThenStartsAtOnceOrIsMissed() {
        OffsetDateTime now = T0.plusSeconds(40);
        Room waiting = duel(MatchRules.WAITING, List.of(seat(LEA, now)));
        assertEquals(Decision.NONE, MatchRules.decide(waiting, now), "ni invitation du niveau ni push à 30 s");
        assertEquals("invited", MatchRules.stage(waiting, now));
        assertEquals(T0.plus(MatchRules.ACCEPT_WITHIN), MatchRules.acceptBy(waiting));
        assertFalse(MatchRules.ghostOffered(waiting, T0.plusMinutes(3)), "jamais de parcours enregistré pour un défi");
        assertNull(MatchRules.ghostAt(waiting));
        assertEquals(2, waiting.maxPlayers());

        Room accepted = duel(MatchRules.WAITING, List.of(seat(LEA, now), seat(NORA, now)));
        assertEquals(Decision.START, MatchRules.decide(accepted, now), "les deux sont là : départ immédiat");
        assertEquals(now, MatchRules.startsAt(accepted, now));
        assertTrue(accepted.accepted());

        OffsetDateTime late = T0.plus(MatchRules.ACCEPT_WITHIN);
        assertEquals(Decision.MISS, MatchRules.decide(duel(MatchRules.WAITING, List.of(seat(LEA, late))), late));
        assertEquals(Decision.CANCEL, MatchRules.decide(duel(MatchRules.WAITING, List.of(seat(LEA, T0))), T0.plusSeconds(30)),
                "le lanceur a quitté l’écran : défi annulé");
        assertEquals(Decision.CANCEL, MatchRules.decide(duel(MatchRules.WAITING,
                List.of(new Seat(LEA, "Léa D.", T0, now, now), seat(NORA, now))), now), "lanceur parti après l’acceptation");
    }

    @Test
    void onlyTheInvitedClassmateAcceptsOrDeclinesAndOthersNeverSeeTheDuel() {
        OffsetDateTime now = T0.plusSeconds(30);
        Room waiting = duel(MatchRules.WAITING, List.of(seat(LEA, now)));
        assertTrue(MatchRules.party(waiting, LEA));
        assertTrue(MatchRules.party(waiting, NORA));
        assertFalse(MatchRules.party(waiting, TOM), "un autre élève : 404, comme une salle inconnue");
        assertEquals("open", MatchRules.invitation(waiting, NORA, now));
        MatchRules.accept(waiting, NORA, now);
        MatchRules.decline(waiting, NORA);
        WebApplicationException stranger = assertThrows(WebApplicationException.class, () -> MatchRules.accept(waiting, TOM, now));
        assertEquals(404, stranger.getResponse().getStatus());
        assertEquals(404, assertThrows(WebApplicationException.class, () -> MatchRules.decline(waiting, LEA)).getResponse().getStatus(),
                "le lanceur annule, il ne refuse pas");

        OffsetDateTime late = T0.plus(MatchRules.ACCEPT_WITHIN).plusSeconds(1);
        Room stale = duel(MatchRules.WAITING, List.of(seat(LEA, late)));
        assertEquals("ended", MatchRules.invitation(stale, NORA, late));
        assertEquals("Ce défi en direct est terminé : il n’attend plus de réponse.", conflict(() -> MatchRules.accept(stale, NORA, late)));
        Room declined = duel(MatchRules.DECLINED, List.of(seat(LEA, now)));
        assertEquals("declined", MatchRules.stage(declined, now));
        assertEquals("Vous avez refusé ce défi en direct.", conflict(() -> MatchRules.accept(declined, NORA, now)));
        assertEquals("Ce défi en direct est déjà terminé.", conflict(() -> MatchRules.decline(declined, NORA)));
    }
}
