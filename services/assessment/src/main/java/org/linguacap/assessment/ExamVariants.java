package org.linguacap.assessment;

import com.fasterxml.jackson.databind.JsonNode;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.random.RandomGenerator;
import org.linguacap.common.HttpError;

/**
 * Tirage du sujet d'un examen de passage (EVO-017, Q10) : un sujet de la banque publiée du niveau que l'élève n'a encore
 * jamais commencé (tous parcours confondus) ; tous déjà passés, le plus anciennement passé s'il l'a été il y a 30 jours
 * au moins, sinon le professeur décide de la suite. Une tentative ouverte dont aucune épreuve n'a commencé n'use pas son
 * sujet. Après un échec, un nouvel essai attend 7 jours.
 */
final class ExamVariants {
    static final Duration REUSE_DELAY = Duration.ofDays(30);
    static final Duration RETAKE_DELAY = Duration.ofDays(7);
    static final String ALL_TAKEN = "Vous avez déjà passé tous les sujets de cet examen : votre professeur vous indiquera la suite.";
    private static final ZoneId ZONE = ZoneId.of("Europe/Paris");
    private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("d MMMM yyyy 'à' HH'h'mm", Locale.FRENCH);
    private static final RandomGenerator RANDOM = new SecureRandom();

    private ExamVariants() {}

    /** Sujet de la banque : numéro et clé (« b1-2 »). */
    record Variant(int number, String key) {}

    /** Sujet déjà commencé par l'élève : sa clé et le début de sa première épreuve. */
    record Taken(String key, OffsetDateTime startedAt) {}

    /** Sujets de la banque servie par le Catalogue (GET /v1/internal/exams), dans l'ordre des numéros. */
    static List<Variant> bank(JsonNode bank) {
        List<Variant> variants = new ArrayList<>();
        for (JsonNode variant : bank.path("variants")) {
            int number = variant.path("number").asInt();
            String key = variant.path("key").asText("");
            if (number > 0 && !key.isEmpty()) variants.add(new Variant(number, key));
        }
        return variants;
    }

    /** Sujets commencés : une tentative de passage compte dès qu'une de ses épreuves a commencé. */
    static List<Taken> taken(List<ExamStore.Attempt> attempts) {
        List<Taken> taken = new ArrayList<>();
        for (ExamStore.Attempt attempt : attempts) {
            if (attempt.variantKey() == null) continue;
            OffsetDateTime first = ExamRules.firstStart(attempt.sections());
            if (first != null) taken.add(new Taken(attempt.variantKey(), first));
        }
        return taken;
    }

    static Variant draw(List<Variant> bank, List<Taken> taken, OffsetDateTime now) {
        return draw(bank, taken, now, RANDOM);
    }

    /**
     * Tirage : au hasard parmi les sujets jamais commencés ; sinon le sujet dont le dernier passage est le plus ancien,
     * s'il date de 30 jours au moins ; sinon 409 (Q10). Banque vide : 409.
     */
    static Variant draw(List<Variant> bank, List<Taken> taken, OffsetDateTime now, RandomGenerator random) {
        if (bank.isEmpty()) throw HttpError.conflict("Cet examen de passage n’a pas encore de sujet.");
        Map<String, OffsetDateTime> last = new HashMap<>();
        for (Taken use : taken) last.merge(use.key(), use.startedAt(), (a, b) -> a.isAfter(b) ? a : b);
        List<Variant> fresh = bank.stream().filter(variant -> !last.containsKey(variant.key())).toList();
        if (!fresh.isEmpty()) return fresh.get(random.nextInt(fresh.size()));
        Variant oldest = null;
        for (Variant variant : bank) {
            if (oldest == null || last.get(variant.key()).isBefore(last.get(oldest.key()))) oldest = variant;
        }
        if (last.get(oldest.key()).plus(REUSE_DELAY).isAfter(now)) throw HttpError.conflict(ALL_TAKEN);
        return oldest;
    }

    /** Refus d'un nouvel essai avant la date permise après un échec (7 jours), ou null. */
    static String retakeRefusal(OffsetDateTime retakeAfter, OffsetDateTime now) {
        if (retakeAfter == null || !retakeAfter.isAfter(now)) return null;
        return "Nouvel essai possible à partir du " + DAY.format(retakeAfter.atZoneSameInstant(ZONE)) + ".";
    }

    /** Libellé d'un sujet : « Sujet A » … « Sujet Z », puis « Sujet 27 » (même règle que le Catalogue). */
    static String label(int number) {
        return number >= 1 && number <= 26 ? "Sujet " + (char) ('A' + number - 1) : "Sujet " + number;
    }
}
