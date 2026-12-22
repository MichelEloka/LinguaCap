package org.linguacap.learning;

import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.Comparator;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.linguacap.common.HttpError;

/**
 * Défis en différé (EVO-121), sans base : un élève défie un camarade (même école ou même classe, vérifié chez
 * Identités) ou sa classe ; un professeur (ou le principal) défie sa classe ou son école. Pas de texte libre. Échéance de
 * 1 à 14 jours (3 par défaut). Débits : 10 défis par jour pour un élève, dont 2 vers une classe ; 20 défis ouverts au
 * plus par auteur. Un destinataire bat le défi avec un score strictement supérieur au score à battre ; sans score à
 * battre, il fait de son mieux et le meilleur l'emporte à la clôture. Une manche trop rapide ne compte pas.
 */
final class ChallengeRules {
    static final Set<String> GAMES = Set.copyOf(GameRules.ROUND_GAMES);
    static final int MIN_DAYS = 1;
    static final int MAX_DAYS = 14;
    static final int DEFAULT_DAYS = 3;
    static final int LEARNER_DAILY = 10;
    static final int LEARNER_CLASS_DAILY = 2;
    static final int MAX_OPEN = 20;
    static final int MAX_RECIPIENTS = 60;
    static final int MAX_TARGET = 100_000;
    static final Duration REMIND_BEFORE = Duration.ofHours(24);

    static final String LEARNER = "learner";
    static final String CLASS = "class";
    static final String SCHOOL = "school";
    static final String TEACHER = "teacher";

    static final String PENDING = "pending";
    static final String PLAYED = "played";
    static final String WON = "won";
    static final String DECLINED = "declined";
    static final String EXPIRED = "expired";

    static final String NOT_FOUND = "Défi introuvable.";
    static final String CLOSED = "Ce défi est terminé.";
    static final String DECLINED_ALREADY = "Vous avez refusé ce défi.";
    static final String ROLES = "Les défis sont réservés aux élèves et aux professeurs.";

    private ChallengeRules() {}

    /** Destinataire demandé : un élève, une classe ou une école. */
    public record Target(String kind, String id) {}

    /** Participation telle qu'en base. */
    record Entry(UUID learnerId, String name, String status, Integer bestScore, OffsetDateTime playedAt) {}

    /** Bilan d'un défi clos : destinataires, joueurs, scores battus, gagnant (meilleur score, puis le plus tôt). */
    record Summary(int participants, int played, int beaten, UUID winnerId, String winnerName, Integer winnerScore) {}

    /** Rôle d'auteur : learner pour un élève, teacher pour un professeur ou le principal ; 403 sinon. */
    static String authorRole(String profileRole) {
        if (LEARNER.equals(profileRole)) return LEARNER;
        if (TEACHER.equals(profileRole)) return TEACHER;
        throw HttpError.forbidden(ROLES);
    }

    static String game(String value) {
        if (value == null || !GAMES.contains(value)) throw HttpError.badRequest("Ce jeu ne se joue pas en défi.");
        return value;
    }

    static int dueDays(Integer value) {
        if (value == null) return DEFAULT_DAYS;
        if (value < MIN_DAYS || value > MAX_DAYS) throw HttpError.badRequest("dueInDays : de 1 à 14 jours.");
        return value;
    }

    static Integer target(Integer value) {
        if (value == null) return null;
        if (value < 0 || value > MAX_TARGET) throw HttpError.badRequest("Le score à battre : de 0 à 100 000 points.");
        return value;
    }

    /** Destinataire permis : l'élève vers un camarade ou sa classe, le professeur vers sa classe ou son école. */
    static Target recipient(String authorRole, Target to, UUID authorId) {
        if (to == null || to.kind() == null || to.id() == null) {
            throw HttpError.badRequest("Indiquez à qui s’adresse le défi (to).");
        }
        UUID id = uuid(to.id());
        if (id == null) throw HttpError.badRequest("Destinataire invalide.");
        if (LEARNER.equals(authorRole) && !Set.of(LEARNER, CLASS).contains(to.kind())) {
            throw HttpError.forbidden("Un élève défie un camarade ou sa classe.");
        }
        if (TEACHER.equals(authorRole) && !Set.of(CLASS, SCHOOL).contains(to.kind())) {
            throw HttpError.forbidden("Un professeur défie sa classe ou son école.");
        }
        if (LEARNER.equals(to.kind()) && id.equals(authorId)) {
            throw HttpError.badRequest("Vous ne pouvez pas vous défier vous-même.");
        }
        return new Target(to.kind(), id.toString());
    }

    /** Débits de l'auteur (défis lancés depuis minuit à Paris, dont vers une classe, et défis encore ouverts). */
    static void rate(String authorRole, String kind, int today, int todayToClass, int open) {
        if (open >= MAX_OPEN) throw HttpError.conflict("Vous avez déjà 20 défis en cours : attendez qu’ils se terminent.");
        if (!LEARNER.equals(authorRole)) return;
        if (today >= LEARNER_DAILY) throw HttpError.conflict("Vous avez déjà lancé 10 défis aujourd’hui : réessayez demain.");
        if (CLASS.equals(kind) && todayToClass >= LEARNER_CLASS_DAILY) {
            throw HttpError.conflict("Vous avez déjà défié 2 classes aujourd’hui : réessayez demain.");
        }
    }

    /** État d'une participation après une manche : won si le score bat strictement l'objectif, played sinon. */
    static String afterRound(String current, Integer target, int best) {
        if (WON.equals(current)) return WON;
        return target != null && best > target ? WON : PLAYED;
    }

    /** Défi ouvert à cette heure (ni clos, ni annulé, ni échu). */
    static boolean open(String status, OffsetDateTime dueAt, Instant now) {
        return "open".equals(status) && dueAt != null && dueAt.toInstant().isAfter(now);
    }

    /** Annulation par l'auteur, tant que personne n'a joué. */
    static void checkCancel(boolean author, boolean anyPlayed, String status) {
        if (!author) throw HttpError.forbidden("Seul l’auteur annule son défi.");
        if (!"open".equals(status)) throw HttpError.conflict(CLOSED);
        if (anyPlayed) throw HttpError.conflict("Quelqu’un a déjà relevé ce défi : il ne peut plus être annulé.");
    }

    /** Bilan à la clôture : participants (destinataires connus), joueurs, scores battus, gagnant. */
    static Summary summary(List<Entry> entries) {
        int played = 0;
        int beaten = 0;
        Entry winner = null;
        for (Entry entry : entries) {
            boolean hasPlayed = PLAYED.equals(entry.status()) || WON.equals(entry.status());
            if (!hasPlayed) continue;
            played++;
            if (WON.equals(entry.status())) beaten++;
            if (entry.bestScore() == null) continue;
            if (winner == null || entry.bestScore() > winner.bestScore()
                    || entry.bestScore().equals(winner.bestScore()) && earlier(entry, winner)) {
                winner = entry;
            }
        }
        return new Summary(entries.size(), played, beaten, winner == null ? null : winner.learnerId(),
                winner == null ? null : winner.name(), winner == null ? null : winner.bestScore());
    }

    private static boolean earlier(Entry entry, Entry winner) {
        Comparator<OffsetDateTime> order = Comparator.nullsLast(Comparator.naturalOrder());
        return order.compare(entry.playedAt(), winner.playedAt()) < 0;
    }

    static UUID uuid(String value) {
        try {
            UUID id = UUID.fromString(value);
            return id.toString().equalsIgnoreCase(value) ? id : null;
        } catch (IllegalArgumentException | NullPointerException error) {
            return null;
        }
    }
}
