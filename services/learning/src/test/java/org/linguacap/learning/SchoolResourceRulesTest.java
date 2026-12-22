package org.linguacap.learning;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.ws.rs.WebApplicationException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.function.Executable;
import org.linguacap.learning.SchoolResourceRules.Staff;

/**
 * Ressources partagées d'une école (EVO-126, plan §2.3), sans base : profil lu chez Identités, lecture et modification
 * par les professeurs actifs de l'école, l'auteur parti sans accès, archivage et bascule du partage par l'auteur ou le
 * principal, version exigée et 409, partage par défaut à la création, champs modifiés de l'historique.
 */
class SchoolResourceRulesTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final UUID SCHOOL = UUID.fromString("a0000000-0000-4000-8000-000000000001");
    private static final UUID OTHER = UUID.fromString("a0000000-0000-4000-8000-000000000002");
    private static final UUID AUTHOR = UUID.fromString("b0000000-0000-4000-8000-000000000001");
    private static final UUID COLLEAGUE = UUID.fromString("b0000000-0000-4000-8000-000000000002");
    private static final UUID PRINCIPAL = UUID.fromString("b0000000-0000-4000-8000-000000000003");
    private static final OffsetDateTime T0 = OffsetDateTime.parse("2026-12-28T09:00:00Z");

    static int status(Executable action) {
        return assertThrows(WebApplicationException.class, action).getResponse().getStatus();
    }

    static ResourceStore.ResourceRow row(UUID school, boolean archived, int version) {
        return new ResourceStore.ResourceRow(UUID.randomUUID(), AUTHOR, "de", "B1", "link", "Podcast du jour", "",
                "https://exemple.fr/podcast", null, 15, T0, T0, archived ? T0 : null, school, school == null ? null : T0,
                school == null ? null : AUTHOR, null, version, "Marie Weber", null);
    }

    static Staff teacher(UUID id, UUID school, boolean principal) {
        return new Staff(id, "teacher", "Prof", school, principal);
    }

    @Test
    void profilLuChezIdentites() {
        ObjectNode profile = JSON.createObjectNode().put("role", "teacher").put("displayName", " Marie Weber ");
        profile.putObject("school").put("id", SCHOOL.toString()).put("role", "principal").put("status", "active");
        Staff staff = Staff.of(AUTHOR, profile);
        assertEquals(SCHOOL, staff.schoolId());
        assertTrue(staff.principal());
        assertEquals("Marie Weber", staff.name());
        profile.putObject("school").put("id", SCHOOL.toString()).put("role", "teacher").put("status", "pending");
        assertNull(Staff.of(AUTHOR, profile).schoolId(), "une demande en attente ne donne aucun accès");
        profile.putObject("school").put("id", SCHOOL.toString()).put("role", "learner").put("status", "active");
        assertNull(Staff.of(AUTHOR, profile).schoolId(), "un élève de l'école n'est pas professeur");
        profile.putNull("school");
        assertNull(Staff.of(AUTHOR, profile).schoolId());
    }

    @Test
    void lesProfesseursDeLEcoleLisentEtModifientLAuteurPartiNonPlus() {
        ResourceStore.ResourceRow shared = row(SCHOOL, false, 3);
        assertTrue(SchoolResourceRules.canRead(teacher(COLLEAGUE, SCHOOL, false), shared));
        assertTrue(SchoolResourceRules.canEdit(teacher(COLLEAGUE, SCHOOL, false), shared));
        assertTrue(SchoolResourceRules.canUse(teacher(COLLEAGUE, SCHOOL, false), shared), "ajout à un parcours, proposition");
        assertFalse(SchoolResourceRules.canRead(teacher(COLLEAGUE, OTHER, false), shared), "professeur d'une autre école");
        assertFalse(SchoolResourceRules.canRead(teacher(AUTHOR, null, false), shared), "l'auteur qui a quitté l'école");
        assertEquals(403, status(() -> SchoolResourceRules.requireRead(teacher(AUTHOR, null, false), shared)));
        assertTrue(SchoolResourceRules.canRead(new Staff(UUID.randomUUID(), "admin", "Admin", null, false), shared));
        ResourceStore.ResourceRow personal = row(null, false, 1);
        assertTrue(SchoolResourceRules.canRead(teacher(AUTHOR, SCHOOL, false), personal));
        assertFalse(SchoolResourceRules.canRead(teacher(COLLEAGUE, SCHOOL, false), personal), "personnelle : rien de partagé");
        assertEquals(409, status(() -> SchoolResourceRules.requireEdit(teacher(COLLEAGUE, SCHOOL, false), row(SCHOOL, true, 4))));
    }

    @Test
    void archivageEtPartageParLAuteurOuLePrincipal() {
        ResourceStore.ResourceRow shared = row(SCHOOL, false, 2);
        assertTrue(SchoolResourceRules.canArchive(teacher(AUTHOR, SCHOOL, false), shared));
        assertTrue(SchoolResourceRules.canArchive(teacher(PRINCIPAL, SCHOOL, true), shared));
        assertFalse(SchoolResourceRules.canArchive(teacher(COLLEAGUE, SCHOOL, false), shared));
        assertEquals(403, status(() -> SchoolResourceRules.checkArchive(teacher(COLLEAGUE, SCHOOL, false), shared)));
        assertTrue(SchoolResourceRules.canToggle(teacher(PRINCIPAL, SCHOOL, true), shared));
        assertFalse(SchoolResourceRules.canToggle(teacher(COLLEAGUE, SCHOOL, false), shared));
        assertEquals(403, status(() -> SchoolResourceRules.checkUnshare(teacher(COLLEAGUE, SCHOOL, false), shared)));
        SchoolResourceRules.checkUnshare(teacher(AUTHOR, SCHOOL, false), shared);
        ResourceStore.ResourceRow personal = row(null, false, 1);
        assertEquals(SCHOOL, SchoolResourceRules.checkShare(teacher(AUTHOR, SCHOOL, false), personal));
        assertEquals(403, status(() -> SchoolResourceRules.checkShare(teacher(COLLEAGUE, SCHOOL, false), personal)));
        assertEquals(409, status(() -> SchoolResourceRules.checkShare(teacher(AUTHOR, null, false), personal)),
                "sans école, rien à partager");
        assertTrue(SchoolResourceRules.canToggle(teacher(AUTHOR, SCHOOL, false), personal));
        assertFalse(SchoolResourceRules.canToggle(teacher(AUTHOR, null, false), personal));
    }

    @Test
    void versionExigeePourUneRessourceDEcole() {
        ResourceStore.ResourceRow shared = row(SCHOOL, false, 3);
        assertEquals(400, status(() -> SchoolResourceRules.checkVersion(shared, null)));
        WebApplicationException stale = assertThrows(WebApplicationException.class,
                () -> SchoolResourceRules.checkVersion(shared, 2));
        assertEquals(409, stale.getResponse().getStatus());
        assertTrue(stale.getResponse().getEntity().toString().contains("Un autre professeur vient de modifier"));
        SchoolResourceRules.checkVersion(shared, 3);
        SchoolResourceRules.checkVersion(row(null, false, 1), null);
        assertEquals(409, status(() -> SchoolResourceRules.checkVersion(row(null, false, 2), 1)));
    }

    @Test
    void partageParDefautALaCreation() {
        assertTrue(SchoolResourceRules.shareOnCreate(teacher(AUTHOR, SCHOOL, false), null));
        assertFalse(SchoolResourceRules.shareOnCreate(teacher(AUTHOR, SCHOOL, false), false));
        assertFalse(SchoolResourceRules.shareOnCreate(teacher(AUTHOR, null, false), true), "professeur seul");
        assertFalse(SchoolResourceRules.shareOnCreate(new Staff(AUTHOR, "admin", "Admin", null, false), true));
    }

    @Test
    void champsModifiesDeLHistorique() {
        ResourceStore.ResourceRow before = row(SCHOOL, false, 1);
        ResourceStore.ResourceRow after = new ResourceStore.ResourceRow(before.id(), AUTHOR, "de", "B2", "link",
                "Podcast de la semaine", "", "https://exemple.fr/podcast", null, 20, T0, T0, null, SCHOOL, T0, AUTHOR,
                COLLEAGUE, 2, "Marie Weber", "Sophie Klein");
        assertEquals(List.of("title", "levelCode", "estimatedMinutes"),
                SchoolResourceRules.changedFields(ResourceStore.snapshot(before), ResourceStore.snapshot(after)));
        assertEquals(List.of(), SchoolResourceRules.changedFields(ResourceStore.snapshot(before), ResourceStore.snapshot(before)));
        assertEquals(List.of(), SchoolResourceRules.changedFields(null, ResourceStore.snapshot(after)));
    }
}
