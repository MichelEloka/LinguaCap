package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.tracking.NotificationFeed.Avis;

/**
 * EVO-143 côté Suivi : semaine de l'avis du lundi (à partir de 9 h, heure de Paris, rattrapage jusqu'au dimanche),
 * identifiant de source fixe par professeur et par semaine, texte sans nom d'élève, lecture de la réponse d'Apprentissage.
 */
class MeetingWeeklyTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final UUID WEBER = UUID.fromString("44444444-4444-4444-8444-444444444444");
    private static final UUID BRAUN = UUID.fromString("55555555-5555-4555-8555-555555555555");
    /** Lundi 11 janvier 2027. */
    private static final LocalDate MONDAY = LocalDate.of(2027, 1, 11);

    @Test
    void lAvisEstDuLeLundiAPartirDe9HeuresDeParisPuisRattrapeJusquAuDimanche() {
        // Heure d'hiver : 9 h à Paris, c'est 8 h UTC.
        assertNull(MeetingNotices.weekOf(OffsetDateTime.parse("2027-01-11T07:59:00Z")), "lundi 8 h 59 à Paris");
        assertEquals(MONDAY, MeetingNotices.weekOf(OffsetDateTime.parse("2027-01-11T08:00:00Z")), "lundi 9 h à Paris");
        assertEquals(MONDAY, MeetingNotices.weekOf(OffsetDateTime.parse("2027-01-11T09:00:00+01:00")));
        // Passage manqué : rattrapé le mardi, et jusqu'au dimanche soir.
        assertEquals(MONDAY, MeetingNotices.weekOf(OffsetDateTime.parse("2027-01-12T15:00:00+01:00")));
        assertEquals(MONDAY, MeetingNotices.weekOf(OffsetDateTime.parse("2027-01-17T23:59:00+01:00")));
        // Dimanche 23 h 30 UTC, c'est déjà lundi 0 h 30 à Paris : avant 9 h, rien (ni l'ancienne semaine, ni la nouvelle).
        assertNull(MeetingNotices.weekOf(OffsetDateTime.parse("2027-01-17T23:30:00Z")));
        assertEquals(LocalDate.of(2027, 1, 18), MeetingNotices.weekOf(OffsetDateTime.parse("2027-01-18T08:00:00Z")));
        // Heure d'été : 9 h à Paris, c'est 7 h UTC (lundi 5 avril 2027).
        assertNull(MeetingNotices.weekOf(OffsetDateTime.parse("2027-04-05T06:59:00Z")));
        assertEquals(LocalDate.of(2027, 4, 5), MeetingNotices.weekOf(OffsetDateTime.parse("2027-04-05T07:00:00Z")));
        // Semaine du changement d'heure (dimanche 28 mars 2027) : le lundi 22 mars reste la semaine.
        assertEquals(LocalDate.of(2027, 3, 22), MeetingNotices.weekOf(OffsetDateTime.parse("2027-03-28T12:00:00Z")));
    }

    @Test
    void uneSourceParProfesseurEtParSemaine() {
        UUID first = MeetingNotices.weeklySource(WEBER, MONDAY);
        assertEquals(first, MeetingNotices.weeklySource(WEBER, MONDAY), "rejouée, la même source : aucun doublon");
        assertNotEquals(first, MeetingNotices.weeklySource(WEBER, MONDAY.plusWeeks(1)));
        assertNotEquals(first, MeetingNotices.weeklySource(BRAUN, MONDAY));
    }

    @Test
    void lAvisDonneLeNombreDElevesSansJamaisLesNommer() {
        assertNull(MeetingNotices.weekly(WEBER, 0), "aucun élève concerné : aucun avis");
        assertNull(MeetingNotices.weekly(null, 2));
        Avis one = MeetingNotices.weekly(WEBER, 1);
        assertEquals("1 élève sans rencontre prévue cette semaine", one.title());
        assertTrue(one.body().contains("votre élève"), one.body());
        Avis three = MeetingNotices.weekly(WEBER, 3);
        assertEquals(WEBER, three.recipientId());
        assertEquals("3 élèves sans rencontre prévue cette semaine", three.title());
        assertEquals("Une courte visio chaque semaine aide vos élèves à garder le rythme. Recommandée, jamais obligatoire : "
                + "programmez-la depuis vos rencontres.", three.body());
        assertEquals("/espace/rencontres", three.link(), "agenda des rencontres du professeur");
        assertNull(three.learnerId(), "aucun élève rattaché à l'avis");
        // Catégorie « meeting » (masquable comme les autres avis des rencontres).
        assertEquals("meeting_week", three.kind());
        assertEquals(MeetingNotices.CATEGORY, three.kind().split("_")[0]);
        assertTrue(three.title().length() <= 120 && three.body().length() <= 300);
        assertTrue(three.body().contains("jamais obligatoire"), "recommandées, jamais obligatoires");
        assertFalse(three.title().matches(".*[A-Z][a-z]+ [A-Z].*"), "aucun nom dans le titre");
    }

    @Test
    void laReponseDApprentissageDonneLeCompteOuUnNouvelEssai() throws Exception {
        assertEquals(2, LearningMeetings.weeklyCount(200, JSON.readTree("{\"learners\":[{},{}],\"accompanied\":4}")));
        assertEquals(0, LearningMeetings.weeklyCount(200, JSON.readTree("{\"learners\":[],\"accompanied\":4}")));
        // Compte qui n'est plus professeur : vérifié sans avis.
        assertEquals(0, LearningMeetings.weeklyCount(403, JSON.readTree("{\"message\":\"…\"}")));
        assertEquals(0, LearningMeetings.weeklyCount(401, null));
        // Route absente (Apprentissage pas encore déployé), réponse illisible, service indisponible : nouvel essai.
        assertEquals(-1, LearningMeetings.weeklyCount(404, null));
        assertEquals(-1, LearningMeetings.weeklyCount(200, JSON.readTree("{}")));
        assertEquals(-1, LearningMeetings.weeklyCount(503, null));
    }
}
