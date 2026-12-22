package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.ws.rs.WebApplicationException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;
import org.linguacap.tracking.NotificationFeed.Avis;
import org.linguacap.tracking.NotificationFeed.Contacts;
import org.linguacap.tracking.NotificationFeed.Lookup;

/**
 * Avis, « À traiter » et journal des certificats et des professeurs certifiés (EVO-108 à EVO-111) : certificat
 * LinguaKlar délivré ou retiré, certificat externe vérifié ou refusé (avec le motif), demande « Devenir professeur »,
 * rappels et échéance du certificat des professeurs ; catégories certificate et teacher jamais masquables ; élève devenu
 * professeur annoncé à son ancien référent, à ses suiveurs et au principal, jamais à lui-même.
 */
class CertificationNotificationTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final UUID NORA = UUID.fromString("7d1f3c5a-2b4e-4f60-8a1b-9c0d2e3f4a5b");
    private static final UUID WEBER = UUID.fromString("11111111-2222-4333-8444-555555555555");
    private static final UUID CLAIRE = UUID.fromString("21111111-2222-4333-8444-555555555555");
    private static final UUID PRINCIPAL = UUID.fromString("31111111-2222-4333-8444-555555555555");
    private static final UUID ADMIN = UUID.fromString("41111111-2222-4333-8444-555555555555");
    private static final UUID CERTIFICATE = UUID.fromString("51111111-2222-4333-8444-555555555555");
    private static final String CODE = "LK-B1-7KQ4-M2XA";
    /** Lien d'un avis, tel que la base l'accepte (tracking.notifications.link). */
    private static final Pattern LINK = Pattern.compile("^/espace(/[A-Za-z0-9._?=&#/-]*)?$");

    private static final Lookup LOOKUP = new Lookup() {
        private final Map<UUID, String> names = Map.of(NORA, "Nora Lefèvre", WEBER, "Marie Weber", CLAIRE, "Claire Martin");

        @Override
        public String name(UUID id) {
            return names.get(id);
        }

        @Override
        public String title(UUID versionId, String activityId) {
            return null;
        }
    };

    private static TrackingSync.Event event(String type, UUID learner, ObjectNode data, UUID subject) {
        return new TrackingSync.Event(UUID.randomUUID(), type, OffsetDateTime.parse("2026-12-27T05:00:00Z"), learner, data,
                subject);
    }

    private static List<Avis> avis(String type, UUID learner, ObjectNode data) {
        return avis(type, learner, data, CERTIFICATE, Contacts.NONE);
    }

    private static List<Avis> avis(String type, UUID learner, ObjectNode data, UUID subject, Contacts contacts) {
        List<Avis> avis = NotificationFeed.avis(event(type, learner, data, subject), contacts, LOOKUP);
        for (Avis item : avis) {
            assertTrue(item.kind().matches("^[a-z_]{3,40}$"), item.kind());
            assertTrue(item.title().length() <= 120, item.title());
            assertTrue(item.body().length() <= 300, item.body());
            assertTrue(LINK.matcher(item.link()).matches(), item.link());
        }
        return avis;
    }

    private static ObjectNode issued(UUID teacher) {
        ObjectNode data = JSON.createObjectNode().put("certificateId", CERTIFICATE.toString()).put("code", CODE)
                .put("levelCode", "B1").put("holderId", NORA.toString()).put("examAttemptId", UUID.randomUUID().toString());
        if (teacher == null) data.putNull("teacherId");
        else data.put("teacherId", teacher.toString());
        return data;
    }

    private static ObjectNode external() {
        return JSON.createObjectNode().put("certificateId", CERTIFICATE.toString()).put("userId", WEBER.toString())
                .put("organization", "goethe").put("organizationLabel", "Goethe-Institut").put("levelCode", "B2")
                .put("by", ADMIN.toString());
    }

    @Test
    void lesCatégoriesDesCertificatsNeSeMasquentJamais() {
        assertFalse(ExchangeRules.AVIS_KINDS.contains("certificate"));
        assertFalse(ExchangeRules.AVIS_KINDS.contains("teacher"));
        assertThrows(WebApplicationException.class, () -> ExchangeRules.muted(List.of("certificate")));
        assertThrows(WebApplicationException.class, () -> ExchangeRules.muted(List.of("teacher")));
    }

    @Test
    void leCertificatDélivréEstAnnoncéAuTitulaireEtÀSonRéférent() {
        List<Avis> avis = avis("identity.certificate_issued", NORA, issued(WEBER));
        assertEquals(2, avis.size());
        Avis holder = avis.get(0);
        assertEquals(NORA, holder.recipientId());
        assertEquals("certificate_issued", holder.kind());
        assertEquals("Votre certificat LinguaKlar B1 est délivré", holder.title());
        assertTrue(holder.body().contains("Code de vérification : " + CODE), holder.body());
        assertEquals("/espace/profil?onglet=certificats", holder.link());
        assertEquals(NORA, holder.learnerId());
        Avis teacher = avis.get(1);
        assertEquals(WEBER, teacher.recipientId());
        assertEquals("certificate_issued", teacher.kind());
        assertEquals("Nora Lefèvre a obtenu le certificat LinguaKlar B1", teacher.title());
        assertEquals("/espace/eleves/" + NORA, teacher.link());

        List<Avis> alone = avis("identity.certificate_issued", NORA, issued(null));
        assertEquals(List.of(NORA), alone.stream().map(Avis::recipientId).toList(), "Élève autonome : lui seul");
        ObjectNode odd = issued(null).put("code", "<script>").put("levelCode", "Z9");
        Avis fallback = avis("identity.certificate_issued", NORA, odd).get(0);
        assertEquals("Votre certificat LinguaKlar est délivré", fallback.title());
        assertFalse(fallback.body().contains("<script>"), "Un code mal formé n'est jamais cité");
    }

    @Test
    void leRetraitEstAnnoncéAuTitulaireSansLeMotifNiLAuteur() {
        ObjectNode data = JSON.createObjectNode().put("certificateId", CERTIFICATE.toString()).put("code", CODE)
                .put("levelCode", "B1").put("holderId", NORA.toString()).put("by", ADMIN.toString());
        List<Avis> avis = avis("identity.certificate_revoked", NORA, data);
        assertEquals(1, avis.size());
        assertEquals(NORA, avis.get(0).recipientId());
        assertEquals("certificate_revoked", avis.get(0).kind());
        assertEquals("Votre certificat LinguaKlar B1 a été retiré", avis.get(0).title());
        assertTrue(avis.get(0).body().contains(CODE));
        // Titulaire devenu professeur : sans élève dans l'enveloppe, toujours prévenu.
        assertEquals(List.of(NORA), avis("identity.certificate_revoked", null, data).stream().map(Avis::recipientId).toList());
    }

    @Test
    void leCertificatExterneVérifiéOuRefuséEstAnnoncéAuProfesseur() {
        List<Avis> verified = avis("identity.language_certificate_verified", null, external().put("teachableUpTo", "B1"));
        assertEquals(1, verified.size());
        assertEquals(WEBER, verified.get(0).recipientId());
        assertEquals("teacher_certificate_verified", verified.get(0).kind());
        assertEquals("Votre certificat Goethe-Institut B2 est vérifié", verified.get(0).title());
        assertEquals("Vous pouvez enseigner jusqu’au niveau B1. Le scan a été effacé.", verified.get(0).body());
        assertEquals("/espace/profil?onglet=certificats", verified.get(0).link());
        assertNull(verified.get(0).learnerId());

        List<Avis> refused = avis("identity.language_certificate_refused", null,
                external().put("organization", "telc").put("organizationLabel", "").put("reason", "Numéro introuvable  sur\n"
                        + "le site de l’organisme"));
        assertEquals(1, refused.size());
        assertEquals("teacher_certificate_refused", refused.get(0).kind());
        assertEquals("Votre certificat telc B2 n’a pas été accepté", refused.get(0).title());
        assertTrue(refused.get(0).body().startsWith("Motif : Numéro introuvable sur le site de l’organisme. "),
                refused.get(0).body());
        String longReason = "x".repeat(500);
        Avis truncated = avis("identity.language_certificate_refused", null, external().put("reason", longReason)).get(0);
        assertTrue(truncated.body().contains("…"), "Motif long tronqué");

        // Jamais à l'auteur de la décision.
        ObjectNode self = external().put("by", WEBER.toString());
        assertEquals(List.of(), avis("identity.language_certificate_verified", null, self));
        // Dépôt et retrait : aucun avis (l'administration les voit dans « À traiter »).
        assertEquals(List.of(), avis("identity.language_certificate_submitted", null, external()));
        assertEquals(List.of(), avis("identity.language_certificate_withdrawn", null, external()));
        assertEquals("de langue C1", NotificationFeed.external(JSON.createObjectNode().put("organization", "other"), "C1"));
    }

    @Test
    void laDemandeDevenirProfesseurEstAnnoncéeÀSonAuteur() {
        ObjectNode approved = JSON.createObjectNode().put("applicationId", UUID.randomUUID().toString())
                .put("userId", NORA.toString()).put("by", ADMIN.toString());
        List<Avis> yes = avis("identity.teacher_application_approved", NORA, approved);
        assertEquals(1, yes.size());
        assertEquals(NORA, yes.get(0).recipientId());
        assertEquals("teacher_application_approved", yes.get(0).kind());
        assertEquals("Vous êtes désormais professeur sur LinguaKlar", yes.get(0).title());
        assertEquals("/espace/profil", yes.get(0).link());

        List<Avis> no = avis("identity.teacher_application_refused", NORA, approved.deepCopy()
                .put("reason", "Présentation trop courte"));
        assertEquals("teacher_application_refused", no.get(0).kind());
        assertTrue(no.get(0).body().startsWith("Motif : Présentation trop courte. "), no.get(0).body());
        assertEquals(List.of(), avis("identity.teacher_application_submitted", NORA,
                JSON.createObjectNode().put("userId", NORA.toString()).put("levelCode", "B1")));
    }

    @Test
    void lesRappelsDuCertificatDesProfesseursCitentLÉchéance() {
        ObjectNode fresh = JSON.createObjectNode().put("teacherId", WEBER.toString()).put("day", 0).putNull("deadline")
                .putNull("daysLeft");
        List<Avis> created = avis("identity.teacher_certificate_required", null, fresh, WEBER, Contacts.NONE);
        assertEquals(1, created.size());
        assertEquals(WEBER, created.get(0).recipientId());
        assertEquals("teacher_certificate_required", created.get(0).kind());
        assertEquals("Ajoutez votre certificat de langue", created.get(0).title());
        assertTrue(created.get(0).body().contains("B1 au moins"), created.get(0).body());

        ObjectNode dated = JSON.createObjectNode().put("teacherId", WEBER.toString()).put("day", 7)
                .put("deadline", "2027-01-20T10:00:00Z").put("daysLeft", 23);
        Avis reminder = avis("identity.teacher_certificate_required", null, dated, WEBER, Contacts.NONE).get(0);
        assertEquals("Il vous reste 23 jours pour ajouter votre certificat de langue", reminder.title());
        assertTrue(reminder.body().contains("d’ici le 20 janvier 2027"), reminder.body());
        assertTrue(reminder.body().contains("garderez vos élèves actuels"), reminder.body());
        // Ce qu'Identités envoie réellement : le jour seul (AAAA-MM-JJ, jour de Paris).
        Avis asSent = avis("identity.teacher_certificate_required", null, dated.deepCopy().put("deadline", "2027-01-20"),
                WEBER, Contacts.NONE).get(0);
        assertTrue(asSent.body().contains("d’ici le 20 janvier 2027"), asSent.body());
        assertEquals("Il vous reste 1 jour pour ajouter votre certificat de langue",
                avis("identity.teacher_certificate_required", null, dated.deepCopy().put("daysLeft", 1), WEBER,
                        Contacts.NONE).get(0).title());

        ObjectNode expired = JSON.createObjectNode().put("teacherId", WEBER.toString())
                .put("deadline", "2027-01-20T10:00:00Z");
        Avis late = avis("identity.teacher_certificate_expired", null, expired, WEBER, Contacts.NONE).get(0);
        assertEquals("teacher_certificate_expired", late.kind());
        assertEquals("Le délai pour ajouter votre certificat de langue est passé", late.title());
        assertTrue(late.body().contains("gardez vos élèves actuels"), late.body());
    }

    @Test
    void lÉlèveDevenuProfesseurEstAnnoncéÀSonÉquipeJamaisÀLuiMême() {
        ObjectNode ended = JSON.createObjectNode().putNull("teacherId").put("previousTeacherId", WEBER.toString())
                .put("source", "became_teacher").put("by", ADMIN.toString());
        List<Avis> referent = avis("identity.teacher_assigned", NORA, ended, NORA, Contacts.NONE);
        assertEquals(List.of(WEBER), referent.stream().map(Avis::recipientId).toList());
        assertEquals("Nora Lefèvre est devenu professeur : votre accompagnement prend fin", referent.get(0).title());

        ObjectNode unlinked = JSON.createObjectNode().put("linkId", UUID.randomUUID().toString())
                .put("learnerId", NORA.toString()).put("followerId", CLAIRE.toString()).put("relation", "parent")
                .put("imposed", false).put("actorRole", "admin").put("actorId", ADMIN.toString())
                .put("reason", "became_teacher").put("previousStatus", "active");
        List<Avis> follower = avis("identity.follower_unlinked", NORA, unlinked, NORA, Contacts.NONE);
        assertEquals(List.of(CLAIRE), follower.stream().map(Avis::recipientId).toList());
        assertEquals("follow_unlinked", follower.get(0).kind());
        assertEquals("Nora Lefèvre est devenu professeur", follower.get(0).title());

        ObjectNode left = JSON.createObjectNode().put("schoolId", UUID.randomUUID().toString()).put("by", ADMIN.toString())
                .put("memberId", NORA.toString()).put("role", "learner").put("reason", "became_teacher")
                .put("schoolName", "École Goethe").put("principalId", PRINCIPAL.toString());
        List<Avis> principal = avis("identity.school_member_left", null, left, NORA, Contacts.NONE);
        assertEquals(List.of(PRINCIPAL), principal.stream().map(Avis::recipientId).toList());
        assertEquals("school_learner_left", principal.get(0).kind());
        assertEquals("Nora Lefèvre a quitté l’école", principal.get(0).title());
        assertTrue(principal.get(0).body().contains("devenu professeur"), principal.get(0).body());
    }

    // ---- Exemption du certificat et titre de professeur (EVO-142) ----

    @Test
    void leProfesseurExempteOuDontLExemptionEstRetireeEstPrevenuSansLeMotif() {
        ObjectNode exempted = JSON.createObjectNode().put("exemptionId", UUID.randomUUID().toString())
                .put("teacherId", WEBER.toString()).put("levelCode", "B1").put("teachableUpTo", "B1")
                .put("reason", "Agrégée d’allemand").put("by", ADMIN.toString());
        List<Avis> granted = avis("identity.teacher_certificate_exempted", null, exempted, WEBER, Contacts.NONE);
        assertEquals(List.of(WEBER), granted.stream().map(Avis::recipientId).toList());
        assertEquals("teacher_certificate_exempted", granted.get(0).kind());
        assertEquals("Vous êtes exempté du certificat de langue", granted.get(0).title());
        assertTrue(granted.get(0).body().contains("les niveaux A1 à B1"), granted.get(0).body());
        assertFalse(granted.get(0).body().contains("Agrégée"), "le motif reste interne");
        assertEquals(NotificationFeed.CERTIFICATES_LINK, granted.get(0).link());
        assertTrue(avis("identity.teacher_certificate_exempted", null, exempted.deepCopy().put("teachableUpTo", "A1"),
                WEBER, Contacts.NONE).get(0).body().contains("le niveau A1"));
        // Jamais à l'auteur (un administrateur ne s'exempte pas, mais la règle commune s'applique).
        assertEquals(List.of(), avis("identity.teacher_certificate_exempted", null,
                exempted.deepCopy().put("by", WEBER.toString()), WEBER, Contacts.NONE));

        ObjectNode revoked = JSON.createObjectNode().put("teacherId", WEBER.toString()).put("levelCode", "B1")
                .put("reason", "Diplôme non confirmé").put("status", "missing").put("titlePending", true)
                .put("deadline", "2027-01-20T10:00:00Z").put("by", ADMIN.toString());
        Avis withdrawn = avis("identity.teacher_certificate_exemption_revoked", null, revoked, WEBER, Contacts.NONE).get(0);
        assertEquals("teacher_certificate_exemption_revoked", withdrawn.kind());
        assertEquals("Votre exemption du certificat de langue a été retirée", withdrawn.title());
        assertTrue(withdrawn.body().contains("d’ici le 20 janvier 2027"), withdrawn.body());
        assertTrue(withdrawn.body().contains("Professeur en attente de certificat"), withdrawn.body());
        assertFalse(withdrawn.body().contains("Diplôme"), "le motif reste interne");
        Avis certified = avis("identity.teacher_certificate_exemption_revoked", null,
                revoked.deepCopy().put("titlePending", false).putNull("deadline"), WEBER, Contacts.NONE).get(0);
        assertTrue(certified.body().startsWith("Votre certificat vérifié vous permet toujours d’enseigner."),
                certified.body());
        Avis expired = avis("identity.teacher_certificate_exemption_revoked", null,
                revoked.deepCopy().put("status", "expired").putNull("deadline"), WEBER, Contacts.NONE).get(0);
        assertFalse(expired.body().contains("d’ici"), expired.body());
    }

    @Test
    void lElevePrevenuDuTitreDeSonProfesseur() {
        ObjectNode pending = JSON.createObjectNode().put("learnerId", NORA.toString()).put("teacherId", WEBER.toString())
                .put("status", "missing").put("deadline", "2027-01-20T10:00:00Z");
        List<Avis> waiting = avis("identity.teacher_title_pending", NORA, pending, NORA, Contacts.NONE);
        assertEquals(List.of(NORA), waiting.stream().map(Avis::recipientId).toList());
        assertEquals("teacher_title_pending", waiting.get(0).kind());
        assertEquals("Votre professeur est en attente de certificat", waiting.get(0).title());
        assertTrue(waiting.get(0).body().startsWith("Marie Weber vous accompagne"), waiting.get(0).body());
        assertTrue(waiting.get(0).body().contains("d’ici le 20 janvier 2027"), waiting.get(0).body());
        assertEquals("/espace/contrat", waiting.get(0).link());
        assertEquals(NORA, waiting.get(0).learnerId());
        Avis noDeadline = avis("identity.teacher_title_pending", NORA, pending.deepCopy().putNull("deadline")
                .put("teacherId", UUID.randomUUID().toString()), NORA, Contacts.NONE).get(0);
        assertTrue(noDeadline.body().startsWith("Votre professeur vous accompagne"), noDeadline.body());
        assertFalse(noDeadline.body().contains("d’ici"), noDeadline.body());

        ObjectNode acquired = JSON.createObjectNode().put("learnerId", NORA.toString()).put("teacherId", WEBER.toString())
                .put("cause", "exemption");
        Avis title = avis("identity.teacher_title_acquired", NORA, acquired, NORA, Contacts.NONE).get(0);
        assertEquals("teacher_title_acquired", title.kind());
        assertEquals("Votre professeur a obtenu son titre", title.title());
        assertTrue(title.body().contains("Marie Weber a désormais son titre"), title.body());
        assertEquals(NORA, title.recipientId());
        // Catégorie « teacher » : jamais masquable, comme les autres avis des professeurs certifiés.
        assertFalse(ExchangeRules.AVIS_KINDS.contains("teacher"));
    }

    @Test
    void leJournalTraceLExemptionAvecSonMotifSansLesAvisDesEleves() {
        ObjectNode exempted = JSON.createObjectNode().put("teacherId", WEBER.toString()).put("levelCode", "B1")
                .put("reason", "  Agrégée   d’allemand ").put("by", ADMIN.toString());
        assertTrue(JournalRules.recorded("identity.teacher_certificate_exempted", ADMIN, null, exempted));
        assertEquals("a exempté un professeur du certificat de langue (niveaux A1 à B1), motif : « Agrégée d’allemand »",
                JournalRules.summary("identity.teacher_certificate_exempted", exempted, ADMIN, WEBER));
        assertEquals("a exempté un professeur du certificat de langue (niveau A1), motif : « Agrégée d’allemand »",
                JournalRules.summary("identity.teacher_certificate_exempted", exempted.deepCopy().put("levelCode", "A1"),
                        ADMIN, WEBER));
        ObjectNode revoked = JSON.createObjectNode().put("teacherId", WEBER.toString()).put("reason", "x".repeat(300));
        String summary = JournalRules.summary("identity.teacher_certificate_exemption_revoked", revoked, ADMIN, WEBER);
        assertTrue(summary.startsWith("a retiré l’exemption du certificat d’un professeur, motif : « "), summary);
        assertTrue(summary.length() <= 200, summary);
        assertTrue(summary.endsWith("… »"), summary);
        assertEquals(WEBER, JournalRules.target("identity.teacher_certificate_exempted", exempted, null, WEBER),
                "le compte concerné est le professeur");
        for (String type : List.of("identity.teacher_title_pending", "identity.teacher_title_acquired")) {
            assertFalse(JournalRules.recorded(type, ADMIN, NORA, JSON.createObjectNode()), type);
        }
    }

    @Test
    void lesÉlémentsÀTraiterDeLaCertification() {
        List<NotificationResource.Todo> todo = new ArrayList<>();
        List<String> unavailable = new ArrayList<>();
        NotificationResource.certificationAccounts(todo, unavailable, JSON.createObjectNode()
                .put("languageCertificates", 3).put("teacherApplications", 1));
        NotificationResource.certificationGrading(todo, unavailable, JSON.createObjectNode().put("copies", 0)
                .put("missions", 0).put("oral", 0).put("certification", 2));
        assertEquals(List.of("language_certificates", "teacher_applications", "certification_grading"),
                todo.stream().map(NotificationResource.Todo::kind).toList());
        assertEquals(List.of(3, 1, 2), todo.stream().map(NotificationResource.Todo::count).toList());
        assertEquals("/espace/utilisateurs?onglet=certificats", todo.get(0).link());
        assertEquals("/espace/utilisateurs?onglet=demandes", todo.get(1).link());
        assertEquals("/espace/corrections?onglet=certification", todo.get(2).link());
        assertEquals(List.of(), unavailable);

        // Champs absents (droit manquant, producteur pas encore déployé) : rien ; zéro : rien ; illisible : indisponible.
        List<NotificationResource.Todo> none = new ArrayList<>();
        NotificationResource.certificationAccounts(none, unavailable, JSON.createObjectNode().put("signupsToReview", 2));
        NotificationResource.certificationGrading(none, unavailable, JSON.createObjectNode().put("copies", 1));
        NotificationResource.certificationGrading(none, unavailable, null);
        NotificationResource.certificationAccounts(none, unavailable, JSON.createObjectNode().put("languageCertificates", 0));
        assertEquals(List.of(), none);
        assertEquals(List.of(), unavailable);
        NotificationResource.certificationAccounts(none, unavailable, JSON.createObjectNode().put("teacherApplications", "?"));
        NotificationResource.certificationGrading(none, unavailable, JSON.createObjectNode().put("certification", -1));
        assertEquals(List.of("teacher_applications", "certification_grading"), unavailable);
    }

    @Test
    void leJournalDécritLesCertificatsSansLesTraitements() {
        for (String type : List.of("identity.certificate_issued", "identity.teacher_certificate_required",
                "identity.teacher_certificate_expired")) {
            assertFalse(JournalRules.recorded(type, ADMIN, NORA, JSON.createObjectNode()), type);
        }
        assertTrue(JournalRules.recorded("identity.language_certificate_verified", ADMIN, null, external()));
        assertEquals("a vérifié un certificat de langue",
                JournalRules.summary("identity.language_certificate_verified", external(), ADMIN, WEBER));
        assertEquals("a refusé un certificat de langue",
                JournalRules.summary("identity.language_certificate_refused", external(), ADMIN, WEBER));
        assertEquals("a envoyé un certificat de langue",
                JournalRules.summary("identity.language_certificate_submitted", external(), WEBER, WEBER));
        assertEquals("a retiré un certificat LinguaKlar",
                JournalRules.summary("identity.certificate_revoked", JSON.createObjectNode(), ADMIN, NORA));
        assertEquals("a accepté une demande pour devenir professeur",
                JournalRules.summary("identity.teacher_application_approved", JSON.createObjectNode(), ADMIN, NORA));
        assertEquals(WEBER, JournalRules.target("identity.language_certificate_verified", external(), null, CERTIFICATE),
                "Le compte concerné est le titulaire, pas le certificat");
        assertEquals(NORA, JournalRules.target("identity.certificate_revoked",
                JSON.createObjectNode().put("holderId", NORA.toString()), null, CERTIFICATE));
        assertNull(JournalRules.target("identity.teacher_application_approved",
                JSON.createObjectNode().put("userId", NORA.toString()), NORA, UUID.randomUUID()), "Déjà l'élève de l'entrée");

        assertEquals("a fait d’un élève un professeur (demande « Devenir professeur »)",
                JournalRules.summary("identity.role_changed", JSON.createObjectNode().put("cause", "teacher_application"),
                        ADMIN, NORA));
        assertEquals("a changé le rôle d’un compte",
                JournalRules.summary("identity.role_changed", JSON.createObjectNode(), ADMIN, NORA));
        assertEquals("a mis fin à l’accompagnement d’un élève devenu professeur",
                JournalRules.summary("identity.teacher_assigned", JSON.createObjectNode().put("source", "became_teacher"),
                        ADMIN, NORA));
        assertEquals("a changé le professeur référent",
                JournalRules.summary("identity.teacher_assigned", JSON.createObjectNode(), ADMIN, NORA));
        assertEquals("a mis fin au suivi d’un élève devenu professeur",
                JournalRules.summary("identity.follower_unlinked", JSON.createObjectNode().put("reason", "became_teacher"),
                        ADMIN, NORA));
        assertEquals("a clos l’adhésion d’un élève devenu professeur",
                JournalRules.summary("identity.school_member_left", JSON.createObjectNode().put("reason", "became_teacher"),
                        ADMIN, NORA));
    }
}
