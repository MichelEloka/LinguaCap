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
        assertEquals("Votre compte LinguaKlar est ouvert", learner.subject());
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
        assertTrue(admin.text().contains("L’administration de LinguaKlar a programmé"));
        assertFalse(admin.text().contains("/espace"));

        Mailer.Message done = Mailer.compose(Mailer.Kind.DELETION_DONE, Map.of(), APP);
        assertTrue(done.text().contains("dernier que vous recevrez"));
        for (Mailer.Message message : new Mailer.Message[] {learner, teacher, rejected, self, admin, done}) {
            assertTrue(message.text().startsWith("Bonjour,\n\n"));
            assertTrue(message.html().startsWith("<!DOCTYPE html><html lang=\"fr\">"));
            assertFalse(message.text().contains("lea@example.org"));
        }
    }

    /** EVO-117 : l'invitation d'une école montre son logo (ou son initiale) et son nom, « avec LinguaKlar », à sa couleur. */
    @Test
    void lInvitationDUneEcoleEstASonImage() {
        String link = "https://projet.supabase.co/auth/v1/verify?token=abc&type=invite";
        Mailer.Message withLogo = Mailer.compose(Mailer.Kind.INVITATION, Map.of("link", link, "school", "Lycée <Rabelais>",
                "schoolLogo", "https://cdn.example.org/logo.png", "schoolColor", "marine"), APP);
        assertEquals("« Lycée <Rabelais> » vous invite sur LinguaKlar", withLogo.subject());
        assertTrue(withLogo.text().startsWith("« Lycée <Rabelais> » avec LinguaKlar\n\n"));
        assertTrue(withLogo.html().contains("src=\"https://cdn.example.org/logo.png\" alt=\"Lycée &lt;Rabelais&gt;\""),
                "logo de l’école en tête");
        assertTrue(withLogo.html().contains("avec <img src=\"" + APP + "/brand/linguaklar-wordmark.png\""));
        assertTrue(withLogo.html().contains("background:#1d4f8b"), "bouton à la couleur de l’école");
        assertFalse(withLogo.html().contains("<Rabelais>"));

        // Sans logo ni couleur réglée : initiale de l'école sur le vert de LinguaKlar ; logo non https ignoré.
        Mailer.Message withoutLogo = Mailer.compose(Mailer.Kind.SCHOOL_TEACHER_ACCOUNT, Map.of("link", link,
                "school", "école des Tilleuls", "schoolLogo", "javascript:alert(1)"), APP);
        assertTrue(withoutLogo.html().contains(">É</span>"), "initiale à la place du logo");
        assertFalse(withoutLogo.html().contains("javascript:"));
        assertTrue(withoutLogo.html().contains("background:#1f5b47"));
        assertTrue(withoutLogo.text().contains("dès que l’équipe LinguaKlar aura validé votre compte"));

        // Message sans école : en-tête LinguaKlar habituel ; une école ne s'affiche jamais sur un autre message.
        Mailer.Message other = Mailer.compose(Mailer.Kind.SIGNUP_APPROVED, Map.of("school", "Lycée Rabelais"), APP);
        assertFalse(other.html().contains("Lycée Rabelais"));
        assertTrue(other.html().contains("src=\"" + APP + "/brand/linguaklar-wordmark.png\" alt=\"LinguaKlar\""));
    }

    @Test
    void lesLiensDAuthentificationSontComposes() {
        String link = "https://projet.supabase.co/auth/v1/verify?token=abc&type=invite&redirect_to=x";
        Mailer.Message invitation = Mailer.compose(Mailer.Kind.INVITATION, Map.of("link", link, "name", "Léa <Durand>"), APP);
        assertEquals("Votre invitation à LinguaKlar", invitation.subject());
        assertTrue(invitation.text().startsWith("Bonjour Léa <Durand>,\n\n"));
        assertTrue(invitation.text().contains("Activer mon compte : " + link));
        assertTrue(invitation.html().contains("href=\"" + link.replace("&", "&amp;") + "\""));
        assertTrue(invitation.html().contains("Bonjour Léa &lt;Durand&gt;,"));
        assertFalse(invitation.html().contains("<Durand>"));
        assertTrue(invitation.html().contains("src=\"" + APP + "/brand/linguaklar-wordmark.png\""), "logo complet en tête");
        assertTrue(invitation.html().contains("#1f5b47"), "bouton à l’accent de la charte");

        Mailer.Message signup = Mailer.compose(Mailer.Kind.SIGNUP_CONFIRMATION, Map.of("link", link), APP);
        assertTrue(signup.text().startsWith("Bonjour,\n\n"));
        assertTrue(signup.text().contains("Confirmer mon adresse : " + link));
        assertTrue(signup.text().contains("Ignorez ce message"));
        Mailer.Message follower = Mailer.compose(Mailer.Kind.FOLLOWER_INVITATION, Map.of("link", link), APP);
        assertTrue(follower.text().contains("suivre ses progrès"));
        Mailer.Message password = Mailer.compose(Mailer.Kind.PASSWORD_SETUP, Map.of("link", link), APP);
        assertTrue(password.text().contains("Choisir mon mot de passe : " + link));
    }

    @Test
    void lesInvitationsDEcoleSontComposees() {
        // EVO-104 : compte ouvert par un principal, invitation d'un professeur inscrit et son rappel.
        String link = "https://projet.supabase.co/auth/v1/verify?token=abc&type=invite";
        Mailer.Message account = Mailer.compose(Mailer.Kind.SCHOOL_TEACHER_ACCOUNT,
                Map.of("link", link, "school", "École Goethe"), APP);
        assertEquals("« École Goethe » vous invite sur LinguaKlar", account.subject());
        assertTrue(account.text().contains("Activer mon compte : " + link));
        Mailer.Message invitation = Mailer.compose(Mailer.Kind.SCHOOL_TEACHER_INVITATION,
                Map.of("school", "École <Goethe>", "principal", "Anna"), APP);
        assertTrue(invitation.text().contains("Anna, principal de « École <Goethe> »"));
        assertTrue(invitation.text().contains("élèves que vous accompagnez rejoindront l’école"));
        assertTrue(invitation.html().contains(APP + "/espace/ecole"));
        assertFalse(invitation.html().contains("<Goethe>"));
        Mailer.Message reminder = Mailer.compose(Mailer.Kind.SCHOOL_TEACHER_REMINDER,
                Map.of("school", "École Goethe", "expiresAt", "30 décembre 2026"), APP);
        assertEquals("Rappel : « École Goethe » attend votre réponse", reminder.subject());
        assertTrue(reminder.text().contains("jusqu’au 30 décembre 2026"));
    }

    @Test
    void unLienNePartPasSansCleNiAdresseValide() {
        Mailer mailer = new Mailer();
        mailer.resendKey = Optional.empty();
        mailer.from = Optional.empty();
        mailer.siteUrl = Optional.empty();
        assertFalse(mailer.ready());
        assertFalse(mailer.sendLink(Mailer.Kind.INVITATION, "lea@example.org", Map.of("link", "https://x.example/l")));
        mailer.resendKey = Optional.of("re_test");
        assertTrue(mailer.ready());
        assertFalse(mailer.sendLink(Mailer.Kind.INVITATION, "pas-une-adresse", Map.of("link", "https://x.example/l")));
        assertFalse(mailer.sendLink(Mailer.Kind.INVITATION, "lea@example.org", Map.of()), "sans lien, rien ne part");
    }

    @Test
    void lesDatesEtLOrigineSontFormatees() {
        assertEquals("1er décembre 2026", Mailer.frenchDate(OffsetDateTime.parse("2026-11-30T23:30:00Z")));
        assertEquals("23 décembre 2026", Mailer.frenchDate(OffsetDateTime.parse("2026-12-23T08:00:00+01:00")));
        assertEquals("https://linguaklar.emichfer.org", Mailer.appUrl("https://linguaklar.emichfer.org/activer-compte"));
        assertEquals("http://localhost:5173", Mailer.appUrl(""));
        assertEquals("https://linguaklar.emichfer.org", Mailer.appUrl("activer-compte"));
        assertEquals("&lt;a href=&quot;x&quot;&gt;l&#39;a&amp;b", Mailer.escape("<a href=\"x\">l'a&b"));
    }
}
