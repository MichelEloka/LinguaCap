package org.linguacap.identity;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import org.linguacap.common.HttpError;

/**
 * Règles des classes (EVO-120, plan .travail/plan-classes-jeux.md §2.2), sans accès à la base ni aux services : qui crée,
 * gère et lit une classe, quels élèves et professeurs elle peut accueillir, plafonds, niveau qui suit la majorité stricte
 * des élèves (mode « reached »), noms proposés et « Prénom I. ». Écritures et événements : {@link ClassStore}.
 *
 * <p>Une classe appartient à l'école de son créateur quand il en est membre actif (école active), sinon au professeur seul.
 * Classe d'école : élèves actifs de l'école, co-professeurs parmi ses professeurs, gérée aussi par le principal. Classe
 * personnelle : élèves dont le responsable est le professeur référent, sans co-professeur.
 */
final class ClassRules {
    static final int NAME_MIN = 2;
    static final int NAME_MAX = 60;
    static final int DESCRIPTION_MAX = 500;
    static final int MAX_LEARNERS = 60;
    static final int MAX_TEACHERS = 5;
    static final int MAX_LEARNER_CLASSES = 10;
    static final int MAX_OWNER_CLASSES = 30;
    static final int MAX_SCHOOL_CLASSES = 200;
    /** Routes internes des cercles (plan §1.3). */
    static final int MAX_CIRCLE_MEMBERS = 2000;
    static final int MAX_CHECK = 200;

    static final String TARGET = "target";
    static final String REACHED = "reached";
    static final Set<String> MODES = Set.of(TARGET, REACHED);
    static final String TEACHER = "teacher";
    static final String LEARNER = "learner";
    static final String PRINCIPAL = "principal";
    /** Place d'un professeur de l'école hors de la classe : il la lit sans la gérer. */
    static final String SCHOOL_TEACHER = "school_teacher";
    static final String ADMIN = "admin";

    static final String NOT_FOUND = "Classe introuvable.";
    static final String MEMBERS_ONLY = "Cette classe est réservée à ses membres.";
    static final String MANAGERS_ONLY = "Seuls les professeurs de la classe, le principal de l’école et l’administration la gèrent.";
    static final String TEACHERS_ONLY = "Seul un professeur crée une classe.";
    static final String SUSPENDED = "Cette école est suspendue.";
    static final String ARCHIVED = "Cette classe est archivée : rétablissez-la d’abord.";
    static final String LEVEL_FOLLOWS = "Le niveau de cette classe suit celui de ses élèves.";
    static final String NAME_TAKEN = "Une classe porte déjà ce nom : choisissez-en un autre.";
    static final String LEARNER_UNAVAILABLE = "Un élève choisi n’est plus disponible pour cette classe : actualisez la liste.";
    static final String TEACHER_UNAVAILABLE = "Un professeur choisi ne fait plus partie de l’école : actualisez la liste.";
    static final String NO_CO_TEACHERS = "Seule une classe d’école accueille d’autres professeurs.";
    static final String OWNER_STAYS = "Le professeur responsable reste dans sa classe : confiez-la d’abord à un autre professeur.";
    static final String RESTORE_IMPOSSIBLE = "Cette classe ne peut plus être rétablie.";
    static final String LEARNERS_FULL = "Une classe accueille 60 élèves au plus.";
    static final String TEACHERS_FULL = "Une classe accueille 5 professeurs au plus.";
    static final String OWNER_FULL = "Vous êtes déjà responsable de 30 classes actives : archivez-en une d’abord.";
    static final String SCHOOL_FULL = "Cette école a déjà 200 classes actives : archivez-en une d’abord.";

    private static final Pattern LEVEL = Pattern.compile("[ABC][12]");
    private static final Pattern CONTROL = Pattern.compile("[\\p{Cntrl}&&[^\\n\\t]]");

    private ClassRules() {}

    // --- Données lues en base ---------------------------------------------------------------------------------------

    /**
     * Classe lue en base, avec son école (nom, état active, suspended, ou deleted ; null pour une classe personnelle) et
     * son principal, et le nom de son responsable.
     */
    record ClassRow(UUID id, String name, String description, UUID schoolId, String schoolName, String schoolStatus,
                    UUID principalId, UUID ownerId, String ownerName, String mode, String levelCode,
                    OffsetDateTime levelSince, String languageId, OffsetDateTime archivedAt, String archiveReason,
                    UUID createdBy, OffsetDateTime createdAt, OffsetDateTime updatedAt) {
        boolean archived() {
            return archivedAt != null;
        }

        boolean ofSchool() {
            return schoolId != null;
        }

        boolean schoolSuspended() {
            return "suspended".equals(schoolStatus);
        }

        boolean follows() {
            return REACHED.equals(mode);
        }
    }

    /** Membre d'une classe, avec son compte (nom, photo, état, référent d'un élève). */
    record Member(UUID profileId, String role, UUID addedBy, OffsetDateTime addedAt, String displayName, String photoUrl,
                  String accountStatus, UUID teacherId) {
        boolean teacher() {
            return TEACHER.equals(role);
        }

        boolean learner() {
            return LEARNER.equals(role);
        }

        /** Compte ouvert : un compte désactivé, en attente ou effacé n'apparaît à personne. */
        boolean open() {
            return "active".equals(accountStatus);
        }
    }

    /** Classe et ses membres. */
    record Roster(ClassRow clazz, List<Member> members) {
        Member member(UUID profileId) {
            for (Member member : members) if (member.profileId().equals(profileId)) return member;
            return null;
        }

        List<Member> teachers() {
            return members.stream().filter(Member::teacher).toList();
        }

        List<Member> learners() {
            return members.stream().filter(Member::learner).toList();
        }

        long learnerCount() {
            return members.stream().filter(Member::learner).count();
        }

        long teacherCount() {
            return members.stream().filter(Member::teacher).count();
        }
    }

    /**
     * École de l'appelant (adhésion active seulement) : rôle principal, teacher ou learner ; schoolActive : l'école est
     * active (ni suspendue ni supprimée).
     */
    record SchoolPlace(UUID schoolId, String schoolName, String role, boolean schoolActive) {
        static final SchoolPlace NONE = new SchoolPlace(null, null, null, false);

        boolean teaching() {
            return schoolId != null && (PRINCIPAL.equals(role) || TEACHER.equals(role));
        }

        boolean principal() {
            return schoolId != null && PRINCIPAL.equals(role);
        }

        boolean in(UUID school) {
            return schoolId != null && schoolId.equals(school);
        }
    }

    /** Place de l'appelant dans une classe : role teacher, learner, principal, school_teacher ou admin ; gestion. */
    record Access(String role, boolean canManage) {}

    // --- Accès ------------------------------------------------------------------------------------------------------

    /**
     * Lecture d'une classe : ses membres (un élève ne voit jamais une classe archivée), le principal et les professeurs de
     * l'école pour une classe d'école, l'administration. 404 classe inconnue ; 403 hors de ces personnes ; 409 école
     * suspendue (hors administration). Gestion : professeurs de la classe, principal de l'école, administration.
     */
    static Access access(Account caller, Roster roster, SchoolPlace place) {
        if (roster == null) throw HttpError.notFound(NOT_FOUND);
        ClassRow clazz = roster.clazz();
        if (caller.is(ADMIN)) return new Access(ADMIN, true);
        Member member = roster.member(caller.id());
        String role = null;
        if (member != null && member.teacher()) role = TEACHER;
        else if (member != null && member.learner()) {
            if (clazz.archived()) throw HttpError.notFound(NOT_FOUND);
            role = LEARNER;
        } else if (clazz.ofSchool() && place != null && place.in(clazz.schoolId()) && place.teaching()) {
            role = place.principal() ? PRINCIPAL : SCHOOL_TEACHER;
        }
        if (role == null) throw HttpError.forbidden(MEMBERS_ONLY);
        if (clazz.schoolSuspended()) throw HttpError.conflict(SUSPENDED);
        // Le principal gère toutes les classes de son école, même celles où il n'enseigne pas.
        return new Access(role, TEACHER.equals(role) || PRINCIPAL.equals(role));
    }

    static Access requireManage(Account caller, Roster roster, SchoolPlace place) {
        Access access = access(caller, roster, place);
        if (!access.canManage()) throw HttpError.forbidden(MANAGERS_ONLY);
        return access;
    }

    /** Créateur d'une classe : un professeur (compte ouvert, vérifié par Accounts) ; 403 sinon. */
    static void checkCreator(Account caller) {
        if (!caller.is(TEACHER)) throw HttpError.forbidden(TEACHERS_ONLY);
    }

    /**
     * École de la classe à créer : celle du professeur s'il en est membre actif (409 si elle est suspendue), sinon null
     * (classe personnelle).
     */
    static UUID schoolOfNewClass(SchoolPlace place) {
        if (place == null || !place.teaching()) return null;
        if (!place.schoolActive()) throw HttpError.conflict(SUSPENDED);
        return place.schoolId();
    }

    // --- Élèves et professeurs possibles ----------------------------------------------------------------------------

    /** Élève que la classe peut accueillir : compte ouvert ; élève actif de l'école, ou élève suivi par le responsable. */
    record Candidate(UUID id, String displayName, String photoUrl, UUID teacherId, boolean schoolLearner) {}

    static boolean eligibleLearner(Candidate candidate, UUID schoolId, UUID ownerId) {
        if (candidate == null) return false;
        return schoolId != null ? candidate.schoolLearner() : ownerId.equals(candidate.teacherId());
    }

    /**
     * Niveau en cours et niveau visé d'un élève (Apprentissage), pour les propositions ; matches : l'élève correspond
     * au critère (même niveau visé, ou même niveau atteint).
     */
    static boolean matches(String mode, String level, String targetLevel, String currentLevel) {
        return REACHED.equals(mode) ? level.equals(currentLevel) : level.equals(targetLevel);
    }

    /** Propositions triées : celles qui correspondent d'abord, puis par nom (sans casse), puis identifiant. */
    static <T> List<T> sortCandidates(List<T> list, java.util.function.Predicate<T> matching,
                                      java.util.function.Function<T, String> name, java.util.function.Function<T, UUID> id) {
        List<T> sorted = new ArrayList<>(list);
        sorted.sort(Comparator.<T, Boolean>comparing(item -> !matching.test(item))
                .thenComparing(item -> name.apply(item) == null ? "" : name.apply(item), String.CASE_INSENSITIVE_ORDER)
                .thenComparing(item -> id.apply(item).toString()));
        return sorted;
    }

    // --- Niveau qui suit les élèves ---------------------------------------------------------------------------------

    /**
     * Niveau d'une classe « par niveau atteint » : celui qu'a atteint la majorité stricte de ses élèves (plus de la
     * moitié, élèves sans parcours en cours compris dans le compte) ; sans majorité, ou sans élève, le niveau ne change
     * pas.
     */
    static String majority(Collection<String> learnerLevels, String current) {
        int total = learnerLevels.size();
        if (total == 0) return current;
        Map<String, Integer> counts = new HashMap<>();
        for (String level : learnerLevels) {
            if (level != null && LEVEL.matcher(level).matches()) counts.merge(level, 1, Integer::sum);
        }
        for (Map.Entry<String, Integer> entry : counts.entrySet()) {
            if (entry.getValue() * 2 > total) return entry.getKey();
        }
        return current;
    }

    // --- Plafonds ---------------------------------------------------------------------------------------------------

    static void checkLearnerRoom(long learners) {
        if (learners > MAX_LEARNERS) throw HttpError.conflict(LEARNERS_FULL);
    }

    static void checkTeacherRoom(long teachers) {
        if (teachers > MAX_TEACHERS) throw HttpError.conflict(TEACHERS_FULL);
    }

    static void checkOwnerRoom(int ownedActive) {
        if (ownedActive >= MAX_OWNER_CLASSES) throw HttpError.conflict(OWNER_FULL);
    }

    static void checkSchoolRoom(int schoolActive) {
        if (schoolActive >= MAX_SCHOOL_CLASSES) throw HttpError.conflict(SCHOOL_FULL);
    }

    /** 409 nommant l'élève qui a déjà 10 classes actives. */
    static void checkLearnerClasses(String displayName, int activeClasses) {
        if (activeClasses >= MAX_LEARNER_CLASSES) {
            throw HttpError.conflict((displayName == null || displayName.isBlank() ? "Un élève choisi" : displayName)
                    + " fait déjà partie de 10 classes : retirez-le d’une autre classe d’abord.");
        }
    }

    // --- Saisie -----------------------------------------------------------------------------------------------------

    static String checkName(String value) {
        String name = value == null ? "" : value.strip().replaceAll("\\s+", " ");
        if (name.length() < NAME_MIN || name.length() > NAME_MAX || CONTROL.matcher(name).find()) {
            throw HttpError.badRequest("Le nom de la classe compte de 2 à 60 caractères.");
        }
        return name;
    }

    static String checkDescription(String value) {
        String description = value == null ? "" : value.strip();
        if (description.length() > DESCRIPTION_MAX || CONTROL.matcher(description).find()) {
            throw HttpError.badRequest("La description tient en 500 caractères au plus.");
        }
        return description;
    }

    static String checkMode(String value) {
        if (value == null || !MODES.contains(value)) {
            throw HttpError.badRequest("Choisissez le critère de la classe : même objectif (target) ou même niveau atteint (reached).");
        }
        return value;
    }

    static String checkLevel(String value) {
        if (value == null || !LEVEL.matcher(value).matches()) throw HttpError.badRequest("Niveau inconnu : A1 à C2.");
        return value;
    }

    /** Liste d'identifiants (chaînes UUID), sans doublon, dans l'ordre ; 400 au-delà de max ou pour une forme invalide. */
    static List<UUID> ids(JsonNode body, String field, int max, String tooMany) {
        JsonNode value = body == null ? null : body.get(field);
        if (value == null || value.isNull()) return List.of();
        if (!value.isArray()) throw HttpError.badRequest("Le champ " + field + " attend une liste d’identifiants.");
        LinkedHashSet<UUID> ids = new LinkedHashSet<>();
        for (JsonNode item : value) {
            if (!item.isTextual()) throw HttpError.badRequest("Le champ " + field + " attend une liste d’identifiants.");
            try {
                ids.add(UUID.fromString(item.asText()));
            } catch (IllegalArgumentException invalid) {
                throw HttpError.badRequest("Le champ " + field + " attend une liste d’identifiants.");
            }
        }
        if (ids.size() > max) throw HttpError.badRequest(tooMany);
        return List.copyOf(ids);
    }

    static UUID uuid(JsonNode body, String field, String missing) {
        JsonNode value = body == null ? null : body.get(field);
        if (value == null || !value.isTextual()) throw HttpError.badRequest(missing);
        try {
            return UUID.fromString(value.asText());
        } catch (IllegalArgumentException invalid) {
            throw HttpError.badRequest(missing);
        }
    }

    // --- Noms -------------------------------------------------------------------------------------------------------

    /** Nom proposé à l'étape 3 de la création : « B1 · objectif » ou « Niveau A2 ». */
    static String suggestedName(String mode, String level) {
        return REACHED.equals(mode) ? "Niveau " + level : level + " · objectif";
    }

    /**
     * Nom libre pour une classe personnelle qui devient classe d'école (ou une classe rétablie) : le nom lui-même, sinon
     * « nom (2) », « nom (3) »… tronqué à 60 caractères.
     */
    static String freeName(String name, java.util.function.Predicate<String> taken) {
        if (!taken.test(name)) return name;
        for (int index = 2; index < 1000; index++) {
            String suffix = " (" + index + ")";
            String base = name.length() + suffix.length() > NAME_MAX ? name.substring(0, NAME_MAX - suffix.length()).strip() : name;
            String candidate = base + suffix;
            if (!taken.test(candidate)) return candidate;
        }
        return name;
    }

    /** « Prénom I. » : premier mot et initiale du dernier ; un seul mot reste tel quel ; vide si inconnu (règle de Suivi). */
    static String shortName(String displayName) {
        if (displayName == null || displayName.isBlank()) return "";
        String[] words = displayName.strip().split("\\s+");
        if (words.length == 1) return words[0];
        String last = words[words.length - 1];
        return words[0] + " " + last.substring(0, last.offsetByCodePoints(0, 1)).toUpperCase(Locale.FRENCH) + ".";
    }

    /**
     * Nom d'un membre vu par l'appelant : un élève voit « Prénom I. » de ses camarades (et son propre nom), le personnel
     * et l'administration voient le nom complet ; un professeur est toujours nommé en entier.
     */
    static String nameFor(Access viewer, UUID viewerId, Member member) {
        if (LEARNER.equals(viewer.role()) && member.learner() && !member.profileId().equals(viewerId)) {
            return shortName(member.displayName());
        }
        return member.displayName();
    }

    /** Champs modifiés d'un PUT, dans l'ordre du contrat. */
    static List<String> changedFields(ClassRow current, String name, String description, String level, UUID owner) {
        List<String> fields = new ArrayList<>();
        if (name != null && !name.equals(current.name())) fields.add("name");
        if (description != null && !description.equals(current.description())) fields.add("description");
        if (level != null && !level.equals(current.levelCode())) fields.add("levelCode");
        if (owner != null && !Objects.equals(owner, current.ownerId())) fields.add("ownerId");
        return fields;
    }
}
