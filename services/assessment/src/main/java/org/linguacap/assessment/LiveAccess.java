package org.linguacap.assessment;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.util.UUID;
import org.linguacap.assessment.LiveRules.Viewer;
import org.linguacap.assessment.LiveStore.Quiz;
import org.linguacap.common.HttpError;
import org.linguacap.common.IdentityClient;

/** Compte qui appelle les routes du quiz en direct : rôle, nom et école active ; quiz qu'il peut lire. */
@ApplicationScoped
class LiveAccess {
    @Inject IdentityClient identities;
    @Inject LiveCircles circles;
    @Inject LiveStore store;

    /** Rôle et nom (GET /v1/me) ; école active d'après les cercles d'Identités, lus seulement s'il a une école. */
    record Caller(Viewer viewer, String name, String schoolName) {}

    Caller caller(UUID id) {
        JsonNode me = identities.current(id);
        String role = me.path("role").asText("");
        JsonNode circle = null;
        if (("teacher".equals(role) || "learner".equals(role)) && me.path("school").isObject()
                && "active".equals(me.path("school").path("status").asText())) {
            circle = circles.circles(id);
        }
        Viewer viewer = LiveRules.viewer(id, role, circle);
        String schoolName = viewer.schoolId() == null ? null : circle.path("school").path("name").asText("");
        return new Caller(viewer, me.path("displayName").asText(""), schoolName);
    }

    /** Quiz lisible par le compte (corrigé compris) ; 404 sinon, sans dire qu'il existe. */
    Quiz readable(Viewer viewer, UUID id) {
        Quiz quiz = store.quiz(id);
        if (!LiveRules.canRead(viewer, quiz.ref())) throw HttpError.notFound("Quiz introuvable.");
        return quiz;
    }
}
