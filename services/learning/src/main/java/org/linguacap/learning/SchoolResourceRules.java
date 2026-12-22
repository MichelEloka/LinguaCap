package org.linguacap.learning;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import org.linguacap.common.HttpError;

/**
 * Ressources partagées entre les professeurs d'une école (EVO-126, plan .travail/plan-classes-jeux.md §2.3), sans base
 * ni service : une ressource d'école (school_id posé) se lit, se modifie, s'ajoute à un parcours et se propose par tout
 * professeur actif de cette école ; l'auteur qui a quitté l'école n'y a plus accès. Partage par l'auteur (vers son école
 * actuelle), retrait du partage et archivage par l'auteur ou le principal ; administration : tout. Concurrence : une
 * ressource d'école se modifie avec la version lue (409 si elle est dépassée).
 */
final class SchoolResourceRules {
    static final String STALE = "Un autre professeur vient de modifier cette ressource : rechargez-la avant de l’enregistrer.";
    static final String VERSION_REQUIRED = "Indiquez la version de la ressource que vous modifiez.";
    static final String SCHOOL_ONLY = "Les ressources de l’école sont réservées à ses professeurs.";
    static final String NOT_SHARED_WITH_YOU = "Cette ressource n’est pas partagée avec vous.";
    static final String OWN_ONLY = "Vous ne gérez que vos ressources et celles de votre école.";
    static final String SHARE_AUTHOR = "Seul l’auteur partage sa ressource avec son école.";
    static final String SHARE_NO_SCHOOL = "Rejoignez une école pour partager vos ressources avec ses professeurs.";
    static final String UNSHARE_RIGHTS = "Seuls l’auteur et le principal retirent une ressource du partage.";
    static final String ARCHIVE_RIGHTS = "Seuls l’auteur et le principal archivent une ressource de l’école.";
    static final String ARCHIVED = "Cette ressource est archivée.";
    /** Champs suivis dans l'historique, dans l'ordre de l'éditeur. */
    static final List<String> FIELDS = List.of("title", "instructions", "url", "fileId", "levelCode", "estimatedMinutes");

    private SchoolResourceRules() {}

    /**
     * Appelant du personnel, d'après son profil (GET /v1/me) : rôle, nom affiché, école dont il est membre actif comme
     * professeur ou principal (null sinon).
     */
    record Staff(UUID id, String role, String name, UUID schoolId, boolean principal) {
        boolean admin() {
            return "admin".equals(role);
        }

        boolean teacher() {
            return "teacher".equals(role);
        }

        boolean inSchool(UUID school) {
            return teacher() && schoolId != null && schoolId.equals(school);
        }

        static Staff of(UUID id, JsonNode profile) {
            String role = profile == null ? "" : profile.path("role").asText("");
            String name = profile == null ? "" : profile.path("displayName").asText("").strip();
            JsonNode school = profile == null ? null : profile.path("school");
            UUID schoolId = null;
            boolean principal = false;
            if (school != null && school.isObject() && "active".equals(school.path("status").asText())
                    && ("principal".equals(school.path("role").asText()) || "teacher".equals(school.path("role").asText()))) {
                try {
                    schoolId = UUID.fromString(school.path("id").asText());
                    principal = "principal".equals(school.path("role").asText());
                } catch (IllegalArgumentException invalid) {
                    schoolId = null;
                }
            }
            return new Staff(id, role, name, schoolId, principal);
        }
    }

    /** Lecture par le personnel : administration ; ressource personnelle : son auteur ; d'école : ses professeurs actifs. */
    static boolean canRead(Staff staff, ResourceStore.ResourceRow row) {
        if (staff.admin()) return true;
        if (row.schoolId() == null) return row.ownerId().equals(staff.id());
        return staff.inSchool(row.schoolId());
    }

    /** Modification : mêmes personnes que la lecture, ressource non archivée. */
    static boolean canEdit(Staff staff, ResourceStore.ResourceRow row) {
        return !row.archived() && canRead(staff, row);
    }

    /** Ajout à un parcours, proposition à un élève : mêmes personnes que la modification. */
    static boolean canUse(Staff staff, ResourceStore.ResourceRow row) {
        return canEdit(staff, row);
    }

    /** Archivage : ressource personnelle, son auteur ; d'école, son auteur (encore dans l'école) ou le principal ; administration. */
    static boolean canArchive(Staff staff, ResourceStore.ResourceRow row) {
        if (row.archived()) return false;
        if (staff.admin()) return true;
        if (row.schoolId() == null) return row.ownerId().equals(staff.id());
        return staff.inSchool(row.schoolId()) && (row.ownerId().equals(staff.id()) || staff.principal());
    }

    /**
     * Bascule du partage : partager une ressource personnelle (son auteur, membre actif d'une école) ; retirer du partage
     * (son auteur encore dans l'école, le principal, l'administration).
     */
    static boolean canToggle(Staff staff, ResourceStore.ResourceRow row) {
        if (row.archived()) return false;
        if (row.schoolId() == null) return staff.teacher() && staff.schoolId() != null && row.ownerId().equals(staff.id());
        return staff.admin() || staff.inSchool(row.schoolId()) && (row.ownerId().equals(staff.id()) || staff.principal());
    }

    static void requireRead(Staff staff, ResourceStore.ResourceRow row) {
        if (!canRead(staff, row)) throw HttpError.forbidden(row.schoolId() == null ? NOT_SHARED_WITH_YOU : SCHOOL_ONLY);
    }

    static void requireEdit(Staff staff, ResourceStore.ResourceRow row) {
        requireRead(staff, row);
        if (row.archived()) throw HttpError.conflict(ARCHIVED);
    }

    /** École où partager : celle de l'auteur ; 403 hors auteur ou sans école. */
    static UUID checkShare(Staff staff, ResourceStore.ResourceRow row) {
        if (row.archived()) throw HttpError.conflict(ARCHIVED);
        if (!row.ownerId().equals(staff.id()) || !staff.teacher()) throw HttpError.forbidden(SHARE_AUTHOR);
        if (staff.schoolId() == null) throw HttpError.conflict(SHARE_NO_SCHOOL);
        return staff.schoolId();
    }

    static void checkUnshare(Staff staff, ResourceStore.ResourceRow row) {
        if (!staff.admin() && !(staff.inSchool(row.schoolId()) && (row.ownerId().equals(staff.id()) || staff.principal()))) {
            throw HttpError.forbidden(UNSHARE_RIGHTS);
        }
    }

    static void checkArchive(Staff staff, ResourceStore.ResourceRow row) {
        requireRead(staff, row);
        if (row.archived()) return;
        if (!canArchive(staff, row)) throw HttpError.forbidden(ARCHIVE_RIGHTS);
    }

    /**
     * Version d'une modification : exigée pour une ressource d'école (400 sans elle) ; une version dépassée répond 409,
     * pour toute ressource dont la version est donnée.
     */
    static void checkVersion(ResourceStore.ResourceRow row, Integer version) {
        if (version == null) {
            if (row.schoolId() != null) throw HttpError.badRequest(VERSION_REQUIRED);
            return;
        }
        if (version != row.version()) throw HttpError.conflict(STALE);
    }

    /** Partage par défaut à la création : vrai pour un professeur membre actif d'une école, sauf demande contraire. */
    static boolean shareOnCreate(Staff staff, Boolean requested) {
        if (!staff.teacher() || staff.schoolId() == null) return false;
        return requested == null || requested;
    }

    /** Champs changés entre deux contenus (snapshots), dans l'ordre de {@link #FIELDS}. */
    static List<String> changedFields(JsonNode before, JsonNode after) {
        List<String> fields = new ArrayList<>();
        if (before == null || after == null) return fields;
        for (String field : FIELDS) {
            JsonNode a = before.get(field);
            JsonNode b = after.get(field);
            String left = a == null || a.isNull() ? null : a.asText();
            String right = b == null || b.isNull() ? null : b.asText();
            if (!Objects.equals(left, right)) fields.add(field);
        }
        return fields;
    }
}
