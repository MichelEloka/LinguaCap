package org.linguacap.tracking;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;
import org.linguacap.common.HttpError;
import org.linguacap.tracking.ClassStore.ClassMemberRow;
import org.linguacap.tracking.ClassStore.ClassRow;
import org.linguacap.tracking.ExchangeRules.Caller;
import org.linguacap.tracking.SchoolRules.MemberRow;
import org.linguacap.tracking.SchoolRules.RankRow;
import org.linguacap.tracking.SchoolRules.SchoolRow;

/**
 * Règles des pages d'une classe dans Suivi (EVO-120, plan .travail/plan-classes-jeux.md §2.3), sans base ni service :
 * qui lit (membres de la classe, principal et professeurs de l'école pour une classe d'école, administration), camarades
 * vus par un élève (« Prénom I. », élèves retirés du classement absents) ou par le personnel (noms complets, retirés
 * marqués), classement de la classe sans filtre de niveau (rangs ex æquo comme {@link SchoolRules#ranking}).
 */
final class ClassPageRules {
    static final String NOT_FOUND = "Classe introuvable.";
    static final String MEMBERS_ONLY = "Cette classe est réservée à ses membres.";

    private ClassPageRules() {}

    /** Place de l'appelant : teacher ou learner (membre), principal ou school_teacher (école), admin. */
    record View(ClassRow clazz, String role) {
        boolean learner() {
            return ClassStore.LEARNER.equals(role);
        }

        /** Personnel qui lit la classe : professeurs de la classe ou de l'école, principal, administration. */
        boolean staff() {
            return !learner();
        }
    }

    /**
     * 404 classe inconnue ou archivée ; administration, toujours ; membre de la classe ; principal ou professeur actif de
     * l'école d'une classe d'école ; sinon 403 ; école suspendue : 409 (hors administration).
     */
    static View view(Caller caller, ClassRow clazz, ClassMemberRow membership, MemberRow schoolMembership, SchoolRow school) {
        if (clazz == null || !clazz.active()) throw HttpError.notFound(NOT_FOUND);
        if (caller.admin()) return new View(clazz, SchoolRules.ADMIN);
        String role = null;
        if (membership != null && clazz.id().equals(membership.classId())) role = membership.role();
        else if (clazz.schoolId() != null && schoolMembership != null && schoolMembership.active()
                && clazz.schoolId().equals(schoolMembership.schoolId()) && schoolMembership.teacher()) {
            role = SchoolRules.PRINCIPAL.equals(schoolMembership.role()) ? SchoolRules.PRINCIPAL : "school_teacher";
        }
        if (role == null) throw HttpError.forbidden(MEMBERS_ONLY);
        if (clazz.schoolId() != null && school != null && school.suspended()) throw HttpError.conflict(SchoolRules.SUSPENDED);
        return new View(clazz, role);
    }

    /** Classement d'une classe d'école : réglage de l'école (409 s'il est coupé) ; toujours ouvert pour une classe personnelle. */
    static void requireRanking(View view, SchoolRow school) {
        if (view.clazz().schoolId() != null && school != null && !school.rankingEnabled()) {
            throw HttpError.conflict(SchoolRules.RANKING_OFF);
        }
    }

    /** Élève de la classe : nom complet, niveaux et avancement (Apprentissage), points de la semaine, retiré du classement. */
    record Learner(UUID learnerId, String displayName, String photoUrl, String currentLevel, String targetLevel,
                   Integer progressPercent, int sessionsDone, int sessionsPlanned, int weekPoints, boolean hidden) {}

    record Classmate(UUID learnerId, String name, String photoUrl, String currentLevel, String targetLevel,
                     Integer progressPercent, int sessionsDone, int sessionsPlanned, int weekPoints, boolean me,
                     boolean hidden) {}

    /**
     * Camarades : un élève voit les autres élèves en « Prénom I. », sans ceux qui se sont retirés du classement (lui-même
     * toujours) ; le personnel voit tous les élèves en nom complet, les retirés marqués hidden. Triés par nom.
     */
    static List<Classmate> classmates(View view, List<Learner> learners, UUID me) {
        List<Classmate> list = new ArrayList<>();
        for (Learner learner : learners) {
            boolean self = learner.learnerId().equals(me);
            if (view.learner() && learner.hidden() && !self) continue;
            String name = view.learner() && !self ? SchoolRules.shortName(learner.displayName()) : learner.displayName();
            list.add(new Classmate(learner.learnerId(), name, learner.photoUrl(), learner.currentLevel(),
                    learner.targetLevel(), learner.progressPercent(), learner.sessionsDone(), learner.sessionsPlanned(),
                    learner.weekPoints(), self, view.staff() && learner.hidden()));
        }
        list.sort(Comparator.comparing(Classmate::name, String.CASE_INSENSITIVE_ORDER)
                .thenComparing(classmate -> classmate.learnerId().toString()));
        return list;
    }

    /**
     * Classement de la classe, sans filtre de niveau : progress (part du parcours, élèves sans parcours écartés) ou week
     * (points de la semaine) ; élèves retirés absents (soi toujours présent) ; plus forte valeur d'abord, ex æquo au même
     * rang ; noms « Prénom I. ».
     */
    static List<RankRow> ranking(List<Learner> learners, UUID me, String period) {
        List<RankRow> unranked = new ArrayList<>();
        for (Learner learner : learners) {
            boolean self = learner.learnerId().equals(me);
            if (learner.hidden() && !self) continue;
            Integer value = SchoolRules.WEEK.equals(period) ? Integer.valueOf(learner.weekPoints()) : learner.progressPercent();
            if (value == null) continue;
            unranked.add(new RankRow(0, learner.learnerId(), SchoolRules.shortName(learner.displayName()), learner.photoUrl(),
                    value, self));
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
}
