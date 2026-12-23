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
 * professeur ou de l'administration, ceux du correcteur désigné, les liens de suivi (EVO-022, routes internes
 * {@code follow} et {@code follow-links}, lues à chaque requête, sans cache). Les noms et photos lus sont retenus dans
 * tracking.people pour nommer les auteurs.
 */
@RequestScoped
class ExchangeDirectory {
    static final Set<String> ROLES = Set.of("learner", "teacher", "staff", "admin", "follower");
    /** Nom montré à la place de celui du supra administrateur (EVO-069), comme côté Identités et Apprentissage. */
    static final String HIDDEN_NAME = "L’équipe LinguaKlar";
    private static final int BATCH = 200;

    @Inject Actor actor;
    @Inject IdentityClient identities;
    @Inject ServiceClient services;
    @Inject ExchangeStore store;
    @Inject SchoolStore schools;

    @ConfigProperty(name = "lingua.services.identity") String identityUrl;

    private JsonNode me;
    private Caller caller;
    private Set<UUID> schoolLearners;

    /**
     * Élève vu par Identités : nom, photo, professeur référent, correcteur désigné et droit de correction de l'appelant ;
     * schoolTeacher (EVO-098) : l'appelant est professeur actif de l'école active de l'élève (écoles projetées par Suivi).
     * role (EVO-144) : « learner », ou le rôle du titulaire d'un fil de l'équipe qui n'est pas élève (teacher, staff,
     * follower), sans équipe ni droit de correction.
     */
    record Learner(UUID id, String name, String photoUrl, UUID teacherId, UUID reviewerId, boolean canGrade,
                   boolean schoolTeacher, String role) {
        Learner(UUID id, String name, String photoUrl, UUID teacherId, UUID reviewerId, boolean canGrade,
                boolean schoolTeacher) {
            this(id, name, photoUrl, teacherId, reviewerId, canGrade, schoolTeacher, ExchangeRules.LEARNER);
        }

        Learner(UUID id, String name, String photoUrl, UUID teacherId, UUID reviewerId, boolean canGrade) {
            this(id, name, photoUrl, teacherId, reviewerId, canGrade, false, ExchangeRules.LEARNER);
        }

        /** Titulaire d'un fil de l'équipe qui n'est pas élève (EVO-144). */
        static Learner account(UUID id, String name, String photoUrl, String role) {
            return new Learner(id, name, photoUrl, null, null, false, false, role);
        }

        /** Le titulaire n'est pas élève : seul son fil de l'équipe existe. */
        boolean account() {
            return !ExchangeRules.LEARNER.equals(role);
        }

        Team team() {
            return account() ? Team.account(id) : new Team(id, teacherId, reviewerId, canGrade, schoolTeacher);
        }
    }

    /**
     * Lien de suivi vu par Identités (route interne, sans adresse) : état servi aux autres services (« active » seulement
     * si les deux comptes sont actifs), relation, lien imposé, dates, noms et photos des deux comptes ;
     * teacherCertificatePending (EVO-142, route {@code /follow} seulement) : le professeur de l'élève n'a pas encore son
     * titre (faux s'il est absent : Identités pas encore déployé).
     */
    record FollowLink(UUID linkId, UUID learnerId, UUID followerId, String status, String relation, boolean imposed,
                      String since, String endedAt, String learnerName, String learnerPhotoUrl, String learnerLanguageId,
                      String followerName, String followerPhotoUrl, boolean teacherCertificatePending) {
        FollowLink(UUID linkId, UUID learnerId, UUID followerId, String status, String relation, boolean imposed,
                   String since, String endedAt, String learnerName, String learnerPhotoUrl, String learnerLanguageId,
                   String followerName, String followerPhotoUrl) {
            this(linkId, learnerId, followerId, status, relation, imposed, since, endedAt, learnerName, learnerPhotoUrl,
                    learnerLanguageId, followerName, followerPhotoUrl, false);
        }

        boolean active() {
            return "active".equals(status);
        }
    }

    /** Appelant, lu chez Identités une fois par requête ; son nom et sa photo sont retenus. */
    Caller caller() {
        if (caller != null) return caller;
        UUID id = actor.id();
        me = identities.current(id);
        String role = me.path("role").asText("");
        // La permission Correction ne vaut que pour le personnel : jamais pour un élève ni pour un suiveur.
        boolean staff = ExchangeRules.STAFF_ROLES.contains(role);
        // EVO-144 : écrire au nom de l'équipe, droit messages.team de l'administrateur (relu à chaque requête).
        boolean teamWriter = teamWriter(me);
        caller = new Caller(id, role, staff && Permissions.has(me, Permissions.CORRECTION), teamWriter);
        // Droit projeté pour les envois push des messages écrits à l'équipe (tracking.account_flags.team_writer).
        if (ExchangeRules.ADMIN.equals(role) && schools != null) schools.markTeamWriter(id, teamWriter);
        // Supra administrateur (EVO-069) : invisible des autres comptes, ses messages portent le nom de l'équipe.
        boolean hidden = "super".equals(me.path("adminRank").asText(""));
        store.remember(List.of(new Person(id, hidden ? HIDDEN_NAME : me.path("displayName").asText(""), role,
                hidden ? null : text(me, "photoUrl"))));
        // Journal (EVO-099) : le supra administrateur n'y figure jamais, même avant que son rang soit projeté.
        if (hidden && schools != null) schools.markSuper(id);
        return caller;
    }

    /** Administrateur qui écrit aux utilisateurs au nom de l'équipe : droit messages.team dans /v1/me (EVO-144). */
    static boolean teamWriter(JsonNode me) {
        if (me == null || !ExchangeRules.ADMIN.equals(me.path("role").asText(""))) return false;
        for (JsonNode right : me.path("rights")) if (ExchangeRules.TEAM_RIGHT.equals(right.asText())) return true;
        return false;
    }

    /**
     * Titulaire d'un fil (EVO-144) : l'appelant lui-même s'il n'est pas élève (son fil de l'équipe), sinon l'élève lu chez
     * Identités ; pour l'administration et le fil de l'équipe, tout autre compte (GET /v1/admin/users/{id}) : professeur,
     * principal, suiveur, personnel, jamais un administrateur (il fait partie de l'équipe). 404 sinon. Un compte qui
     * n'est pas élève n'a que le fil de l'équipe (les autres canaux : 404 par ExchangeRules).
     */
    Learner owner(UUID ownerId, String channel) {
        Caller current = caller();
        if (current.id().equals(ownerId) && !current.learner()) {
            if (current.admin()) throw HttpError.notFound(ADMIN_HAS_NO_THREAD);
            return Learner.account(ownerId, me.path("displayName").asText(""), text(me, "photoUrl"), current.role());
        }
        Learner learner = learners(List.of(ownerId)).get(ownerId);
        if (learner != null) return learner;
        if (current.admin() && ExchangeRules.TEAM.equals(channel)) {
            Learner account = account(ownerId);
            if (account != null) return account;
        }
        throw HttpError.notFound("Élève introuvable.");
    }

    /** Administrateur sur son propre fil de l'équipe : il n'en a pas, il en fait partie (EVO-144). */
    static final String ADMIN_HAS_NO_THREAD = "Un administrateur fait partie de l’équipe : il n’a pas de conversation avec elle.";

    /**
     * Compte qui n'est pas élève, lu chez Identités pour l'administration (GET /v1/admin/users/{id}) ; null s'il est
     * inconnu, invisible (supra administrateur), administrateur, en attente ou effacé. Son nom et sa photo sont retenus.
     */
    Learner account(UUID accountId) {
        var result = services.exchange(identityUrl, "/v1/admin/users/" + accountId, "GET", caller().id(), null, "", "",
                false, "");
        if (result.status() == 404 || result.status() == 403) return null;
        if (result.status() != 200 || result.body() == null || !result.body().isObject()) {
            throw HttpError.unavailable("Les comptes sont momentanément indisponibles.");
        }
        JsonNode user = result.body().path("user");
        String role = user.path("role").asText("");
        String status = user.path("status").asText("");
        if (!ACCOUNT_ROLES.contains(role) || !("active".equals(status) || "disabled".equals(status))) return null;
        Learner account = Learner.account(accountId, user.path("displayName").asText(""), text(user, "photoUrl"), role);
        store.remember(List.of(new Person(accountId, account.name(), role, account.photoUrl())));
        return account;
    }

    /** Comptes qui ne sont pas élèves et qui ont un fil de l'équipe (EVO-144) : jamais un administrateur. */
    static final Set<String> ACCOUNT_ROLES = Set.of("teacher", "staff", "follower");

    /**
     * Élèves de l'école de l'appelant professeur (membre actif d'une école active, plan §2), d'après les écoles
     * projetées par Suivi ; vide pour un autre rôle ou hors école. Lu une fois par requête.
     */
    Set<UUID> schoolLearners() {
        if (schoolLearners != null) return schoolLearners;
        Caller current = caller();
        schoolLearners = current.teacher() && schools != null ? schools.schoolLearnersOf(current.id()) : Set.of();
        return schoolLearners;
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
        Set<UUID> school = schoolLearners();
        for (int from = 0; from < ids.size(); from += BATCH) {
            JsonNode rights = services.request(identityUrl, "/v1/internal/identity/graders", "POST", callerId,
                    Map.of("learnerIds", ids.subList(from, Math.min(ids.size(), from + BATCH))));
            for (JsonNode right : rights) {
                UUID id = ExchangeRules.uuidOrNull(right.path("learnerId").asText(null));
                if (id == null) continue;
                Learner learner = new Learner(id, right.path("displayName").asText(""), text(right, "photoUrl"),
                        uuid(right, "teacherId"), uuid(right, "reviewerId"), right.path("canGrade").asBoolean(false),
                        school.contains(id));
                learners.put(id, learner);
                seen.add(new Person(id, learner.name(), "learner", learner.photoUrl()));
            }
        }
        store.remember(seen);
        return learners;
    }

    /**
     * Noms affichés d'élèves lus chez Identités pour le compte de l'appelant (camarades d'une école, EVO-100), sans rien
     * retenir : la photo n'est servie qu'à qui peut corriger l'élève, et un nom sans photo ne doit pas effacer celle
     * retenue par Suivi.
     */
    Map<UUID, String> learnerNames(Collection<UUID> learnerIds) {
        Map<UUID, String> names = new LinkedHashMap<>();
        List<UUID> ids = List.copyOf(new LinkedHashSet<>(learnerIds));
        UUID callerId = caller().id();
        for (int from = 0; from < ids.size(); from += BATCH) {
            JsonNode rights = services.request(identityUrl, "/v1/internal/identity/graders", "POST", callerId,
                    Map.of("learnerIds", ids.subList(from, Math.min(ids.size(), from + BATCH))));
            for (JsonNode right : rights) {
                UUID id = ExchangeRules.uuidOrNull(right.path("learnerId").asText(null));
                if (id != null) names.put(id, right.path("displayName").asText(""));
            }
        }
        return names;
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

    /**
     * Lien entre ce suiveur et cet élève (le plus pertinent : ouvert d'abord, sinon le plus récent), ou null s'il n'y en
     * a aucun (404 d'Identités). Lu à chaque appel : un lien retiré ou un compte désactivé ferme l'accès aussitôt.
     */
    FollowLink follow(UUID followerId, UUID learnerId) {
        var result = services.exchange(identityUrl, "/v1/internal/identity/follow?followerId=" + followerId
                + "&learnerId=" + learnerId, "GET", caller().id(), null, "", "", false, "");
        if (result.status() == 404) return null;
        if (result.status() != 200 || result.body() == null || !result.body().isObject()) {
            throw HttpError.unavailable("Les liens de suivi sont momentanément indisponibles.");
        }
        FollowLink link = link(result.body(), learnerId, followerId);
        if (link != null) rememberLinks(List.of(link));
        return link;
    }

    /** Liens de suivi de cet élève, de tous états (vide si Identités ne les connaît pas). */
    List<FollowLink> followLinksOfLearner(UUID learnerId) {
        return followLinks("learnerId=" + learnerId);
    }

    /** Liens de suivi de ce suiveur, de tous états (vide si Identités ne les connaît pas). */
    List<FollowLink> followLinksOfFollower(UUID followerId) {
        return followLinks("followerId=" + followerId);
    }

    private List<FollowLink> followLinks(String query) {
        var result = services.exchange(identityUrl, "/v1/internal/identity/follow-links?" + query, "GET", caller().id(),
                null, "", "", false, "");
        if (result.status() == 404) return List.of();
        if (result.status() != 200 || result.body() == null || !result.body().isObject()) {
            throw HttpError.unavailable("Les liens de suivi sont momentanément indisponibles.");
        }
        List<FollowLink> links = new ArrayList<>();
        for (JsonNode node : result.body().path("links")) {
            FollowLink link = link(node, null, null);
            if (link != null) links.add(link);
        }
        rememberLinks(links);
        return links;
    }

    /** Lien lu d'une réponse d'Identités ; les identifiants manquants sont pris dans la requête, sinon le lien est ignoré. */
    static FollowLink link(JsonNode node, UUID learnerId, UUID followerId) {
        UUID linkId = uuid(node, "linkId");
        if (linkId == null) linkId = uuid(node, "id");
        UUID learner = uuid(node, "learnerId");
        UUID follower = uuid(node, "followerId");
        if (learner == null) learner = learnerId;
        if (follower == null) follower = followerId;
        if (learner == null || follower == null) return null;
        return new FollowLink(linkId, learner, follower, node.path("status").asText(""), text(node, "relation"),
                node.path("imposed").asBoolean(false), text(node, "since"), text(node, "endedAt"), text(node, "learnerName"),
                text(node, "learnerPhotoUrl"), text(node, "learnerLanguageId"), text(node, "followerName"),
                text(node, "followerPhotoUrl"), node.path("teacherCertificatePending").asBoolean(false));
    }

    /** Noms et photos lus dans les liens, retenus pour nommer les auteurs des fils. */
    private void rememberLinks(List<FollowLink> links) {
        List<Person> seen = new ArrayList<>();
        for (FollowLink link : links) {
            if (link.learnerName() != null) {
                seen.add(new Person(link.learnerId(), link.learnerName(), "learner", link.learnerPhotoUrl()));
            }
            if (link.followerName() != null) {
                seen.add(new Person(link.followerId(), link.followerName(), ExchangeRules.FOLLOWER, link.followerPhotoUrl()));
            }
        }
        if (!seen.isEmpty()) store.remember(seen);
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
