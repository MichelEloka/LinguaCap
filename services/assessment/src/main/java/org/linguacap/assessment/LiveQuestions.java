package org.linguacap.assessment;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.ws.rs.WebApplicationException;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.jboss.logging.Logger;
import org.linguacap.assessment.LiveRules.Question;
import org.linguacap.common.HttpError;

/**
 * Questions des quiz LinguaKlar et des parties rapides (EVO-140/141), avec une durée fixe par question.
 *
 * <p>EVO-156 : la banque de quiz publiée du niveau (Catalogue) fournit l'essentiel des questions (rotation sur 28 jours,
 * thèmes variés, du plus facile au plus difficile, voir {@link LiveBankDraw}) ; les cours publiés du niveau complètent
 * le quiz (courseShare pour cent, par le même générateur que le quiz en direct d'un professeur : vocabulaire,
 * traduction, genre, grammaire). Sans banque publiée, tout vient des cours, comme avant ; sans cours publié, tout vient
 * de la banque.
 */
@ApplicationScoped
class LiveQuestions {
    private static final Logger LOG = Logger.getLogger(LiveQuestions.class);
    /** Questions tirées au moins pour qu'un quiz automatique ait lieu. */
    static final int MINIMUM = 5;
    /** Questions de la banque jouées dans les quiz LinguaKlar du niveau depuis ce délai : posées après les autres. */
    static final Duration ROTATION = Duration.ofDays(28);
    /** Banque publiée gardée en mémoire : une publication est jouée au plus tard une minute après. */
    static final Duration BANK_CACHE = Duration.ofSeconds(60);
    private static final SecureRandom SEEDS = new SecureRandom();

    @Inject LiveCircles circles;
    @Inject LiveLinguaKlarStore quizzes;
    @Inject ObjectMapper json;

    private final Map<String, Cached> banks = new ConcurrentHashMap<>();

    private record Cached(Instant until, LiveBankDraw.Bank bank) {}

    /**
     * Questions de ce niveau : banque publiée complétée par le cours publié ; 409 sans banque ni cours publié, ou sans
     * assez de contenu.
     */
    List<Question> generate(UUID actorId, String level, int count, int seconds) {
        UUID version = null;
        WebApplicationException noCourse = null;
        try {
            version = circles.publishedVersion(actorId, level, "de");
        } catch (WebApplicationException refused) {
            if (refused.getResponse().getStatus() != 409) throw refused;
            noCourse = refused;
        }
        LiveBankDraw.Bank bank = bank(actorId, level);
        if (bank == null) {
            if (noCourse != null) throw noCourse;
            return generate(actorId, version, count, seconds);
        }
        return draw(actorId, level, bank, version, count, seconds);
    }

    /** Questions de ce niveau quand la version du cours publié est déjà connue (calendrier des quiz LinguaKlar). */
    List<Question> generate(UUID actorId, String level, UUID versionId, int count, int seconds) {
        LiveBankDraw.Bank bank = bank(actorId, level);
        if (bank == null) return generate(actorId, versionId, count, seconds);
        return draw(actorId, level, bank, versionId, count, seconds);
    }

    /** Questions tirées des seuls cours d'une version (sans banque). */
    List<Question> generate(UUID actorId, UUID versionId, int count, int seconds) {
        List<Question> questions = course(actorId, versionId, count, seconds);
        if (questions.size() < MINIMUM) {
            throw HttpError.conflict("Ce cours n’a pas encore assez de contenu pour un quiz LinguaKlar.");
        }
        return questions;
    }

    private List<Question> course(UUID actorId, UUID versionId, int count, int seconds) {
        JsonNode pool = circles.pool(actorId, versionId, List.of());
        return LiveGenerator.generate(json, pool, count, LiveGenerator.KINDS, SEEDS.nextLong() & 0xFFFFFFFFFFFFL)
                .questions().stream().map(question -> new Question(question.kind(), question.prompt(), question.options(),
                        question.correctIds(), seconds, LiveRules.STANDARD, question.explanation(), question.sourceRef()))
                .toList();
    }

    private List<Question> draw(UUID actorId, String level, LiveBankDraw.Bank bank, UUID versionId, int count, int seconds) {
        List<Question> course = List.of();
        if (versionId != null && LiveBankDraw.bankWanted(bank, count) < count) {
            try {
                // Le générateur tire de 5 à 20 questions : le tirage n'en garde que la part des cours.
                course = course(actorId, versionId, Math.max(MINIMUM, Math.min(20, count)), seconds);
            } catch (WebApplicationException missing) {
                // Cours sans assez de contenu ou réserve indisponible : la banque complète le quiz.
                if (missing.getResponse().getStatus() != 409 && missing.getResponse().getStatus() != 503) throw missing;
            }
        }
        Set<String> recent;
        try {
            recent = quizzes.recentBankRefs(level, LiveGameResource.now().minus(ROTATION));
        } catch (WebApplicationException unavailable) {
            recent = Set.of();
        }
        List<Question> questions = LiveBankDraw.draw(bank, course, count, seconds, recent, new Random(SEEDS.nextLong()));
        if (questions.size() < MINIMUM) {
            throw HttpError.conflict("La banque de quiz et les cours de ce niveau n’ont pas encore assez de questions pour un quiz LinguaKlar.");
        }
        return questions;
    }

    /** Version publiée de la banque du niveau, gardée une minute ; null sans banque publiée (ou Catalogue indisponible). */
    LiveBankDraw.Bank bank(UUID actorId, String level) {
        Instant now = Instant.now();
        Cached cached = banks.get(level);
        if (cached != null && cached.until().isAfter(now)) return cached.bank();
        LiveBankDraw.Bank bank = LiveBankDraw.parse(circles.publishedBank(actorId, level));
        if (bank != null && (cached == null || cached.bank() == null || cached.bank().number() != bank.number())) {
            LOG.debugf("LinguaKlar quiz bank %s version %d in use", level, bank.number());
        }
        banks.put(level, new Cached(now.plus(BANK_CACHE), bank));
        return bank;
    }
}
