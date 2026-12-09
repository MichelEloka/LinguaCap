package org.linguacap.catalogue;

import java.util.ArrayList;
import java.util.List;
import org.linguacap.catalogue.VersionDocument.Activity;
import org.linguacap.catalogue.VersionDocument.ActivityPractice;
import org.linguacap.catalogue.VersionDocument.Criterion;
import org.linguacap.catalogue.VersionDocument.Lesson;
import org.linguacap.catalogue.VersionDocument.Mission;
import org.linguacap.catalogue.VersionDocument.Module;
import org.linguacap.catalogue.VersionDocument.ModulePractice;
import org.linguacap.catalogue.VersionDocument.Option;
import org.linguacap.catalogue.VersionDocument.Oral;
import org.linguacap.catalogue.VersionDocument.PracticeSection;
import org.linguacap.catalogue.VersionDocument.Question;
import org.linguacap.catalogue.VersionDocument.Settings;
import org.linguacap.catalogue.VersionDocument.Written;

/**
 * Banques d'essai (EVO-045) au format du plan : une banque d'entraînement (grammaire et production écrite) et un modèle
 * de certification complet (Lesen, Hören, Schreiben, Sprechen), publiables tels quels.
 */
final class PracticeBanks {
    static final Settings SETTINGS = new Settings(List.of("lecture", "ecoute", "expression-ecrite", "expression-orale"),
            "S’entraîner régulièrement, type par type.", 60, 0, 0, 0);

    private PracticeBanks() {}

    static Question choice(String id) {
        return new Question(id, "choice", "Welches Wort passt (" + id + ") ?", null, "Le verbe se place en fin de subordonnée.",
                List.of(new Option("a", "weil", true, null), new Option("b", "denn", false, "Denn ne renvoie pas le verbe.")),
                null);
    }

    static List<Question> questions(int count) {
        List<Question> questions = new ArrayList<>();
        for (int index = 1; index <= count; index++) questions.add(choice("q" + index));
        return List.copyOf(questions);
    }

    static Activity series(String id, int questions, ActivityPractice practice) {
        return new Activity(id, "exercise", "Série " + id, 8, List.of("lecture"),
                new Lesson("Série " + id, "Complétez les phrases.", null), questions(questions), List.of(), null, practice);
    }

    /** Grille de quatre critères de 5 points (20 points). */
    static List<Criterion> grid() {
        return List.of(new Criterion("aufgabe", "Tâche réalisée", 5), new Criterion("aufbau", "Organisation du texte", 5),
                new Criterion("wortschatz", "Vocabulaire", 5), new Criterion("strukturen", "Grammaire", 5));
    }

    static Activity production(String id, boolean oral, ActivityPractice practice) {
        Mission mission = oral
                ? new Mission(new Oral("Présentez-vous en une minute.", 120), null, List.of("Je me présente.", "Je conclus."), grid())
                : new Mission(null, new Written("Écrivez un courriel à une amie.", 1500, 30),
                        List.of("Je salue.", "Je réponds aux trois points."), grid());
        return new Activity(id, "mission", "Production " + id, 15, List.of(oral ? "expression-orale" : "expression-ecrite"),
                new Lesson("Production " + id, "Vous écrivez à une amie qui vous invite.", null), List.of(), List.of(), mission,
                practice);
    }

    static ActivityPractice tagged(int difficulty, String... tags) {
        return new ActivityPractice(List.of(tags), difficulty, null, null, null);
    }

    /** Banque d'entraînement : grammaire (deux séries) et production écrite (une tâche). */
    static List<Module> practice(String level) {
        return List.of(
                new Module(level + "-x-gram", "Grammaire", "Consolider les notions du niveau.", List.of(), List.of(
                        series(level + "-x-gram-01", 6, tagged(1, "gram:nebensatz", "thema:alltag")),
                        series(level + "-x-gram-02", 10, tagged(2, "gram:perfekt"))), List.of(),
                        new ModulePractice("grammaire", null, null, null)),
                new Module(level + "-x-ecrit", "Production écrite", "Écrire des messages corrigés sur grille.", List.of(),
                        List.of(production(level + "-x-ecrit-01", false, tagged(1, "thema:freizeit"))), List.of(),
                        new ModulePractice("ecrit", null, null, null)));
    }

    static ActivityPractice part(String section, int teil, int maxPoints) {
        return new ActivityPractice(List.of(), null, section, teil, maxPoints);
    }

    /** Modèle de certification complet : quatre épreuves, une partie chacune, points cohérents. */
    static List<Module> certification(String level) {
        String prefix = level + "-c1-";
        List<PracticeSection> sections = List.of(
                new PracticeSection("lesen", "Lesen · Compréhension écrite", 25, 5, null, "Lisez d’abord les questions."),
                new PracticeSection("hoeren", "Hören · Compréhension orale", 20, 5, null, "Repérez les mots-clés."),
                new PracticeSection("schreiben", "Schreiben · Production écrite", 20, 20, null, "Traitez chaque point."),
                new PracticeSection("sprechen", "Sprechen · Production orale", 15, 20, 60, "Parlez lentement."));
        return List.of(new Module(level + "-c-modell-1", "Modèle 1", "S’entraîner au format d’une certification.", List.of(),
                List.of(series(prefix + "lesen-1", 5, part("lesen", 1, 5)), series(prefix + "hoeren-1", 5, part("hoeren", 1, 5)),
                        production(prefix + "schreiben-1", false, part("schreiben", 1, 20)),
                        production(prefix + "sprechen-1", true, part("sprechen", 1, 20))),
                List.of(), new ModulePractice("certification", 1, 60, sections)));
    }
}
