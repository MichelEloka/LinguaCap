package org.linguacap.tracking;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.linguacap.common.HttpError;
import org.linguacap.tracking.ClassStore.ClassMemberRow;
import org.linguacap.tracking.ClassStore.ClassRow;
import org.linguacap.tracking.ExchangeRules.Caller;
import org.linguacap.tracking.SchoolRules.MemberRow;
import org.linguacap.tracking.SchoolRules.RankRow;
import org.linguacap.tracking.SchoolRules.SchoolRow;

/**
 * Profil d'un camarade (EVO-151), sans base ni service : qui est camarade de qui (même école active, ou même classe
 * active, comme élèves), et ce que le profil montre. Un élève voit chez un camarade : « Prénom I. », photo, école et
 * classes en commun, niveau et part du parcours faite, séances faites, points de la semaine et rangs (école et classes
 * communes), série de jours, meilleurs scores aux jeux et bilan des défis échangés entre eux deux. Jamais de résultat
 * d'examen détaillé, de réponse ni de message. Un élève retiré du classement (Mon profil) ne montre que son nom, sa photo,
 * ce que les deux élèves ont en commun et le bilan des défis entre eux : ni niveau, ni points, ni rang, ni série, ni
 * scores.
 */
final class ClassmateRules {
    static final String LEARNERS_ONLY = "Le profil d’un camarade est réservé aux élèves.";
    static final String NOT_CLASSMATE = "Ce profil n’est visible que de vos camarades d’école et de classe.";
    static final String SCHOOL = "school";
    static final String CLASS = "class";

    private ClassmateRules() {}

    /** École et classes actives que deux élèves ont en commun (école null si aucune). */
    record Link(SchoolRow school, List<ClassRow> classes) {
        boolean any() {
            return school != null || !classes.isEmpty();
        }
    }

    record SchoolRef(UUID id, String name) {}

    record ClassRef(UUID id, String name, String levelCode) {}

    /** Niveau en cours et visé, part du parcours faite, séances faites et prévues (parcours actif). */
    record Level(String currentLevel, String targetLevel, Integer progressPercent, int sessionsDone, int sessionsPlanned) {}

    /** Points de la semaine en cours (remis à zéro le lundi, heure de Paris). */
    record Week(int points, String start) {}

    /** Rang de la semaine du camarade dans un classement : école (son niveau visé) ou classe commune ; total classé. */
    record Rank(String scope, UUID id, String name, String level, int rank, int total) {}

    /** Ce que le profil montre, déjà filtré (forme ClassmateProfile de contracts/openapi.json). */
    record Profile(UUID learnerId, String name, String photoUrl, boolean me, boolean hidden, SchoolRef school,
                   List<ClassRef> classes, Level level, Week week, List<Rank> ranks, LearningClassmates.Streak streak,
                   List<LearningClassmates.GameBest> games, LearningClassmates.Challenges challenges, boolean canMessage,
                   boolean canChallenge) {}

    /** L'appelant est élève (403 sinon : professeurs et administration ont la fiche de l'élève). */
    static void requireLearner(Caller caller) {
        if (!caller.learner()) throw HttpError.forbidden(LEARNERS_ONLY);
    }

    /** École partagée : deux élèves actifs de la même école, active (ni suspendue ni supprimée). */
    static SchoolRow sharedSchool(MemberRow mine, MemberRow theirs, SchoolRow school) {
        if (mine == null || theirs == null || school == null) return null;
        if (!mine.active() || !mine.learner() || !theirs.active() || !theirs.learner()) return null;
        if (!mine.schoolId().equals(theirs.schoolId()) || !school.id().equals(mine.schoolId()) || !school.active()) {
            return null;
        }
        return school;
    }

    /** Classe partagée : active, les deux comptes y sont élèves, et son école (classe d'école) n'est pas suspendue. */
    static boolean sharedClass(ClassRow clazz, ClassMemberRow mine, ClassMemberRow theirs, SchoolRow school) {
        if (clazz == null || !clazz.active() || mine == null || theirs == null) return false;
        if (!mine.learner() || !theirs.learner()) return false;
        if (!clazz.id().equals(mine.classId()) || !clazz.id().equals(theirs.classId())) return false;
        return clazz.schoolId() == null || school != null && school.active();
    }

    /** Soi toujours ; sinon un camarade d'école ou de classe ; 404 sinon (sans dire si le compte existe). */
    static void requireLink(UUID me, UUID other, Link link) {
        if (me.equals(other)) return;
        if (link == null || !link.any()) throw HttpError.notFound(NOT_CLASSMATE);
    }

    /**
     * Rang de la semaine d'un élève dans un classement déjà calculé (ex æquo au même rang), ou null s'il n'y figure pas
     * (élève retiré, sans parcours, autre niveau).
     */
    static Rank rank(String scope, UUID id, String name, String level, List<RankRow> rows, UUID learnerId) {
        for (RankRow row : rows) {
            if (row.learnerId().equals(learnerId)) return new Rank(scope, id, name, level, row.rank(), rows.size());
        }
        return null;
    }

    /** Ce qui entre dans le profil : tout pour soi ou un camarade visible ; identité, liens et défis pour un élève retiré. */
    static Profile profile(UUID learnerId, String displayName, String photoUrl, boolean me, boolean hidden, Link link,
                           LearningProgress.Progress progress, int weekPoints, String weekStart, List<Rank> ranks,
                           LearningClassmates.Summary summary, boolean canMessage) {
        SchoolRef school = link == null || link.school() == null ? null
                : new SchoolRef(link.school().id(), link.school().name());
        List<ClassRef> classes = new ArrayList<>();
        if (link != null) {
            for (ClassRow clazz : link.classes()) classes.add(new ClassRef(clazz.id(), clazz.name(), clazz.levelCode()));
        }
        LearningClassmates.Challenges challenges = me ? null
                : summary == null ? null : summary.challenges();
        String name = me ? displayName : SchoolRules.shortName(displayName);
        if (hidden && !me) {
            return new Profile(learnerId, name, photoUrl, false, true, school, classes, null, null, List.of(), null,
                    List.of(), challenges, canMessage, true);
        }
        Level level = progress == null ? null : new Level(progress.currentLevel(), progress.targetLevel(),
                progress.progressPercent(), progress.sessionsDone(), progress.sessionsPlanned());
        return new Profile(learnerId, name, photoUrl, me, hidden, school, classes, level, new Week(weekPoints, weekStart),
                ranks == null ? List.of() : List.copyOf(ranks), summary == null ? null : summary.streak(),
                summary == null ? List.of() : summary.games(), challenges, !me && canMessage, !me);
    }

    /** Classes en commun parmi les classes actives de chacun (même identifiant), dans l'ordre des miennes. */
    static List<UUID> commonClassIds(List<ClassRow> mine, List<ClassRow> theirs) {
        Map<UUID, ClassRow> others = new java.util.HashMap<>();
        for (ClassRow clazz : theirs) others.put(clazz.id(), clazz);
        List<UUID> common = new ArrayList<>();
        for (ClassRow clazz : mine) {
            if (others.containsKey(clazz.id()) && !common.contains(clazz.id())) common.add(clazz.id());
        }
        return common;
    }
}
