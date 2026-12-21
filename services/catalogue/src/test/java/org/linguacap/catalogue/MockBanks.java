package org.linguacap.catalogue;

import java.util.List;
import org.linguacap.catalogue.VersionDocument.ExamPart;
import org.linguacap.catalogue.VersionDocument.ExamVariant;
import org.linguacap.catalogue.VersionDocument.FormatBlock;
import org.linguacap.catalogue.VersionDocument.FormatOral;
import org.linguacap.catalogue.VersionDocument.FormatScoring;
import org.linguacap.catalogue.VersionDocument.FormatSkill;
import org.linguacap.catalogue.VersionDocument.MockFormat;
import org.linguacap.catalogue.VersionDocument.Option;
import org.linguacap.catalogue.VersionDocument.Placement;
import org.linguacap.catalogue.VersionDocument.Question;
import org.linguacap.catalogue.VersionDocument.SharedOption;

/**
 * Banque d'examens blancs d'essai (EVO-018, EVO-020) : sujets au format de type telc Deutsch B1 (Lesen et Sprachbausteine
 * dans le même bloc chronométré, règle « blocks » écrit et oral, banque de mots partagée, oral en binôme après 5 minutes
 * de préparation), publiables tels quels.
 */
final class MockBanks {
    static final String MENTION = "Sujet original LinguaKarl au format de type telc Deutsch B1. LinguaKarl n’est affilié à"
            + " aucun organisme certificateur.";
    static final List<SharedOption> WORDS = List.of(new SharedOption("a", "weil"), new SharedOption("b", "denn"),
            new SharedOption("c", "obwohl"));

    private MockBanks() {}

    static MockFormat format() {
        return new MockFormat("telc", "telc-b1", "Format de type telc Deutsch B1",
                "Lecture et Sprachbausteine dans le même bloc, oral en binôme après 5 minutes de préparation.",
                List.of("telc"), List.of("lesen", "hoeren", "schreiben", "sprechen"),
                List.of(new FormatSkill("lesen", "Leseverstehen", "lesen"),
                        new FormatSkill("sprachbausteine", "Sprachbausteine", "lesen"),
                        new FormatSkill("hoeren", "Hörverstehen", "hoeren"),
                        new FormatSkill("schreiben", "Schriftlicher Ausdruck", "schreiben"),
                        new FormatSkill("sprechen", "Mündlicher Ausdruck", "sprechen")),
                new FormatScoring("blocks", null, List.of(
                        new FormatBlock("written", "Épreuve écrite", List.of("lesen", "hoeren", "schreiben"), 60),
                        new FormatBlock("oral", "Épreuve orale", List.of("sprechen"), 60)), null),
                new FormatOral("pair", 5), MENTION);
    }

    /** Question à trou dont les choix sont les mots de la banque ; la bonne réponse est le mot d'identifiant donné. */
    static Question gap(String id, String answer) {
        return new Question(id, "choice", "Lücke " + id, null, "Le mot relie les deux phrases.",
                WORDS.stream().map(word -> new Option(word.id(), word.label(), word.id().equals(answer))).toList(), null);
    }

    /** Sujet complet : Lesen (3 questions) et Sprachbausteine (2 trous, banque de mots), Hören, Schreiben, Sprechen. */
    static ExamVariant variant(int number) {
        String tag = "m" + number;
        Placement audio = new Placement("mock-" + tag + "-hoeren", 1, "audio", null, null, "hidden", false, null, null);
        return new ExamVariant(number, "Examen blanc B1 · sujet " + number, "Sujet original LinguaKarl. "
                + ExamBanks.NOTICE, ExamBanks.sections(), List.of(
                        new ExamPart(tag + "-lesen-1", "lesen", 1, 3, "lecture", "closed", "Leseverstehen Teil 1",
                                "Lisez le texte.", PracticeBanks.questions(3), List.of(), List.of(), "lesen", null),
                        new ExamPart(tag + "-lesen-2", "lesen", 1, 2, "lecture", "closed", "Sprachbausteine Teil 1",
                                "Choisissez un mot de la liste pour chaque trou.", List.of(gap("q1", "a"), gap("q2", "c")),
                                List.of(), List.of(), "sprachbausteine", WORDS),
                        new ExamPart(tag + "-hoeren-1", "hoeren", 1, 3, "ecoute", "closed", "Hörverstehen Teil 1", "Écoutez.",
                                PracticeBanks.questions(3), List.of(), List.of(audio), "hoeren", null),
                        new ExamPart(tag + "-schreiben-1", "schreiben", 1, 20, "expression-ecrite", "written",
                                "Schriftlicher Ausdruck", "Écrivez une lettre.", List.of(), PracticeBanks.grid(), List.of(),
                                "schreiben", null),
                        new ExamPart(tag + "-sprechen-1", "sprechen", 1, 20, "expression-orale", "oral",
                                "Mündlicher Ausdruck", "Planez une sortie avec votre partenaire.", List.of(),
                                PracticeBanks.grid(), List.of(), "sprechen", null)),
                format());
    }

    static List<ExamVariant> bank(int... numbers) {
        return java.util.Arrays.stream(numbers).mapToObj(MockBanks::variant).toList();
    }
}
