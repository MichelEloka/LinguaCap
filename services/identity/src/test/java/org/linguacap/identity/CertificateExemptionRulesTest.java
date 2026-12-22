package org.linguacap.identity;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import jakarta.ws.rs.WebApplicationException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.function.Executable;
import org.linguacap.identity.TeacherRequestRules.TeacherFacts;

/**
 * Exemption du certificat d'un professeur (EVO-142) : niveaux de A1 au niveau choisi inclus, titre acquis, cumul avec un
 * certificat vérifié (le plus favorable), retrait (retour au statut des certificats et du délai), mention « Professeur
 * en attente de certificat » dans l'annuaire, droits (qui exempte, qui retire, délégation par le chef et le supra).
 */
class CertificateExemptionRulesTest {
    private static final OffsetDateTime NOW = OffsetDateTime.parse("2026-12-22T10:00:00Z");

    private static int status(Executable action) {
        return assertThrows(WebApplicationException.class, action).getResponse().getStatus();
    }

    private static String message(Executable action) {
        WebApplicationException error = assertThrows(WebApplicationException.class, action);
        return ((Map<?, ?>) error.getResponse().getEntity()).get("message").toString();
    }

    private static Account account(String role, String rank, String status, Map<String, Boolean> overrides) {
        return new Account(UUID.randomUUID(), "Compte " + role, role, null, status, null, Set.of(), null,
                role + "@example.org", "", null, null, null, Set.of(), false, false, rank, overrides);
    }

    private static Account account(String role, String rank) {
        return account(role, rank, "active", Map.of());
    }

    private static CertificateRules.Qualification exempt(String upTo) {
        return CertificateRules.qualification("teacher", null, null, false, null, NOW, upTo);
    }

    // ---- Qualification ----

    @Test
    void lExemptionDonneLeTitreEtOuvreLesNiveauxDeA1AuNiveauChoisiInclus() {
        CertificateRules.Qualification b1 = exempt("B1");
        assertEquals("qualified", b1.status());
        assertFalse(b1.titlePending());
        assertTrue(b1.acceptsNewLearners());
        assertTrue(b1.restricted());
        assertEquals(List.of("A1", "A2", "B1"), b1.teachableLevels(), "la règle « strictement inférieur » ne s'applique pas");
        assertTrue(b1.teaches("B1"));
        assertFalse(b1.teaches("B2"));
        assertNull(b1.level(), "aucun certificat : pas de badge « Certifié »");
        assertNull(b1.source());
        assertEquals("B1", b1.exemptUpTo());
        assertEquals("Votre exemption du certificat vous permet d’enseigner jusqu’au niveau B1.", b1.levelMessage());
        assertNull(b1.newLearnerMessage());
        assertEquals(new IdentityResource.TeachingQualification(null, null, List.of("A1", "A2", "B1"), "qualified", null,
                "B1"), b1.view());

        assertEquals(List.of("A1"), exempt("A1").teachableLevels());
        assertEquals(List.of("A1", "A2", "B1", "B2"), exempt("B2").teachableLevels());
        assertEquals(List.of("A1", "A2", "B1"), CertificateRules.teachableUpToIncluded("B1"));
        assertEquals(List.of("A1", "A2", "B1", "B2"), CertificateRules.teachableUpToIncluded("C2"), "au plus B2");
        assertEquals(List.of(), CertificateRules.teachableUpToIncluded(null));
    }

    @Test
    void leNiveauDeLExemptionVaDeA1AB2() {
        assertEquals("B1", CertificateRules.exemptionLevel(" b1 "));
        for (String level : List.of("A1", "A2", "B1", "B2")) assertEquals(level, CertificateRules.exemptionLevel(level));
        for (String level : new String[] {null, "", "C1", "C2", "X1"}) {
            assertEquals(400, status(() -> CertificateRules.exemptionLevel(level)));
        }
        assertEquals("Choisissez le niveau le plus haut que ce professeur peut enseigner, de A1 à B2.",
                message(() -> CertificateRules.exemptionLevel("C1")));
        // Un niveau d'exemption illisible en base ne qualifie pas.
        assertEquals("missing", exempt("C1").status());
    }

    @Test
    void avecUnCertificatVerifieLaQualificationLaPlusFavorableSApplique() {
        // Certificat B1 (A1, A2) et exemption B1 (A1 à B1) : l'exemption ouvre plus.
        CertificateRules.Qualification both = CertificateRules.qualification("teacher", "B1", null, false, null, NOW, "B1");
        assertEquals(List.of("A1", "A2", "B1"), both.teachableLevels());
        assertEquals("B1", both.level(), "le certificat reste montré (badge « Certifié »)");
        assertEquals("linguaklar", both.source());
        assertTrue(both.exemptionWins());
        assertEquals("Votre exemption du certificat vous permet d’enseigner jusqu’au niveau B1.", both.levelMessage());

        // Certificat C1 vérifié (A1 à B2) et exemption A2 : le certificat ouvre plus.
        CertificateRules.Qualification certificate = CertificateRules.qualification("teacher", null, "C1", false, null,
                NOW, "A2");
        assertEquals(List.of("A1", "A2", "B1", "B2"), certificate.teachableLevels());
        assertFalse(certificate.exemptionWins());
        assertEquals("Votre certificat C1 vous permet d’enseigner jusqu’au niveau B2.", certificate.levelMessage());
        assertEquals("A2", certificate.exemptUpTo(), "l'exemption reste gardée à part");

        // À plafond égal (certificat B2 : jusqu'au B1 ; exemption B1), le message du certificat est gardé.
        assertFalse(CertificateRules.qualification("teacher", "B2", null, false, null, NOW, "B1").exemptionWins());
    }

    @Test
    void sansExemptionLeProfesseurRepasseAuStatutDeSesCertificatsEtDeSonDelai() {
        OffsetDateTime deadline = NOW.plusDays(12);
        // Pendant le délai : il enseigne comme avant, mais son titre n'est pas acquis.
        CertificateRules.Qualification grace = CertificateRules.qualification("teacher", null, null, false, deadline, NOW,
                null);
        assertEquals("missing", grace.status());
        assertTrue(grace.titlePending());
        assertTrue(grace.acceptsNewLearners());
        assertEquals(deadline.toString(), grace.view().deadline());
        // Délai passé : il garde ses élèves, n'en accueille plus.
        CertificateRules.Qualification expired = CertificateRules.qualification("teacher", null, null, false,
                NOW.minusDays(1), NOW, null);
        assertEquals("expired", expired.status());
        assertTrue(expired.titlePending());
        assertFalse(expired.restricted(), "il garde ses élèves actuels");
        // Certificat à vérifier : titre pas encore acquis.
        assertTrue(CertificateRules.qualification("teacher", null, null, true, deadline, NOW, null).titlePending());
        // Certificat vérifié seul : titre acquis.
        assertFalse(CertificateRules.qualification("teacher", null, "B2", false, null, NOW, null).titlePending());
        // Un autre rôle n'a jamais de mention.
        for (String role : List.of("learner", "admin", "staff", "follower")) {
            assertFalse(CertificateRules.qualification(role, null, null, false, null, NOW, "B1").titlePending());
        }
    }

    @Test
    void seulUnProfesseurActifSansExemptionEnCoursPeutEtreExempte() {
        assertDoesNotThrow(() -> CertificateRules.checkExemptable(account("teacher", null), false));
        assertEquals(404, status(() -> CertificateRules.checkExemptable(null, false)));
        assertEquals(404, status(() -> CertificateRules.checkExemptable(account("teacher", null, "erased", Map.of()),
                false)));
        assertEquals(409, status(() -> CertificateRules.checkExemptable(account("learner", null), false)));
        assertEquals(409, status(() -> CertificateRules.checkExemptable(account("teacher", null, "pending", Map.of()),
                false)));
        assertEquals("Ce professeur est déjà exempté du certificat : seul le chef ou le supra administrateur peut retirer "
                + "l’exemption.", message(() -> CertificateRules.checkExemptable(account("teacher", null), true)));
        // Un professeur désactivé peut être exempté (il retrouvera son titre à sa réactivation).
        assertDoesNotThrow(() -> CertificateRules.checkExemptable(account("teacher", null, "disabled", Map.of()), false));
    }

    // ---- Annuaire ----

    private static TeacherFacts teacher(CertificateRules.Qualification qualification) {
        return new TeacherFacts(UUID.randomUUID(), "Olivier", null, "x".repeat(120), "active", false, NOW.minusDays(30),
                true, "self", List.of("de"), List.of("A1", "A2", "B1", "B2"), 10, 48, 2, 0, null, null, NOW.minusDays(60),
                false, 0, 0, null, true, qualification);
    }

    @Test
    void lAnnuaireMontreLaMentionALaPlaceDuBadgeTantQueLeTitreNEstPasAcquis() {
        TeacherFacts grace = teacher(CertificateRules.qualification("teacher", null, null, false, NOW.plusDays(5), NOW,
                null));
        var card = TeacherRequestRules.card(grace);
        assertTrue(card.certificatePending());
        assertNull(card.certification());
        assertEquals(List.of(), TeacherRequestRules.reasons(grace), "listé pendant le délai");

        TeacherFacts exempted = teacher(exempt("B1"));
        var exemptedCard = TeacherRequestRules.card(exempted);
        assertFalse(exemptedCard.certificatePending());
        assertNull(exemptedCard.certification(), "exempté sans certificat : ni mention ni badge « Certifié »");
        assertEquals(List.of("A1", "A2", "B1"), exemptedCard.levels());
        assertTrue(TeacherRequestRules.listedFor(exempted, "de", "B1"));
        assertFalse(TeacherRequestRules.listedFor(exempted, "de", "B2"));

        TeacherFacts certified = teacher(CertificateRules.qualification("teacher", "B1", null, false, null, NOW, null));
        assertFalse(TeacherRequestRules.card(certified).certificatePending());
        assertEquals(new DirectoryResource.DirectoryCertification("B1", "linguaklar"),
                TeacherRequestRules.card(certified).certification());
    }

    // ---- Droits ----

    @Test
    void leDroitDExempterEstAuSupraEtAuChefEtDelegable() {
        assertTrue(AdminRights.ALL.contains("certificates.exempt"));
        assertEquals("certificates.exempt", AdminRights.CERTIFICATES_EXEMPT);
        Account admin = account("admin", null);
        assertFalse(AdminRights.can(admin, AdminRights.CERTIFICATES_EXEMPT), "pas par défaut");
        assertTrue(AdminRights.can(account("admin", AdminRights.CHIEF), AdminRights.CERTIFICATES_EXEMPT));
        assertTrue(AdminRights.can(account("admin", AdminRights.SUPER), AdminRights.CERTIFICATES_EXEMPT));
        assertEquals("Vous n’avez pas le droit d’exempter un professeur du certificat de langue.",
                message(() -> AdminRights.require(admin, AdminRights.CERTIFICATES_EXEMPT)));
        assertTrue(AdminRights.adjustable("teacher").stream().noneMatch(right -> right.startsWith("certificates")));

        Account delegated = account("admin", null, "active", Map.of("certificates.exempt", true));
        assertTrue(AdminRights.can(delegated, AdminRights.CERTIFICATES_EXEMPT));
        assertFalse(AdminRights.can(account("admin", AdminRights.CHIEF, "active", Map.of("certificates.exempt", false)),
                AdminRights.CERTIFICATES_EXEMPT), "le supra peut le retirer au chef");
        assertFalse(AdminRights.can(account("admin", null, "disabled", Map.of("certificates.exempt", true)),
                AdminRights.CERTIFICATES_EXEMPT));

        // Le chef et le supra donnent ou retirent le droit à un administrateur.
        Account target = account("admin", null);
        List<String> withExempt = List.copyOf(new java.util.TreeSet<>(java.util.stream.Stream.concat(
                AdminRights.effective(target).stream(), java.util.stream.Stream.of("certificates.exempt")).toList()));
        assertEquals(Map.of("certificates.exempt", true),
                AdminRights.checkRightsChange(account("admin", AdminRights.CHIEF), target, withExempt));
        assertEquals(Map.of("certificates.exempt", true),
                AdminRights.checkRightsChange(account("admin", AdminRights.SUPER), target, withExempt));
        Account holder = account("admin", null, "active", Map.of("certificates.exempt", true));
        assertEquals(Map.of(), AdminRights.checkRightsChange(account("admin", AdminRights.CHIEF), holder,
                List.copyOf(AdminRights.effective(target))), "retiré : retour aux droits par défaut");
        // Un administrateur sans le droit ne le donne pas.
        Account manager = account("admin", null, "active", Map.of("rights.manage", true));
        assertEquals(403, status(() -> AdminRights.checkRightsChange(manager, target, withExempt)));
    }

    @Test
    void seulsLeChefEtLeSupraRetirentUneExemption() {
        assertTrue(AdminRights.chiefOrSuper(account("admin", AdminRights.CHIEF)));
        assertTrue(AdminRights.chiefOrSuper(account("admin", AdminRights.SUPER)));
        assertFalse(AdminRights.chiefOrSuper(account("admin", null)));
        assertFalse(AdminRights.chiefOrSuper(account("admin", null, "active", Map.of("certificates.exempt", true))),
                "le droit d'exempter ne permet pas de retirer");
        assertFalse(AdminRights.chiefOrSuper(account("admin", AdminRights.CHIEF, "disabled", Map.of())));
        assertEquals("Seul le chef ou le supra administrateur peut retirer une exemption du certificat.",
                CertificateRules.EXEMPT_FORBIDDEN);
    }
}
