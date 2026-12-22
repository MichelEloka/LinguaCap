package org.linguacap.assessment;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.security.SecureRandom;
import java.util.List;
import java.util.UUID;
import org.linguacap.assessment.LiveRules.Question;
import org.linguacap.common.HttpError;

/**
 * Questions des quiz LinguaKlar et des parties rapides (EVO-140/141), tirées des cours publiés du niveau par le même
 * générateur que le quiz en direct d'un professeur (LiveGenerator : vocabulaire, traduction, genre, grammaire), avec une
 * durée fixe par question et des points standard.
 */
@ApplicationScoped
class LiveQuestions {
    /** Questions tirées au moins pour qu'un quiz automatique ait lieu. */
    static final int MINIMUM = 5;
    private static final SecureRandom SEEDS = new SecureRandom();

    @Inject LiveCircles circles;
    @Inject ObjectMapper json;

    /** Questions du cours publié de ce niveau ; 409 sans cours publié ou sans assez de contenu. */
    List<Question> generate(UUID actorId, String level, int count, int seconds) {
        return generate(actorId, circles.publishedVersion(actorId, level, "de"), count, seconds);
    }

    List<Question> generate(UUID actorId, UUID versionId, int count, int seconds) {
        JsonNode pool = circles.pool(actorId, versionId, List.of());
        List<Question> questions = LiveGenerator.generate(json, pool, count, LiveGenerator.KINDS,
                        SEEDS.nextLong() & 0xFFFFFFFFFFFFL)
                .questions().stream().map(question -> new Question(question.kind(), question.prompt(), question.options(),
                        question.correctIds(), seconds, LiveRules.STANDARD, question.explanation(), question.sourceRef()))
                .toList();
        if (questions.size() < MINIMUM) {
            throw HttpError.conflict("Ce cours n’a pas encore assez de contenu pour un quiz LinguaKlar.");
        }
        return questions;
    }
}
