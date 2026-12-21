package org.linguacap.identity;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import jakarta.ws.rs.WebApplicationException;
import java.time.OffsetDateTime;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.function.Executable;
import org.linguacap.identity.IdentityResource.TeacherProfileRequest;

class AccountRulesTest {
    private static final OffsetDateTime NOW = OffsetDateTime.parse("2026-11-21T10:00:00Z");
    private static final UUID ADMIN = UUID.randomUUID();
    private static final Set<String> OPEN = Set.of("de");

    private static TeacherProfileRequest teacherProfile(List<String> languages, List<String> levels, Integer maxLearners,
                                                        Integer gradingDelayHours, String bio) {
        return new TeacherProfileRequest(languages, levels, maxLearners, gradingDelayHours, bio, true, "self", null);
    }

    private static Account account(String role, String status, UUID teacherId, String... permissions) {
        return new Account(UUID.randomUUID(), "Compte " + role, role, teacherId, status, null, Set.of(permissions));
    }

    private static Account active(String role, String... permissions) {
        return account(role, "active", null, permissions);
    }

    private static void assertRefused(int status, Executable rule) {
        var error = assertThrows(WebApplicationException.class, rule);
        assertEquals(status, error.getResponse().getStatus());
        assertTrue(((Map<?, ?>) error.getResponse().getEntity()).get("message").toString().length() > 5);
    }

    @Test
    void laLangueMaternelleEstLeFrancaisOuLAnglais() {
        assertEquals("fr", AccountRules.checkNativeLanguage("fr"));
        assertEquals("en", AccountRules.checkNativeLanguage("en"));
        assertRefused(400, () -> AccountRules.checkNativeLanguage("de"));
        assertRefused(400, () -> AccountRules.checkNativeLanguage("EN"));
        assertRefused(400, () -> AccountRules.checkNativeLanguage(null));
    }

    @Test
    void lesRolesInvitablesDependentDeLAppelant() {
        assertEquals(Set.of("teacher", "learner", "staff", "follower"), AccountRules.invitableRoles("admin"));
        assertEquals(Set.of("learner", "follower"), AccountRules.invitableRoles("teacher"));
        assertEquals(Set.of("follower"), AccountRules.invitableRoles("learner"));
        assertTrue(AccountRules.invitableRoles("staff").isEmpty());
        assertTrue(AccountRules.invitableRoles("follower").isEmpty());
    }

    @Test
    void laRouteGeneraleDesInvitationsNInviteJamaisDeSuiveur() {
        assertEquals(Set.of("teacher", "learner", "staff"), AccountRules.directlyInvitableRoles("admin"));
        assertEquals(Set.of("learner"), AccountRules.directlyInvitableRoles("teacher"));
        // L'élève invite ses suiveurs par /me/followers ; le suiveur n'invite personne, aucun autre rôle surtout.
        assertTrue(AccountRules.directlyInvitableRoles("learner").isEmpty());
        assertTrue(AccountRules.directlyInvitableRoles("follower").isEmpty());
        assertTrue(AccountRules.directlyInvitableRoles("staff").isEmpty());
    }

    @Test
    void laCaseMoinsDe15AnsNeConcerneQueLesEleves() {
        assertTrue(AccountRules.checkInvitationUnder15("learner", true, true));
        assertFalse(AccountRules.checkInvitationUnder15("learner", false, null));
        assertFalse(AccountRules.checkInvitationUnder15("teacher", null, null));
        assertFalse(AccountRules.checkInvitationUnder15("staff", false, null));
        assertRefused(400, () -> AccountRules.checkInvitationUnder15("teacher", true, true));
        assertRefused(400, () -> AccountRules.checkInvitationUnder15("follower", true, true));
    }

    @Test
    void unEleveDeMoinsDe15AnsExigeLAccordDUnParent() {
        assertRefused(400, () -> AccountRules.checkInvitationUnder15("learner", true, null));
        assertRefused(400, () -> AccountRules.checkInvitationUnder15("learner", true, false));
        assertTrue(AccountRules.checkInvitationUnder15("learner", true, true));
        assertRefused(400, () -> AccountRules.checkParentalConsent(null));
        AccountRules.checkParentalConsent(true);
    }

    @Test
    void leSuiveurNEstJamaisDuPersonnel() {
        Account follower = active("follower");
        Account learner = active("learner");
        // Fiche de l'élève : refusée au suiveur (403), comme au membre de l'équipe sans lien ou à un autre professeur.
        assertRefused(403, () -> AccountRules.checkLearnerView(follower, learner));
        assertRefused(403, () -> AccountRules.checkLearnerView(active("staff"), learner));
        assertRefused(403, () -> AccountRules.checkLearnerView(active("teacher"), learner));
        assertRefused(404, () -> AccountRules.checkLearnerView(follower, follower));
        assertRefused(404, () -> AccountRules.checkLearnerView(active("admin"), follower));
        assertDoesNotThrow(() -> AccountRules.checkLearnerView(active("admin"), learner));
        assertDoesNotThrow(() -> AccountRules.checkLearnerView(learner, learner));
        Account teacher = active("teacher");
        Account accompanied = account("learner", "active", teacher.id());
        assertDoesNotThrow(() -> AccountRules.checkLearnerView(teacher, accompanied));
        assertRefused(404, () -> AccountRules.checkLearnerView(teacher, account("learner", "pending", teacher.id())));
        // Ni rôle d'équipe, ni permission, ni passage vers ou depuis le rôle de suiveur.
        assertRefused(409, () -> AccountRules.checkRoleChange(ADMIN, follower, "staff", 1, 0));
        assertRefused(409, () -> AccountRules.checkRoleChange(ADMIN, follower, "teacher", 1, 0));
        assertRefused(400, () -> AccountRules.checkRoleChange(ADMIN, active("staff"), "follower", 1, 0));
        assertRefused(409, () -> AccountRules.checkPermissions(follower, List.of("correction")));
        assertEquals(Set.of(), AccountRules.checkPermissions(follower, List.of()));
    }

    @Test
    void lesChampsDInvitationSontNormalises() {
        assertEquals("eleve@exemple.fr", AccountRules.checkInvitationFields("  Eleve@Exemple.FR ", "Élève"));
        assertRefused(400, () -> AccountRules.checkInvitationFields("pas-une-adresse", "Élève"));
        assertRefused(400, () -> AccountRules.checkInvitationFields("eleve@exemple.fr", "   "));
        assertRefused(400, () -> AccountRules.checkInvitationFields("eleve@exemple.fr", "x".repeat(141)));
    }

    @Test
    void leStatutDUneInvitationSuitSonCycleDeVie() {
        OffsetDateTime later = NOW.plusDays(3);
        assertEquals("pending", AccountRules.invitationStatus(null, null, later, NOW));
        assertEquals("expired", AccountRules.invitationStatus(null, null, NOW, NOW));
        assertEquals("cancelled", AccountRules.invitationStatus(null, NOW, later, NOW));
        assertEquals("accepted", AccountRules.invitationStatus(NOW, null, NOW.minusDays(1), NOW));
    }

    @Test
    void laDerniereActiviteEstEnregistreeAuPlusToutesLesCinqMinutes() {
        assertTrue(AccountRules.lastSeenIsStale(null, NOW));
        assertFalse(AccountRules.lastSeenIsStale(NOW.minusMinutes(4), NOW));
        assertTrue(AccountRules.lastSeenIsStale(NOW.minusMinutes(6), NOW));
    }

    @Test
    void laDesactivationProtegeLeDernierAdministrateur() {
        Account admin = active("admin");
        assertRefused(409, () -> AccountRules.checkStatusChange(admin.id(), admin, "disabled", 3));
        assertRefused(409, () -> AccountRules.checkStatusChange(ADMIN, admin, "disabled", 0));
        assertDoesNotThrow(() -> AccountRules.checkStatusChange(ADMIN, admin, "disabled", 1));
        assertDoesNotThrow(() -> AccountRules.checkStatusChange(ADMIN, active("teacher"), "disabled", 0));
        assertRefused(400, () -> AccountRules.checkStatusChange(ADMIN, active("teacher"), "supprime", 0));
    }

    @Test
    void leRoleDUnEleveEtDUnProfesseurAvecElevesEstProtege() {
        assertRefused(409, () -> AccountRules.checkRoleChange(ADMIN, active("learner"), "staff", 1, 0));
        assertRefused(400, () -> AccountRules.checkRoleChange(ADMIN, active("teacher"), "learner", 1, 0));
        assertRefused(409, () -> AccountRules.checkRoleChange(ADMIN, active("teacher"), "staff", 1, 2));
        assertDoesNotThrow(() -> AccountRules.checkRoleChange(ADMIN, active("teacher"), "staff", 1, 0));
        Account admin = active("admin");
        assertRefused(409, () -> AccountRules.checkRoleChange(admin.id(), admin, "teacher", 2, 0));
        assertRefused(409, () -> AccountRules.checkRoleChange(ADMIN, admin, "staff", 0, 0));
    }

    @Test
    void lesPermissionsSontLimiteesALEquipe() {
        assertEquals(Set.of("catalogue", "correction"),
                AccountRules.checkPermissions(active("staff"), List.of("correction", "catalogue", "catalogue")));
        assertEquals(Set.of(), AccountRules.checkPermissions(active("learner"), List.of()));
        assertRefused(409, () -> AccountRules.checkPermissions(active("learner"), List.of("catalogue")));
        assertRefused(400, () -> AccountRules.checkPermissions(active("staff"), List.of("suivi")));
        assertRefused(400, () -> AccountRules.checkPermissions(active("staff"), Arrays.asList("catalogue", null)));
        assertRefused(400, () -> AccountRules.checkPermissions(active("staff"), null));
    }

    @Test
    void unEleveNEstRattacheQuAUnProfesseurActif() {
        Account learner = active("learner");
        assertDoesNotThrow(() -> AccountRules.checkTeacherAssignment(learner, active("teacher")));
        assertDoesNotThrow(() -> AccountRules.checkTeacherAssignment(learner, null));
        assertRefused(400, () -> AccountRules.checkTeacherAssignment(learner, active("staff")));
        assertRefused(400, () -> AccountRules.checkTeacherAssignment(learner, account("teacher", "disabled", null)));
        assertRefused(404, () -> AccountRules.checkTeacherAssignment(active("teacher"), active("teacher")));
    }

    @Test
    void lesLanguesOuvertesSontLuesDansLaConfiguration() {
        assertEquals(Set.of("de"), AccountRules.openLanguages("de"));
        assertEquals(Set.of("de", "en"), AccountRules.openLanguages(" de, EN ,xx,,"));
        assertTrue(AccountRules.openLanguages("").isEmpty());
        assertTrue(AccountRules.openLanguages(null).isEmpty());
        assertEquals(14, AccountRules.KNOWN_LANGUAGES.size());
    }

    @Test
    void seulLEleveAutonomeChoisitSaLangueParmiLesLanguesOuvertes() {
        Account autonomous = active("learner");
        assertEquals("de", AccountRules.checkLanguageChoice(autonomous, " DE ", OPEN));
        assertRefused(403, () -> AccountRules.checkLanguageChoice(account("learner", "active", UUID.randomUUID()), "de", OPEN));
        assertRefused(403, () -> AccountRules.checkLanguageChoice(active("teacher"), "de", OPEN));
        assertRefused(400, () -> AccountRules.checkLanguageChoice(autonomous, null, OPEN));
        assertRefused(400, () -> AccountRules.checkLanguageChoice(autonomous, "xx", OPEN));
        assertRefused(409, () -> AccountRules.checkLanguageChoice(autonomous, "en", OPEN));
    }

    @Test
    void laLangueDUneInvitationRespecteLesLanguesDuProfesseur() {
        assertNull(AccountRules.checkInvitationLanguage("learner", null, List.of("de"), OPEN));
        assertNull(AccountRules.checkInvitationLanguage("learner", "  ", List.of("de"), OPEN));
        assertEquals("de", AccountRules.checkInvitationLanguage("learner", "de", List.of("de"), OPEN));
        // Professeur pas encore accueilli : toute langue ouverte est acceptée.
        assertEquals("de", AccountRules.checkInvitationLanguage("learner", "De", List.of(), OPEN));
        assertEquals("de", AccountRules.checkInvitationLanguage("learner", "de", null, OPEN));
        assertRefused(409, () -> AccountRules.checkInvitationLanguage("learner", "de", List.of("en"), Set.of("de", "en")));
        assertRefused(409, () -> AccountRules.checkInvitationLanguage("learner", "en", List.of("de", "en"), OPEN));
        assertRefused(400, () -> AccountRules.checkInvitationLanguage("learner", "klingon", List.of(), OPEN));
        assertRefused(400, () -> AccountRules.checkInvitationLanguage("teacher", "de", List.of(), OPEN));
    }

    @Test
    void leQuestionnaireDuProfesseurEstNormalise() {
        TeacherProfileRequest profile = AccountRules.checkTeacherProfile(
                new TeacherProfileRequest(List.of("DE", " de"), List.of("b1", "A1", "A1"), 12, 48, "  Bonjour  ",
                        false, "linguacap", false), OPEN);
        assertEquals(List.of("de"), profile.languages());
        assertEquals(List.of("A1", "B1"), profile.levels());
        assertEquals(12, profile.maxLearners());
        assertEquals(48, profile.gradingDelayHours());
        assertEquals("Bonjour", profile.bio());
        assertEquals(false, profile.acceptingNewStudents());
        assertEquals("linguacap", profile.courseCreationMode());
        assertEquals(false, profile.directoryListed());

        TeacherProfileRequest minimal = AccountRules.checkTeacherProfile(
                new TeacherProfileRequest(List.of("de"), List.of("A2"), null, null, null, null, null, null), OPEN);
        assertNull(minimal.maxLearners());
        assertNull(minimal.gradingDelayHours());
        assertEquals("", minimal.bio());
        assertNull(minimal.acceptingNewStudents());
        assertNull(minimal.courseCreationMode());
        // Sans réponse, la présence dans l'annuaire enregistrée est gardée (EVO-105).
        assertNull(minimal.directoryListed());
    }

    @Test
    void lesNiveauxEnseignesSuiventLEchelleEtPeuventPrecederLeCatalogue() {
        // L'échelle du CECRL valide et trie ; un niveau que le catalogue ne propose pas encore (C1) reste déclarable.
        TeacherProfileRequest profile = AccountRules.checkTeacherProfile(
                teacherProfile(List.of("de"), List.of("c1", "B2", "a2", "B1", "C2"), null, null, ""), OPEN);
        assertEquals(List.of("A2", "B1", "B2", "C1", "C2"), profile.levels());
        assertRefused(400, () -> AccountRules.checkTeacherProfile(teacherProfile(List.of("de"), List.of("A0"), null, null, ""), OPEN));
    }

    @Test
    void leQuestionnaireDuProfesseurRefuseLesReponsesInvalides() {
        assertRefused(400, () -> AccountRules.checkTeacherProfile(null, OPEN));
        assertRefused(400, () -> AccountRules.checkTeacherProfile(teacherProfile(List.of(), List.of("A1"), null, null, ""), OPEN));
        assertRefused(400, () -> AccountRules.checkTeacherProfile(teacherProfile(List.of("de"), List.of(), null, null, ""), OPEN));
        assertRefused(400, () -> AccountRules.checkTeacherProfile(teacherProfile(null, List.of("A1"), null, null, ""), OPEN));
        assertRefused(409, () -> AccountRules.checkTeacherProfile(teacherProfile(List.of("de", "en"), List.of("A1"), null, null, ""), OPEN));
        assertRefused(400, () -> AccountRules.checkTeacherProfile(teacherProfile(List.of("xx"), List.of("A1"), null, null, ""), OPEN));
        assertRefused(400, () -> AccountRules.checkTeacherProfile(teacherProfile(List.of("de"), List.of("D1"), null, null, ""), OPEN));
        assertRefused(400, () -> AccountRules.checkTeacherProfile(
                teacherProfile(List.of("de"), Arrays.asList("A1", null), null, null, ""), OPEN));
        assertRefused(400, () -> AccountRules.checkTeacherProfile(teacherProfile(List.of("de"), List.of("A1"), 0, null, ""), OPEN));
        assertRefused(400, () -> AccountRules.checkTeacherProfile(teacherProfile(List.of("de"), List.of("A1"), 501, null, ""), OPEN));
        assertRefused(400, () -> AccountRules.checkTeacherProfile(teacherProfile(List.of("de"), List.of("A1"), null, 36, ""), OPEN));
        assertRefused(400, () -> AccountRules.checkTeacherProfile(
                teacherProfile(List.of("de"), List.of("A1"), null, null, "x".repeat(501)), OPEN));
        assertRefused(400, () -> AccountRules.checkTeacherProfile(new TeacherProfileRequest(
                List.of("de"), List.of("A1"), null, null, null, false, null, null), OPEN));
        assertRefused(400, () -> AccountRules.checkTeacherProfile(new TeacherProfileRequest(
                List.of("de"), List.of("A1"), null, null, null, null, "self", null), OPEN));
        assertRefused(400, () -> AccountRules.checkTeacherProfile(new TeacherProfileRequest(
                List.of("de"), List.of("A1"), null, null, null, true, "externally", null), OPEN));
    }

    @Test
    void leCompteGardeSonConstructeurHistoriqueEtExposeSaLangue() {
        Account legacy = active("learner");
        assertNull(legacy.languageId());
        assertFalse(legacy.accompanied());
        Account learner = new Account(UUID.randomUUID(), "Élève", "learner", UUID.randomUUID(), "active", null, Set.of(), "de");
        assertTrue(learner.accompanied());
        assertEquals("de", learner.toProfile().languageId());
        assertEquals(learner.teacherId(), learner.toProfile().teacherId());
    }

    @Test
    void leCorrecteurDesigneConcerneUnEleveAutonomeEtExigeLaPermission() {
        Account autonomous = active("learner");
        assertDoesNotThrow(() -> AccountRules.checkReviewerAssignment(autonomous, active("staff", "correction")));
        assertDoesNotThrow(() -> AccountRules.checkReviewerAssignment(autonomous, null));
        Account accompanied = account("learner", "active", UUID.randomUUID());
        assertRefused(409, () -> AccountRules.checkReviewerAssignment(accompanied, active("staff", "correction")));
        assertRefused(409, () -> AccountRules.checkReviewerAssignment(autonomous, active("staff", "catalogue")));
        assertRefused(409, () -> AccountRules.checkReviewerAssignment(autonomous, account("teacher", "disabled", null, "correction")));
        assertRefused(400, () -> AccountRules.checkReviewerAssignment(autonomous, active("learner", "correction")));
    }

    // --- Profil modifiable (EVO-015) ---

    private static Account withProfile(String role, String name, String bio, UUID photoId) {
        return new Account(UUID.randomUUID(), name, role, null, "active", null, Set.of(), null, "lea@example.org", bio,
                photoId, photoId == null ? null : "https://projet.supabase.co/storage/v1/object/public/linguacap-avatars/"
                        + photoId.toString().replace("-", "") + ".jpg");
    }

    @Test
    void leNomAfficheEstNormaliseEtBorne() {
        assertEquals("Léa Martin", AccountRules.checkDisplayName("  Léa \t  Martin \n"));
        assertEquals("Jo", AccountRules.checkDisplayName("Jo"));
        assertEquals("A".repeat(80), AccountRules.checkDisplayName("A".repeat(80)));
        assertEquals("Zoë 🌻", AccountRules.checkDisplayName("Zoë 🌻"));
        assertRefused(400, () -> AccountRules.checkDisplayName(null));
        assertRefused(400, () -> AccountRules.checkDisplayName(""));
        assertRefused(400, () -> AccountRules.checkDisplayName("   \u00A0  "));
        assertRefused(400, () -> AccountRules.checkDisplayName("L"));
        assertRefused(400, () -> AccountRules.checkDisplayName("A".repeat(81)));
        assertRefused(400, () -> AccountRules.checkDisplayName("12"));
        assertRefused(400, () -> AccountRules.checkDisplayName("Admin\u202Enimda"));
        assertRefused(400, () -> AccountRules.checkDisplayName("Léa\u0000"));
    }

    @Test
    void laPresentationDependDuRoleEtResteDuTexteSimple() {
        assertEquals(300, AccountRules.bioLimit("learner"));
        assertEquals(500, AccountRules.bioLimit("teacher"));
        assertEquals(500, AccountRules.bioLimit("staff"));
        assertEquals("", AccountRules.checkBio("learner", null));
        assertEquals("", AccountRules.checkBio("learner", "   \n "));
        assertEquals("Bonjour,\n\nj’apprends l’allemand.", AccountRules.checkBio("learner",
                "  Bonjour,  \r\n\r\n\r\n\r\nj’apprends l’allemand.\t "));
        assertEquals("é".repeat(300), AccountRules.checkBio("learner", "é".repeat(300)));
        assertEquals("🌻".repeat(300), AccountRules.checkBio("learner", "🌻".repeat(300)));
        assertRefused(400, () -> AccountRules.checkBio("learner", "x".repeat(301)));
        assertEquals("x".repeat(500), AccountRules.checkBio("teacher", "x".repeat(500)));
        assertRefused(400, () -> AccountRules.checkBio("teacher", "x".repeat(501)));
        assertRefused(400, () -> AccountRules.checkBio("teacher", "Texte\u0007"));
        assertRefused(400, () -> AccountRules.checkBio("teacher", "Texte \u2066caché\u2069"));
    }

    @Test
    void uneModificationNeGardeQueCeQuiChange() {
        UUID photo = UUID.randomUUID();
        Account learner = withProfile("learner", "Léa Martin", "J’aime lire.", photo);
        var same = AccountRules.checkProfileUpdate(learner,
                new AccountRules.ProfileUpdate(" Léa  Martin ", "J’aime lire. ", true, photo));
        assertTrue(same.isEmpty());
        assertEquals(List.of(), same.fields());

        var renamed = AccountRules.checkProfileUpdate(learner, new AccountRules.ProfileUpdate("Léa M.", null, false, null));
        assertEquals("Léa M.", renamed.displayName());
        assertNull(renamed.bio());
        assertFalse(renamed.photoChange());
        assertEquals(List.of("displayName"), renamed.fields());

        var removed = AccountRules.checkProfileUpdate(learner, new AccountRules.ProfileUpdate(null, "", true, null));
        assertEquals("", removed.bio());
        assertTrue(removed.photoChange());
        assertNull(removed.photoId());
        assertEquals(List.of("bio", "photo"), removed.fields());

        UUID other = UUID.randomUUID();
        var changed = AccountRules.checkProfileUpdate(withProfile("teacher", "Marie Weber", "", null),
                new AccountRules.ProfileUpdate(null, "x".repeat(450), true, other));
        assertEquals(other, changed.photoId());
        assertEquals(450, changed.bio().length());

        // Retirer une photo absente ne change rien ; un nom vide ou une présentation trop longue sont refusés.
        assertTrue(AccountRules.checkProfileUpdate(withProfile("learner", "Léa", "", null),
                new AccountRules.ProfileUpdate(null, null, true, null)).isEmpty());
        assertRefused(400, () -> AccountRules.checkProfileUpdate(learner, new AccountRules.ProfileUpdate("  ", null, false, null)));
        assertRefused(400, () -> AccountRules.checkProfileUpdate(learner,
                new AccountRules.ProfileUpdate(null, "x".repeat(301), false, null)));
    }

    @Test
    void leDebitDesModificationsEstBorneATrenteParHeure() {
        assertDoesNotThrow(() -> AccountRules.checkProfileRate(0));
        assertDoesNotThrow(() -> AccountRules.checkProfileRate(29));
        assertRefused(409, () -> AccountRules.checkProfileRate(30));
    }

    @Test
    void seulesLesAdressesDePhotoDeMediasSontAcceptees() {
        assertTrue(AccountRules.validPhotoUrl(
                "https://projet.supabase.co/storage/v1/object/public/linguacap-avatars/0123456789abcdef0123456789abcdef.jpg"));
        assertTrue(AccountRules.validPhotoUrl("http://127.0.0.1:54321/storage/v1/object/public/linguacap-avatars/a.jpg"));
        assertTrue(AccountRules.validPhotoUrl("http://localhost:54321/storage/v1/object/public/linguacap-avatars/a.jpg"));
        assertFalse(AccountRules.validPhotoUrl(null));
        assertFalse(AccountRules.validPhotoUrl("http://exemple.org/photo.jpg"));
        assertFalse(AccountRules.validPhotoUrl("http://127.0.0.1.exemple.org/photo.jpg"));
        assertFalse(AccountRules.validPhotoUrl("javascript:alert(1)"));
        assertFalse(AccountRules.validPhotoUrl("https://exemple.org/une photo.jpg"));
    }

    @Test
    void lAdresseRecopieeDeSupabaseEstValidee() {
        assertTrue(AccountRules.validEmail(AccountRules.normalizeEmail("  Lea.Martin@Example.org ")));
        assertFalse(AccountRules.validEmail(""));
        assertFalse(AccountRules.validEmail("sans-arobase"));
        assertFalse(AccountRules.validEmail("a@b." + "c".repeat(260)));
    }

    @Test
    void leProfilExposeLaPresentationEtLaPhoto() {
        UUID photo = UUID.randomUUID();
        Account learner = withProfile("learner", "Léa", "Bonjour", photo);
        assertEquals("Bonjour", learner.toProfile().bio());
        assertTrue(learner.toProfile().photoUrl().endsWith(".jpg"));
        assertEquals("", active("learner").bio());
        assertNull(active("learner").toProfile().photoUrl());
        assertEquals("nouvelle@example.org", learner.withEmail("nouvelle@example.org").email());
        assertEquals(photo, learner.withEmail("nouvelle@example.org").photoId());
    }

    // ---- Vague 3 : état d'accès (EVO-016, EVO-049) ----

    private static Account withDeletion(Account account, String status, String requestedBy) {
        return new Account(account.id(), account.displayName(), account.role(), account.teacherId(), account.status(),
                null, account.permissions(), account.languageId(), "lea@example.org", "", null, null,
                new Account.OpenDeletion(UUID.randomUUID(), status, NOW.plusDays(14), requestedBy));
    }

    private static Account withEmail(String role, String status, String email) {
        return new Account(UUID.randomUUID(), "Léa", role, null, status, null, Set.of(), null, email, "", null, null);
    }

    @Test
    void lEtatDAccesSuitLInscriptionEtLaSuppression() {
        assertEquals("open", AccountRules.accessState(active("learner")));
        assertEquals("open", AccountRules.accessState(active("admin")));
        assertEquals("pending_approval", AccountRules.accessState(account("learner", "pending", null)));
        assertEquals("pending_approval", AccountRules.accessState(account("teacher", "pending", null)));
        assertEquals("deletion_scheduled", AccountRules.accessState(withDeletion(active("learner"), "scheduled", "self")));
        assertEquals("deletion_scheduled", AccountRules.accessState(withDeletion(active("teacher"), "waiting", "admin")));
        assertEquals("deletion_scheduled", AccountRules.accessState(withDeletion(active("learner"), "failed", "self")));
        // Retrait d'une inscription en cours d'exécution : la suppression l'emporte.
        assertEquals("deletion_scheduled",
                AccountRules.accessState(withDeletion(account("learner", "pending", null), "processing", "self")));
    }

    /** Compte désactivé par la personne elle-même (EVO-071). */
    private static Account selfDeactivated(String role) {
        return new Account(UUID.randomUUID(), "Compte " + role, role, null, "disabled", null, Set.of(), null, null, "",
                null, null, null, Set.of(), false, false, null, Map.of(), NOW);
    }

    @Test
    void unCompteDesactiveParLaPersonneNOuvreQueSaReactivation() {
        assertEquals("deactivated", AccountRules.accessState(selfDeactivated("learner")));
        assertTrue(selfDeactivated("teacher").selfDeactivated());
        // Désactivé par l'administration : refusé dès /me, jamais dans cet état.
        assertFalse(account("learner", "disabled", null).selfDeactivated());
        // Une suppression ouverte l'emporte.
        assertEquals("deletion_scheduled", AccountRules.accessState(withDeletion(selfDeactivated("learner"), "scheduled", "admin")));
    }

    @Test
    void seulsLeSupraEtLeDernierAdministrateurNePeuventPasSeDesactiver() {
        assertDoesNotThrow(() -> AccountRules.checkSelfDeactivation(active("learner"), 0));
        assertDoesNotThrow(() -> AccountRules.checkSelfDeactivation(active("teacher"), 0));
        assertDoesNotThrow(() -> AccountRules.checkSelfDeactivation(active("admin"), 1));
        assertRefused(409, () -> AccountRules.checkSelfDeactivation(active("admin"), 0));
        assertRefused(409, () -> AccountRules.checkSelfDeactivation(active("admin").withRank("super", Map.of()), 3));
        assertRefused(409, () -> AccountRules.checkSelfDeactivation(selfDeactivated("learner"), 0));
    }

    @Test
    void seulLeTitulaireAnnuleSaDemandeAvantLExecution() {
        assertTrue(withDeletion(active("learner"), "scheduled", "self").deletion().cancellableBySelf());
        assertTrue(withDeletion(active("teacher"), "waiting", "self").deletion().cancellableBySelf());
        assertFalse(withDeletion(active("learner"), "scheduled", "admin").deletion().cancellableBySelf());
        assertFalse(withDeletion(active("learner"), "processing", "self").deletion().cancellableBySelf());
        assertFalse(withDeletion(active("learner"), "failed", "self").deletion().cancellableBySelf());
    }

    @Test
    void uneInscriptionEnAttenteEtUnComptesSupprimeNeSeGerentPas() {
        Account pending = account("learner", "pending", null);
        Account erased = account("learner", "erased", null);
        assertRefused(409, () -> AccountRules.checkStatusChange(ADMIN, pending, "disabled", 1));
        assertRefused(409, () -> AccountRules.checkStatusChange(ADMIN, erased, "active", 1));
        assertRefused(400, () -> AccountRules.checkStatusChange(ADMIN, pending, "erased", 1));
        assertRefused(400, () -> AccountRules.checkStatusChange(ADMIN, active("learner"), "pending", 1));
        assertRefused(409, () -> AccountRules.checkRoleChange(ADMIN, account("teacher", "pending", null), "staff", 1, 0));
        assertRefused(409, () -> AccountRules.checkPermissions(account("teacher", "erased", null), List.of("catalogue")));
        assertRefused(409, () -> AccountRules.checkTeacherAssignment(pending, active("teacher")));
        assertRefused(404, () -> AccountRules.checkTeacherAssignment(erased, active("teacher")));
        assertRefused(404, () -> AccountRules.checkReviewerAssignment(erased, null));
        assertRefused(409, () -> AccountRules.checkReviewerAssignment(pending, null));
        assertRefused(400, () -> AccountRules.checkTeacherAssignment(active("learner"), account("teacher", "pending", null)));
    }

    @Test
    void laSuppressionParLeTitulaireExigeLAdresseDuCompte() {
        Account learner = withEmail("learner", "active", "lea@example.org");
        assertDoesNotThrow(() -> AccountRules.checkSelfDeletion(learner, "  Lea@Example.ORG "));
        assertRefused(400, () -> AccountRules.checkSelfDeletion(learner, "autre@example.org"));
        assertRefused(400, () -> AccountRules.checkSelfDeletion(learner, ""));
        assertRefused(400, () -> AccountRules.checkSelfDeletion(learner, null));
        assertRefused(400, () -> AccountRules.checkSelfDeletion(withEmail("learner", "active", null), "lea@example.org"));
        assertRefused(409, () -> AccountRules.checkSelfDeletion(withEmail("learner", "pending", "lea@example.org"),
                "lea@example.org"));
    }

    @Test
    void laSuppressionParLAdministrationEstEncadree() {
        Account learner = active("learner");
        assertEquals("", AccountRules.checkAdminDeletion(ADMIN, learner, "grace", null));
        assertEquals("Demande écrite du 2 décembre", AccountRules.checkAdminDeletion(ADMIN, learner, "now",
                "  Demande écrite du 2 décembre \n"));
        assertRefused(404, () -> AccountRules.checkAdminDeletion(ADMIN, null, "now", ""));
        assertRefused(400, () -> AccountRules.checkAdminDeletion(ADMIN, learner, "later", ""));
        assertRefused(400, () -> AccountRules.checkAdminDeletion(ADMIN, learner, null, ""));
        Account self = new Account(ADMIN, "Admin", "admin", null, "active", null, Set.of());
        assertRefused(409, () -> AccountRules.checkAdminDeletion(ADMIN, self, "now", ""));
        assertRefused(409, () -> AccountRules.checkAdminDeletion(ADMIN, account("learner", "erased", null), "now", ""));
        assertRefused(409, () -> AccountRules.checkAdminDeletion(ADMIN, account("learner", "pending", null), "now", ""));
        assertRefused(400, () -> AccountRules.checkAdminDeletion(ADMIN, learner, "grace", "x".repeat(501)));
        assertRefused(400, () -> AccountRules.checkAdminDeletion(ADMIN, learner, "grace", "motif\u0007"));
        // Un compte désactivé peut être supprimé.
        assertEquals("", AccountRules.checkAdminDeletion(ADMIN, account("learner", "disabled", null), "grace", ""));
    }

    @Test
    void leDernierAdministrateurActifResteToujours() {
        assertRefused(409, () -> AccountRules.checkLastAdmin(active("admin"), 0));
        assertDoesNotThrow(() -> AccountRules.checkLastAdmin(active("admin"), 1));
        assertDoesNotThrow(() -> AccountRules.checkLastAdmin(active("teacher"), 0));
        assertDoesNotThrow(() -> AccountRules.checkLastAdmin(account("admin", "disabled", null), 0));
        assertEquals(14, AccountRules.DELETION_GRACE.toDays());
    }

    private static Account accepting(String status, Account.OpenDeletion deletion, String... acceptances) {
        return new Account(UUID.randomUUID(), "Léa", "learner", null, status, null, Set.of(), "de", "lea@example.org", "",
                null, null, deletion, Set.of(acceptances));
    }

    @Test
    void lesTextesSontAAccepterParUnCompteOuvertQuiNeLesAPasDansLaVersionCourante() {
        assertTrue(AccountRules.termsPending(accepting("active", null), "2026-12"));
        assertTrue(AccountRules.termsPending(accepting("active", null, "terms:2026-12"), "2026-12"));
        assertTrue(AccountRules.termsPending(accepting("active", null, "terms:2026-06", "privacy:2026-06"), "2026-12"));
        assertFalse(AccountRules.termsPending(accepting("active", null, "terms:2026-12", "privacy:2026-12"), "2026-12"));
        // Ancienne version acceptée en plus de la courante : rien à accepter.
        assertFalse(AccountRules.termsPending(
                accepting("active", null, "terms:2026-06", "privacy:2026-06", "terms:2026-12", "privacy:2026-12"), "2026-12"));
        // Seul un compte ouvert est concerné : l'inscription en attente et la suppression programmée ont leur propre écran.
        assertFalse(AccountRules.termsPending(accepting("pending", null), "2026-12"));
        assertFalse(AccountRules.termsPending(accepting("active",
                new Account.OpenDeletion(UUID.randomUUID(), "scheduled", OffsetDateTime.now(), "self")), "2026-12"));
        // Les comptes construits sans acceptations (anciens constructeurs) n'en portent aucune.
        assertTrue(AccountRules.termsPending(active("teacher"), "2026-12"));
    }

    @Test
    void lAcceptationNeVautQuePourLaVersionCourante() {
        assertEquals("2026-12", AccountRules.checkTermsAcceptance("2026-12", "2026-12", "2026-12"));
        for (String[] versions : new String[][] {{"2026-06", "2026-12"}, {"2026-12", "2026-06"}, {null, "2026-12"},
                {"2026-12", null}, {"", ""}}) {
            WebApplicationException error = assertThrows(WebApplicationException.class,
                    () -> AccountRules.checkTermsAcceptance(versions[0], versions[1], "2026-12"));
            assertEquals(400, error.getResponse().getStatus());
        }
    }
}
