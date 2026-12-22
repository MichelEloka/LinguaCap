package org.linguacap.catalogue;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import org.linguacap.catalogue.TrackResource.MockDefinition;
import org.linguacap.catalogue.TrackResource.MockSubjectSummary;
import org.linguacap.catalogue.VersionDocument.Activity;
import org.linguacap.catalogue.VersionDocument.ExamPart;
import org.linguacap.catalogue.VersionDocument.FormatOral;
import org.linguacap.catalogue.VersionDocument.FormatScoring;
import org.linguacap.catalogue.VersionDocument.FormatSkill;
import org.linguacap.catalogue.VersionDocument.Mission;
import org.linguacap.catalogue.VersionDocument.MockFormat;
import org.linguacap.catalogue.VersionDocument.Module;
import org.linguacap.catalogue.VersionDocument.ModulePractice;
import org.linguacap.catalogue.VersionDocument.Placement;
import org.linguacap.catalogue.VersionDocument.PracticeSection;
import org.linguacap.common.HttpError;

/**
 * Les modèles de certification de l'espace exercices (P2, genre certification) passés en conditions d'examen (EVO-018,
 * §2.4 du plan), sans copie : un modèle publié (module {@code <niveau>-c-modell-<n>} et ses activités) est assemblé à la
 * demande dans la forme d'un sujet d'examen. Épreuves = celles du modèle (practice.sections) ; parties = activités, dans
 * l'ordre des épreuves puis des numéros (exercice → partie fermée avec ses questions et leurs corrigés ; mission → partie
 * écrite ou orale avec sa grille) ; points = practice.maxPoints de chaque activité ; supports = ceux de l'activité, la
 * transcription toujours masquée (conditions d'examen). Format « linguacap » : chaque épreuve à son seuil (60 %).
 * Rien n'est recopié : les résultats partie par partie de l'espace exercices ne bougent pas, et un passage complet est
 * une tentative d'examen blanc à part (Évaluations).
 */
final class ModelExams {
    static final String FAMILY = "linguacap";
    static final String MENTION = "Sujet original LinguaKlar : modèle d’entraînement de l’espace exercices, passé en"
            + " conditions d’examen. LinguaKlar n’est affilié à aucun organisme certificateur.";

    private ModelExams() {}

    /** Modèles passables d'une version de certification, dans l'ordre des numéros. */
    static List<Module> models(VersionDocument document) {
        return VersionDocument.nonNull(document.modules()).stream()
                .filter(module -> module.practice() != null && VersionDocument.CERTIFICATION.equals(module.practice().skill())
                        && module.practice().model() != null)
                .sorted(Comparator.comparingInt(module -> module.practice().model()))
                .toList();
    }

    /** Clé d'un modèle, gardée dans les tentatives : « b1-c1 ». */
    static String key(String levelId, int model) {
        return levelId + "-c" + model;
    }

    /** Descripteur du format des modèles LinguaKlar d'un niveau (règle « sections », seuils du modèle). */
    static MockFormat format(String levelId, String levelCode, List<PracticeSection> sections, int passPercent) {
        List<String> order = sections.stream().map(PracticeSection::section).toList();
        List<FormatSkill> skills = order.stream()
                .map(section -> new FormatSkill(section, VersionDocument.sectionName(section), section)).toList();
        FormatOral oral = new FormatOral(!order.contains(VersionDocument.SPEAKING) ? "solo"
                : "a1".equals(levelId) ? "group" : "pair", 0);
        return new MockFormat(FAMILY, FAMILY + "-" + levelId, "Modèle LinguaKlar " + levelCode
                + " · format de type Goethe-Zertifikat, telc, ÖSD", null, List.of("goethe", "telc", "osd"), order,
                skills, new FormatScoring("sections", passPercent, null, null), oral, MENTION);
    }

    /** Épreuves du modèle dans l'ordre Lesen, Hören, Schreiben, Sprechen, avec leur seuil effectif. */
    static List<PracticeSection> sections(ModulePractice practice) {
        int fallback = passPercent(practice);
        List<PracticeSection> sections = new ArrayList<>();
        for (String id : VersionDocument.SECTIONS) {
            for (PracticeSection section : VersionDocument.nonNull(practice.sections())) {
                if (!id.equals(section.section())) continue;
                sections.add(new PracticeSection(section.section(), section.label(), section.minutes(), section.maxPoints(),
                        section.passPercent() == null ? fallback : section.passPercent(), section.strategies()));
            }
        }
        return sections;
    }

    /** Résumés des modèles (sans contenu) : durée, épreuves, activités et leçons (parties déjà travaillées). */
    static List<MockSubjectSummary> summaries(VersionDocument document) {
        List<MockSubjectSummary> subjects = new ArrayList<>();
        String prefix = AuthoringStore.lessonPrefix(document.levelId(), VersionDocument.CERTIFICATION, document.number());
        for (Module module : models(document)) {
            int model = module.practice().model();
            List<PracticeSection> sections = sections(module.practice());
            List<String> activityIds = parts(module, sections).stream().map(Activity::id).toList();
            subjects.add(new MockSubjectSummary("model", null, model, key(document.levelId(), model), label(model),
                    VersionDocument.text(module.title()), format(document.levelId(), document.levelCode(), sections,
                            passPercent(module.practice())),
                    TrackResource.totalMinutes(sections), TrackResource.writtenMinutes(sections),
                    TrackResource.withoutStrategies(sections), activityIds,
                    activityIds.stream().map(id -> prefix + id).toList()));
        }
        return subjects;
    }

    /** Seuil d'un modèle (60 % par défaut), repris par chaque épreuve qui n'a pas le sien. */
    static int passPercent(ModulePractice practice) {
        return practice.passPercent() == null ? VersionDocument.EXAM_PASS_PERCENT : practice.passPercent();
    }

    /** « Modèle 1 ». */
    static String label(int model) {
        return "Modèle " + model;
    }

    /**
     * Modèle assemblé en sujet d'examen, corrigés compris (route interne pour Évaluations, qui le fige dans la tentative).
     * 404 si le modèle n'existe pas dans la version.
     */
    static MockDefinition definition(ObjectMapper json, VersionDocument document, String languageId, int model) {
        Module module = models(document).stream().filter(candidate -> candidate.practice().model() == model).findFirst()
                .orElseThrow(() -> HttpError.notFound("Modèle introuvable."));
        List<PracticeSection> sections = sections(module.practice());
        List<ExamPart> parts = new ArrayList<>();
        for (Activity activity : parts(module, sections)) parts.add(part(activity));
        int passPercent = passPercent(module.practice());
        return new MockDefinition(document.id(), languageId, document.levelId(), document.levelCode(), "model", null, model,
                key(document.levelId(), model), label(model), "final", VersionDocument.text(module.title()),
                VersionDocument.text(module.objective()), passPercent, List.copyOf(sections), json.valueToTree(parts),
                format(document.levelId(), document.levelCode(), sections, passPercent));
    }

    /** Activités du modèle rattachées à une de ses épreuves, dans l'ordre des épreuves puis des numéros. */
    static List<Activity> parts(Module module, List<PracticeSection> sections) {
        List<String> order = sections.stream().map(PracticeSection::section).toList();
        return VersionDocument.nonNull(module.activities()).stream()
                .filter(activity -> activity.practice() != null && order.contains(activity.practice().section()))
                .filter(activity -> "exercise".equals(activity.kind()) || "mission".equals(activity.kind()))
                .sorted(Comparator.comparingInt((Activity activity) -> order.indexOf(activity.practice().section()))
                        .thenComparingInt(activity -> activity.practice().teil() == null ? 99 : activity.practice().teil()))
                .toList();
    }

    /** Une activité en partie d'examen : même identifiant, mêmes questions, mêmes points, même grille. */
    static ExamPart part(Activity activity) {
        String section = activity.practice().section();
        String instructions = activity.lesson() == null ? "" : VersionDocument.text(activity.lesson().description());
        // Consigne allemande (EVO-128) : paragraphes de tête de la description, qui remplacent ceux du français.
        String instructionsDe = activity.lesson() == null ? null : VersionDocument.german(activity.lesson().descriptionDe());
        List<Placement> placements = VersionDocument.nonNull(activity.placements()).stream()
                .map(placement -> new Placement(placement.assetId(), placement.assetVersion(), placement.usage(),
                        placement.alt(), placement.caption(), "hidden", placement.decorative(), placement.questionId(),
                        placement.optionId()))
                .toList();
        if ("mission".equals(activity.kind())) {
            Mission mission = activity.mission();
            boolean written = mission != null && (mission.written() != null && mission.oral() == null
                    || mission.written() != null && "schreiben".equals(section));
            String prompt = mission == null ? "" : VersionDocument.text(written
                    ? mission.written().prompt() : mission.oral() == null ? null : mission.oral().prompt());
            String promptDe = mission == null ? null : VersionDocument.german(written
                    ? mission.written().promptDe() : mission.oral() == null ? null : mission.oral().promptDe());
            if (!prompt.isEmpty() && !instructions.contains(prompt)) {
                // La consigne de la mission suit la description : en allemand aussi, si toute la description l'est.
                boolean whole = instructionsDe != null && paragraphs(instructionsDe) == paragraphs(instructions);
                if (promptDe != null && (instructions.isEmpty() || whole)) {
                    instructionsDe = instructions.isEmpty() ? promptDe : instructionsDe + "\n\n" + promptDe;
                }
                instructions = instructions.isEmpty() ? prompt : instructions + "\n\n" + prompt;
            }
            return new ExamPart(activity.id(), section, activity.practice().teil(), activity.practice().maxPoints(),
                    written ? "expression-ecrite" : "expression-orale", written ? VersionDocument.WRITTEN : VersionDocument.ORAL,
                    VersionDocument.text(activity.title()), instructions, List.of(),
                    mission == null ? List.of() : mission.criteria(), placements, section, null, instructionsDe);
        }
        String competence = VersionDocument.nonNull(activity.competences()).stream()
                .filter(VersionDocument.COMPETENCES::contains).findFirst()
                .orElse("hoeren".equals(section) ? "ecoute" : "lecture");
        return new ExamPart(activity.id(), section, activity.practice().teil(), activity.practice().maxPoints(), competence,
                VersionDocument.CLOSED, VersionDocument.text(activity.title()), instructions,
                VersionDocument.nonNull(activity.questions()), List.of(), placements, section, null, instructionsDe);
    }

    /** Nombre de paragraphes d'un texte (séparés par une ligne vide). */
    private static int paragraphs(String text) {
        return text.isBlank() ? 0 : text.strip().split("\n[ \t]*\n").length;
    }
}
