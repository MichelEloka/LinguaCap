package org.linguacap.assessment;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.linguacap.common.HttpError;

/**
 * Certificats LinguaKlar et professeurs certifiés (EVO-108 à EVO-111), côté Évaluations, sans accès à la base : testées
 * unitairement. Les droits viennent d'Identités ({@code POST /v1/internal/identity/graders}, une ligne par élève) :
 * <ul>
 *   <li>{@code canGradeCertification} : l'appelant corrige l'examen de PASSAGE de l'élève comme correcteur indépendant
 *   (administrateur qui a le droit « certificates.grade », ou correcteur désigné de l'élève qui n'est ni son référent ni
 *   un professeur de son école). {@code canGrade} ne donne plus, pour un passage, que la lecture de la copie ;</li>
 *   <li>{@code certificationReviewerId} : correcteur désigné de l'élève quand il est indépendant (sinon null) ; la
 *   cloche de l'administration ne compte que les copies de passage des élèves qui n'en ont pas (règle Q3) ;</li>
 *   <li>{@code gradableLevels} : niveaux que l'appelant, professeur dont le certificat limite l'enseignement, peut
 *   corriger (null : aucune limite) ; {@code levelMessage} : refus à afficher (« Votre certificat B1 vous permet
 *   d’enseigner jusqu’au niveau A2. »).</li>
 * </ul>
 * À la réussite d'un examen de passage, Évaluations demande à Identités le certificat LinguaKlar du niveau
 * ({@code POST /v1/internal/identity/certificates}, rejouable par tentative).
 */
final class CertificationRules {
    static final String INDEPENDENT_ONLY = "Un examen de passage est corrigé par un correcteur indépendant : ni le "
            + "professeur référent de l’élève, ni un professeur de son école.";
    /** Refus par défaut quand Identités ne donne pas de message (niveau hors des niveaux enseignables). */
    static final String LEVEL_REFUSED = "Votre certificat de langue ne vous permet pas de corriger ce niveau.";
    /** Niveaux certifiés par LinguaKlar (le certificat s'arrête au B2). */
    static final Set<String> CERTIFIED_LEVELS = Set.of("A1", "A2", "B1", "B2");
    /** Épreuves de l'examen de passage → compétences du certificat, dans l'ordre du certificat. */
    static final Map<String, String> SKILLS = skills();

    private CertificationRules() {}

    private static Map<String, String> skills() {
        Map<String, String> skills = new LinkedHashMap<>();
        skills.put("lesen", "lecture");
        skills.put("hoeren", "ecoute");
        skills.put("schreiben", "ecrit");
        skills.put("sprechen", "oral");
        return java.util.Collections.unmodifiableMap(skills);
    }

    // --- Correcteur indépendant de l'examen de passage ----------------------------------------------------------

    /** L'appelant corrige l'examen de passage de cet élève (correcteur indépendant). */
    static boolean canGradeCertification(JsonNode right) {
        return right != null && right.path("canGradeCertification").asBoolean(false);
    }

    /**
     * L'appelant peut lire la copie : correcteur habituel (référent, professeur de l'école, correcteur désigné,
     * administration) ou correcteur indépendant.
     */
    static boolean canRead(JsonNode right) {
        return right != null && (right.path("canGrade").asBoolean(false) || canGradeCertification(right));
    }

    /**
     * L'appelant corrige cette tentative maintenant : un passage demande le correcteur indépendant ; toute autre copie
     * les droits habituels et un niveau enseignable.
     */
    static boolean mayGrade(boolean passage, JsonNode right, String levelCode) {
        if (passage) return canGradeCertification(right);
        return right != null && right.path("canGrade").asBoolean(false) && levelAllowed(right, levelCode);
    }

    /** 403 explicite quand l'appelant ne peut pas corriger cette copie (passage : correcteur indépendant seulement). */
    static void checkGrade(boolean passage, JsonNode right, String levelCode) {
        if (passage) {
            if (!canGradeCertification(right)) throw HttpError.forbidden(INDEPENDENT_ONLY);
            return;
        }
        if (right == null || !right.path("canGrade").asBoolean(false)) {
            throw HttpError.forbidden("Seuls les professeurs de l’élève, son correcteur désigné et l’administration"
                    + " corrigent cette tentative.");
        }
        checkLevel(right, levelCode);
    }

    /**
     * Copie de passage qui attend l'appelant : correcteur indépendant ; {@code bellOfAdmin} (cloche de
     * l'administration) : seulement les élèves sans correcteur désigné indépendant (Q3).
     */
    static boolean handlesCertification(JsonNode right, boolean bellOfAdmin) {
        if (!canGradeCertification(right)) return false;
        return !bellOfAdmin || !right.hasNonNull("certificationReviewerId");
    }

    // --- Niveaux enseignables -------------------------------------------------------------------------------------

    /**
     * Niveau d'une production permis à l'appelant : sans limite (gradableLevels absent ou null) ou niveau inconnu, oui ;
     * sinon le niveau (en majuscules) doit figurer dans la liste.
     */
    static boolean levelAllowed(JsonNode right, String levelCode) {
        if (right == null) return true;
        JsonNode levels = right.path("gradableLevels");
        if (!levels.isArray()) return true;
        String level = normalize(levelCode);
        if (level == null) return true;
        for (JsonNode allowed : levels) {
            if (level.equals(normalize(allowed.asText(null)))) return true;
        }
        return false;
    }

    /** 403 avec le message d'Identités quand le niveau dépasse les niveaux enseignables de l'appelant. */
    static void checkLevel(JsonNode right, String levelCode) {
        if (levelAllowed(right, levelCode)) return;
        String message = right.path("levelMessage").asText("").strip();
        throw HttpError.forbidden(message.isEmpty() ? LEVEL_REFUSED : message);
    }

    /** Code de niveau en majuscules (A1 à C2), ou null s'il est absent ou illisible. */
    static String normalize(String levelCode) {
        if (levelCode == null) return null;
        String code = levelCode.strip().toUpperCase(Locale.ROOT);
        return code.matches("[ABC][12]") ? code : null;
    }

    // --- Délivrance du certificat -----------------------------------------------------------------------------------

    /** Tentative qui donne un certificat : examen de passage corrigé et validé. */
    static boolean issues(ExamStore.Attempt attempt) {
        return attempt != null && attempt.passage() && "graded".equals(attempt.status())
                && "validated".equals(attempt.decision());
    }

    /**
     * Niveau certifié d'une tentative : code du niveau de la définition figée (« B1 »), à défaut son identifiant
     * (« b1 »), en majuscules ; null hors A1 à B2 (aucun certificat).
     */
    static String certifiedLevel(JsonNode definition) {
        if (definition == null) return null;
        String code = normalize(definition.path("levelCode").asText(null));
        if (code == null) code = normalize(definition.path("levelId").asText(null));
        return code != null && CERTIFIED_LEVELS.contains(code) ? code : null;
    }

    /** Intitulé imprimé sur le certificat. */
    static String examTitle(String levelCode) {
        return "Examen de passage " + levelCode;
    }

    /**
     * Compétences du certificat lues dans les épreuves notées (percent de lesen, hoeren, schreiben, sprechen), toujours
     * dans l'ordre lecture, écoute, écrit, oral ; score entier borné de 0 à 100 ; une épreuve absente ou non notée est
     * omise.
     */
    static ArrayNode skills(ObjectMapper mapper, JsonNode sections) {
        Map<String, Integer> percents = new LinkedHashMap<>();
        if (sections != null) {
            for (JsonNode section : sections) {
                String id = section.path("section").asText("");
                if (SKILLS.containsKey(id) && section.path("percent").isNumber()) {
                    percents.put(id, Math.max(0, Math.min(100, (int) Math.round(section.path("percent").asDouble()))));
                }
            }
        }
        ArrayNode skills = mapper.createArrayNode();
        SKILLS.forEach((section, skill) -> {
            Integer score = percents.get(section);
            if (score != null) skills.addObject().put("skill", skill).put("score", score);
        });
        return skills;
    }

    /**
     * Corps de la demande de certificat à Identités, ou null si la tentative n'en donne pas (non validée, hors passage,
     * niveau hors A1 à B2).
     */
    static ObjectNode request(ObjectMapper mapper, ExamStore.Attempt attempt) {
        if (!issues(attempt)) return null;
        String level = certifiedLevel(attempt.definition());
        if (level == null) return null;
        ObjectNode body = mapper.createObjectNode().put("learnerId", attempt.learnerId().toString())
                .put("levelCode", level).put("examAttemptId", attempt.id().toString()).put("examTitle", examTitle(level));
        body.set("skills", skills(mapper, attempt.sections()));
        return body;
    }

    /** Code renvoyé par Identités, au format LK-<niveau>-XXXX-XXXX, ou null. */
    static String code(JsonNode certificate) {
        if (certificate == null) return null;
        String code = certificate.path("code").asText("");
        return code.matches("LK-(A1|A2|B1|B2)-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}")
                ? code : null;
    }
}
