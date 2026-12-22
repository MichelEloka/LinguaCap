package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.tracking.NotificationFeed.Avis;
import org.linguacap.tracking.NotificationFeed.Contacts;
import org.linguacap.tracking.TrackingSync.Event;

/** Rencontres en ligne (EVO-137) côté Suivi : avis à l'autre partie, rappels, comptes rendus, catégorie « meeting ». */
class MeetingNoticesTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final UUID NORA = UUID.fromString("33333333-3333-4333-8333-333333333333");
    private static final UUID WEBER = UUID.fromString("44444444-4444-4444-8444-444444444444");
    private static final UUID OTHER = UUID.fromString("55555555-5555-4555-8555-555555555555");
    private static final String SERIES = "66666666-6666-4666-8666-666666666666";
    private static final String MEETING = "77777777-7777-4777-8777-777777777777";

    private static final NotificationFeed.Lookup LOOKUP = new NotificationFeed.Lookup() {
        @Override
        public String name(UUID id) {
            return NORA.equals(id) ? "Nora L." : WEBER.equals(id) ? "M. Weber" : null;
        }

        @Override
        public String title(UUID versionId, String activityId) {
            return null;
        }
    };

    private static Event event(String type, String data) throws Exception {
        return new Event(UUID.randomUUID(), type, OffsetDateTime.parse("2026-12-22T10:00:00Z"), NORA, JSON.readTree(data),
                UUID.fromString(SERIES));
    }

    private static List<Avis> avis(String type, String data, Contacts contacts) throws Exception {
        return NotificationFeed.avis(event(type, data), contacts, LOOKUP);
    }

    private static String common(UUID actor) {
        return "\"seriesId\":\"%s\",\"learnerId\":\"%s\",\"teacherId\":\"%s\"%s".formatted(SERIES, NORA, WEBER,
                actor == null ? "" : ",\"actorId\":\"" + actor + "\"");
    }

    @Test
    void uneProposition_duProfesseurPrevientLEleve_avecLeRythme() throws Exception {
        List<Avis> avis = avis("learning.meeting_proposed", "{" + common(WEBER) + """
                ,"proposedBy":"teacher","frequency":"weekly","weekday":1,"time":"18:30","durationMinutes":45,
                 "firstAt":"2026-12-29T17:00:00Z","change":false}""", Contacts.NONE);
        assertEquals(1, avis.size());
        Avis notice = avis.get(0);
        assertEquals(NORA, notice.recipientId());
        assertEquals("meeting_proposed", notice.kind());
        assertEquals("M. Weber vous propose des rencontres en visio", notice.title());
        assertEquals("Chaque semaine le lundi à 18 h 30, 45 min ; première rencontre le mardi 29 décembre à 18 h."
                + " Acceptez ou proposez un autre moment.", notice.body());
        assertEquals("/espace/rencontres", notice.link());
        assertEquals("meeting", NotificationFeed.avis(event("learning.meeting_proposed", "{" + common(WEBER)
                + ",\"proposedBy\":\"teacher\",\"frequency\":\"once\",\"durationMinutes\":30}"), Contacts.NONE, LOOKUP)
                .get(0).kind().split("_")[0]);
    }

    @Test
    void lAcceptationDeLEleve_previentLeProfesseurSurLaFicheDeLEleve() throws Exception {
        List<Avis> avis = avis("learning.meeting_series_accepted", "{" + common(NORA) + """
                ,"proposedBy":"teacher","frequency":"biweekly","weekday":3,"time":"17:00","durationMinutes":60,"hasLink":false}""",
                Contacts.NONE);
        assertEquals(1, avis.size());
        assertEquals(WEBER, avis.get(0).recipientId());
        assertEquals("Nora L. a accepté vos rencontres en visio", avis.get(0).title());
        assertTrue(avis.get(0).body().endsWith("Ajoutez le lien de la visio."));
        assertEquals("/espace/eleves/" + NORA + "?onglet=rencontres", avis.get(0).link());
    }

    @Test
    void unDeplacementOuUneAnnulation_previentLAutrePartieSeulement() throws Exception {
        String moved = "{" + common(NORA).replace("\"seriesId\"", "\"meetingId\":\"" + MEETING + "\",\"seriesId\"") + """
                ,"startsAt":"2027-01-05T17:00:00Z","previousStartsAt":"2027-01-04T17:00:00Z","durationMinutes":45,"hasReason":true}""";
        List<Avis> avis = avis("learning.meeting_moved", moved, Contacts.NONE);
        assertEquals(1, avis.size());
        assertEquals(WEBER, avis.get(0).recipientId());
        assertEquals("Nora L. a déplacé la rencontre au mardi 5 janvier à 18 h (au lieu du lundi 4 janvier à 18 h)."
                + " Motif indiqué dans vos rencontres.", avis.get(0).body());
        List<Avis> cancelled = avis("learning.meeting_cancelled", moved.replace(NORA + "\"}", NORA + "\"}")
                .replace("\"actorId\":\"" + NORA + "\"", "\"actorId\":\"" + WEBER + "\""), Contacts.NONE);
        assertEquals(1, cancelled.size());
        assertEquals(NORA, cancelled.get(0).recipientId());
        assertEquals("Rencontre annulée", cancelled.get(0).title());
    }

    @Test
    void lesRappelsPrevientLesDeuxParties_saufSiLEleveAChangeDeProfesseur() throws Exception {
        String reminder = "{" + common(null) + """
                ,"meetingId":"%s","startsAt":"2026-12-23T17:00:00Z","durationMinutes":45,"reminder":"day","hasLink":true}"""
                .formatted(MEETING);
        List<Avis> avis = avis("learning.meeting_reminder", reminder, new Contacts(WEBER, null));
        assertEquals(2, avis.size());
        assertEquals("meeting_reminder_day", avis.get(0).kind());
        assertEquals("Rencontre en visio demain à 18 h", avis.get(0).title());
        assertEquals("Avec M. Weber · 45 min. « Rejoindre la rencontre » ouvre la visio.", avis.get(0).body());
        List<Avis> soon = avis("learning.meeting_reminder", reminder.replace("\"day\"", "\"soon\"").replace("true}", "false}"),
                Contacts.NONE);
        assertEquals("Votre rencontre commence dans 15 minutes", soon.get(1).title());
        assertEquals("Avec Nora L. à 18 h · 45 min. Ajoutez le lien de la visio.", soon.get(1).body());
        assertTrue(avis("learning.meeting_reminder", reminder, new Contacts(OTHER, null)).isEmpty());
    }

    @Test
    void leCompteRenduPrevientLEleve_uneSerieArreteeParUnChangementDeProfesseurNon() throws Exception {
        String reported = "{" + common(WEBER) + """
                ,"meetingId":"%s","startsAt":"2026-12-21T17:00:00Z","durationMinutes":45,"attendance":"held","hasReport":true,
                 "first":true}""".formatted(MEETING);
        List<Avis> avis = avis("learning.meeting_reported", reported, Contacts.NONE);
        assertEquals(1, avis.size());
        assertEquals("Compte rendu de votre rencontre", avis.get(0).title());
        assertEquals("Rencontre du lundi 21 décembre à 18 h : lisez le compte rendu de M. Weber.", avis.get(0).body());
        // Présence corrigée sans compte rendu : pas de second avis.
        assertTrue(avis("learning.meeting_reported", reported.replace("\"hasReport\":true", "\"hasReport\":false")
                .replace("\"first\":true", "\"first\":false"), Contacts.NONE).isEmpty());
        assertTrue(avis("learning.meeting_series_stopped", "{" + common(null) + ",\"cause\":\"teacher_changed\"}",
                Contacts.NONE).isEmpty());
        List<Avis> stopped = avis("learning.meeting_series_stopped", "{" + common(NORA)
                + ",\"cause\":\"learner\",\"hasReason\":false,\"wasProposed\":true}", Contacts.NONE);
        assertEquals("Proposition de rencontres déclinée", stopped.get(0).title());
        assertEquals(WEBER, stopped.get(0).recipientId());
    }

    @Test
    void lesHeuresSontLuesALHeureDeParis() {
        assertEquals("18 h", MeetingNotices.clock("18:00"));
        assertEquals("9 h 05", MeetingNotices.clock("09:05"));
        assertNull(MeetingNotices.clock("bientôt"));
        assertEquals("lundi 4 janvier à 18 h", MeetingNotices.moment("2027-01-04T17:00:00Z"));
        assertEquals("mardi 6 avril à 18 h 30", MeetingNotices.moment("2027-04-06T16:30:00Z"));
        assertTrue(ExchangeRules.AVIS_KINDS.contains("meeting"));
    }
}
