package org.linguacap.identity;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import java.util.List;
import java.util.UUID;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;
import org.linguacap.identity.CircleStore.ClassScope;
import org.linguacap.identity.CircleStore.Person;
import org.linguacap.identity.CircleStore.SchoolScope;

/**
 * Cercles d'un compte pour les autres services (plan .travail/plan-classes-jeux.md §1.3, interfaces partagées des lots
 * A, B et C) : routes internes appelées avec le secret interne (non exposées par la passerelle), sans cache ; l'appelant
 * technique n'est pas vérifié au-delà du secret (le service appelant a déjà son utilisateur, passé dans le corps).
 * <ul>
 *   <li>{@code GET /{userId}} : école (adhésion active d'une école active) et classes actives du compte ;</li>
 *   <li>{@code POST /members} { viewerId, scope: { kind: class|school, id } } : membres d'une classe ou d'une école vus par
 *   l'observateur (403 s'il n'en est pas membre, l'administration lisant tout ; 404 périmètre inconnu ou classe archivée ;
 *   409 école suspendue ; 2 000 membres au plus) ;</li>
 *   <li>{@code POST /check} { viewerId, otherIds ≤ 200 } : comptes qui partagent une école ou une classe avec
 *   l'observateur (les autres sont absents de la réponse).</li>
 * </ul>
 * Seuls les comptes ouverts comptent ; noms courts « Prénom I. » ({@link ClassRules#shortName}).
 */
@Path("/v1/internal/identity/circles")
@Produces(MediaType.APPLICATION_JSON)
public class CircleInternalResource {
    @Inject Actor actor;
    @Inject CircleStore store;

    /** École et classes du compte ; 404 compte inconnu ; un compte qui n'est pas ouvert n'a ni école ni classe. */
    @GET
    @Path("/{userId}")
    public Circles circles(@PathParam("userId") String userValue) {
        actor.id();
        UUID userId = id(userValue, "userId");
        Person person = store.person(userId);
        if (person == null) throw HttpError.notFound("Compte introuvable.");
        if (!person.open()) return new Circles(userId, person.role(), null, List.of());
        return new Circles(userId, person.role(), store.school(userId), store.classes(userId));
    }

    @POST
    @Path("/members")
    @Consumes(MediaType.APPLICATION_JSON)
    public CircleMembers members(JsonNode body) {
        actor.id();
        UUID viewerId = ClassRules.uuid(body, "viewerId", "Indiquez viewerId.");
        JsonNode scope = body == null ? null : body.get("scope");
        String kind = scope == null ? null : scope.path("kind").asText(null);
        if (!"class".equals(kind) && !"school".equals(kind)) throw HttpError.badRequest("Indiquez scope.kind : class ou school.");
        UUID scopeId = ClassRules.uuid(scope, "id", "Indiquez scope.id.");
        Person viewer = store.person(viewerId);
        if ("school".equals(kind)) {
            SchoolScope school = store.schoolScope(scopeId);
            String role = schoolViewerRole(viewer, school, viewer == null ? null : store.schoolRole(scopeId, viewerId));
            List<CircleMember> members = store.schoolMembers(scopeId, ClassRules.MAX_CIRCLE_MEMBERS).stream()
                    .map(CircleInternalResource::member).toList();
            return new CircleMembers(new Scope("school", scopeId, school.name(), scopeId, null), role, members);
        }
        ClassScope clazz = store.classScope(scopeId);
        String schoolRole = viewer == null || clazz == null || clazz.schoolId() == null ? null
                : store.schoolRole(clazz.schoolId(), viewerId);
        String role = classViewerRole(viewer, clazz, viewer == null || clazz == null ? null : store.classRole(scopeId, viewerId),
                schoolRole);
        List<CircleMember> members = store.classMembers(scopeId, ClassRules.MAX_CIRCLE_MEMBERS).stream()
                .map(CircleInternalResource::member).toList();
        return new CircleMembers(new Scope("class", scopeId, clazz.name(), clazz.schoolId(), clazz.levelCode()), role, members);
    }

    @POST
    @Path("/check")
    @Consumes(MediaType.APPLICATION_JSON)
    public SharedCircles check(JsonNode body) {
        actor.id();
        UUID viewerId = ClassRules.uuid(body, "viewerId", "Indiquez viewerId.");
        List<UUID> others = ClassRules.ids(body, "otherIds", ClassRules.MAX_CHECK,
                "Vérifiez " + ClassRules.MAX_CHECK + " comptes au plus à la fois.");
        Person viewer = store.person(viewerId);
        if (viewer == null || !viewer.open() || others.isEmpty()) return new SharedCircles(List.of());
        return new SharedCircles(store.shared(viewerId, others).stream()
                .map(row -> new Shared(row.id(), row.school(), row.classIds())).toList());
    }

    // --- Règles (testées sans base) -------------------------------------------------------------------------------------

    /**
     * Place de l'observateur dans une école : admin (administration, lit tout, même une école suspendue), sinon son
     * rôle de membre actif (principal, teacher, learner). 404 école inconnue ou supprimée ; 403 non-membre ou compte
     * qui n'est pas ouvert ; 409 école suspendue.
     */
    static String schoolViewerRole(Person viewer, SchoolScope school, String memberRole) {
        if (school == null || "deleted".equals(school.status())) throw HttpError.notFound("École introuvable.");
        if (viewer == null || !viewer.open()) throw HttpError.forbidden("Cette école est réservée à ses membres.");
        if (ClassRules.ADMIN.equals(viewer.role())) return ClassRules.ADMIN;
        if (memberRole == null) throw HttpError.forbidden("Cette école est réservée à ses membres.");
        if ("suspended".equals(school.status())) throw HttpError.conflict(ClassRules.SUSPENDED);
        return memberRole;
    }

    /**
     * Place de l'observateur dans une classe : admin ; teacher ou learner (membre) ; principal ou teacher (professeur de
     * l'école d'une classe d'école). 404 classe inconnue ou archivée ; 403 hors de ces personnes ; 409 école suspendue
     * (hors administration).
     */
    static String classViewerRole(Person viewer, ClassScope clazz, String classRole, String schoolRole) {
        if (clazz == null || clazz.archived() || "deleted".equals(clazz.schoolStatus())) {
            throw HttpError.notFound(ClassRules.NOT_FOUND);
        }
        if (viewer == null || !viewer.open()) throw HttpError.forbidden(ClassRules.MEMBERS_ONLY);
        if (ClassRules.ADMIN.equals(viewer.role())) return ClassRules.ADMIN;
        String role = classRole != null ? classRole
                : ClassRules.PRINCIPAL.equals(schoolRole) ? ClassRules.PRINCIPAL
                : ClassRules.TEACHER.equals(schoolRole) ? ClassRules.TEACHER : null;
        if (role == null) throw HttpError.forbidden(ClassRules.MEMBERS_ONLY);
        if ("suspended".equals(clazz.schoolStatus())) throw HttpError.conflict(ClassRules.SUSPENDED);
        return role;
    }

    static CircleMember member(CircleStore.CircleMemberRow row) {
        return new CircleMember(row.id(), row.role(), ClassRules.shortName(row.displayName()), row.displayName(),
                AccountRules.validPhotoUrl(row.photoUrl()) ? row.photoUrl() : null);
    }

    private static UUID id(String value, String name) {
        try {
            if (value == null) throw new IllegalArgumentException();
            return UUID.fromString(value);
        } catch (IllegalArgumentException error) {
            throw HttpError.badRequest("Paramètre " + name + " invalide.");
        }
    }

    // --- Formes (plan §1.3, exactes) ------------------------------------------------------------------------------------

    /** École du compte : role principal, teacher ou learner ; status : active (seules les écoles actives comptent). */
    public record CircleSchool(UUID id, String name, String role, String status) {}

    /** Classe active du compte : role teacher ou learner ; mode target ou reached ; schoolId null pour une classe personnelle. */
    public record CircleClass(UUID id, String name, UUID schoolId, String role, String levelCode, String mode) {}

    /** role : rôle du compte (learner, teacher, admin, staff, follower). */
    public record Circles(UUID userId, String role, CircleSchool school, List<CircleClass> classes) {}

    /** Périmètre lu : kind class ou school ; schoolId (l'école elle-même pour kind school) ; levelCode d'une classe. */
    public record Scope(String kind, UUID id, String name, UUID schoolId, String levelCode) {}

    /** Membre : role learner, teacher ou principal ; shortName « Prénom I. ». */
    public record CircleMember(UUID id, String role, String shortName, String displayName, String photoUrl) {}

    /** viewerRole : learner, teacher, principal ou admin. */
    public record CircleMembers(Scope scope, String viewerRole, List<CircleMember> members) {}

    /** Compte qui partage l'école de l'observateur (school) et ces classes actives (classIds). */
    public record Shared(UUID id, boolean school, List<UUID> classIds) {}

    public record SharedCircles(List<Shared> shared) {}
}
