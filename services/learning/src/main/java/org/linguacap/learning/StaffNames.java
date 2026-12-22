package org.linguacap.learning;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.ws.rs.WebApplicationException;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.linguacap.common.IdentityClient;
import org.linguacap.common.ServiceClient;

/**
 * Noms affichés de l'auteur d'une modification ou d'une note du professeur (EVO-014), avec les seules lectures que
 * l'appelant a déjà le droit de faire : son propre profil, le professeur référent de l'élève (vue de l'élève) ou la
 * fiche d'un utilisateur (administration). Sinon, et si Identités ne répond pas : « L’équipe LinguaKlar ». Un cache par
 * appel évite les lectures répétées.
 */
@ApplicationScoped
class StaffNames {
    static final String TEAM = "L’équipe LinguaKlar";

    @Inject IdentityClient identities;
    @Inject ServiceClient services;

    @ConfigProperty(name = "lingua.services.identity")
    String identityUrl;

    /** Résolution des noms pour un appelant ; viewer : appelant vis-à-vis de l'élève concerné. */
    Resolver resolver(LearnerAccess.Viewer viewer) {
        return new Resolver(viewer);
    }

    final class Resolver {
        private final LearnerAccess.Viewer viewer;
        private final Map<UUID, String> names = new HashMap<>();

        private Resolver(LearnerAccess.Viewer viewer) {
            this.viewer = viewer;
        }

        String name(UUID authorId) {
            if (authorId == null) return TEAM;
            return names.computeIfAbsent(authorId, this::lookup);
        }

        private String lookup(UUID authorId) {
            try {
                if (authorId.equals(viewer.callerId())) {
                    return display(identities.current(viewer.callerId()).path("displayName"));
                }
                if (viewer.learner() && authorId.equals(viewer.teacherId())) {
                    JsonNode card = services.request(identityUrl, "/v1/me/teacher", "GET", viewer.callerId(), null);
                    return card == null || card.isNull() ? TEAM : display(card.path("displayName"));
                }
                if (viewer.admin()) {
                    var result = services.exchange(identityUrl, "/v1/admin/users/" + authorId, "GET", viewer.callerId(),
                            null, "", "", false, "");
                    if (result.status() == 200) return display(result.body().path("user").path("displayName"));
                }
            } catch (WebApplicationException unavailable) {
                return TEAM;
            }
            return TEAM;
        }
    }

    private static String display(JsonNode name) {
        String value = name == null || name.isNull() ? "" : name.asText("").strip();
        return value.isEmpty() ? TEAM : value;
    }
}
