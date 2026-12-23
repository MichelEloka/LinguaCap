package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.tracking.PushRules.Item;
import org.linguacap.tracking.PushRules.Payload;

class PushRulesTest {
    private static final UUID A = UUID.fromString("a1000000-0000-4000-8000-000000000001");
    private static final UUID B = UUID.fromString("a1000000-0000-4000-8000-000000000002");
    private static final String DEVICE_KEY =
            "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4";

    @Test
    void messagesEtAvisPartentEnPrioritéHauteLesRappelsNon() {
        assertTrue(PushRules.message(A, "teacher", true, "Mme Weber").urgent());
        assertTrue(PushRules.notification(A, "contract_proposed", "Contrat", "", "/espace/contrat").urgent());
        assertFalse(PushRules.notification(A, "reminder_session", "Séance", "", "/espace").urgent());
        Item reminder = PushRules.notification(A, "reminder_cards", "Cartes", "", "/espace/cartes");
        assertFalse(PushRules.payload(List.of(reminder)).urgent());
        assertTrue(PushRules.payload(List.of(reminder, PushRules.message(B, "team", true, null))).urgent(),
                "Un résumé est urgent dès qu’un élément l’est");
    }

    @Test
    void unMotifOuUneRéponseDeLÉquipeNePartJamaisSurLAppareil() {
        Item refused = PushRules.notification(A, "teacher_application_refused",
                "Votre demande pour devenir professeur n’a pas été acceptée", "Motif : profil incomplet. Vous restez élève.",
                "/espace/profil");
        assertEquals("Ouvrez LinguaKlar pour lire le motif.", refused.body());
        assertEquals("Votre demande pour devenir professeur n’a pas été acceptée", refused.title());
        for (String kind : List.of("teacher_certificate_refused", "report_answered", "report_resolved", "feedback_answered",
                "feedback_handled")) {
            Item item = PushRules.notification(A, kind, "Titre", "Texte écrit par l’équipe", "/espace");
            assertFalse(item.body().contains("équipe") && item.body().contains("écrit"), kind);
            assertTrue(item.body().startsWith("Ouvrez LinguaKlar"), kind);
        }
        assertEquals("Texte", PushRules.notification(A, "class_added", "Titre", "Texte", "/espace").body());
    }

    @Test
    void unSeulÉlémentPartTelQuel() {
        Item avis = new Item(A, "Votre séance du jour vous attend", "À faire avant 20 h.", "/espace/seance/x", false, false);
        Payload payload = PushRules.payload(List.of(avis));
        assertEquals("Votre séance du jour vous attend", payload.title());
        assertEquals("À faire avant 20 h.", payload.body());
        assertEquals("/espace/seance/x", payload.link());
        assertEquals("lc-" + A, payload.tag());
        assertEquals("/espace/notifications", PushRules.payload(List.of(new Item(A, "Avis", null, null, false, true))).link());
        assertNull(PushRules.payload(List.of()));
    }

    @Test
    void plusieursÉlémentsDonnentUnRésumé() {
        Item first = new Item(A, "Votre contrat attend votre réponse", "", "/espace/contrat", false, true);
        Item second = PushRules.message(B, "teacher", true, "Mme Weber");
        Payload mixed = PushRules.payload(List.of(first, second));
        assertEquals("2 nouvelles notifications", mixed.title());
        assertEquals("Nouveau message de Mme Weber · Votre contrat attend votre réponse", mixed.body(), "Le plus récent d’abord");
        assertEquals("/espace/notifications", mixed.link());
        assertEquals("lc-summary", mixed.tag());

        List<Item> messages = List.of(PushRules.message(A, "teacher", false, "Léa"), PushRules.message(B, "teacher", false, "Marc"),
                PushRules.message(A, "team", false, "Nora"), PushRules.message(B, "reviewer", false, "Paul"),
                PushRules.message(A, "teacher", false, "Ana"));
        Payload many = PushRules.payload(messages);
        assertEquals("5 nouveaux messages", many.title());
        assertEquals("/espace/messages", many.link());
        assertTrue(many.body().endsWith(" · et 2 autres"), many.body());
        assertTrue(many.body().startsWith("Nouveau message d’Ana"), many.body());
    }

    @Test
    void unMessageNeMontreJamaisSonTexte() {
        Item fromTeacher = PushRules.message(A, "teacher", true, "Mme Weber");
        assertEquals("Nouveau message de Mme Weber", fromTeacher.title());
        assertEquals("Ouvrez vos messages pour le lire et répondre.", fromTeacher.body());
        assertEquals("/espace/messages", fromTeacher.link());
        assertTrue(fromTeacher.message());
        assertEquals("Nouveau message de l’équipe LinguaKlar", PushRules.message(A, "team", true, "Admin Martin").title());
        assertEquals("Nouveau message de votre correcteur", PushRules.message(A, "reviewer", true, null).title());
        assertEquals("Nouveau message d’un proche", PushRules.message(A, "follower", true, " ").title());
        assertEquals("Nouveau message d’un élève", PushRules.message(A, "teacher", false, null).title());
        assertEquals("Nouveau message d’Ana", PushRules.message(A, "teacher", false, "Ana").title());
        assertTrue(PushRules.message(A, "teacher", true, "N".repeat(200)).title().length() <= 120);
    }

    @Test
    void unMessageOuvreSaConversation() {
        UUID owner = UUID.fromString("7d1f3c5a-2b4e-4f60-8a1b-9c0d2e3f4a5b");
        UUID follower = UUID.fromString("51111111-2222-4333-8444-555555555555");
        assertEquals("/espace/messages?fil=" + owner + "/team", PushRules.threadLink(owner, "team", null),
                "Message de l’équipe à un professeur, un suiveur ou un élève (EVO-144)");
        assertEquals("/espace/messages?fil=" + owner + "/follower/" + follower,
                PushRules.threadLink(owner, "follower", follower));
        assertEquals("/espace/messages", PushRules.threadLink(owner, "follower", null), "Suiveur inconnu : la liste");
        assertEquals("/espace/messages", PushRules.threadLink(null, "team", null));
        Item fromTeam = PushRules.message(A, "team", true, "Admin Martin", PushRules.threadLink(owner, "team", null));
        assertEquals("Nouveau message de l’équipe LinguaKlar", fromTeam.title(), "Jamais le nom de l’administrateur");
        assertEquals("/espace/messages?fil=" + owner + "/team", fromTeam.link());
        assertEquals("Nouveau message de Mme Weber", PushRules.message(A, "team", false, "Mme Weber", null).title(),
                "Un professeur répond à l’équipe : son nom aux administrateurs");
    }

    @Test
    void leContenuEstUnJsonCourt() throws Exception {
        Payload payload = new Payload("Titre « é »", "Corps", "/espace/messages", "lc-summary", true);
        JsonNode json = new ObjectMapper().readTree(PushRules.json(payload));
        assertEquals("Titre « é »", json.path("title").asText());
        assertEquals("/espace/messages", json.path("link").asText());
        assertEquals("lc-summary", json.path("tag").asText());
        assertTrue(json.path("urgent").isMissingNode(), "La priorité part en en-tête, pas dans le contenu");
        Item longest = new Item(A, "T".repeat(120), "B".repeat(300), "/espace/" + "x".repeat(200), false, true);
        assertTrue(PushRules.json(PushRules.payload(List.of(longest, longest, longest, longest))).length < WebPush.MAX_PAYLOAD);
        assertTrue(PushRules.json(PushRules.payload(List.of(longest))).length < WebPush.MAX_PAYLOAD);
    }

    @Test
    void unAbonnementEstVérifiéAvantDÊtreGardé() {
        Pushes.Subscription saved = Pushes.validated("https://fcm.googleapis.com/fcm/send/abc", DEVICE_KEY + "=",
                "BTBZMqHH6r4Tts7J_aSIgg==");
        assertEquals(DEVICE_KEY, saved.p256dh(), "Sans remplissage");
        assertEquals("BTBZMqHH6r4Tts7J_aSIgg", saved.auth());
        assertThrows(IllegalArgumentException.class,
                () -> Pushes.validated("https://evil.example/push", DEVICE_KEY, "BTBZMqHH6r4Tts7J_aSIgg"));
        assertThrows(IllegalArgumentException.class,
                () -> Pushes.validated("https://fcm.googleapis.com/fcm/send/abc", "AAAA", "BTBZMqHH6r4Tts7J_aSIgg"));
        assertThrows(IllegalArgumentException.class,
                () -> Pushes.validated("https://fcm.googleapis.com/fcm/send/abc", DEVICE_KEY, null));
        assertThrows(IllegalArgumentException.class, () -> Pushes.validated(null, DEVICE_KEY, "BTBZMqHH6r4Tts7J_aSIgg"));
    }
}
