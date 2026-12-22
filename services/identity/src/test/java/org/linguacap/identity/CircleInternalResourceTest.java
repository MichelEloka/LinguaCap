package org.linguacap.identity;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.ws.rs.WebApplicationException;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.function.Executable;
import org.linguacap.common.Actor;
import org.linguacap.identity.CircleStore.ClassScope;
import org.linguacap.identity.CircleStore.Person;
import org.linguacap.identity.CircleStore.SchoolScope;

/**
 * Routes internes des cercles (plan §1.3), sans base : place de l'observateur dans une école ou une classe (statuts 403,
 * 404, 409, administration), forme des membres (« Prénom I. », photo valide seulement), saisie, secret vérifié d'abord.
 */
class CircleInternalResourceTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final UUID SCHOOL = UUID.fromString("5c000000-0000-4000-8000-000000000001");

    static int status(Executable action) {
        return assertThrows(WebApplicationException.class, action).getResponse().getStatus();
    }

    static Person person(String role) {
        return new Person(UUID.randomUUID(), role, "active");
    }

    @Test
    void placeDansUneEcole() {
        SchoolScope active = new SchoolScope(SCHOOL, "École des Tilleuls", "active");
        assertEquals("principal", CircleInternalResource.schoolViewerRole(person("teacher"), active, "principal"));
        assertEquals("learner", CircleInternalResource.schoolViewerRole(person("learner"), active, "learner"));
        assertEquals("admin", CircleInternalResource.schoolViewerRole(person("admin"), active, null), "l'administration lit tout");
        assertEquals(403, status(() -> CircleInternalResource.schoolViewerRole(person("learner"), active, null)));
        assertEquals(403, status(() -> CircleInternalResource.schoolViewerRole(new Person(UUID.randomUUID(), "learner", "disabled"),
                active, "learner")), "un compte désactivé ne voit plus son école");
        assertEquals(403, status(() -> CircleInternalResource.schoolViewerRole(null, active, null)));
        assertEquals(404, status(() -> CircleInternalResource.schoolViewerRole(person("learner"), null, null)));
        assertEquals(404, status(() -> CircleInternalResource.schoolViewerRole(person("learner"),
                new SchoolScope(SCHOOL, "Ancienne", "deleted"), "learner")));
        SchoolScope suspended = new SchoolScope(SCHOOL, "École des Tilleuls", "suspended");
        assertEquals(409, status(() -> CircleInternalResource.schoolViewerRole(person("teacher"), suspended, "teacher")));
        assertEquals("admin", CircleInternalResource.schoolViewerRole(person("admin"), suspended, null));
    }

    @Test
    void placeDansUneClasse() {
        ClassScope schoolClass = new ClassScope(UUID.randomUUID(), "B1 · objectif", SCHOOL, "active", "B1", false);
        assertEquals("learner", CircleInternalResource.classViewerRole(person("learner"), schoolClass, "learner", "learner"));
        assertEquals("teacher", CircleInternalResource.classViewerRole(person("teacher"), schoolClass, "teacher", "principal"),
                "le rôle dans la classe passe avant celui de l'école");
        assertEquals("principal", CircleInternalResource.classViewerRole(person("teacher"), schoolClass, null, "principal"));
        assertEquals("teacher", CircleInternalResource.classViewerRole(person("teacher"), schoolClass, null, "teacher"),
                "un professeur de l'école lit une classe de l'école");
        assertEquals(403, status(() -> CircleInternalResource.classViewerRole(person("learner"), schoolClass, null, "learner")),
                "un élève de l'école hors de la classe");
        assertEquals("admin", CircleInternalResource.classViewerRole(person("admin"), schoolClass, null, null));
        ClassScope personal = new ClassScope(UUID.randomUUID(), "Niveau A2", null, null, "A2", false);
        assertEquals(403, status(() -> CircleInternalResource.classViewerRole(person("teacher"), personal, null, null)));
        assertEquals(404, status(() -> CircleInternalResource.classViewerRole(person("teacher"), null, null, null)));
        assertEquals(404, status(() -> CircleInternalResource.classViewerRole(person("teacher"),
                new ClassScope(UUID.randomUUID(), "Vieille", null, null, "A1", true), "teacher", null)),
                "classe archivée : elle ne compte plus");
        assertEquals(409, status(() -> CircleInternalResource.classViewerRole(person("learner"),
                new ClassScope(UUID.randomUUID(), "B1", SCHOOL, "suspended", "B1", false), "learner", "learner")));
    }

    @Test
    void membreAvecNomCourtEtPhotoValide() {
        UUID id = UUID.randomUUID();
        CircleInternalResource.CircleMember member = CircleInternalResource.member(
                new CircleStore.CircleMemberRow(id, "learner", "Chloé Martin", "https://exemple.fr/photo.webp"));
        assertEquals(new CircleInternalResource.CircleMember(id, "learner", "Chloé M.", "Chloé Martin",
                "https://exemple.fr/photo.webp"), member);
        assertNull(CircleInternalResource.member(new CircleStore.CircleMemberRow(id, "teacher", "Marie Weber",
                "javascript:alert(1)")).photoUrl());
    }

    @Test
    void saisieDesRoutesEtSecretVerifieDAbord() {
        CircleInternalResource resource = new CircleInternalResource();
        List<Boolean> checked = new ArrayList<>();
        resource.actor = new Actor() {
            @Override
            public UUID id() {
                checked.add(true);
                return UUID.randomUUID();
            }
        };
        assertEquals(400, status(() -> resource.circles("pas-un-identifiant")));
        assertEquals(400, status(() -> resource.members(JSON.createObjectNode())));
        ObjectNode body = JSON.createObjectNode().put("viewerId", UUID.randomUUID().toString());
        body.putObject("scope").put("kind", "district").put("id", UUID.randomUUID().toString());
        assertEquals(400, status(() -> resource.members(body)));
        ObjectNode check = JSON.createObjectNode().put("viewerId", UUID.randomUUID().toString());
        var others = check.putArray("otherIds");
        for (int index = 0; index <= ClassRules.MAX_CHECK; index++) others.add(UUID.randomUUID().toString());
        assertEquals(400, status(() -> resource.check(check)), "200 comptes au plus");
        assertTrue(checked.size() >= 4, "le secret interne est vérifié avant toute lecture");
    }
}
