package org.linguacap.identity;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.OffsetDateTime;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** Courriels transactionnels (4) : textes en français, valeurs échappées, aucun envoi sans RESEND_API_KEY. */
class MailerTest {
    private static final String APP = "https://linguacap.example.org";

    @Test
    void sansCleAucunEnvoiNiAccesALaBase() {
        Mailer mailer = new Mailer();
        mailer.resendKey = Optional.empty();
        mailer.from = Optional.empty();
        mailer.siteUrl = Optional.empty();
        // db est nul : la base n'est pas lue quand la clé manque.
        assertFalse(mailer.send(Mailer.Kind.SIGNUP_APPROVED, UUID.randomUUID(), "lea@example.org",
                Map.of("role", "learner"), true));
        mailer.resendKey = Optional.of("re_test");
        assertFalse(mailer.send(Mailer.Kind.DELETION_DONE, UUID.randomUUID(), "pas-une-adresse", Map.of(), false));
    }

    @Test
    void lesQuatreMessagesSontComposes() {
        Mailer.Message learner = Mailer.compose(Mailer.Kind.SIGNUP_APPROVED, Map.of("role", "learner"), APP);
        assertEquals("Votre compte LinguaCap est ouvert", learner.subject());
        assertTrue(learner.text().contains("choix de votre objectif"));
        assertTrue(learner.text().contains(APP + "/connexion"));
        Mailer.Message teacher = Mailer.compose(Mailer.Kind.SIGNUP_APPROVED, Map.of("role", "teacher"), APP);
        assertTrue(teacher.text().contains("espace professeur"));

        Mailer.Message rejected = Mailer.compose(Mailer.Kind.SIGNUP_REJECTED, Map.of("message", "Revenez <bientôt> & merci"), APP);
        assertTrue(rejected.text().contains("« Revenez <bientôt> & merci »"));
        assertTrue(rejected.html().contains("Revenez &lt;bientôt&gt; &amp; merci"));
        assertFalse(rejected.html().contains("<bientôt>"));
        assertFalse(rejected.text().contains(APP), "aucun lien dans un refus");

        Mailer.Message self = Mailer.compose(Mailer.Kind.DELETION_SCHEDULED,
                Map.of("scheduledFor", "23 décembre 2026", "requestedBy", "self"), APP);
        assertTrue(self.text().contains("programmée pour le 23 décembre 2026"));
        assertTrue(self.text().contains("Annuler la suppression : " + APP + "/espace"));
        Mailer.Message admin = Mailer.compose(Mailer.Kind.DELETION_SCHEDULED,
                Map.of("scheduledFor", "23 décembre 2026", "requestedBy", "admin"), APP);
        assertTrue(admin.text().contains("L’administration de LinguaCap a programmé"));
        assertFalse(admin.text().contains("/espace"));

        Mailer.Message done = Mailer.compose(Mailer.Kind.DELETION_DONE, Map.of(), APP);
        assertTrue(done.text().contains("dernier que vous recevrez"));
        for (Mailer.Message message : new Mailer.Message[] {learner, teacher, rejected, self, admin, done}) {
            assertTrue(message.text().startsWith("Bonjour,\n\n"));
            assertTrue(message.html().startsWith("<!DOCTYPE html><html lang=\"fr\">"));
            assertFalse(message.text().contains("lea@example.org"));
        }
    }

    @Test
    void lesDatesEtLOrigineSontFormatees() {
        assertEquals("1er décembre 2026", Mailer.frenchDate(OffsetDateTime.parse("2026-11-30T23:30:00Z")));
        assertEquals("23 décembre 2026", Mailer.frenchDate(OffsetDateTime.parse("2026-12-23T08:00:00+01:00")));
        assertEquals("https://linguacap.emichfer.org", Mailer.appUrl("https://linguacap.emichfer.org/activer-compte"));
        assertEquals("http://localhost:5173", Mailer.appUrl(""));
        assertEquals("https://linguacap.emichfer.org", Mailer.appUrl("activer-compte"));
        assertEquals("&lt;a href=&quot;x&quot;&gt;l&#39;a&amp;b", Mailer.escape("<a href=\"x\">l'a&b"));
    }
}
