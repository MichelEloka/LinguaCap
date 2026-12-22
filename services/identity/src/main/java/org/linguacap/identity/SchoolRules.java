package org.linguacap.identity;

import com.fasterxml.jackson.databind.JsonNode;
import java.security.SecureRandom;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import org.linguacap.common.HttpError;
import org.linguacap.identity.SchoolResource.SchoolDetail;
import org.linguacap.identity.SchoolResource.SchoolMember;
import org.linguacap.identity.SchoolResource.SchoolMembership;
import org.linguacap.identity.SchoolResource.SchoolPerson;
import org.linguacap.identity.SchoolResource.SchoolRequest;
import org.linguacap.identity.SchoolResource.SchoolSettings;

/**
 * Règles des écoles (EVO-098), sans accès à la base : testées unitairement. Une école a un professeur principal (son
 * créateur, puis celui à qui il transmet le rôle), des professeurs (acceptés par le principal) et des élèves (acceptés
 * par un professeur de l'école, ou par le principal seul selon le réglage, ou entrés par le code d'invitation). Un
 * compte a au plus une adhésion active ou en attente. Chaque élève de l'école garde un référent parmi ses professeurs ;
 * tous les professeurs de l'école le voient, le suivent et le corrigent tant que l'école est active.
 */
final class SchoolRules {
    static final int MIN_NAME = 3;
    static final int MAX_NAME = 80;
    static final int MAX_DESCRIPTION = 1000;
    static final int MAX_MESSAGE = 300;
    static final int MIN_QUERY = 2;
    static final int MAX_QUERY = 80;
    /** Écoles rendues par une recherche, au plus. */
    static final int SEARCH_LIMIT = 20;
    /** Code d'invitation : 8 caractères sans 0, O, 1 ni I (lus sans confusion). */
    static final String CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    static final int CODE_LENGTH = 8;
    static final Set<String> APPROVALS = Set.of("any_teacher", "principal");
    static final Set<String> ADMIN_STATUSES = Set.of("active", "suspended", "deleted");
    static final Set<String> INTENT_ACTIONS = Set.of("create", "join", "code");
    /**
     * Couleur principale d'une école : clé d'une palette fixe, rendue par l'interface (son vert remplacé par elle pour
     * les membres de l'école) ; sapin par défaut.
     */
    static final List<String> COLORS = List.of("sapin", "marine", "petrole", "violet", "bordeaux", "framboise",
            "terracotta", "ardoise");
    static final String DEFAULT_COLOR = "sapin";

    static final String NOT_FOUND = "École introuvable.";
    static final String SUSPENDED = "Cette école est suspendue.";
    static final String DELETED = "Cette école a été supprimée.";
    static final String UNKNOWN_CODE = "Code inconnu.";
    static final String NAME_TAKEN = "Ce nom d’école est déjà pris.";
    static final String REFERENT_OUTSIDE = "Mettez d’abord fin à l’accompagnement de votre professeur (Mon contrat) pour "
            + "rejoindre une école.";
    static final String ONLY_MEMBERS = "Les écoles sont réservées aux élèves et aux professeurs.";
    static final String ALREADY_MEMBER = "Vous faites déjà partie d’une école.";
    static final String ALREADY_PENDING = "Vous avez déjà une demande en attente auprès d’une école : retirez-la d’abord.";
    static final String PRINCIPAL_ONLY = "Seul le principal de l’école peut faire cela.";
    static final String TRANSMIT_FIRST = "Transmettez d’abord votre rôle de principal à un professeur de l’école.";
    /** EVO-103 : l'élève dont le référent enseigne dans l'école la quitte en mettant fin à cet accompagnement. */
    static final String LEAVE_WITH_TEACHER = "Pour quitter l’école, mettez d’abord fin à l’accompagnement de votre "
            + "professeur (Mon contrat).";
    /** EVO-105 : école retirée de la recherche, rejointe à l'inscription seulement par son code ou par invitation. */
    static final String NOT_LISTED = "Cette école ne figure pas dans la recherche : rejoignez-la avec son code "
            + "d’invitation.";

    private static final Pattern CODE = Pattern.compile("[" + CODE_ALPHABET + "]{" + CODE_LENGTH + "}");
    private static final SecureRandom RANDOM = new SecureRandom();

    private SchoolRules() {}

    // ---- Modèle ----

    /** Réglages d'une école ; learnerApproval : any_teacher (défaut) ou principal. */
    record Settings(String learnerApproval, boolean codeEnabled, boolean wallEnabled, boolean peerMessages,
                    boolean rankingEnabled, boolean listed) {
        static final Settings DEFAULT = new Settings("any_teacher", true, true, true, true, true);

        /** Changement partiel déjà contrôlé : une valeur null garde le réglage en place. */
        Settings with(SettingsChange change) {
            return new Settings(change.learnerApproval() == null ? learnerApproval : change.learnerApproval(),
                    change.codeEnabled() == null ? codeEnabled : change.codeEnabled(),
                    change.wallEnabled() == null ? wallEnabled : change.wallEnabled(),
                    change.peerMessages() == null ? peerMessages : change.peerMessages(),
                    change.rankingEnabled() == null ? rankingEnabled : change.rankingEnabled(),
                    change.listed() == null ? listed : change.listed());
        }

        SchoolSettings view() {
            return new SchoolSettings(learnerApproval, codeEnabled, wallEnabled, peerMessages, rankingEnabled, listed);
        }

        /** Réglages portés par l'événement identity.school_settings_changed. */
        Map<String, Object> data() {
            Map<String, Object> data = new LinkedHashMap<>();
            data.put("learnerApproval", learnerApproval);
            data.put("codeEnabled", codeEnabled);
            data.put("wallEnabled", wallEnabled);
            data.put("peerMessages", peerMessages);
            data.put("rankingEnabled", rankingEnabled);
            data.put("listed", listed);
            return data;
        }
    }

    /** Réglages demandés, un ou plusieurs (null : inchangé). */
    record SettingsChange(String learnerApproval, Boolean codeEnabled, Boolean wallEnabled, Boolean peerMessages,
                          Boolean rankingEnabled, Boolean listed) {
        boolean empty() {
            return learnerApproval == null && codeEnabled == null && wallEnabled == null && peerMessages == null
                    && rankingEnabled == null && listed == null;
        }
    }

    /**
     * École lue : status active ou suspended (administration) ; deletedAt : école supprimée (sa ligne reste, sans code
     * ni membre) ; inviteCode : null quand le code est désactivé.
     */
    record School(UUID id, String name, String description, UUID principalId, String status, String inviteCode,
                  Settings settings, OffsetDateTime createdAt, OffsetDateTime updatedAt, UUID createdBy,
                  OffsetDateTime suspendedAt, String suspensionReason, OffsetDateTime deletedAt, String deletionReason,
                  String color, String logoUrl) {
        /** Logo servi seulement s'il a la forme d'une adresse publique (règle de la photo d'un profil). */
        String logo() {
            return AccountRules.validPhotoUrl(logoUrl) ? logoUrl : null;
        }

        /** Image de l'école pour un courriel d'invitation (EVO-117, voir Mailer.SchoolBrand) : nom, logo, couleur. */
        java.util.Map<String, String> brand() {
            java.util.Map<String, String> brand = new java.util.HashMap<>();
            brand.put("school", name == null ? "" : name);
            if (logo() != null) brand.put("schoolLogo", logo());
            brand.put("schoolColor", color == null ? DEFAULT_COLOR : color);
            return brand;
        }

        boolean deleted() {
            return deletedAt != null;
        }

        boolean suspended() {
            return !deleted() && "suspended".equals(status);
        }

        boolean active() {
            return !deleted() && "active".equals(status);
        }

        /** État vu par l'administration : active, suspended ou deleted. */
        String state() {
            return deleted() ? "deleted" : status;
        }
    }

    /**
     * Adhésion (active ou en attente) avec le compte : accountStatus et selfDeactivated (compte désactivé par la
     * personne), teacherId (référent d'un élève).
     */
    record Member(UUID profileId, String role, String status, OffsetDateTime requestedAt, OffsetDateTime joinedAt,
                  UUID decidedBy, String message, String displayName, String photoUrl, String accountStatus,
                  UUID teacherId) {
        boolean active() {
            return "active".equals(status);
        }

        boolean pending() {
            return "pending".equals(status);
        }

        boolean principal() {
            return active() && "principal".equals(role);
        }

        /** Professeur ou principal actif de l'école. */
        boolean teaching() {
            return active() && ("principal".equals(role) || "teacher".equals(role));
        }

        boolean learner() {
            return active() && "learner".equals(role);
        }

        /** Compte ouvert : seul montré dans les listes de l'école et compté. */
        boolean visible() {
            return "active".equals(accountStatus);
        }
    }

    /** École et ses adhésions actives et en attente. */
    record Roster(School school, List<Member> members) {
        Roster {
            members = members == null ? List.of() : List.copyOf(members);
        }

        Member member(UUID profileId) {
            if (profileId == null) return null;
            return members.stream().filter(member -> member.profileId().equals(profileId)).findFirst().orElse(null);
        }

        Member principal() {
            return members.stream().filter(Member::principal).findFirst().orElse(null);
        }

        /** Le compte est professeur ou principal actif de cette école. */
        boolean teaches(UUID profileId) {
            Member member = member(profileId);
            return member != null && member.teaching();
        }

        List<Member> teachers() {
            return members.stream().filter(Member::teaching).toList();
        }

        List<Member> learners() {
            return members.stream().filter(Member::learner).toList();
        }

        List<Member> pending() {
            return members.stream().filter(Member::pending).toList();
        }

        int teacherCount() {
            return (int) teachers().stream().filter(Member::visible).count();
        }

        int learnerCount() {
            return (int) learners().stream().filter(Member::visible).count();
        }
    }

    /** Adhésion d'un compte, avec l'école (non supprimée) : schoolStatus active ou suspended ; schoolColor : sa couleur. */
    record Membership(UUID schoolId, String schoolName, String schoolStatus, String role, String status,
                      String schoolColor, String schoolLogoUrl) {
        boolean pending() {
            return "pending".equals(status);
        }

        boolean active() {
            return "active".equals(status);
        }

        /** Vue du profil (GET /me) : { id, name, role, status, color }. */
        SchoolResource.MySchool view() {
            return new SchoolResource.MySchool(schoolId, schoolName, role, status, schoolColor,
                    AccountRules.validPhotoUrl(schoolLogoUrl) ? schoolLogoUrl : null);
        }
    }

    /**
     * Intention d'école d'une inscription : create (professeur : name, description), join (professeur ou élève :
     * schoolId) ou code (élève : code, et schoolId résolu à la demande).
     */
    record Intent(String action, String name, String description, UUID schoolId, String code) {
        Intent withSchool(UUID resolved) {
            return new Intent(action, name, description, resolved, code);
        }

        /** Forme gardée dans identity.signup_requests.school_intent. */
        Map<String, Object> data() {
            Map<String, Object> data = new LinkedHashMap<>();
            data.put("action", action);
            if (name != null) data.put("name", name);
            if (description != null) data.put("description", description);
            if (schoolId != null) data.put("schoolId", schoolId.toString());
            if (code != null) data.put("code", code);
            return data;
        }

        static Intent of(JsonNode stored) {
            if (stored == null || !stored.isObject() || !INTENT_ACTIONS.contains(stored.path("action").asText(""))) return null;
            UUID schoolId = null;
            try {
                if (stored.hasNonNull("schoolId")) schoolId = UUID.fromString(stored.get("schoolId").asText());
            } catch (IllegalArgumentException error) {
                schoolId = null;
            }
            return new Intent(stored.path("action").asText(), stored.hasNonNull("name") ? stored.get("name").asText() : null,
                    stored.hasNonNull("description") ? stored.get("description").asText() : null, schoolId,
                    stored.hasNonNull("code") ? stored.get("code").asText() : null);
        }
    }

    // ---- Textes ----

    /** Nom de l'école : espaces réduits, 3 à 80 caractères dont une lettre, sans caractère de contrôle. */
    static String checkName(String value) {
        String name = value == null ? "" : value.replaceAll("[\\s\\p{Z}]+", " ").strip();
        if (name.codePoints().anyMatch(AccountRules::forbiddenCharacter)) {
            throw HttpError.badRequest("Le nom de l’école contient des caractères non autorisés.");
        }
        int length = name.codePointCount(0, name.length());
        if (length < MIN_NAME || length > MAX_NAME) {
            throw HttpError.badRequest("Le nom de l’école doit contenir entre " + MIN_NAME + " et " + MAX_NAME + " caractères.");
        }
        if (name.codePoints().noneMatch(Character::isLetter)) {
            throw HttpError.badRequest("Le nom de l’école doit contenir au moins une lettre.");
        }
        return name;
    }

    /** Description facultative : 1 000 caractères au plus, fins de ligne unifiées, sans caractère de contrôle. */
    static String checkDescription(String value) {
        if (value == null) return "";
        String text = value.replace("\r\n", "\n").replace('\r', '\n')
                .replaceAll("[ \\t\\u00A0]+\\n", "\n").replaceAll("\\n{3,}", "\n\n").strip();
        if (text.codePoints().anyMatch(point -> point != '\n' && point != '\t' && AccountRules.forbiddenCharacter(point))) {
            throw HttpError.badRequest("La description contient des caractères non autorisés.");
        }
        if (text.codePointCount(0, text.length()) > MAX_DESCRIPTION) {
            throw HttpError.badRequest("La description doit tenir en " + MAX_DESCRIPTION + " caractères.");
        }
        return text;
    }

    /** Couleur principale : une clé de la palette (400 « Couleur inconnue. » sinon). */
    static String checkColor(String value) {
        if (value == null || !COLORS.contains(value)) throw HttpError.badRequest("Couleur inconnue.");
        return value;
    }

    /** Message d'une demande ou d'une réponse : facultatif, 300 caractères au plus. */
    static String checkMessage(String value) {
        return TeacherRequestRules.checkText(value, MAX_MESSAGE, "Le message");
    }

    /** Motif interne de l'administration (500 caractères) ; requis pour suspendre et supprimer. */
    static String checkReason(String value, boolean required) {
        String text = AccountRules.checkReason(value);
        if (required && text.isEmpty()) throw HttpError.badRequest("Indiquez le motif.");
        return text;
    }

    /** Texte cherché : 2 à 80 caractères, sans caractère de contrôle. */
    static String checkQuery(String value) {
        String query = value == null ? "" : value.replaceAll("[\\s\\p{Z}]+", " ").strip();
        if (query.codePoints().anyMatch(AccountRules::forbiddenCharacter)) {
            throw HttpError.badRequest("La recherche contient des caractères non autorisés.");
        }
        int length = query.codePointCount(0, query.length());
        if (length < MIN_QUERY) throw HttpError.badRequest("Saisissez au moins " + MIN_QUERY + " caractères.");
        if (length > MAX_QUERY) throw HttpError.badRequest("La recherche doit tenir en " + MAX_QUERY + " caractères.");
        return query;
    }

    /** Recherche facultative de l'administration : null sans texte, sinon les mêmes règles. */
    static String checkAdminQuery(String value) {
        return value == null || value.isBlank() ? null : checkQuery(value);
    }

    /** Filtre d'état de l'administration : active, suspended ou deleted ; null : actives et suspendues. */
    static String checkAdminStatus(String value) {
        if (value == null || value.isBlank()) return null;
        if (!ADMIN_STATUSES.contains(value)) throw HttpError.badRequest("État inconnu : active, suspended ou deleted.");
        return value;
    }

    /**
     * Code saisi : espaces et tirets retirés, majuscules ; null s'il n'a pas la forme d'un code (8 caractères de
     * l'alphabet), traité comme un code inconnu.
     */
    static String normalizeCode(String value) {
        if (value == null) return null;
        String code = value.replaceAll("[\\s-]", "").toUpperCase(Locale.ROOT);
        return CODE.matcher(code).matches() ? code : null;
    }

    static String newCode() {
        StringBuilder code = new StringBuilder(CODE_LENGTH);
        for (int index = 0; index < CODE_LENGTH; index++) {
            code.append(CODE_ALPHABET.charAt(RANDOM.nextInt(CODE_ALPHABET.length())));
        }
        return code.toString();
    }

    // ---- Corps des requêtes ----

    /** Corps attendu : un objet JSON (ou rien), sans champ inconnu. */
    static void fields(JsonNode body, Set<String> allowed) {
        if (body == null || body.isNull()) return;
        if (!body.isObject()) throw HttpError.badRequest("Un objet JSON est attendu.");
        body.fieldNames().forEachRemaining(field -> {
            if (!allowed.contains(field)) throw HttpError.badRequest("Champ inconnu : " + field + ".");
        });
    }

    static String text(JsonNode body, String field) {
        JsonNode value = body == null ? null : body.get(field);
        if (value == null || value.isNull()) return null;
        if (!value.isTextual()) throw HttpError.badRequest("Champ invalide : " + field + ".");
        return value.asText();
    }

    static Boolean bool(JsonNode body, String field) {
        JsonNode value = body == null ? null : body.get(field);
        if (value == null || value.isNull()) return null;
        if (!value.isBoolean()) throw HttpError.badRequest("Champ invalide : " + field + " (vrai ou faux).");
        return value.asBoolean();
    }

    static UUID uuid(JsonNode body, String field, String missing) {
        String value = text(body, field);
        if (value == null || value.isBlank()) throw HttpError.badRequest(missing);
        try {
            return UUID.fromString(value.strip());
        } catch (IllegalArgumentException error) {
            throw HttpError.badRequest("Champ invalide : " + field + ".");
        }
    }

    /** Réglages demandés (PUT /schools/{id}/settings) : un au moins, chacun de la bonne forme. */
    static SettingsChange checkSettings(JsonNode body) {
        fields(body, Set.of("learnerApproval", "codeEnabled", "wallEnabled", "peerMessages", "rankingEnabled", "listed"));
        String approval = text(body, "learnerApproval");
        if (approval != null && !APPROVALS.contains(approval)) {
            throw HttpError.badRequest("learnerApproval vaut any_teacher ou principal.");
        }
        SettingsChange change = new SettingsChange(approval, bool(body, "codeEnabled"), bool(body, "wallEnabled"),
                bool(body, "peerMessages"), bool(body, "rankingEnabled"), bool(body, "listed"));
        if (change.empty()) {
            throw HttpError.badRequest("Indiquez au moins un réglage : learnerApproval, codeEnabled, wallEnabled, "
                    + "peerMessages, rankingEnabled ou listed.");
        }
        return change;
    }

    /**
     * Intention d'école d'une inscription (champ « school », facultatif) : { action: "create", name, description? }
     * (professeur), { action: "join", schoolId } (professeur ou élève), { action: "code", code } (élève). 400 pour une
     * forme invalide, une action inconnue ou réservée à l'autre rôle. Un code mal formé est un code inconnu (409, comme
     * le contrôle en base).
     */
    static Intent checkIntent(JsonNode value, String role) {
        if (value == null || value.isNull()) return null;
        if (!value.isObject()) throw HttpError.badRequest("L’école doit être un objet JSON.");
        String action = text(value, "action");
        if (action == null || !INTENT_ACTIONS.contains(action)) {
            throw HttpError.badRequest("Action d’école inconnue : create, join ou code.");
        }
        switch (action) {
            case "create" -> {
                fields(value, Set.of("action", "name", "description"));
                if (!"teacher".equals(role)) throw HttpError.badRequest("Seul un professeur crée une école.");
                return new Intent(action, checkName(text(value, "name")), checkDescription(text(value, "description")),
                        null, null);
            }
            case "join" -> {
                fields(value, Set.of("action", "schoolId"));
                return new Intent(action, null, null, uuid(value, "schoolId", "Choisissez l’école à rejoindre."), null);
            }
            default -> {
                fields(value, Set.of("action", "code"));
                if (!"learner".equals(role)) {
                    throw HttpError.badRequest("Le code d’invitation d’une école est réservé aux élèves.");
                }
                String code = normalizeCode(text(value, "code"));
                if (code == null) throw HttpError.conflict("Ce code d’école est inconnu : vérifiez-le ou inscrivez-vous sans école.");
                return new Intent(action, null, null, null, code);
            }
        }
    }

    // ---- Droits et transitions ----

    /** Élève ou professeur (403 sinon). */
    static void checkMemberRole(Account caller) {
        if (!caller.is("learner") && !caller.is("teacher")) throw HttpError.forbidden(ONLY_MEMBERS);
    }

    /** École existante et active : 404 si absente ou supprimée, 409 si suspendue. */
    static void checkOpen(School school) {
        if (school == null || school.deleted()) throw HttpError.notFound(NOT_FOUND);
        if (school.suspended()) throw HttpError.conflict(SUSPENDED);
    }

    /** 409 pour un compte qui a déjà une adhésion active ou en attente. */
    static void checkFree(Membership current) {
        if (current == null) return;
        throw HttpError.conflict(current.pending() ? ALREADY_PENDING : ALREADY_MEMBER);
    }

    /** Création : professeur sans école. */
    static void checkCreate(Account caller, Membership current) {
        if (!caller.is("teacher")) throw HttpError.forbidden("Seul un professeur crée une école.");
        checkFree(current);
    }

    /** L'élève a un référent qui n'enseigne pas dans cette école. */
    static boolean referentOutside(Account learner, Roster roster) {
        return learner.is("learner") && learner.teacherId() != null && !roster.teaches(learner.teacherId());
    }

    /**
     * Demande d'adhésion : élève ou professeur sans école, école active ; l'élève dont le référent est hors de cette
     * école doit d'abord mettre fin à son accompagnement (409).
     */
    static void checkRequest(Account caller, Membership current, Roster roster) {
        checkMemberRole(caller);
        checkOpen(roster == null ? null : roster.school());
        checkFree(current);
        if (referentOutside(caller, roster)) throw HttpError.conflict(REFERENT_OUTSIDE);
    }

    /**
     * Entrée par le code : élève seulement (403), code d'une école non supprimée (404 « Code inconnu »), école active
     * (409), sans autre adhésion (une demande en attente auprès de la même école est convertie), référent dans l'école
     * ou aucun (409).
     */
    static void checkJoinByCode(Account caller, Membership current, Roster roster) {
        if (!caller.is("learner")) throw HttpError.forbidden("Le code d’invitation d’une école est réservé aux élèves.");
        if (roster == null || roster.school().deleted()) throw HttpError.notFound(UNKNOWN_CODE);
        if (roster.school().suspended()) throw HttpError.conflict(SUSPENDED);
        if (current != null && !(current.pending() && current.schoolId().equals(roster.school().id()))) checkFree(current);
        if (referentOutside(caller, roster)) throw HttpError.conflict(REFERENT_OUTSIDE);
    }

    /**
     * Référent d'un élève qui entre dans l'école : celui qui le fait entrer (professeur qui accepte la demande,
     * principal pour un code) s'il n'en a pas ; son référent actuel s'il enseigne dans l'école (null : inchangé) ; 409 si
     * son référent est hors de l'école.
     */
    static UUID referentOnEntry(UUID currentReferent, Roster roster, UUID enteringBy) {
        if (currentReferent == null) return enteringBy;
        if (roster.teaches(currentReferent)) return null;
        throw HttpError.conflict(REFERENT_OUTSIDE);
    }

    /**
     * Réponse à une demande : par un professeur actif de l'école ; demandes de professeurs : le principal ; demandes
     * d'élèves : tout professeur de l'école, ou le principal seul (réglage learner_approval). 404 pour une demande
     * inconnue. Renvoie la demande.
     */
    static Member checkDecide(Account caller, Roster roster, UUID memberId) {
        checkOpen(roster == null ? null : roster.school());
        Member me = roster.member(caller.id());
        if (me == null || !me.teaching()) {
            throw HttpError.forbidden("Seuls les professeurs de l’école répondent aux demandes.");
        }
        Member request = roster.member(memberId);
        if (request == null || !request.pending()) throw HttpError.notFound("Demande introuvable.");
        if (!mayDecide(me, request, roster.school().settings())) {
            throw HttpError.forbidden("teacher".equals(request.role())
                    ? "Seul le principal répond aux demandes des professeurs."
                    : "Dans cette école, seul le principal répond aux demandes des élèves.");
        }
        return request;
    }

    static boolean mayDecide(Member me, Member request, Settings settings) {
        if (me == null || !me.teaching()) return false;
        if (me.principal()) return true;
        return "learner".equals(request.role()) && "any_teacher".equals(settings.learnerApproval());
    }

    /** Membre principal de l'école (403 sinon). */
    static Member requirePrincipal(Account caller, Roster roster) {
        Member me = roster.member(caller.id());
        if (me == null || !me.principal()) throw HttpError.forbidden(PRINCIPAL_ONLY);
        return me;
    }

    /** Retrait d'un membre actif par le principal (jamais lui-même : il quitte l'école). */
    static Member checkRemove(Account caller, Roster roster, UUID memberId) {
        checkOpen(roster == null ? null : roster.school());
        requirePrincipal(caller, roster);
        Member target = roster.member(memberId);
        if (target == null || !target.active()) throw HttpError.notFound("Membre introuvable.");
        if (target.profileId().equals(caller.id())) {
            throw HttpError.conflict("Vous ne pouvez pas vous retirer vous-même : quittez l’école.");
        }
        return target;
    }

    /**
     * Départ d'un membre actif (même d'une école suspendue) : renvoie vrai si l'école doit être supprimée (le principal
     * en est le seul professeur) ; 409 pour le principal tant qu'un autre professeur peut reprendre son rôle, et pour
     * l'élève dont le référent enseigne dans l'école (EVO-103 : il part en mettant fin à cet accompagnement).
     */
    static boolean checkLeave(Account caller, Roster roster) {
        if (roster == null || roster.school().deleted()) throw HttpError.notFound(NOT_FOUND);
        Member me = roster.member(caller.id());
        if (me == null || !me.active()) throw HttpError.notFound("Vous ne faites pas partie de cette école.");
        if (me.learner() && me.teacherId() != null && roster.teaches(me.teacherId())) {
            throw HttpError.conflict(LEAVE_WITH_TEACHER);
        }
        if (!me.principal()) return false;
        boolean otherTeachers = roster.teachers().stream().anyMatch(member -> !member.profileId().equals(caller.id()));
        if (otherTeachers) throw HttpError.conflict(TRANSMIT_FIRST);
        return true;
    }

    /**
     * Retrait d'un membre actif par l'administration (EVO-104, droit « schools.manage ») : mêmes règles que le
     * principal, école non supprimée (même suspendue) ; jamais le principal (409 : son rôle passe d'abord à un autre
     * professeur).
     */
    static Member checkAdminRemove(Roster roster, UUID memberId) {
        if (roster == null) throw HttpError.notFound(NOT_FOUND);
        if (roster.school().deleted()) throw HttpError.conflict(DELETED);
        Member target = roster.member(memberId);
        if (target == null || !target.active()) throw HttpError.notFound("Membre introuvable.");
        if (target.principal()) {
            throw HttpError.conflict("Le principal ne peut pas être retiré : transmettez d’abord son rôle à un professeur "
                    + "de l’école.");
        }
        return target;
    }

    // ---- Élèves et référent (EVO-103) ----

    /**
     * Suite d'un changement de référent : NONE (rien), JOIN (l'élève entre dans l'école du référent ; une demande en
     * attente auprès d'elle est convertie, une demande vers une autre école annulée), MOVE (il quitte son école pour
     * celle du référent), LEAVE (il quitte son école : fin de l'accompagnement, ou référent hors de toute école).
     */
    enum Follow { NONE, JOIN, MOVE, LEAVE }

    /**
     * Règle : un élève dont le référent est membre actif d'une école non supprimée est membre actif de cette école.
     * current : adhésion de l'élève (null sans école) ; teacherSchool : école du nouveau référent (null : aucune, ou
     * plus de référent) ; referentWasMember : l'ancien référent enseigne dans l'école de l'élève. Sans référent d'école,
     * l'élève ne quitte son école que s'il y était avec son ancien référent : celui qui l'a rejointe seul (code,
     * demande) y reste ; une demande en attente reste en place.
     */
    static Follow follow(Membership current, UUID teacherSchool, boolean referentWasMember) {
        boolean active = current != null && current.active();
        if (teacherSchool == null) return active && referentWasMember ? Follow.LEAVE : Follow.NONE;
        if (active) return current.schoolId().equals(teacherSchool) ? Follow.NONE : Follow.MOVE;
        return Follow.JOIN;
    }

    /**
     * Raison du départ d'un élève qui suit son référent : accompaniment_ended (plus de référent : fin de
     * l'accompagnement), referent_changed (nouveau référent dans une autre école, ou hors de toute école).
     */
    static String leaveReason(UUID teacherId) {
        return teacherId == null ? "accompaniment_ended" : "referent_changed";
    }

    /**
     * Nouveau principal : un professeur actif de l'école (compte ouvert). Par le principal (école active), ou par
     * l'administration (école non supprimée).
     */
    static Member checkPrincipalChange(Account caller, Roster roster, UUID memberId, boolean admin) {
        if (roster == null) throw HttpError.notFound(NOT_FOUND);
        if (admin) {
            if (roster.school().deleted()) throw HttpError.conflict(DELETED);
        } else {
            checkOpen(roster.school());
            requirePrincipal(caller, roster);
        }
        Member target = roster.member(memberId);
        if (target != null && target.principal()) throw HttpError.conflict("Ce professeur est déjà le principal de l’école.");
        if (target == null || !target.teaching() || !target.visible()) {
            throw HttpError.conflict("Le nouveau principal doit être un professeur actif de l’école.");
        }
        return target;
    }

    /** Référent d'un élève de l'école changé par le principal, parmi les professeurs actifs de l'école. */
    static Member checkReferentChange(Account caller, Roster roster, UUID learnerId, UUID teacherId) {
        checkOpen(roster == null ? null : roster.school());
        requirePrincipal(caller, roster);
        Member learner = roster.member(learnerId);
        if (learner == null || !learner.learner()) throw HttpError.notFound("Élève introuvable dans cette école.");
        Member teacher = roster.member(teacherId);
        if (teacher == null || !teacher.teaching() || !teacher.visible()) {
            throw HttpError.conflict("Le référent doit être un professeur actif de l’école.");
        }
        return learner;
    }

    /**
     * Professeur qui reprend les élèves d'un professeur qui part : le principal (s'il ne part pas lui-même et que son
     * compte est ouvert), sinon le professeur actif le plus ancien de l'école ; null si personne.
     */
    static Member heir(Roster roster, UUID leavingId) {
        Member principal = roster.principal();
        if (principal != null && !principal.profileId().equals(leavingId) && principal.visible()) return principal;
        return successor(roster, leavingId);
    }

    /** Professeur actif le plus ancien de l'école (compte ouvert), hors celui qui part ; null si aucun. */
    static Member successor(Roster roster, UUID leavingId) {
        return roster.teachers().stream()
                .filter(member -> "teacher".equals(member.role()) && member.visible()
                        && !member.profileId().equals(leavingId))
                .min(Comparator.comparing(Member::joinedAt, Comparator.nullsLast(Comparator.naturalOrder()))
                        .thenComparing(Member::profileId))
                .orElse(null);
    }

    /** Élèves de l'école dont le professeur qui part était le référent. */
    static List<UUID> learnersOf(Roster roster, UUID teacherId) {
        return roster.learners().stream().filter(member -> Objects.equals(member.teacherId(), teacherId))
                .map(Member::profileId).toList();
    }

    /** Un élève qui quitte l'école devient autonome si son référent enseigne dans l'école. */
    static boolean becomesAutonomous(Roster roster, Member learner) {
        return learner.teacherId() != null && roster.teaches(learner.teacherId());
    }

    // ---- Accès aux élèves (§2) ----

    /**
     * Un professeur voit, suit et corrige un élève dont il est le référent, ou un élève membre actif de la même école
     * active que lui (calculé par la base : sameSchool). L'administration voit tout ; l'élève se voit lui-même.
     */
    static boolean teacherSees(Account caller, Account learner, boolean sameSchool) {
        return caller.is("teacher") && (caller.id().equals(learner.teacherId()) || sameSchool);
    }

    /**
     * Même école active : le professeur y enseigne (professeur ou principal actif) et l'élève en est membre actif.
     * Règle que la base applique par {@link SchoolStore#sameSchool(String, String)} (vérifiée par SchoolDatabaseTest).
     */
    static boolean sameSchool(Roster roster, UUID teacherId, UUID learnerId) {
        if (roster == null || !roster.school().active()) return false;
        Member learner = roster.member(learnerId);
        return roster.teaches(teacherId) && learner != null && learner.learner();
    }

    // ---- Vues ----

    static SchoolPerson person(Member member) {
        return member == null ? null : new SchoolPerson(member.profileId(), member.displayName(), member.photoUrl());
    }

    static SchoolMember memberView(Member member) {
        return new SchoolMember(member.profileId(), member.displayName(), member.photoUrl(), member.role(),
                IdentityStore.text(member.joinedAt()), "learner".equals(member.role()) ? member.teacherId() : null);
    }

    static SchoolRequest requestView(Member member) {
        return new SchoolRequest(member.profileId(), member.displayName(), member.photoUrl(), member.role(),
                member.message(), IdentityStore.text(member.requestedAt()));
    }

    /**
     * École vue par un compte : en attente, il ne voit que l'école et sa demande ; élève actif : réglages et
     * professeurs ; professeur : aussi les élèves (et leur référent), le code et les demandes d'élèves qu'il peut
     * accepter ; principal : toutes les demandes. Comptes fermés exclus des listes. viewer null : aucune adhésion
     * (la vue publique de l'école).
     */
    static SchoolDetail detail(Roster roster, Member viewer) {
        School school = roster.school();
        SchoolMembership me = viewer == null ? null : new SchoolMembership(viewer.role(), viewer.status(),
                IdentityStore.text(viewer.requestedAt()), IdentityStore.text(viewer.joinedAt()), viewer.message());
        boolean member = viewer != null && viewer.active();
        boolean teaching = viewer != null && viewer.teaching();
        List<SchoolMember> teachers = member ? roster.teachers().stream().filter(Member::visible)
                .map(SchoolRules::memberView).toList() : null;
        List<SchoolMember> learners = teaching ? roster.learners().stream().filter(Member::visible)
                .map(SchoolRules::memberView).toList() : null;
        List<SchoolRequest> requests = null;
        if (teaching) {
            requests = new ArrayList<>();
            for (Member request : roster.pending()) {
                if (request.visible() && mayDecide(viewer, request, school.settings())) requests.add(requestView(request));
            }
        }
        return new SchoolDetail(school.id(), school.name(), school.description(), school.color(), school.logo(),
                school.state(),
                IdentityStore.text(school.createdAt()), person(roster.principal()), roster.teacherCount(),
                roster.learnerCount(), me, member ? school.settings().view() : null,
                teaching ? school.inviteCode() : null, teachers, learners, requests == null ? null : List.copyOf(requests));
    }
}
