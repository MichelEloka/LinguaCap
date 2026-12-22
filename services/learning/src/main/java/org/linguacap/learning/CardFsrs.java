package org.linguacap.learning;

import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.temporal.ChronoUnit;
import java.util.List;

/**
 * Modèle de mémoire FSRS-4.5 des cartes de révision (EVO-124), écrit sans dépendance et testé sur des valeurs de
 * référence (CardFsrsTest). Notes G : again = 1, hard = 2, good = 3, easy = 4. Paramètres par défaut publiés de
 * FSRS-4.5, figés ici et dans les tests.
 * <ul>
 *   <li>Probabilité de se souvenir après t jours : {@code R(t,S) = (1 + F·t/S)^D}, D = −0,5, F = 19/81, donc R(S,S) = 0,9 ;</li>
 *   <li>intervalle pour une exigence r : {@code I(r,S) = S/F·(r^(1/D) − 1)}, donc I(0,9 ; S) = S ;</li>
 *   <li>première note : {@code S0 = w[G−1]}, {@code D0(G) = w4 − (G−3)·w5} borné à [1, 10] ;</li>
 *   <li>difficulté : {@code D' = w7·D0(3) + (1−w7)·(D − w6·(G−3))}, bornée à [1, 10] ;</li>
 *   <li>réussite (G ≥ 2) : {@code S' = S·(1 + e^w8·(11−D)·S^(−w9)·(e^(w10·(1−R)) − 1)·(G=2 ? w15 : 1)·(G=4 ? w16 : 1))} ;</li>
 *   <li>oubli : {@code S' = min(S, w11·D^(−w12)·((S+1)^w13 − 1)·e^(w14·(1−R)))}.</li>
 * </ul>
 * Les notes du même jour (étapes d'apprentissage) ne changent ni S ni D, sauf la toute première. Les valeurs sont
 * arrondies comme en base après chaque note (S à 4 décimales, D à 3) : le rejeu du journal redonne exactement la
 * mémoire enregistrée pas à pas.
 */
final class CardFsrs {
    static final double[] W = {0.4872, 1.4003, 3.7145, 13.8206, 5.1618, 1.2298, 0.8975, 0.031, 1.6474, 0.1367, 1.0461,
            2.1072, 0.0793, 0.3246, 1.587, 0.2272, 2.8755};
    static final double DECAY = -0.5;
    static final double FACTOR = 19.0 / 81.0;
    static final double MIN_STABILITY = 0.01;
    static final double MAX_STABILITY = 36_500;
    static final double MIN_DIFFICULTY = 1;
    static final double MAX_DIFFICULTY = 10;
    /** Exigences proposées : légère (80 %, 85 %), normale (90 %, défaut), exigeante (95 %). */
    static final List<Double> RETENTIONS = List.of(0.80, 0.85, 0.90, 0.95);
    static final double DEFAULT_RETENTION = 0.90;

    private CardFsrs() {}

    /** Mémoire d'une carte : stabilité (jours) et difficulté (1 à 10). */
    record Memory(double stability, double difficulty) {
        Memory {
            stability = round(Math.max(MIN_STABILITY, Math.min(MAX_STABILITY, stability)), 4);
            difficulty = round(clampDifficulty(difficulty), 3);
        }
    }

    /** Note d'une révision : 1 (again) à 4 (easy). */
    static int grade(String grade) {
        int index = CardRules.GRADES.indexOf(grade);
        if (index < 0) throw new IllegalArgumentException("note inconnue");
        return index + 1;
    }

    /** Probabilité de se souvenir après {@code elapsedDays} jours. */
    static double retrievability(double elapsedDays, double stability) {
        return Math.pow(1 + FACTOR * Math.max(0, elapsedDays) / stability, DECAY);
    }

    /** Intervalle (jours, non arrondi) qui ramène la probabilité de se souvenir à {@code retention}. */
    static double interval(double retention, double stability) {
        return stability / FACTOR * (Math.pow(retention, 1 / DECAY) - 1);
    }

    /** Intervalle servi : arrondi, d'un jour au moins et de 365 jours au plus. */
    static int days(double retention, double stability) {
        return (int) Math.max(1, Math.min(CardRules.MAX_INTERVAL, Math.round(interval(retention, stability))));
    }

    static double initialStability(int grade) {
        return W[grade - 1];
    }

    static double initialDifficulty(int grade) {
        return clampDifficulty(W[4] - (grade - 3) * W[5]);
    }

    /** Mémoire après la toute première note d'une carte. */
    static Memory initial(int grade) {
        return new Memory(initialStability(grade), initialDifficulty(grade));
    }

    static double nextDifficulty(double difficulty, int grade) {
        double next = difficulty - W[6] * (grade - 3);
        return clampDifficulty(W[7] * initialDifficulty(3) + (1 - W[7]) * next);
    }

    static double recallStability(double difficulty, double stability, double retrievability, int grade) {
        double hard = grade == 2 ? W[15] : 1;
        double easy = grade == 4 ? W[16] : 1;
        return stability * (1 + Math.exp(W[8]) * (11 - difficulty) * Math.pow(stability, -W[9])
                * (Math.exp(W[10] * (1 - retrievability)) - 1) * hard * easy);
    }

    static double forgetStability(double difficulty, double stability, double retrievability) {
        double next = W[11] * Math.pow(difficulty, -W[12]) * (Math.pow(stability + 1, W[13]) - 1)
                * Math.exp(W[14] * (1 - retrievability));
        return Math.min(stability, next);
    }

    /** Mémoire après une note donnée en révision, {@code elapsedDays} jours après la révision précédente. */
    static Memory review(Memory memory, int grade, double elapsedDays) {
        double r = retrievability(elapsedDays, memory.stability());
        double stability = grade == 1 ? forgetStability(memory.difficulty(), memory.stability(), r)
                : recallStability(memory.difficulty(), memory.stability(), r, grade);
        return new Memory(stability, nextDifficulty(memory.difficulty(), grade));
    }

    /** Jours civils de Paris entre deux instants (0 au moins). */
    static long elapsedDays(OffsetDateTime from, Instant to) {
        if (from == null) return 0;
        LocalDate start = CardRules.day(from.toInstant());
        return Math.max(0, ChronoUnit.DAYS.between(start, CardRules.day(to)));
    }

    /** Note du journal d'une carte, dans l'ordre : note, état avant la note, instant. */
    record LogStep(String grade, String stateBefore, OffsetDateTime reviewedAt) {}

    /**
     * Mémoire rejouée depuis le journal d'une carte (12 mois gardés, soit tout l'historique du produit) : la première
     * note pose S0 et D0, chaque note en révision met S et D à jour, les notes des étapes ne les changent pas. Null sans
     * journal.
     */
    static Memory replay(List<LogStep> logs) {
        Memory memory = null;
        OffsetDateTime last = null;
        for (LogStep log : logs) {
            int grade = grade(log.grade());
            if (memory == null || CardRules.NEW.equals(log.stateBefore())) {
                memory = initial(grade);
            } else if (CardRules.REVIEW.equals(log.stateBefore())) {
                memory = review(memory, grade, elapsedDays(last, log.reviewedAt().toInstant()));
            }
            last = log.reviewedAt();
        }
        return memory;
    }

    /**
     * Mémoire estimée d'une carte SM-2 sans journal : carte en révision ou réapprise, {@code S = max(1, intervalle)} et
     * {@code D = 9 − 3,18·(facilité − 1,30)} bornée à [1, 10] ; carte en étape, S0(3) et D0(3) ; nouvelle ou suspendue
     * jamais révisée : null.
     */
    static Memory estimate(String state, int intervalDays, int easeHundredths, int reps) {
        if (CardRules.REVIEW.equals(state) || CardRules.RELEARNING.equals(state)
                || CardRules.SUSPENDED.equals(state) && intervalDays > 0) {
            return new Memory(Math.max(1, intervalDays), 9 - 3.18 * (easeHundredths / 100.0 - 1.30));
        }
        if (CardRules.LEARNING.equals(state) || CardRules.SUSPENDED.equals(state) && reps > 0) {
            return new Memory(initialStability(3), initialDifficulty(3));
        }
        return null;
    }

    static double clampDifficulty(double difficulty) {
        return Math.max(MIN_DIFFICULTY, Math.min(MAX_DIFFICULTY, difficulty));
    }

    /** Exigence valide (0,80, 0,85, 0,90 ou 0,95), sinon celle par défaut. */
    static double retention(double value) {
        for (double allowed : RETENTIONS) if (Math.abs(allowed - value) < 1e-9) return allowed;
        return DEFAULT_RETENTION;
    }

    static double round(double value, int decimals) {
        double scale = Math.pow(10, decimals);
        return Math.round(value * scale) / scale;
    }
}
