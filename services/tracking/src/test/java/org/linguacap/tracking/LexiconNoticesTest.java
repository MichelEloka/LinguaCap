package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.tracking.NotificationFeed.Avis;
import org.linguacap.tracking.TrackingSync.Event;

/** Avis des mots signalés « ce mot existe » (EVO-160) : décision de l'équipe à chaque élève qui l'avait signalé. */
class LexiconNoticesTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final UUID ADMIN = UUID.fromString("11111111-1111-4111-8111-111111111111");
    private static final UUID LEA = UUID.fromString("22222222-2222-4222-8222-222222222222");
    private static final UUID NORA = UUID.fromString("33333333-3333-4333-8333-333333333333");

    private static Event event(String type, String data) throws Exception {
        return new Event(UUID.randomUUID(), type, OffsetDateTime.parse("2026-12-23T10:00:00Z"), null, JSON.readTree(data),
                null, ADMIN);
    }

    @Test
    void chaqueElevePrevenuDuMotAccepteSansChangementDesScores() throws Exception {
        List<Avis> avis = NotificationFeed.avis(event("learning.word_report_accepted", """
                {"word": "der Keks", "levelCode": "A2", "reports": 3, "learnerIds": ["%s", "%s", "%s", "x"],
                 "games": ["letters"], "wordId": "99999999-9999-4999-8999-999999999999"}
                """.formatted(LEA, NORA, ADMIN)), NotificationFeed.Contacts.NONE, null);
        assertEquals(List.of(LEA, NORA), avis.stream().map(Avis::recipientId).toList(), "jamais l'auteur de la décision");
        Avis lea = avis.get(0);
        assertEquals("game_word_accepted", lea.kind());
        assertEquals("Mot accepté : « der Keks »", lea.title());
        assertEquals("« der Keks » compte désormais dans les jeux du niveau A2, dès votre prochaine partie. Les scores déjà "
                + "enregistrés ne changent pas.", lea.body());
        assertEquals("/espace/jeux", lea.link());
        assertEquals(LEA, lea.learnerId());
        assertEquals("Mot accepté", PushRules.notification(UUID.randomUUID(), lea.kind(), "Mot accepté", lea.body(),
                lea.link()).title());
        assertFalse(PushRules.PRIVATE_BODIES.containsKey(lea.kind()), "un mot accepté s'affiche sur l'appareil");
    }

    @Test
    void leRefusDonneLeMotifDansLAppliSeulement() throws Exception {
        List<Avis> avis = NotificationFeed.avis(event("learning.word_report_refused", """
                {"word": "Kirsche", "levelCode": "A1", "reports": 1, "learnerIds": ["%s"], "games": ["categories"],
                 "reason": "column"}
                """.formatted(LEA)), NotificationFeed.Contacts.NONE, null);
        assertEquals(1, avis.size());
        assertEquals("game_word_refused", avis.get(0).kind());
        assertEquals("Mot signalé non retenu", avis.get(0).title(), "le mot refusé n'est pas sur l'écran verrouillé");
        assertEquals("« Kirsche » n’entre pas dans le lexique LinguaKlar : il ne correspond pas à la colonne.",
                avis.get(0).body());
        assertEquals("Ouvrez LinguaKlar pour lire la réponse de l’équipe.", PushRules.notification(UUID.randomUUID(),
                "game_word_refused", avis.get(0).title(), avis.get(0).body(), avis.get(0).link()).body());
        assertEquals("« Kirsche » n’entre pas dans le lexique LinguaKlar.", LexiconNotices.refusedBody("Kirsche", "autre"));
        for (String reason : List.of("not_a_word", "spelling", "level", "column", "proper_noun", "inappropriate")) {
            assertTrue(LexiconNotices.REASONS.containsKey(reason), reason);
        }
        assertTrue(PushRules.muted(avis.get(0).kind(), List.of("game")), "masquable avec « Jeux et défis »");
    }

    @Test
    void rienSansMotNiPourLeSignalementLuiMeme() throws Exception {
        assertTrue(NotificationFeed.avis(event("learning.word_report_accepted", """
                {"word": "  ", "levelCode": "A2", "learnerIds": ["%s"]}
                """.formatted(LEA)), NotificationFeed.Contacts.NONE, null).isEmpty());
        assertTrue(NotificationFeed.avis(event("learning.word_reported", """
                {"reportId": "99999999-9999-4999-8999-999999999999", "game": "letters", "levelCode": "A1"}
                """), NotificationFeed.Contacts.NONE, null).isEmpty(), "l'équipe le voit dans « À traiter »");
        assertEquals("« Tor » compte désormais dans les jeux, dès votre prochaine partie. Les scores déjà enregistrés ne "
                + "changent pas.", LexiconNotices.acceptedBody("Tor", null));
        assertFalse(JournalRules.recorded("learning.word_reported", LEA, LEA, JSON.createObjectNode()),
                "signalement d'un élève : pas au journal");
        assertEquals("a accepté un mot signalé", JournalRules.SUMMARIES.get("learning.word_report_accepted"));
        assertEquals("a masqué un mot du lexique LinguaKlar", JournalRules.SUMMARIES.get("learning.lexicon_word_hidden"));
    }
}
