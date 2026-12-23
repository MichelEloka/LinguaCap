package org.linguacap.assessment;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.linguacap.common.HttpError;
import org.linguacap.common.ServiceClient;

/**
 * Appels du quiz en direct vers les autres services (sens déjà autorisés : Évaluations → Identités, Catalogue) :
 * cercles du compte et membres d'une classe ou d'une école (routes internes d'Identités livrées par le lot A, §1.3),
 * versions publiées et réserve de questions d'un cours (Catalogue, {@code QuizPoolResource}), banque de quiz LinguaKlar
 * publiée d'un niveau (Catalogue, {@code QuizBankResource.Internal}).
 */
@ApplicationScoped
class LiveCircles {
    @Inject ServiceClient services;
    @ConfigProperty(name = "lingua.services.identity") String identityUrl;
    @ConfigProperty(name = "lingua.services.catalogue") String catalogueUrl;

    /** {@code { userId, role, school | null, classes: [...] }} : adhésions actives seulement. */
    JsonNode circles(UUID userId) {
        return services.request(identityUrl, "/v1/internal/identity/circles/" + userId, "GET", userId, null);
    }

    /** Membres d'une classe ou d'une école vus par le compte (403 non-membre, 404 inconnu, 409 école suspendue). */
    JsonNode members(UUID viewerId, String kind, UUID id) {
        return services.request(identityUrl, "/v1/internal/identity/circles/members", "POST", viewerId,
                Map.of("viewerId", viewerId.toString(), "scope", Map.of("kind", kind, "id", id.toString())));
    }

    /**
     * EVO-154 : l'autre compte partage-t-il une école ou une classe active avec l'appelant ? (route interne d'Identités
     * {@code /circles/check}, comme les défis en différé d'Apprentissage).
     */
    boolean shares(UUID viewerId, UUID otherId) {
        JsonNode body = services.request(identityUrl, "/v1/internal/identity/circles/check", "POST", viewerId,
                Map.of("viewerId", viewerId.toString(), "otherIds", java.util.List.of(otherId.toString())));
        for (JsonNode shared : body.path("shared")) {
            if (!otherId.toString().equals(shared.path("id").asText())) continue;
            if (shared.path("school").asBoolean(false) || shared.path("classIds").size() > 0) return true;
        }
        return false;
    }

    /** Version publiée (cours) d'un niveau d'allemand, ou 409. */
    UUID publishedVersion(UUID actorId, String levelCode, String languageId) {
        for (JsonNode track : services.request(catalogueUrl, "/v1/tracks", "GET", actorId, null)) {
            if (levelCode.equals(track.path("levelCode").asText()) && languageId.equals(track.path("languageId").asText(languageId))) {
                UUID id = LiveRules.uuid(track.path("versionId").asText(null));
                if (id != null) return id;
            }
        }
        throw HttpError.conflict("Aucun cours " + levelCode + " n’est publié : LinguaKlar ne peut pas encore proposer de quiz à ce niveau.");
    }

    /** Niveaux d'allemand dont un cours est publié, et leur version (quiz LinguaKlar du calendrier, EVO-140). */
    java.util.Map<String, UUID> publishedLevels(UUID actorId) {
        java.util.Map<String, UUID> levels = new java.util.TreeMap<>();
        for (JsonNode track : services.request(catalogueUrl, "/v1/tracks", "GET", actorId, null)) {
            String level = track.path("levelCode").asText("");
            UUID id = LiveRules.uuid(track.path("versionId").asText(null));
            if (id != null && LiveLearners.LEVEL_SET.contains(level) && "de".equals(track.path("languageId").asText("de"))) {
                levels.putIfAbsent(level, id);
            }
        }
        return levels;
    }

    /**
     * Version publiée de la banque de quiz LinguaKlar d'un niveau (EVO-156, Catalogue), ou null : aucune version publiée,
     * ou Catalogue indisponible (le quiz se rabat alors sur les questions des cours).
     */
    JsonNode publishedBank(UUID actorId, String levelCode) {
        try {
            ServiceClient.Result result = services.exchange(catalogueUrl, "/v1/internal/quiz-banks/published/" + levelCode, "GET",
                    actorId, null, "", "", false, "");
            return result.status() == 200 ? result.body() : null;
        } catch (jakarta.ws.rs.WebApplicationException unavailable) {
            return null;
        }
    }

    /** Réserve de questions d'une version, limitée aux modules choisis (identifiants déjà vérifiés). */
    JsonNode pool(UUID actorId, UUID versionId, java.util.List<String> modules) {
        String query = modules.isEmpty() ? "" : "?modules=" + String.join(",", modules).toLowerCase(Locale.ROOT);
        return services.request(catalogueUrl, "/v1/internal/tracks/" + versionId + "/quiz-pool" + query, "GET", actorId, null);
    }
}
