package org.linguacap.tracking;

import java.time.DayOfWeek;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import org.linguacap.common.HttpError;
import org.linguacap.tracking.ExchangeRules.Caller;

/**
 * Règles des écoles dans Suivi (EVO-100, EVO-101, plan §5), sans accès à la base ni aux services : qui voit quoi dans une
 * école (projection des événements d'Identités), fil de l'école, messages entre élèves (jamais si l'un des deux a moins
 * de 15 ans), camarades et classement par niveau visé (rangs ex æquo, élèves retirés), points de la semaine (lundi
 * 00:00, heure de Paris), noms « Prénom I. ».
 */
final class SchoolRules {
    static final ZoneId ZONE = ZoneId.of("Europe/Paris");
    static final String PRINCIPAL = "principal";
    static final String TEACHER = "teacher";
    static final String LEARNER = "learner";
    static final String ADMIN = "admin";
    static final String PROGRESS = "progress";
    static final String WEEK = "week";
    static final int WALL_MAX = 2000;
    static final int PEER_MAX = 2000;
    static final int WALL_PAGE = 30;

    /** Points de la semaine : 10 par séance terminée, 3 par exercice réussi, 5 par mission validée, 2 par jour travaillé. */
    static final int SESSION_POINTS = 10;
    static final int EXERCISE_POINTS = 3;
    static final int MISSION_POINTS = 5;
    static final int DAY_POINTS = 2;

    static final String SUSPENDED = "Cette école est suspendue.";
    static final String NOT_FOUND = "École introuvable.";
    static final String MEMBERS_ONLY = "Cette page est réservée aux membres de l’école.";
    static final String JOURNAL_TEACHERS = "Le journal de l’école est réservé à ses professeurs.";
    static final String WALL_OFF = "Le fil de l’école est désactivé.";
    static final String RANKING_OFF = "Le classement est désactivé dans cette école.";
    static final String MODERATORS = "Seuls les professeurs de l’école et l’administration masquent une publication.";
    static final String PEERS_LEARNERS = "Les messages entre élèves sont réservés aux élèves.";
    static final String PEERS_UNDER_15 = "Les messages privés entre élèves ne sont pas ouverts aux élèves de moins de 15 ans.";
    static final String PEER_UNDER_15 = "Cet élève a moins de 15 ans : les messages privés ne lui sont pas ouverts.";
    static final String PEERS_NO_SCHOOL = "Rejoignez une école pour écrire à vos camarades.";
    static final String PEERS_OTHER_SCHOOL = "Vous ne pouvez écrire qu’aux élèves de votre école.";
    static final String PEERS_OFF = "Les messages entre élèves sont désactivés dans cette école.";
    static final String PEERS_SELF = "Vous ne pouvez pas vous écrire à vous-même.";
    static final String HISTORY_REFUSED =
            "L’historique de cet élève est réservé à son professeur référent, aux professeurs de son école et à l’administration.";

    private SchoolRules() {}

    /** École projetée depuis les événements d'Identités (plan §1) ; status : active, suspended ou deleted. */
    record SchoolRow(UUID id, String name, String status, UUID principalId, boolean wallEnabled, boolean peerMessages,
                     boolean rankingEnabled) {
        boolean active() {
            return "active".equals(status);
        }

        boolean suspended() {
            return "suspended".equals(status);
        }
    }

    /** Adhésion projetée : rôle principal, teacher ou learner ; état pending ou active. */
    record MemberRow(UUID schoolId, UUID profileId, String role, String status) {
        boolean active() {
            return "active".equals(status);
        }

        /** Professeur de l'école (principal compris). */
        boolean teacher() {
            return PRINCIPAL.equals(role) || TEACHER.equals(role);
        }

        boolean learner() {
            return LEARNER.equals(role);
        }
    }

    /** Place de l'appelant dans une école : son rôle de membre actif, ou admin (administration). */
    record View(SchoolRow school, String role) {
        boolean admin() {
            return ADMIN.equals(role);
        }

        boolean teacher() {
            return PRINCIPAL.equals(role) || TEACHER.equals(role);
        }

        boolean learner() {
            return LEARNER.equals(role);
        }
    }

    /**
     * Accès d'un appelant aux pages d'une école : école inconnue ou supprimée, 404 ; administration, toujours (lecture,
     * modération) ; membre actif, sinon 403 ; école suspendue, 409 « Cette école est suspendue » (hors administration).
     */
    static View view(Caller caller, SchoolRow school, MemberRow membership) {
        if (school == null || "deleted".equals(school.status())) throw HttpError.notFound(NOT_FOUND);
        if (caller.admin()) return new View(school, ADMIN);
        if (membership == null || !school.id().equals(membership.schoolId()) || !membership.active()) {
            throw HttpError.forbidden(MEMBERS_ONLY);
        }
        if (school.suspended()) throw HttpError.conflict(SUSPENDED);
        return new View(school, membership.role());
    }

    /** Journal de l'école : ses professeurs (principal compris) et l'administration. */
    static void requireJournal(View view) {
        if (!view.admin() && !view.teacher()) throw HttpError.forbidden(JOURNAL_TEACHERS);
    }

    /** Fil de l'école : réglage wall_enabled (409 s'il est coupé). */
    static void requireWall(View view) {
        if (!view.school().wallEnabled()) throw HttpError.conflict(WALL_OFF);
    }

    /** Publier sur le fil : membres actifs (élèves, professeurs, principal) ; l'administration lit et modère seulement. */
    static boolean canPost(View view) {
        return !view.admin() && view.school().wallEnabled();
    }

    /** Masquer une publication : professeurs de l'école et administration. */
    static boolean canModerate(View view) {
        return view.admin() || view.teacher();
    }

    static void requireModerate(View view) {
        if (!canModerate(view)) throw HttpError.forbidden(MODERATORS);
    }

    /** Classement : réglage ranking_enabled (409 s'il est coupé). */
    static void requireRanking(View view) {
        if (!view.school().rankingEnabled()) throw HttpError.conflict(RANKING_OFF);
    }

    /** Période du classement : progress (part du parcours faite, par défaut) ou week (points de la semaine). */
    static String period(String value) {
        if (value == null || value.isBlank()) return PROGRESS;
        if (!PROGRESS.equals(value) && !WEEK.equals(value)) {
            throw HttpError.badRequest("Période inconnue : progress (progression) ou week (cette semaine).");
        }
        return value;
    }

    /** Niveau visé demandé (A1 à C2), ou null. */
    static String level(String value) {
        if (value == null || value.isBlank()) return null;
        if (!value.matches("[ABC][12]")) throw HttpError.badRequest("Niveau visé invalide : A1 à C2.");
        return value;
    }

    // --- Messages entre élèves ------------------------------------------------------------------------------------

    /** Un élève vu pour les messages entre élèves : son adhésion projetée (ou null) et sa mention « moins de 15 ans ». */
    record PeerSide(UUID id, MemberRow membership, boolean under15) {}

    /** Accès à une conversation : écriture permise, ou raison de la lecture seule. */
    record PeerAccess(boolean write, String readOnlyReason) {}

    /**
     * Écrire à un autre élève : seulement entre élèves actifs d'une même école active, réglage peer_messages, jamais si
     * l'un des deux a moins de 15 ans. 403 hors de l'école ou pour un compte qui n'est pas élève ; 409 (raison
     * explicite) pour une école suspendue, des messages coupés ou un élève de moins de 15 ans ; 400 pour soi-même.
     */
    static void checkPeer(Caller caller, PeerSide me, PeerSide other, SchoolRow school) {
        if (!caller.learner()) throw HttpError.forbidden(PEERS_LEARNERS);
        if (me.under15()) throw HttpError.conflict(PEERS_UNDER_15);
        if (me.id().equals(other.id())) throw HttpError.badRequest(PEERS_SELF);
        MemberRow mine = me.membership();
        if (mine == null || !mine.active() || !mine.learner()) throw HttpError.forbidden(PEERS_NO_SCHOOL);
        MemberRow theirs = other.membership();
        if (theirs == null || !theirs.active() || !theirs.learner() || !theirs.schoolId().equals(mine.schoolId())
                || school == null || !school.id().equals(mine.schoolId()) || "deleted".equals(school.status())) {
            throw HttpError.forbidden(PEERS_OTHER_SCHOOL);
        }
        if (school.suspended()) throw HttpError.conflict(SUSPENDED);
        if (!school.peerMessages()) throw HttpError.conflict(PEERS_OFF);
        if (other.under15()) throw HttpError.conflict(PEER_UNDER_15);
    }

    /**
     * Accès à une conversation déjà commencée : écriture si {@link #checkPeer} l'accepte ; sinon lecture seule (raison
     * donnée) si elle garde des messages ; sinon le refus de {@link #checkPeer}. L'élève de moins de 15 ans n'y accède
     * jamais (409), ni un compte qui n'est pas élève (403).
     */
    static PeerAccess peerAccess(Caller caller, PeerSide me, PeerSide other, SchoolRow school, boolean hasMessages) {
        if (!caller.learner()) throw HttpError.forbidden(PEERS_LEARNERS);
        if (me.under15()) throw HttpError.conflict(PEERS_UNDER_15);
        try {
            checkPeer(caller, me, other, school);
            return new PeerAccess(true, null);
        } catch (jakarta.ws.rs.WebApplicationException refused) {
            if (!hasMessages || me.id().equals(other.id())) throw refused;
            return new PeerAccess(false, reason(refused));
        }
    }

    /** Message français d'un refus (corps { code, message } de HttpError). */
    static String reason(jakarta.ws.rs.WebApplicationException refused) {
        Object entity = refused.getResponse().getEntity();
        if (entity instanceof java.util.Map<?, ?> body && body.get("message") instanceof String message) return message;
        return "Vous ne pouvez plus écrire dans cette conversation.";
    }

    // --- Accès à l'historique d'un élève --------------------------------------------------------------------------

    /**
     * Historique d'un élève (« qui a fait quoi sur cet élève ») : l'administration, son professeur référent et les
     * professeurs de son école (membres actifs d'une école active) ; 403 pour les autres, l'élève compris.
     */
    static void checkHistory(Caller caller, UUID referentId, boolean schoolTeacher) {
        if (caller.admin()) return;
        if (caller.teacher() && (caller.id().equals(referentId) || schoolTeacher)) return;
        throw HttpError.forbidden(HISTORY_REFUSED);
    }

    // --- Noms, semaine, points ------------------------------------------------------------------------------------

    /** « Prénom I. » : premier mot et initiale du dernier ; un seul mot reste tel quel ; vide si inconnu. */
    static String shortName(String displayName) {
        if (displayName == null || displayName.isBlank()) return "";
        String[] words = displayName.strip().split("\\s+");
        if (words.length == 1) return words[0];
        String last = words[words.length - 1];
        return words[0] + " " + last.substring(0, last.offsetByCodePoints(0, 1)).toUpperCase(java.util.Locale.FRENCH) + ".";
    }

    /** Début de la semaine en cours : lundi 00:00, heure de Paris (heure d'été comprise). */
    static OffsetDateTime weekStart(OffsetDateTime now) {
        return now.atZoneSameInstant(ZONE).toLocalDate().with(DayOfWeek.MONDAY).atStartOfDay(ZONE).toOffsetDateTime();
    }

    /** Fin exclusive de la semaine en cours : lundi suivant 00:00, heure de Paris. */
    static OffsetDateTime weekEnd(OffsetDateTime now) {
        return now.atZoneSameInstant(ZONE).toLocalDate().with(DayOfWeek.MONDAY).plusWeeks(1).atStartOfDay(ZONE)
                .toOffsetDateTime();
    }

    /** Travail de la semaine d'un élève, tiré des projections de Suivi. */
    record Week(int sessions, int exercises, int missions, int days) {
        static final Week NONE = new Week(0, 0, 0, 0);

        int points() {
            return SESSION_POINTS * sessions + EXERCISE_POINTS * exercises + MISSION_POINTS * missions + DAY_POINTS * days;
        }
    }

    // --- Camarades et classement ----------------------------------------------------------------------------------

    /**
     * Élève actif d'une école vu par les camarades : nom affiché (complet), photo, niveau visé et part du parcours faite
     * (Apprentissage, null sans parcours actif), points de la semaine, retiré du classement.
     */
    record Candidate(UUID learnerId, String displayName, String photoUrl, String targetLevel, Integer progressPercent,
                     int weekPoints, boolean hidden) {}

    record Classmate(UUID learnerId, String name, String photoUrl, String targetLevel, Integer progressPercent,
                     int weekPoints, boolean me, boolean canMessage) {}

    record RankRow(int rank, UUID learnerId, String name, String photoUrl, int value, boolean me) {}

    /**
     * Camarades : élèves actifs de l'école, sans les élèves retirés du classement (sauf soi), triés par nom ;
     * canMessage : l'appelant peut écrire à cet élève (règles des messages entre élèves).
     */
    static List<Classmate> classmates(List<Candidate> candidates, UUID me, java.util.function.Predicate<UUID> canMessage) {
        List<Classmate> list = new ArrayList<>();
        for (Candidate candidate : candidates) {
            boolean self = candidate.learnerId().equals(me);
            if (candidate.hidden() && !self) continue;
            list.add(new Classmate(candidate.learnerId(), shortName(candidate.displayName()), candidate.photoUrl(),
                    candidate.targetLevel(), candidate.progressPercent(), candidate.weekPoints(), self,
                    !self && canMessage.test(candidate.learnerId())));
        }
        list.sort(Comparator.comparing(Classmate::name, String.CASE_INSENSITIVE_ORDER)
                .thenComparing(classmate -> classmate.learnerId().toString()));
        return list;
    }

    /** Niveaux visés présents parmi les élèves (A1 avant A2…), sans doublon. */
    static List<String> levels(List<Candidate> candidates) {
        return candidates.stream().map(Candidate::targetLevel).filter(Objects::nonNull).distinct().sorted().toList();
    }

    /**
     * Classement d'un niveau visé : élèves de ce niveau, sans les élèves retirés (soi toujours présent) ; valeur : part
     * du parcours faite (progress, élèves sans parcours écartés) ou points de la semaine (week). Plus forte valeur
     * d'abord ; ex æquo au même rang (1, 1, 3) ; à égalité, ordre des noms.
     */
    static List<RankRow> ranking(List<Candidate> candidates, UUID me, String level, String period) {
        List<RankRow> unranked = new ArrayList<>();
        for (Candidate candidate : candidates) {
            boolean self = candidate.learnerId().equals(me);
            if (candidate.hidden() && !self) continue;
            if (level == null || !level.equals(candidate.targetLevel())) continue;
            Integer value = WEEK.equals(period) ? Integer.valueOf(candidate.weekPoints()) : candidate.progressPercent();
            if (value == null) continue;
            unranked.add(new RankRow(0, candidate.learnerId(), shortName(candidate.displayName()), candidate.photoUrl(), value,
                    self));
        }
        unranked.sort(Comparator.comparingInt(RankRow::value).reversed()
                .thenComparing(RankRow::name, String.CASE_INSENSITIVE_ORDER)
                .thenComparing(row -> row.learnerId().toString()));
        List<RankRow> ranked = new ArrayList<>();
        for (int index = 0; index < unranked.size(); index++) {
            RankRow row = unranked.get(index);
            int rank = index > 0 && unranked.get(index - 1).value() == row.value() ? ranked.get(index - 1).rank() : index + 1;
            ranked.add(new RankRow(rank, row.learnerId(), row.name(), row.photoUrl(), row.value(), row.me()));
        }
        return ranked;
    }

    /**
     * Niveau du classement montré : celui demandé, sinon le niveau visé de l'appelant s'il en a un parmi les élèves,
     * sinon le premier niveau présent (null si aucun).
     */
    static String rankingLevel(String requested, List<Candidate> candidates, UUID me) {
        if (requested != null) return requested;
        for (Candidate candidate : candidates) {
            if (candidate.learnerId().equals(me) && candidate.targetLevel() != null) return candidate.targetLevel();
        }
        List<String> levels = levels(candidates);
        return levels.isEmpty() ? null : levels.get(0);
    }
}
