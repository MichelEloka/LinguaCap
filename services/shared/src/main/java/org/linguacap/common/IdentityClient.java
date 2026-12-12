package org.linguacap.common;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import java.util.UUID;

@ApplicationScoped
public class IdentityClient {
    @Inject ServiceClient services;
    @ConfigProperty(name = "lingua.services.identity") String base;

    public JsonNode current(UUID actor) {
        return services.request(base, "/v1/me", "GET", actor, null);
    }

    public JsonNode learner(UUID actor, UUID learner) {
        return services.request(base, "/v1/learners/" + learner, "GET", actor, null);
    }

    public JsonNode learners(UUID actor) {
        return services.request(base, "/v1/learners", "GET", actor, null);
    }

    /**
     * Testeur (EVO-058) d'après le profil courant ({@link #current}) : espace « Tests », indépendant du rôle. Faux si le
     * champ manque (Identités antérieur à 1.17.0) ou n'est pas un booléen.
     */
    public static boolean tester(JsonNode profile) {
        return profile != null && profile.path("tester").booleanValue();
    }

    /**
     * Compte de test (EVO-058) d'après le profil courant : créé par l'invitation d'un testeur, masqué des vrais comptes.
     * Faux si le champ manque ou n'est pas un booléen.
     */
    public static boolean testAccount(JsonNode profile) {
        return profile != null && profile.path("testAccount").booleanValue();
    }
}
