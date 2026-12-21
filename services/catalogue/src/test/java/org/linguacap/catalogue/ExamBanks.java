package org.linguacap.catalogue;

import java.util.List;
import org.linguacap.catalogue.VersionDocument.ExamPart;
import org.linguacap.catalogue.VersionDocument.ExamVariant;
import org.linguacap.catalogue.VersionDocument.Placement;
import org.linguacap.catalogue.VersionDocument.PracticeSection;

/**
 * Banque d'examens de passage d'essai (EVO-017) au format de l'import du lot C1 : sujets de structure identique,
 * quatre épreuves (Lesen, Hören, Schreiben, Sprechen), questions à choix, productions sur grille, sons sans
 * transcription servie, mention de non-affiliation. Publiable telle quelle (3 sujets).
 */
final class ExamBanks {
    static final String NOTICE = "Format de type Goethe-Zertifikat, telc, ÖSD. LinguaKarl n’est affilié à aucun organisme"
            + " certificateur.";

    private ExamBanks() {}

    static List<PracticeSection> sections() {
        return List.of(
                new PracticeSection("lesen", "Lesen · Compréhension écrite", 25, 5, 60, "Lisez d’abord les questions."),
                new PracticeSection("hoeren", "Hören · Compréhension orale", 20, 3, 60, "Deux écoutes par son."),
                new PracticeSection("schreiben", "Schreiben · Production écrite", 20, 20, 60, "Traitez chaque point."),
                new PracticeSection("sprechen", "Sprechen · Production orale", 15, 20, 60, "Parlez lentement."));
    }

    /** Sujet complet : Lesen en deux parties (3 + 2 questions), Hören (3 questions, un son), Schreiben, Sprechen. */
    static ExamVariant variant(int number) {
        String tag = "s" + number;
        Placement audio = new Placement("exam-" + tag + "-hoeren", 1, "audio", null, null, "hidden", false, null, null);
        return new ExamVariant(number, "Examen de passage A1 · sujet " + number, "Quatre épreuves chronométrées. " + NOTICE,
                sections(), List.of(
                        new ExamPart(tag + "-lesen-1", "lesen", 1, 3, "lecture", "closed", "Lesen Teil 1", "Lisez le texte.",
                                PracticeBanks.questions(3), List.of(), List.of()),
                        new ExamPart(tag + "-lesen-2", "lesen", 2, 2, "lecture", "closed", "Lesen Teil 2", "Lisez les annonces.",
                                PracticeBanks.questions(2), List.of(), List.of()),
                        new ExamPart(tag + "-hoeren-1", "hoeren", 1, 3, "ecoute", "closed", "Hören Teil 1", "Écoutez.",
                                PracticeBanks.questions(3), List.of(), List.of(audio)),
                        new ExamPart(tag + "-schreiben-1", "schreiben", 1, 20, "expression-ecrite", "written",
                                "Schreiben Teil 1", "Écrivez un courriel de 30 mots environ.", List.of(), PracticeBanks.grid(),
                                List.of()),
                        new ExamPart(tag + "-sprechen-1", "sprechen", 1, 20, "expression-orale", "oral",
                                "Sprechen Teil 1", "Présentez-vous.", List.of(), PracticeBanks.grid(), List.of())));
    }

    static List<ExamVariant> bank(int... numbers) {
        return java.util.Arrays.stream(numbers).mapToObj(ExamBanks::variant).toList();
    }
}
