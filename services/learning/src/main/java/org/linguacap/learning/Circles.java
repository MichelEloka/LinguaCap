package org.linguacap.learning;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.Response;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.linguacap.common.HttpError;
import org.linguacap.common.IdentityClient;
import org.linguacap.common.ServiceClient;

/**
 * Cercles d'un compte, lus chez Identités (plan commun §1.3, routes internes livrées par le lot A) : école et classes
 * ({@code GET /v1/internal/identity/circles/{userId}}), membres d'une classe ou d'une école
 * ({@code POST …/circles/members}) et camarades partagés ({@code POST …/circles/check}). Tant que ces routes n'existent
 * pas (Identités déployée avant le lot A), l'école se lit dans le profil ({@code GET /v1/me}, champ school), sans
 * classe ; les membres et la vérification répondent alors « aucun ».
 */
@ApplicationScoped
class Circles {
    private static final Logger LOG = Logger.getLogger(Circles.class);
    static final int MAX_CHECK = 200;

    @Inject ServiceClient services;
    @Inject IdentityClient identities;

    @ConfigProperty(name = "lingua.services.identity")
    String identityUrl;

    /** École de l'appelant : rôle principal, teacher ou learner ; état de l'école (active, suspended). */
    record School(UUID id, String name, String role, String status) {
        boolean active() {
            return status == null || "active".equals(status);
        }

        boolean teacher() {
            return "principal".equals(role) || "teacher".equals(role);
        }
    }

    record ClassRef(UUID id, String name, UUID schoolId, String role, String levelCode) {}

    /** Cercles d'un compte : rôle du profil, école (null sans école active) et classes non archivées. */
    record Circle(UUID userId, String role, School school, List<ClassRef> classes) {
        ClassRef classOf(UUID classId) {
            return classes.stream().filter(item -> item.id().equals(classId)).findFirst().orElse(null);
        }
    }

    record Member(UUID id, String role, String shortName, String displayName, String photoUrl) {}

    record Scope(String kind, UUID id, String name, UUID schoolId, String levelCode) {}

    record Members(Scope scope, String viewerRole, List<Member> members) {
        List<Member> learners() {
            return members.stream().filter(member -> "learner".equals(member.role())).toList();
        }
    }

    record Shared(UUID id, boolean school, List<UUID> classIds) {}

    Circle circle(UUID userId) {
        ServiceClient.Result result = services.exchange(identityUrl, "/v1/internal/identity/circles/" + userId, "GET",
                userId, null, "", "", false, "");
        if (result.status() == 200 && result.body() != null) return parseCircle(userId, result.body());
        if (result.status() != 404) {
            LOG.warnf("Identity circles unavailable (HTTP %d)", result.status());
            throw HttpError.unavailable("Les classes et l’école sont temporairement indisponibles.");
        }
        // Routes des cercles pas encore déployées : école du profil, sans classe.
        return fromProfile(userId, identities.current(userId));
    }

    /** Membres d'une classe ou d'une école vus par l'appelant (403, 404, 409 d'Identités relayés). */
    Members members(UUID viewerId, String kind, UUID scopeId) {
        ServiceClient.Result result = services.exchange(identityUrl, "/v1/internal/identity/circles/members", "POST",
                viewerId, Map.of("viewerId", viewerId, "scope", Map.of("kind", kind, "id", scopeId)), "", "", false, "");
        if (result.status() == 200 && result.body() != null) return parseMembers(result.body());
        if (result.status() == 403 || result.status() == 404 || result.status() == 409) {
            throw new WebApplicationException(Response.status(result.status()).entity(result.body()).build());
        }
        LOG.warnf("Identity circle members unavailable (HTTP %d)", result.status());
        throw HttpError.unavailable("Les classes et l’école sont temporairement indisponibles.");
    }

    /** Membres d'une école, ou liste vide si Identités ne les sert pas encore (mot mystère : repli). */
    List<Member> schoolMembersOrEmpty(UUID viewerId, UUID schoolId) {
        try {
            return members(viewerId, "school", schoolId).members();
        } catch (WebApplicationException error) {
            return List.of();
        }
    }

    /** Camarades qui partagent une école ou une classe avec l'appelant (200 au plus). */
    List<Shared> check(UUID viewerId, List<UUID> others) {
        if (others.isEmpty()) return List.of();
        ServiceClient.Result result = services.exchange(identityUrl, "/v1/internal/identity/circles/check", "POST",
                viewerId, Map.of("viewerId", viewerId, "otherIds", others.subList(0, Math.min(MAX_CHECK, others.size()))),
                "", "", false, "");
        if (result.status() == 200 && result.body() != null) return parseShared(result.body());
        if (result.status() == 404) return List.of();
        throw HttpError.unavailable("Les classes et l’école sont temporairement indisponibles.");
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Lecture des réponses (testée sans service)

    static Circle parseCircle(UUID userId, JsonNode body) {
        School school = school(body.path("school"));
        List<ClassRef> classes = new ArrayList<>();
        for (JsonNode item : body.path("classes")) {
            UUID id = uuid(item.path("id").asText(null));
            if (id == null) continue;
            classes.add(new ClassRef(id, item.path("name").asText(""), uuid(item.path("schoolId").asText(null)),
                    item.path("role").asText("learner"), item.path("levelCode").asText(null)));
        }
        return new Circle(userId, body.path("role").asText(""), school, List.copyOf(classes));
    }

    /** Repli : rôle et école du profil (MySchool de GET /v1/me), sans classe. */
    static Circle fromProfile(UUID userId, JsonNode me) {
        return new Circle(userId, me.path("role").asText(""), school(me.path("school")), List.of());
    }

    private static School school(JsonNode node) {
        if (node == null || !node.isObject()) return null;
        UUID id = uuid(node.path("id").asText(null));
        if (id == null) return null;
        String status = node.path("status").asText("active");
        String role = node.path("role").asText("");
        // Adhésion en attente ou école supprimée : pas d'école pour les jeux.
        if ("pending".equals(role) || "deleted".equals(status)) return null;
        return new School(id, node.path("name").asText(""), role, status);
    }

    static Members parseMembers(JsonNode body) {
        JsonNode scope = body.path("scope");
        Scope parsed = new Scope(scope.path("kind").asText(""), uuid(scope.path("id").asText(null)),
                scope.path("name").asText(""), uuid(scope.path("schoolId").asText(null)), scope.path("levelCode").asText(null));
        List<Member> members = new ArrayList<>();
        for (JsonNode item : body.path("members")) {
            UUID id = uuid(item.path("id").asText(null));
            if (id == null) continue;
            members.add(new Member(id, item.path("role").asText(""), item.path("shortName").asText(""),
                    item.path("displayName").asText(""), item.path("photoUrl").asText(null)));
        }
        return new Members(parsed, body.path("viewerRole").asText(""), List.copyOf(members));
    }

    static List<Shared> parseShared(JsonNode body) {
        List<Shared> shared = new ArrayList<>();
        for (JsonNode item : body.path("shared")) {
            UUID id = uuid(item.path("id").asText(null));
            if (id == null) continue;
            List<UUID> classIds = new ArrayList<>();
            for (JsonNode classId : item.path("classIds")) {
                UUID value = uuid(classId.asText(null));
                if (value != null) classIds.add(value);
            }
            shared.add(new Shared(id, item.path("school").asBoolean(false), List.copyOf(classIds)));
        }
        return List.copyOf(shared);
    }

    /** « Prénom I. » : premier mot et initiale du dernier (même règle que SchoolRules.shortName de Suivi). */
    static String shortName(String displayName) {
        if (displayName == null || displayName.isBlank()) return "";
        String[] words = displayName.strip().split("\\s+");
        if (words.length == 1) return words[0];
        String last = words[words.length - 1];
        return words[0] + " " + last.substring(0, last.offsetByCodePoints(0, 1)).toUpperCase(Locale.FRENCH) + ".";
    }

    private static UUID uuid(String value) {
        if (value == null) return null;
        try {
            return UUID.fromString(value);
        } catch (IllegalArgumentException error) {
            return null;
        }
    }
}
