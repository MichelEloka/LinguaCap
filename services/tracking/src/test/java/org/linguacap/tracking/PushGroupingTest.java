package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.tracking.PushRules.Burst;
import org.linguacap.tracking.PushRules.Grouped;
import org.linguacap.tracking.PushRules.Item;

/**
 * EVO-135 : présence (connecté = ouvert et utilisé depuis moins de 2 minutes), rafales (envois rapprochés résumés et
 * remplacés en silence, lien du bon écran), éléments sans avis et « À traiter » annoncés sur l'appareil.
 */
class PushGroupingTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final OffsetDateTime NOW = OffsetDateTime.parse("2026-12-28T10:00:00Z");
    private static final UUID A = UUID.fromString("7d1f3c5a-2b4e-4f60-8a1b-9c0d2e3f4a5b");
    private static final UUID B = UUID.fromString("11111111-2222-4333-8444-555555555555");

    private static Item avis(UUID id, String title, String link) {
        return PushRules.notification(id, "contract_proposed", title, "Texte", link);
    }

    @Test
    void connecteSeulementSiOuvertEtUtiliseDepuisMoinsDeDeuxMinutes() {
        assertTrue(PushRules.connected(true, NOW.minusSeconds(40), NOW.minusSeconds(90), NOW));
        assertFalse(PushRules.connected(true, NOW.minusSeconds(40), NOW.minusSeconds(130), NOW), "Inactif depuis 2 min");
        assertFalse(PushRules.connected(true, NOW.minusSeconds(160), NOW.minusSeconds(20), NOW), "Plus de battement");
        assertFalse(PushRules.connected(false, NOW.minusSeconds(5), NOW.minusSeconds(5), NOW), "Onglet fermé, arrière-plan");
        assertFalse(PushRules.connected(true, NOW, null, NOW), "Jamais actif");
    }

    @Test
    void unAvisSeulGardeSonTitreEtSonLien() {
        Grouped grouped = PushRules.group(List.of(avis(A, "Nouveau contrat", "/espace/contrat")), null, NOW);
        assertEquals("Nouveau contrat", grouped.payload().title());
        assertEquals("/espace/contrat", grouped.payload().link());
        assertTrue(grouped.payload().renotify());
        assertEquals(1, grouped.burst().items());
        assertNull(PushRules.group(List.of(), null, NOW));
    }

    @Test
    void desEnvoisRapprochesFontUneRafaleResumeeEtSilencieuse() {
        Grouped first = PushRules.group(List.of(avis(A, "Contrat proposé", "/espace/contrat")), null, NOW);
        Grouped second = PushRules.group(List.of(avis(B, "Planning mis à jour", "/espace/planning")), first.burst(),
                NOW.plusSeconds(40));
        assertEquals("2 nouvelles notifications", second.payload().title());
        assertEquals("Planning mis à jour · Contrat proposé", second.payload().body());
        assertEquals(first.payload().tag(), second.payload().tag(), "Même rafale : la notification est remplacée");
        assertFalse(second.payload().renotify(), "Sans sonner de nouveau");
        assertEquals("/espace/notifications", second.payload().link(), "Plusieurs écrans : la liste des avis");
        assertEquals(first.burst().startedAt(), second.burst().startedAt());

        // Une rafale continue : chaque envoi la prolonge ; au-delà de 2 minutes sans envoi, une nouvelle commence.
        Grouped third = PushRules.group(List.of(avis(A, "Mission corrigée", "/espace/missions")), second.burst(),
                NOW.plusSeconds(150));
        assertEquals("3 nouvelles notifications", third.payload().title());
        assertTrue(third.payload().body().startsWith("Mission corrigée · Planning mis à jour"));
        Grouped fresh = PushRules.group(List.of(avis(B, "Séance du jour", "/espace")), third.burst(), NOW.plusMinutes(10));
        assertEquals("Séance du jour", fresh.payload().title());
        assertTrue(fresh.payload().renotify());
        assertFalse(fresh.payload().tag().equals(first.payload().tag()));
    }

    @Test
    void plusieursElementsDuMemeEcranOuvrentCetEcran() {
        Grouped messages = PushRules.group(List.of(PushRules.message(A, "teacher", true, "Mme Weber"),
                PushRules.message(B, "team", true, null)), null, NOW);
        assertEquals("2 nouveaux messages", messages.payload().title());
        assertEquals("/espace/messages", messages.payload().link());
        Grouped questions = PushRules.group(List.of(PushRules.direct(1, "Réponse à votre question", "", "/espace/questions"),
                PushRules.direct(2, "Réponse à votre question", "", "/espace/questions")), null, NOW);
        assertEquals("/espace/questions", questions.payload().link());
        assertTrue(questions.payload().urgent());
        Burst many = new Burst(NOW.minusSeconds(30), NOW.minusSeconds(10), 7, List.of("Un", "Deux", "Trois"));
        Grouped long_ = PushRules.group(List.of(avis(A, "Quatre", "/espace")), many, NOW);
        assertEquals("8 nouvelles notifications", long_.payload().title());
        assertEquals("Quatre · Trois · Deux · et 5 autres", long_.payload().body());
        assertEquals(3, long_.burst().titles().size());
    }

    @Test
    void leRemplacementSilencieuxPartDansLeContenu() throws Exception {
        Grouped first = PushRules.group(List.of(avis(A, "Contrat", "/espace/contrat")), null, NOW);
        JsonNode sounding = JSON.readTree(PushRules.json(first.payload()));
        assertTrue(sounding.path("renotify").isMissingNode(), "Premier envoi : le service worker sonne");
        Grouped second = PushRules.group(List.of(avis(B, "Planning", "/espace/planning")), first.burst(), NOW.plusSeconds(5));
        assertFalse(JSON.readTree(PushRules.json(second.payload())).path("renotify").asBoolean(true));
    }

    @Test
    void lesATraiterSansAvisSontAnnonces() {
        assertTrue(PushRules.todo("identity.signup_verified", null).get(0).admins());
        assertEquals("/espace/utilisateurs?onglet=demandes",
                PushRules.todo("identity.invitation_review_requested", null).get(0).link());
        JsonNode data = JSON.createObjectNode().put("teacherId", A.toString()).put("learnerId", B.toString());
        PushRules.Todo request = PushRules.todo("identity.teacher_request_created", data).get(0);
        assertEquals(A, request.recipient());
        assertFalse(request.admins());
        assertEquals("/espace/demandes", request.link());
        assertTrue(PushRules.todo("identity.teacher_request_created", JSON.createObjectNode()).isEmpty());
        assertTrue(PushRules.todo("learning.plan_validated", data).isEmpty(), "Un avis existe déjà : rien de plus");
    }
}
