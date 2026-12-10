package org.linguacap.assessment;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import org.linguacap.common.HttpError;

/**
 * Règles d'une tentative d'évaluation (DEV-061 à DEV-070) : version sans corrigé pour l'élève, autocorrection des
 * questions fermées, points de la grille pour l'écrit et l'oral, résultats par compétence et décision.
 * Examen de passage (règle « passage », EVO-017) : quatre épreuves chronométrées côté serveur (Lesen, Hören, Schreiben
 * d'une traite, Sprechen dans les 7 jours), réouverture sur incident, points par épreuve et seuil dans chacune.
 * Examens blancs (EVO-018) : même moteur d'épreuves, dans l'ordre du format et avec 24 heures pour Sprechen
 * ({@link MockRules}) ; le passage garde ses valeurs (surcharges sans délai ni ordre).
 */
final class ExamRules {
    static final String CLOSED = "closed";
    static final String WRITTEN = "written";
    static final String ORAL = "oral";
    static final int MAX_TEXT = 8000;

    static final String COURSE = "course";
    static final String PASSAGE = "passage";
    /** Épreuves dans leur ordre de passage. */
    static final List<String> SECTIONS = List.of("lesen", "hoeren", "schreiben", "sprechen");
    static final String ORAL_SECTION = "sprechen";
    static final String LISTENING_SECTION = "hoeren";
    static final int SECTION_PASS_PERCENT = 60;
    /**
     * Écoutes permises de chaque son d'une partie de Hören, comptées par média (assetId et version) : un même son placé
     * deux fois dans la partie s'écoute deux fois en tout (règle servie dans maxPlays et tenue par le lecteur).
     */
    static final int MAX_PLAYS = 2;
    /** Pause entre deux épreuves écrites : au-delà, l'épreuve suivante commence seule (Lesen, Hören, Schreiben d'une traite). */
    static final Duration BREAK = Duration.ofMinutes(10);
    /** Sprechen se passe dans les 7 jours qui suivent Schreiben (Q13) ; même délai pour commencer Lesen ou une épreuve rouverte. */
    static final Duration WINDOW = Duration.ofDays(7);
    /** Réponses encore acceptées après l'échéance (latence de la sauvegarde automatique). */
    static final Duration ANSWER_GRACE = Duration.ofSeconds(60);
    /** Dépôts oraux encore acceptés après l'échéance de Sprechen (envoi du fichier). */
    static final Duration RECORDING_GRACE = Duration.ofMinutes(5);
    static final int MAX_EXTRA_MINUTES = 30;
    static final int MAX_REASON = 500;
    static final String LOCKED = "locked";
    static final String READY = "ready";
    static final String RUNNING = "running";
    static final String DONE = "done";
    static final String TIME_OVER = "Le temps de cette épreuve est écoulé.";
    static final String OTHER_SECTION = "Cette partie appartient à une autre épreuve.";
    /** Champs de score d'une épreuve, posés à la correction (jamais avant). */
    private static final List<String> SCORE_FIELDS = List.of("points", "max", "percent", "passed", "parts");

    private ExamRules() {}

    /** Points obtenus et maximum d'une compétence. */
    record Score(int points, int max) {
        int percent() {
            return max == 0 ? 0 : Math.round(100f * points / max);
        }
    }

    record Result(Map<String, Score> scores, int percent, String decision, List<String> weakCompetences) {}

    /** Champs de corrigé d'une question : jamais servis à l'élève (explications et retours compris). */
    private static final List<String> QUESTION_ANSWERS = List.of("correct", "explanation", "spec", "feedback", "accept",
            "answers", "pairs");
    private static final List<String> OPTION_ANSWERS = List.of("correct", "feedback");

    /** Définition remise à l'élève : ni corrigé des choix, ni explication, ni retour, ni clé de question typée. */
    static JsonNode withoutAnswers(JsonNode definition) {
        ObjectNode copy = definition.deepCopy();
        for (JsonNode part : copy.path("parts")) {
            for (JsonNode question : part.path("questions")) {
                if (question.isObject()) ((ObjectNode) question).remove(QUESTION_ANSWERS);
                for (JsonNode blank : question.path("blanks")) {
                    if (blank.isObject()) ((ObjectNode) blank).remove("accept");
                }
                for (JsonNode option : question.path("options")) {
                    if (option.isObject()) ((ObjectNode) option).remove(OPTION_ANSWERS);
                }
            }
        }
        return copy;
    }

    static boolean needsGrading(JsonNode definition) {
        for (JsonNode part : definition.path("parts")) {
            if (!CLOSED.equals(part.path("mode").asText())) return true;
        }
        return false;
    }

    static JsonNode part(JsonNode definition, String partId) {
        for (JsonNode part : definition.path("parts")) {
            if (part.path("id").asText().equals(partId)) return part;
        }
        return null;
    }

    /** Réponses enregistrées en cours de tentative : seuls les choix et parties de l'évaluation sont acceptés. */
    static void checkProgress(JsonNode definition, JsonNode answers, JsonNode texts) {
        if (answers != null && !answers.isNull()) {
            if (!answers.isObject()) throw HttpError.badRequest("Les réponses doivent être regroupées par partie.");
            answers.properties().forEach(entry -> {
                JsonNode part = part(definition, entry.getKey());
                if (part == null || !CLOSED.equals(part.path("mode").asText()) || !entry.getValue().isObject()) {
                    throw HttpError.badRequest("Une réponse ne correspond pas à cette évaluation.");
                }
                entry.getValue().properties().forEach(answer -> {
                    JsonNode question = question(part, answer.getKey());
                    if (question == null || !answer.getValue().isTextual() || !hasOption(question, answer.getValue().asText())) {
                        throw HttpError.badRequest("Une réponse ne correspond pas à cette évaluation.");
                    }
                });
            });
        }
        if (texts != null && !texts.isNull()) {
            if (!texts.isObject()) throw HttpError.badRequest("Les productions écrites sont regroupées par partie.");
            texts.properties().forEach(entry -> {
                JsonNode part = part(definition, entry.getKey());
                if (part == null || !WRITTEN.equals(part.path("mode").asText()) || !entry.getValue().isTextual()
                        || entry.getValue().asText().length() > MAX_TEXT) {
                    throw HttpError.badRequest("Une production écrite ne correspond pas à cette évaluation ou dépasse 8 000 caractères.");
                }
            });
        }
    }

    /** Ce qui manque avant la remise : chaque production écrite et orale est requise. */
    static List<String> missing(JsonNode definition, JsonNode texts, JsonNode recordings) {
        List<String> missing = new ArrayList<>();
        for (JsonNode part : definition.path("parts")) {
            String id = part.path("id").asText();
            String title = part.path("title").asText(id);
            if (WRITTEN.equals(part.path("mode").asText()) && texts.path(id).asText("").isBlank()) {
                missing.add("Rédigez la production écrite « " + title + " ».");
            }
            if (ORAL.equals(part.path("mode").asText()) && recordings.path(id).asText("").isBlank()) {
                missing.add("Enregistrez ou déposez la production orale « " + title + " ».");
            }
        }
        return missing;
    }

    /** Points des questions fermées, partie par partie : une question sans réponse compte faux. */
    static Map<String, Score> closedScores(JsonNode definition, JsonNode answers) {
        Map<String, Score> scores = new LinkedHashMap<>();
        for (JsonNode part : definition.path("parts")) {
            if (!CLOSED.equals(part.path("mode").asText())) continue;
            int points = 0;
            int max = 0;
            for (JsonNode question : part.path("questions")) {
                max++;
                String chosen = answers.path(part.path("id").asText()).path(question.path("id").asText()).asText("");
                for (JsonNode option : question.path("options")) {
                    if (option.path("correct").asBoolean(false) && option.path("id").asText().equals(chosen)) points++;
                }
            }
            scores.put(part.path("id").asText(), new Score(points, max));
        }
        return scores;
    }

    /**
     * Points de la grille saisis par le correcteur pour chaque production : chaque critère est noté entre 0 et son
     * maximum. Renvoie les points par partie.
     */
    static Map<String, Score> gradedScores(JsonNode definition, JsonNode grading) {
        Map<String, Score> scores = new LinkedHashMap<>();
        for (JsonNode part : definition.path("parts")) {
            String mode = part.path("mode").asText();
            if (CLOSED.equals(mode)) continue;
            String id = part.path("id").asText();
            JsonNode given = grading == null ? null : grading.path(id).path("points");
            if (given == null || !given.isObject()) {
                throw HttpError.badRequest("Notez chaque critère de la partie « " + part.path("title").asText(id) + " ».");
            }
            int points = 0;
            int max = 0;
            Set<String> criteria = new TreeSet<>();
            for (JsonNode criterion : part.path("criteria")) {
                String criterionId = criterion.path("id").asText();
                criteria.add(criterionId);
                int maxPoints = criterion.path("maxPoints").asInt();
                JsonNode value = given.get(criterionId);
                if (value == null || !value.isInt() || value.asInt() < 0 || value.asInt() > maxPoints) {
                    throw HttpError.badRequest("Le critère « " + criterion.path("label").asText(criterionId)
                            + " » se note de 0 à " + maxPoints + ".");
                }
                points += value.asInt();
                max += maxPoints;
            }
            given.fieldNames().forEachRemaining(name -> {
                if (!criteria.contains(name)) throw HttpError.badRequest("Un critère noté n’appartient pas à la grille.");
            });
            scores.put(id, new Score(points, max));
        }
        return scores;
    }

    /**
     * Résultat par compétence et décision. Un examen blanc est validé quand le score global atteint le seuil du
     * parcours et qu'aucune compétence n'est sous la moitié de ce seuil ; un bilan intermédiaire est « completed ».
     */
    static Result result(JsonNode definition, Map<String, Score> partScores, int passPercent, String kind) {
        Map<String, int[]> byCompetence = new LinkedHashMap<>();
        for (JsonNode part : definition.path("parts")) {
            Score score = partScores.get(part.path("id").asText());
            if (score == null) continue;
            int[] total = byCompetence.computeIfAbsent(part.path("competence").asText(), key -> new int[2]);
            total[0] += score.points();
            total[1] += score.max();
        }
        Map<String, Score> scores = new LinkedHashMap<>();
        int points = 0;
        int max = 0;
        List<String> weak = new ArrayList<>();
        for (Map.Entry<String, int[]> entry : byCompetence.entrySet()) {
            Score score = new Score(entry.getValue()[0], entry.getValue()[1]);
            scores.put(entry.getKey(), score);
            points += score.points();
            max += score.max();
            if (score.percent() < passPercent) weak.add(entry.getKey());
        }
        int percent = new Score(points, max).percent();
        String decision;
        if ("midterm".equals(kind)) {
            decision = "completed";
        } else {
            boolean balanced = scores.values().stream().allMatch(score -> score.percent() * 2 >= passPercent);
            decision = percent >= passPercent && balanced ? "validated" : "to_consolidate";
        }
        return new Result(scores, percent, decision, weak);
    }

    /** Activités du parcours à revoir : celles qui travaillent une compétence restée sous le seuil. */
    static ArrayNode review(ObjectMapper mapper, JsonNode track, List<String> weakCompetences) {
        ArrayNode review = mapper.createArrayNode();
        if (weakCompetences.isEmpty()) return review;
        for (JsonNode module : track.path("modules")) {
            for (JsonNode activity : module.path("activities")) {
                boolean matches = false;
                for (JsonNode competence : activity.path("competences")) matches |= weakCompetences.contains(competence.asText());
                if (matches && review.size() < 20) {
                    review.addObject().put("activityId", activity.path("id").asText())
                            .put("title", activity.path("title").asText())
                            .put("moduleId", module.path("id").asText())
                            .put("moduleTitle", module.path("title").asText());
                }
            }
        }
        return review;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Examen de passage (EVO-017)

    /** Résultat d'un examen de passage : résultat par compétence et épreuves notées (points, seuil, réussite). */
    record Passage(Result result, ArrayNode sections) {}

    /**
     * Épreuves d'une tentative qui s'ouvre, d'après le sujet : Lesen prête (à commencer dans les 7 jours, sinon le sujet
     * est tiré à nouveau à la prochaine ouverture), les autres verrouillées.
     */
    static ArrayNode initialSections(ObjectMapper mapper, JsonNode definition, OffsetDateTime now) {
        return initialSections(mapper, definition, now, SECTIONS, WINDOW);
    }

    /**
     * Épreuves d'une tentative qui s'ouvre, dans l'ordre donné (examen de passage : Lesen, Hören, Schreiben, Sprechen ;
     * examen blanc : ordre du format, EVO-018) : la première prête, à commencer dans le délai donné (passage : 7 jours ;
     * examen blanc : 24 heures), les autres verrouillées.
     */
    static ArrayNode initialSections(ObjectMapper mapper, JsonNode definition, OffsetDateTime now, List<String> order,
                                     Duration window) {
        ArrayNode sections = mapper.createArrayNode();
        for (String id : order) {
            JsonNode source = null;
            for (JsonNode section : definition.path("sections")) {
                if (id.equals(section.path("section").asText())) source = section;
            }
            if (source == null) continue;
            ObjectNode state = sections.addObject().put("section", id).put("label", source.path("label").asText(id))
                    .put("minutes", source.path("minutes").asInt()).put("maxPoints", source.path("maxPoints").asInt())
                    .put("passPercent", source.path("passPercent").asInt(SECTION_PASS_PERCENT))
                    .put("status", sections.size() == 1 ? READY : LOCKED);
            state.put("startBy", sections.size() == 1 ? now.plus(window).toString() : null);
            state.putNull("startedAt").putNull("deadline").putNull("submittedAt").put("extraMinutes", 0)
                    .putNull("reopenedAt").putNull("reopenReason");
        }
        if (sections.isEmpty()) throw HttpError.conflict("Ce sujet d’examen n’a pas d’épreuve.");
        return sections;
    }

    /**
     * Fait avancer les épreuves jusqu'à l'instant donné : une épreuve échue se ferme (après le délai de grâce) ;
     * l'épreuve écrite suivante, prête et pas commencée à l'heure, commence seule ; Sprechen non commencée dans les 7
     * jours, ou une épreuve rouverte non reprise, se ferme sans nouvelle réponse ; la première épreuve verrouillée devient
     * prête quand la précédente se ferme. Renvoie true si quelque chose a changé.
     */
    static boolean refresh(ArrayNode sections, OffsetDateTime now) {
        return refresh(sections, now, WINDOW);
    }

    /**
     * {@link #refresh(ArrayNode, OffsetDateTime)} avec le délai donné pour commencer Sprechen après la dernière épreuve
     * écrite (passage : 7 jours ; examen blanc : 24 heures, EVO-018).
     */
    static boolean refresh(ArrayNode sections, OffsetDateTime now, Duration oralWindow) {
        boolean changed = false;
        boolean progress = true;
        while (progress) {
            progress = false;
            for (JsonNode node : sections) {
                ObjectNode section = (ObjectNode) node;
                String status = section.path("status").asText();
                if (RUNNING.equals(status)) {
                    OffsetDateTime deadline = time(section, "deadline");
                    if (now.isAfter(deadline.plus(grace(section)))) {
                        section.put("status", DONE).put("submittedAt", deadline.toString()).putNull("startBy");
                        progress = true;
                    }
                } else if (READY.equals(status)) {
                    OffsetDateTime startBy = time(section, "startBy");
                    if (startBy == null || !now.isAfter(startBy)) continue;
                    boolean reopened = section.hasNonNull("reopenedAt");
                    if (reopened && section.hasNonNull("submittedAt")) {
                        // Réouverture non reprise : l'épreuve garde sa remise ; la suite repart de l'échéance manquée.
                        section.put("status", DONE).put("closedAt", startBy.toString()).putNull("startBy");
                        progress = true;
                    } else if (ORAL_SECTION.equals(section.path("section").asText()) || reopened) {
                        section.put("status", DONE).put("submittedAt", startBy.toString()).putNull("startBy");
                        progress = true;
                    } else if (!first(sections, section)) {
                        // Épreuve écrite enchaînée : son chronomètre part à la fin de la pause.
                        section.put("status", RUNNING).put("startedAt", startBy.toString())
                                .put("deadline", startBy.plusMinutes(section.path("minutes").asInt()).toString())
                                .putNull("startBy");
                        progress = true;
                    }
                }
            }
            if (!progress && advance(sections, oralWindow)) progress = true;
            changed |= progress;
        }
        return changed;
    }

    /** Ouvre la première épreuve verrouillée quand aucune n'est prête ni en cours. */
    private static boolean advance(ArrayNode sections, Duration oralWindow) {
        OffsetDateTime closed = null;
        for (JsonNode section : sections) {
            String status = section.path("status").asText();
            if (READY.equals(status) || RUNNING.equals(status)) return false;
            if (DONE.equals(status)) {
                OffsetDateTime at = closedAt(section);
                if (at != null && (closed == null || at.isAfter(closed))) closed = at;
            }
        }
        for (JsonNode node : sections) {
            if (!LOCKED.equals(node.path("status").asText())) continue;
            ObjectNode section = (ObjectNode) node;
            if (closed == null) return false;
            Duration delay = ORAL_SECTION.equals(section.path("section").asText()) ? oralWindow : BREAK;
            section.put("status", READY).put("startBy", closed.plus(delay).toString());
            return true;
        }
        return false;
    }

    /** Toutes les épreuves sont fermées : la tentative se remet. */
    static boolean complete(JsonNode sections) {
        if (sections == null || sections.isEmpty()) return false;
        for (JsonNode section : sections) {
            if (!DONE.equals(section.path("status").asText())) return false;
        }
        return true;
    }

    /** Fin de la dernière épreuve fermée (date de remise d'une tentative qui se remet seule). */
    static OffsetDateTime lastClose(JsonNode sections) {
        OffsetDateTime last = null;
        for (JsonNode section : sections) {
            OffsetDateTime at = closedAt(section);
            if (at != null && (last == null || at.isAfter(last))) last = at;
        }
        return last;
    }

    /** Fermeture d'une épreuve : sa remise, ou l'échéance d'une réouverture non reprise si elle est plus tardive. */
    private static OffsetDateTime closedAt(JsonNode section) {
        OffsetDateTime submitted = time(section, "submittedAt");
        OffsetDateTime expired = time(section, "closedAt");
        if (submitted == null) return expired;
        return expired != null && expired.isAfter(submitted) ? expired : submitted;
    }

    /** Début de la première épreuve commencée, ou null : un sujet n'est « passé » qu'une fois une épreuve commencée. */
    static OffsetDateTime firstStart(JsonNode sections) {
        OffsetDateTime first = null;
        if (sections == null) return null;
        for (JsonNode section : sections) {
            OffsetDateTime at = time(section, "startedAt");
            if (at != null && (first == null || at.isBefore(first))) first = at;
        }
        return first;
    }

    /** Sujet ouvert mais jamais commencé dont le délai de 7 jours est passé : il est tiré à nouveau. */
    static boolean expiredUnstarted(JsonNode sections, OffsetDateTime now) {
        if (firstStart(sections) != null || sections == null || sections.isEmpty()) return false;
        OffsetDateTime startBy = time(sections.get(0), "startBy");
        return startBy != null && now.isAfter(startBy);
    }

    /** Épreuve en cours, ou null. */
    static String running(JsonNode sections) {
        for (JsonNode section : sections) {
            if (RUNNING.equals(section.path("status").asText())) return section.path("section").asText();
        }
        return null;
    }

    /** Commence une épreuve prête : échéance = maintenant + durée (ou + minutes accordées après une réouverture). */
    static void start(ArrayNode sections, String id, OffsetDateTime now) {
        ObjectNode section = section(sections, id);
        switch (section.path("status").asText()) {
            case LOCKED -> throw HttpError.conflict("Cette épreuve n’est pas encore ouverte : terminez d’abord la précédente.");
            case RUNNING -> throw HttpError.conflict("Cette épreuve est déjà commencée.");
            case DONE -> throw HttpError.conflict("Cette épreuve est déjà remise.");
            default -> { }
        }
        OffsetDateTime startBy = time(section, "startBy");
        if (startBy != null && now.isAfter(startBy)) {
            throw HttpError.conflict("Le délai pour commencer cette épreuve est passé : rouvrez l’examen.");
        }
        boolean reopened = section.hasNonNull("reopenedAt");
        int minutes = reopened ? section.path("extraMinutes").asInt() : section.path("minutes").asInt();
        if (!section.hasNonNull("startedAt")) section.put("startedAt", now.toString());
        section.put("status", RUNNING).put("deadline", now.plusMinutes(minutes).toString()).putNull("submittedAt")
                .putNull("startBy");
    }

    /** Remise d'une épreuve en cours ; une épreuve déjà remise est renvoyée telle quelle (false). */
    static boolean submit(ArrayNode sections, String id, OffsetDateTime now) {
        ObjectNode section = section(sections, id);
        String status = section.path("status").asText();
        if (DONE.equals(status)) return false;
        if (!RUNNING.equals(status)) throw HttpError.conflict("Cette épreuve n’est pas commencée.");
        section.put("status", DONE).put("submittedAt", now.toString()).putNull("startBy");
        return true;
    }

    /**
     * Réouverture sur incident (référent ou administration) : une fois par épreuve, 1 à 30 minutes, pour une épreuve
     * fermée dont aucune épreuve suivante n'a commencé. L'élève la reprend dans les 7 jours avec les minutes accordées ;
     * ses réponses sont gardées ; les épreuves suivantes se reverrouillent jusqu'à sa fermeture.
     */
    static void reopen(ArrayNode sections, String id, Integer extraMinutes, String reason, OffsetDateTime now) {
        if (extraMinutes == null || extraMinutes < 1 || extraMinutes > MAX_EXTRA_MINUTES) {
            throw HttpError.badRequest("Accordez de 1 à 30 minutes.");
        }
        String motive = reason == null ? "" : reason.strip();
        if (motive.isEmpty() || motive.length() > MAX_REASON) {
            throw HttpError.badRequest("Indiquez l’incident en 500 caractères au plus.");
        }
        ObjectNode section = section(sections, id);
        if (!DONE.equals(section.path("status").asText())) throw HttpError.conflict("Seule une épreuve terminée se rouvre.");
        if (section.hasNonNull("reopenedAt")) throw HttpError.conflict("Cette épreuve a déjà été rouverte une fois.");
        boolean after = false;
        for (JsonNode other : sections) {
            if (other == section) {
                after = true;
                continue;
            }
            if (after && (other.hasNonNull("startedAt") || DONE.equals(other.path("status").asText()))) {
                throw HttpError.conflict("Une épreuve suivante est déjà commencée : celle-ci ne se rouvre plus.");
            }
        }
        section.put("status", READY).put("startBy", now.plus(WINDOW).toString()).put("extraMinutes", extraMinutes)
                .put("reopenedAt", now.toString()).put("reopenReason", motive).remove("closedAt");
        after = false;
        for (JsonNode other : sections) {
            if (other == section) {
                after = true;
            } else if (after) {
                ((ObjectNode) other).put("status", LOCKED).putNull("startBy");
            }
        }
    }

    /**
     * Réponses d'un examen de passage : une partie modifiée doit appartenir à l'épreuve en cours, avant son échéance
     * (plus 60 s) ; une partie renvoyée sans changement est acceptée (sauvegarde de tout l'état par l'interface).
     */
    static void checkPassageProgress(JsonNode definition, JsonNode sections, JsonNode storedAnswers, JsonNode storedTexts,
                                     JsonNode answers, JsonNode texts, OffsetDateTime now) {
        checkProgress(definition, answers, texts);
        checkChanges(definition, sections, storedAnswers, answers, now, ANSWER_GRACE);
        checkChanges(definition, sections, storedTexts, texts, now, ANSWER_GRACE);
    }

    /** Dépôt oral d'une partie : seulement pendant l'épreuve en cours, jusqu'à 5 minutes après son échéance. */
    static void checkRecording(JsonNode definition, JsonNode sections, String partId, OffsetDateTime now) {
        JsonNode part = part(definition, partId);
        if (part == null) throw HttpError.badRequest("Partie invalide.");
        checkSectionOpen(sections, part.path("section").asText(), now, RECORDING_GRACE);
    }

    private static void checkChanges(JsonNode definition, JsonNode sections, JsonNode stored, JsonNode given,
                                     OffsetDateTime now, Duration grace) {
        if (given == null || given.isNull()) return;
        given.properties().forEach(entry -> {
            JsonNode before = stored == null ? null : stored.get(entry.getKey());
            if (entry.getValue().equals(before)) return;
            JsonNode part = part(definition, entry.getKey());
            checkSectionOpen(sections, part.path("section").asText(), now, grace);
        });
    }

    private static void checkSectionOpen(JsonNode sections, String id, OffsetDateTime now, Duration grace) {
        JsonNode section = null;
        for (JsonNode candidate : sections) {
            if (candidate.path("section").asText().equals(id)) section = candidate;
        }
        String running = running(sections);
        if (section == null || !id.equals(running)) {
            if (section != null && DONE.equals(section.path("status").asText())) throw HttpError.conflict(TIME_OVER);
            throw HttpError.conflict(OTHER_SECTION);
        }
        if (now.isAfter(time(section, "deadline").plus(grace))) throw HttpError.conflict(TIME_OVER);
    }

    /**
     * Définition servie à l'élève pendant un examen de passage : seulement les parties de l'épreuve en cours, sans
     * corrigé ; deux écoutes par son dans Hören (maxPlays, comptées par média). Aucune partie hors d'une épreuve en cours.
     */
    static JsonNode passageView(JsonNode definition, JsonNode sections) {
        ObjectNode copy = (ObjectNode) withoutAnswers(definition);
        String running = running(sections);
        JsonNode all = copy.path("parts");
        ArrayNode parts = copy.putArray("parts");
        for (JsonNode part : all) {
            if (running == null || !running.equals(part.path("section").asText())) continue;
            ObjectNode served = parts.addObject();
            served.setAll((ObjectNode) part);
            if (LISTENING_SECTION.equals(running)) served.put("maxPlays", MAX_PLAYS);
        }
        return copy;
    }

    /** Épreuves servies : sans les scores avant correction, sans le motif de réouverture pour l'élève. */
    static ArrayNode sectionStates(JsonNode sections, boolean owner, boolean graded) {
        ArrayNode states = JsonArrays.copy(sections);
        for (JsonNode node : states) {
            ObjectNode state = (ObjectNode) node;
            if (!graded) state.remove(SCORE_FIELDS);
            if (owner) state.remove("reopenReason");
        }
        return states;
    }

    /** Scores par épreuve d'une tentative corrigée : [{section, points, max, percent, passed, parts}], ou null. */
    static ArrayNode sectionScores(ObjectMapper mapper, JsonNode sections) {
        if (sections == null || sections.isEmpty() || !sections.get(0).has("percent")) return null;
        ArrayNode scores = mapper.createArrayNode();
        for (JsonNode section : sections) {
            ObjectNode score = scores.addObject().put("section", section.path("section").asText())
                    .put("points", section.path("points").asInt()).put("max", section.path("max").asInt())
                    .put("percent", section.path("percent").asInt()).put("passed", section.path("passed").asBoolean());
            if (section.has("parts")) score.set("parts", section.get("parts").deepCopy());
        }
        return scores;
    }

    /**
     * Résultat d'un examen de passage. Chaque partie est ramenée à ses points (maxPoints : un point par question d'une
     * partie fermée, la grille d'une production rapportée à son barème) ; une partie sans réponse vaut 0. Chaque épreuve
     * est réussie à son seuil (60 %) ; l'examen est validé quand toutes le sont, « à consolider » sinon. Les compétences
     * des épreuves manquées donnent les activités du cours à revoir.
     */
    static Passage passageResult(ObjectMapper mapper, JsonNode definition, JsonNode sections, Map<String, Score> raw) {
        Map<String, Score> parts = new LinkedHashMap<>();
        Map<String, int[]> bySection = new LinkedHashMap<>();
        Map<String, ArrayNode> partsBySection = new LinkedHashMap<>();
        Map<String, int[]> byCompetence = new LinkedHashMap<>();
        Map<String, String> competences = new LinkedHashMap<>();
        for (JsonNode part : definition.path("parts")) {
            String id = part.path("id").asText();
            Score given = raw.get(id);
            int max = part.path("maxPoints").asInt(given == null ? 0 : given.max());
            int points = given == null || given.max() == 0 ? 0
                    : Math.min(max, Math.round((float) given.points() * max / given.max()));
            Score score = new Score(points, max);
            parts.put(id, score);
            String section = part.path("section").asText();
            int[] total = bySection.computeIfAbsent(section, key -> new int[2]);
            total[0] += points;
            total[1] += max;
            partsBySection.computeIfAbsent(section, key -> mapper.createArrayNode()).addObject().put("id", id)
                    .put("teil", part.path("teil").asInt()).put("title", part.path("title").asText(id))
                    .put("points", points).put("max", max).put("percent", score.percent());
            String competence = part.path("competence").asText();
            competences.putIfAbsent(section, competence);
            int[] byComp = byCompetence.computeIfAbsent(competence, key -> new int[2]);
            byComp[0] += points;
            byComp[1] += max;
        }
        ArrayNode scored = JsonArrays.copy(sections);
        int points = 0;
        int max = 0;
        boolean allPassed = !scored.isEmpty();
        List<String> weak = new ArrayList<>();
        for (JsonNode node : scored) {
            ObjectNode section = (ObjectNode) node;
            String id = section.path("section").asText();
            int[] total = bySection.getOrDefault(id, new int[2]);
            int sectionMax = total[1] > 0 ? total[1] : section.path("maxPoints").asInt();
            Score score = new Score(total[0], sectionMax);
            boolean passed = sectionMax > 0 && score.percent() >= section.path("passPercent").asInt(SECTION_PASS_PERCENT);
            section.put("points", score.points()).put("max", score.max()).put("percent", score.percent())
                    .put("passed", passed);
            section.set("parts", partsBySection.getOrDefault(id, mapper.createArrayNode()));
            points += score.points();
            max += score.max();
            allPassed &= passed;
            String competence = competences.get(id);
            if (!passed && competence != null && !weak.contains(competence)) weak.add(competence);
        }
        Map<String, Score> scores = new LinkedHashMap<>();
        byCompetence.forEach((competence, total) -> scores.put(competence, new Score(total[0], total[1])));
        Result result = new Result(scores, new Score(points, max).percent(), allPassed ? "validated" : "to_consolidate", weak);
        return new Passage(result, scored);
    }

    /** Productions absentes d'un examen de passage (ni texte ni enregistrement) : notées 0 sans saisie du correcteur. */
    static boolean missingProduction(JsonNode part, JsonNode texts, JsonNode recordings) {
        String id = part.path("id").asText();
        String mode = part.path("mode").asText();
        if (WRITTEN.equals(mode)) return texts == null || texts.path(id).asText("").isBlank();
        if (ORAL.equals(mode)) return recordings == null || recordings.path(id).asText("").isBlank();
        return false;
    }

    private static ObjectNode section(ArrayNode sections, String id) {
        for (JsonNode section : sections) {
            if (id.equals(section.path("section").asText())) return (ObjectNode) section;
        }
        throw HttpError.notFound("Cette épreuve n’existe pas dans cet examen.");
    }

    private static boolean first(ArrayNode sections, JsonNode section) {
        return !sections.isEmpty() && sections.get(0) == section;
    }

    private static Duration grace(JsonNode section) {
        return ORAL_SECTION.equals(section.path("section").asText()) ? RECORDING_GRACE : ANSWER_GRACE;
    }

    private static OffsetDateTime time(JsonNode node, String field) {
        JsonNode value = node.get(field);
        return value == null || value.isNull() || value.asText().isEmpty() ? null : OffsetDateTime.parse(value.asText());
    }

    /** Copie profonde d'un tableau JSON (tableau vide si absent). */
    static final class JsonArrays {
        private JsonArrays() {}

        static ArrayNode copy(JsonNode array) {
            ArrayNode copy = com.fasterxml.jackson.databind.node.JsonNodeFactory.instance.arrayNode();
            if (array != null && array.isArray()) array.forEach(item -> copy.add(item.deepCopy()));
            return copy;
        }
    }

    static ObjectNode scoresNode(ObjectMapper mapper, Map<String, Score> scores) {
        ObjectNode node = mapper.createObjectNode();
        scores.forEach((competence, score) -> node.putObject(competence).put("points", score.points())
                .put("max", score.max()).put("percent", score.percent()));
        return node;
    }

    private static JsonNode question(JsonNode part, String questionId) {
        for (JsonNode question : part.path("questions")) {
            if (question.path("id").asText().equals(questionId)) return question;
        }
        return null;
    }

    private static boolean hasOption(JsonNode question, String optionId) {
        for (JsonNode option : question.path("options")) {
            if (option.path("id").asText().equals(optionId)) return true;
        }
        return false;
    }
}
