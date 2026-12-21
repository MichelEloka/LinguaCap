package org.linguacap.catalogue;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.ws.rs.WebApplicationException;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.catalogue.TrackResource.MockDefinition;
import org.linguacap.catalogue.TrackResource.MockSubjectSummary;
import org.linguacap.catalogue.VersionDocument.Activity;
import org.linguacap.catalogue.VersionDocument.ExamPart;
import org.linguacap.catalogue.VersionDocument.Module;
import org.linguacap.catalogue.VersionDocument.Placement;
import org.linguacap.catalogue.VersionDocument.PracticeSection;

/** Modèles de certification (P2) passés en conditions d'examen, assemblés sans copie (EVO-018, §2.4 du plan). */
class ModelExamsTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final UUID VERSION = UUID.fromString("00000000-0000-0000-0000-0000000000c1");

    /** Modèle 1 de la banque d'essai, dont le son de Hören montre sa transcription à la demande (espace exercices). */
    private static VersionDocument certification() {
        List<Module> modules = new ArrayList<>(PracticeBanks.certification("b1"));
        Module model = modules.get(0);
        List<Activity> activities = new ArrayList<>(model.activities());
        Activity hoeren = activities.get(1);
        activities.set(1, new Activity(hoeren.id(), hoeren.kind(), hoeren.title(), hoeren.estimatedMinutes(),
                List.of("ecoute"), hoeren.lesson(), hoeren.questions(),
                List.of(new Placement("b1-hoeren-1", 2, "audio", null, null, "on_demand", false, null, null)),
                hoeren.mission(), hoeren.practice()));
        modules.set(0, new Module(model.id(), model.title(), model.objective(), model.prerequisites(), activities,
                model.vocabulary(), model.practice()));
        return new VersionDocument(VERSION, "b1", "B1", "B1", 1, "published", VersionDocument.CERTIFICATION, null, null,
                PracticeBanks.SETTINGS, null, modules, List.of());
    }

    @Test
    void unModelePublieSeResumeSansContenu() {
        List<MockSubjectSummary> subjects = ModelExams.summaries(certification());
        assertEquals(1, subjects.size());
        MockSubjectSummary model = subjects.get(0);
        assertEquals("model", model.source());
        assertNull(model.number());
        assertEquals(1, model.model());
        assertEquals("b1-c1", model.key());
        assertEquals("Modèle 1", model.label());
        assertEquals("linguacap", model.format().family());
        assertEquals(List.of("goethe", "telc", "osd"), model.format().prepares());
        assertEquals(List.of("lesen", "hoeren", "schreiben", "sprechen"), model.format().order());
        assertEquals("sections", model.format().scoring().rule());
        assertEquals("pair", model.format().oral().mode());
        assertTrue(model.format().mention().contains("Sujet original LinguaKarl"));
        assertEquals(80, model.totalMinutes());
        assertEquals(65, model.writtenMinutes(), "épreuves écrites sans Sprechen");
        assertTrue(model.sections().stream().allMatch(section -> section.passPercent() == 60 && section.strategies() == null),
                "seuil effectif, aucun conseil");
        assertEquals(List.of("b1-c1-lesen-1", "b1-c1-hoeren-1", "b1-c1-schreiben-1", "b1-c1-sprechen-1"), model.activityIds());
        assertEquals("b1-c1-b1-c1-lesen-1", model.lessonIds().get(0), "leçons de l'espace exercices (parties déjà faites)");
        assertDoesNotThrow(() -> VersionDocument.checkFormatStructure(model.format(), 1));
        assertTrue(ModelExams.summaries(new VersionDocument(VERSION, "b1", "B1", "B1", 1, "published",
                VersionDocument.PRACTICE, null, null, PracticeBanks.SETTINGS, null, PracticeBanks.practice("b1"),
                List.of())).isEmpty(), "une banque d'entraînement n'a pas de modèle");
    }

    @Test
    void unModeleAssembleEstIdentiqueASesActivites() {
        VersionDocument document = certification();
        MockDefinition definition = ModelExams.definition(JSON, document, "de", 1);
        assertEquals("model", definition.source());
        assertEquals("b1-c1", definition.key());
        assertEquals("final", definition.kind());
        assertEquals(60, definition.passPercent());
        assertEquals(List.of("lesen", "hoeren", "schreiben", "sprechen"),
                definition.sections().stream().map(PracticeSection::section).toList());
        JsonNode parts = definition.parts();
        List<Activity> activities = document.modules().get(0).activities();
        assertEquals(activities.size(), parts.size());
        for (int index = 0; index < activities.size(); index++) {
            Activity activity = activities.get(index);
            JsonNode part = parts.get(index);
            assertEquals(activity.id(), part.path("id").asText(), "même identifiant que l'activité");
            assertEquals(activity.practice().section(), part.path("section").asText());
            assertEquals(activity.practice().section(), part.path("skill").asText());
            assertEquals(activity.practice().teil().intValue(), part.path("teil").asInt());
            assertEquals(activity.practice().maxPoints().intValue(), part.path("maxPoints").asInt());
            if ("exercise".equals(activity.kind())) {
                assertEquals("closed", part.path("mode").asText());
                assertEquals(JSON.valueToTree(activity.questions()), part.path("questions"), "mêmes questions et corrigés");
            } else {
                assertEquals(activity.mission().oral() != null ? "oral" : "written", part.path("mode").asText());
                assertEquals(JSON.valueToTree(activity.mission().criteria()), part.path("criteria"), "même grille");
                String prompt = activity.mission().oral() != null ? activity.mission().oral().prompt()
                        : activity.mission().written().prompt();
                assertTrue(part.path("instructions").asText().contains(prompt), "consigne de la mission reprise");
            }
        }
        JsonNode placement = parts.get(1).path("placements").get(0);
        assertEquals("hidden", placement.path("transcriptVisibility").asText(), "transcription masquée en conditions d'examen");
        assertEquals(2, placement.path("assetVersion").asInt());
        ExamPart closed = JSON.convertValue(parts.get(0), ExamPart.class);
        assertNull(closed.sharedOptions());

        WebApplicationException missing = assertThrows(WebApplicationException.class,
                () -> ModelExams.definition(JSON, document, "de", 2));
        assertEquals(404, missing.getResponse().getStatus());
    }
}
