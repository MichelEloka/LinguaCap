package org.linguacap.tracking;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.enterprise.context.RequestScoped;
import jakarta.inject.Inject;
import jakarta.ws.rs.WebApplicationException;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;
import org.linguacap.common.IdentityClient;
import org.linguacap.common.Permissions;
import org.linguacap.common.ServiceClient;
import org.linguacap.tracking.ExchangeRules.Caller;
import org.linguacap.tracking.ExchangeRules.Team;
import org.linguacap.tracking.ExchangeStore.Person;

/**
 * Identités vues par les échanges, pour le compte de l'appelant et en direct : son profil (lu une fois par requête),
 * l'équipe d'un élève et le droit de correction (route interne des correcteurs, par lots de 200), les élèves du
 * professeur ou de l'administration, ceux du correcteur désigné. Les noms et photos lus sont retenus dans
 * tracking.people pour nommer les auteurs.
 */
@RequestScoped
class ExchangeDirectory {
    static final Set<String> ROLES = Set.of("learner", "teacher", "staff", "admin");
    private static final int BATCH = 200;

    @Inject Actor actor;
    @Inject IdentityClient identities;
    @Inject ServiceClient services;
    @Inject ExchangeStore store;

    @ConfigProperty(name = "lingua.services.identity") String identityUrl;

    private JsonNode me;
    private Caller caller;

    /** Élève vu par Identités : nom, photo, professeur référent, correcteur désigné et droit de correction de l'appelant. */
    record Learner(UUID id, String name, String photoUrl, UUID teacherId, UUID reviewerId, boolean canGrade) {
        Team team() {
            return new Team(id, teacherId, reviewerId, canGrade);
        }
    }

    /** Appelant, lu chez Identités une fois par requête ; son nom et sa photo sont retenus. */
    Caller caller() {
        if (caller != null) return caller;
        UUID id = actor.id();
        me = identities.current(id);
        String role = me.path("role").asText("");
        caller = new Caller(id, role, Permissions.has(me, Permissions.CORRECTION));
        store.remember(List.of(new Person(id, me.path("displayName").asText(""), role, text(me, "photoUrl"))));
        return caller;
    }

    /** Profil de l'appelant (GET /v1/me). */
    JsonNode me() {
        caller();
        return me;
    }

    /**
     * Équipe et droits de ces élèves, lus chez Identités pour le compte de l'appelant (élèves inconnus absents). Les noms
     * et photos des élèves sont retenus.
     */
    Map<UUID, Learner> learners(Collection<UUID> learnerIds) {
        Map<UUID, Learner> learners = new LinkedHashMap<>();
        List<UUID> ids = List.copyOf(new LinkedHashSet<>(learnerIds));
        if (ids.isEmpty()) return learners;
        UUID callerId = caller().id();
        List<Person> seen = new ArrayList<>();
        for (int from = 0; from < ids.size(); from += BATCH) {
            JsonNode rights = services.request(identityUrl, "/v1/internal/identity/graders", "POST", callerId,
                    Map.of("learnerIds", ids.subList(from, Math.min(ids.size(), from + BATCH))));
            for (JsonNode right : rights) {
                UUID id = ExchangeRules.uuidOrNull(right.path("learnerId").asText(null));
                if (id == null) continue;
                Learner learner = new Learner(id, right.path("displayName").asText(""), text(right, "photoUrl"),
                        uuid(right, "teacherId"), uuid(right, "reviewerId"), right.path("canGrade").asBoolean(false));
                learners.put(id, learner);
                seen.add(new Person(id, learner.name(), "learner", learner.photoUrl()));
            }
        }
        store.remember(seen);
        return learners;
    }

    /** Élève consulté, ou 404. */
    Learner learner(UUID learnerId) {
        Learner learner = learners(List.of(learnerId)).get(learnerId);
        if (learner == null) throw HttpError.notFound("Élève introuvable.");
        return learner;
    }

    /**
     * Élèves de l'appelant chez Identités (GET /v1/learners) : ceux du professeur référent, tous pour l'administration ;
     * vide pour un autre rôle. canGrade vaut vrai (droit du référent et de l'administration).
     */
    Map<UUID, Learner> roster() {
        Caller current = caller();
        Map<UUID, Learner> learners = new LinkedHashMap<>();
        if (!current.teacher() && !current.admin()) return learners;
        List<Person> seen = new ArrayList<>();
        for (JsonNode profile : identities.learners(current.id())) {
            UUID id = ExchangeRules.uuidOrNull(profile.path("id").asText(null));
            if (id == null) continue;
            UUID teacherId = uuid(profile, "teacherId");
            if (current.teacher() && !current.id().equals(teacherId)) continue;
            Learner learner = new Learner(id, profile.path("displayName").asText(""), text(profile, "photoUrl"),
                    teacherId, null, true);
            learners.put(id, learner);
            seen.add(new Person(id, learner.name(), "learner", learner.photoUrl()));
        }
        store.remember(seen);
        return learners;
    }

    /**
     * Élèves autonomes dont l'appelant est le correcteur désigné (permission Correction) : candidats tirés du Suivi,
     * confirmés en direct par Identités.
     */
    Map<UUID, Learner> reviewed() {
        Caller current = caller();
        Map<UUID, Learner> reviewed = new LinkedHashMap<>();
        if (!current.correction()) return reviewed;
        List<UUID> candidates = store.reviewCandidates(current.id());
        for (Learner learner : learners(candidates).values()) {
            if (current.id().equals(learner.reviewerId()) && learner.teacherId() == null && learner.canGrade()) {
                reviewed.put(learner.id(), learner);
            }
        }
        return reviewed;
    }

    /** Carte du professeur référent de l'élève appelant (nom, photo), ou null ; une indisponibilité donne null. */
    JsonNode teacherCard() {
        try {
            JsonNode card = services.request(identityUrl, "/v1/me/teacher", "GET", caller().id(), null);
            if (card == null || !card.isObject()) return null;
            UUID id = uuid(card, "id");
            if (id != null) store.remember(List.of(new Person(id, card.path("displayName").asText(""), "teacher",
                    text(card, "photoUrl"))));
            return card;
        } catch (WebApplicationException error) {
            return null;
        }
    }

    static UUID uuid(JsonNode node, String field) {
        return node.hasNonNull(field) ? ExchangeRules.uuidOrNull(node.get(field).asText()) : null;
    }

    static String text(JsonNode node, String field) {
        if (!node.hasNonNull(field)) return null;
        String value = node.get(field).asText("").strip();
        return value.isEmpty() ? null : value;
    }
}
