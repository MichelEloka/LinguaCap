package org.linguacap.learning;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.linguacap.common.Cefr;
import org.linguacap.common.HttpError;

/**
 * Objectif « obtenir un certificat » (EVO-021, décision Q7 = B), sans accès à la base : choix d'un certificat parmi les
 * équivalences du catalogue (copie de l'entrée : les équivalences n'ont pas d'identifiant stable), date de la session
 * d'examen, deux examens blancs au format dans le dernier niveau et familles d'examens blancs qui valent pour l'objectif.
 * L'examen de passage du dernier niveau reste celui de LinguaKlar : le certificat ne décide jamais du parcours.
 */
final class CertificateRules {
    /** Genre d'une activité de séance qui demande un examen blanc complet (EVO-018) au format du certificat visé. */
    static final String MOCK = "mock";
    /** Premier examen blanc : juste après le bilan intermédiaire du dernier niveau. */
    static final String FIRST_MOCK = "blanc-certificat-1";
    /** Second examen blanc : juste avant l'examen de fin de niveau (après les ajouts « fin de niveau »). */
    static final String SECOND_MOCK = "blanc-certificat-2";
    static final Set<String> MOCK_ITEMS = Set.of(FIRST_MOCK, SECOND_MOCK);
    /** Le second examen blanc tombe au plus tard une semaine avant la session d'examen. */
    static final int SECOND_MOCK_LEAD_DAYS = 7;
    /** Moins de deux semaines entre la date cible et la session : avertissement. */
    static final int EXAM_DATE_MARGIN_DAYS = 14;
    /** Une session d'examen se déclare au plus trois ans à l'avance (horizon d'un parcours). */
    static final int MAX_EXAM_DAYS = PathRules.MAX_PATH_DAYS;
    /** Durée d'un examen blanc dans le planning, bornée comme le créneau de l'examen de passage. */
    static final int MAX_MOCK_MINUTES = 600;
    static final int MAX_TEXT = 80;
    static final String FAMILY = "[a-z]{2,20}";
    /** Familles d'examens et nom court affiché dans le planning (« Examen blanc au format telc B1 »). */
    static final Map<String, String> FAMILY_LABELS = Map.of("goethe", "Goethe", "telc", "telc", "osd", "ÖSD",
            "testdaf", "TestDaF", "linguacap", "LinguaKlar");
    private static final DateTimeFormatter FRENCH_DATE = DateTimeFormatter.ofPattern("d MMMM yyyy", Locale.FRENCH);

    private CertificateRules() {}

    /**
     * Certificat visé : copie de l'équivalence du catalogue (intitulé exact, organisme, famille d'examens blancs, null si
     * le catalogue ne la donne pas, et niveau du catalogue où l'équivalence est rangée).
     */
    record TargetCertificate(String name, String issuer, String format, String levelCode) {}

    /** Choix envoyé par l'interface : intitulé et organisme d'une équivalence. */
    record CertificateChoice(String name, String issuer) {}

    /**
     * Certificat choisi parmi les équivalences de la langue (GET /v1/languages) : même intitulé et même organisme (casse
     * et espaces ignorés), sur un niveau publié. {@code current} : certificat déjà retenu, gardé tel quel même s'il a
     * quitté le catalogue depuis (« n'est plus proposé »). 400 pour un choix incomplet, 409 pour un certificat que le
     * catalogue ne propose pas (ou plus) sur un niveau publié.
     */
    static TargetCertificate resolve(CertificateChoice choice, JsonNode language, TargetCertificate current) {
        if (choice == null) return null;
        String name = clean(choice.name());
        String issuer = clean(choice.issuer());
        if (name.length() < 2 || name.length() > MAX_TEXT || issuer.length() < 2 || issuer.length() > MAX_TEXT) {
            throw HttpError.badRequest("Choisissez le certificat visé (intitulé et organisme).");
        }
        if (current != null && same(name, current.name()) && same(issuer, current.issuer())) return current;
        if (language != null) {
            for (JsonNode level : language.path("levels")) {
                String code = level.path("code").asText("");
                if (!Cefr.isLevel(code)) continue;
                for (JsonNode entry : level.path("certificates")) {
                    if (!same(name, entry.path("name").asText("")) || !same(issuer, entry.path("issuer").asText(""))) continue;
                    if (!level.path("published").asBoolean(false)) {
                        throw HttpError.conflict("Ce certificat correspond à un niveau qui n’est pas encore proposé.");
                    }
                    String format = entry.path("format").asText("");
                    return new TargetCertificate(entry.path("name").asText(), entry.path("issuer").asText(),
                            format.matches(FAMILY) ? format : null, code);
                }
            }
        }
        throw HttpError.conflict("Ce certificat n’est pas proposé pour cette langue : choisissez-en un dans la liste.");
    }

    /**
     * Niveau visé d'une demande qui porte un certificat : celui du certificat ; un niveau visé contradictoire est
     * refusé (400). Sans certificat, le niveau demandé.
     */
    static String targetLevel(String requested, TargetCertificate certificate) {
        if (certificate == null) return PathRules.checkTargetLevel(requested);
        if (requested != null && !requested.equals(certificate.levelCode())) {
            throw HttpError.badRequest("Le certificat choisi fixe le niveau visé à " + certificate.levelCode() + ".");
        }
        return certificate.levelCode();
    }

    /**
     * Date de la session d'examen, facultative : seulement avec un certificat, à venir, dans l'horizon d'un parcours ; la
     * date cible ne la dépasse jamais (409 « Votre objectif doit tomber avant la session du … »). Renvoie la date lue,
     * ou null.
     */
    static LocalDate checkExamDate(String value, TargetCertificate certificate, LocalDate target, LocalDate today) {
        if (value == null || value.isBlank()) return null;
        if (certificate == null) throw HttpError.badRequest("La date de session accompagne un certificat visé.");
        LocalDate examDate = PathResource.date(value);
        if (!examDate.isAfter(today) || examDate.isAfter(today.plusDays(MAX_EXAM_DAYS))) {
            throw HttpError.badRequest("La date de session doit être à venir, dans les trois ans.");
        }
        if (target != null && target.isAfter(examDate)) {
            throw HttpError.conflict("Votre objectif doit tomber avant la session du " + french(examDate) + ".");
        }
        return examDate;
    }

    /** Avertissement d'une date cible à moins de deux semaines de la session, null sinon. */
    static String examDateWarning(LocalDate target, LocalDate examDate) {
        if (target == null || examDate == null) return null;
        long margin = ChronoUnit.DAYS.between(target, examDate);
        if (margin >= EXAM_DATE_MARGIN_DAYS) return null;
        return "Votre objectif tombe " + (margin <= 0 ? "le jour même de la session" : margin == 1
                ? "la veille de la session" : margin + " jours avant la session")
                + " du " + french(examDate) + " : gardez au moins deux semaines pour réviser.";
    }

    /** Date de session encore utile au planning : à venir, sinon ignorée (« effacée à la prochaine proposition »). */
    static LocalDate liveExamDate(LocalDate examDate, LocalDate today) {
        return examDate != null && examDate.isAfter(today) ? examDate : null;
    }

    /** Dernier jour possible du second examen blanc : une semaine avant une session à venir, null sans session. */
    static LocalDate secondMockDeadline(LocalDate examDate, LocalDate today) {
        LocalDate live = liveExamDate(examDate, today);
        return live == null ? null : live.minusDays(SECOND_MOCK_LEAD_DAYS);
    }

    /**
     * Le certificat retenu n'est plus proposé par le catalogue de la langue (même intitulé et même organisme, sur
     * n'importe quel niveau) : il reste l'objectif, affiché avec « (n'est plus proposé) ».
     */
    static boolean retired(TargetCertificate certificate, JsonNode language) {
        if (certificate == null || language == null) return false;
        for (JsonNode level : language.path("levels")) {
            for (JsonNode entry : level.path("certificates")) {
                if (same(certificate.name(), entry.path("name").asText(""))
                        && same(certificate.issuer(), entry.path("issuer").asText(""))) {
                    return false;
                }
            }
        }
        return true;
    }

    // --- Examens blancs au format ------------------------------------------------------------------------------

    /**
     * Examens blancs publiés qui valent pour un certificat : sujets de sa famille et sujets qui la préparent
     * (format.prepares), banque d'examens blancs et modèles LinguaKlar (famille « linguacap »). minutes : épreuves écrites
     * du sujet le plus long de ces sujets (durée de chaque élément du planning) ; families : familles dont une tentative
     * remise termine l'élément (la famille visée et celles qui la préparent) ; exact : un sujet de la famille visée est
     * publié.
     */
    record MockOffer(String family, int minutes, Set<String> families, boolean exact) {}

    /**
     * Offre lue dans la réponse du catalogue (GET /v1/internal/mock-exams : { mock: { subjects }, models: { subjects } }),
     * null si aucun sujet ne vaut pour cette famille (aucun élément planifié : « examens blancs au format bientôt »).
     */
    static MockOffer offer(JsonNode listing, String family) {
        if (family == null || !family.matches(FAMILY) || listing == null || !listing.isObject()) return null;
        int exact = 0;
        int preparing = 0;
        Set<String> families = new LinkedHashSet<>();
        families.add(family);
        for (String bank : List.of("mock", "models")) {
            for (JsonNode subject : listing.path(bank).path("subjects")) {
                JsonNode format = subject.path("format");
                String subjectFamily = format.path("family").asText("");
                int minutes = minutes(subject);
                if (family.equals(subjectFamily)) {
                    exact = Math.max(exact, minutes);
                    continue;
                }
                boolean prepares = false;
                for (JsonNode prepared : format.path("prepares")) prepares |= family.equals(prepared.asText());
                if (!prepares) continue;
                if (subjectFamily.matches(FAMILY)) families.add(subjectFamily);
                preparing = Math.max(preparing, minutes);
            }
        }
        int minutes = Math.max(exact, preparing);
        if (minutes <= 0) return null;
        return new MockOffer(family, Math.min(MAX_MOCK_MINUTES, minutes), Set.copyOf(families), exact > 0);
    }

    /** Durée planifiée d'un sujet : ses épreuves écrites (writtenMinutes), sinon sa durée totale. */
    private static int minutes(JsonNode subject) {
        int written = subject.path("writtenMinutes").asInt(0);
        return written > 0 ? written : Math.max(0, subject.path("totalMinutes").asInt(0));
    }

    /** Intitulé d'un élément du planning : « 1er examen blanc au format telc B1 ». */
    static String mockTitle(String id, String family, String levelCode) {
        String label = FAMILY_LABELS.getOrDefault(family, family);
        return (FIRST_MOCK.equals(id) ? "1er" : "2e") + " examen blanc au format " + label + " " + levelCode;
    }

    /**
     * Une tentative d'examen blanc (route interne d'Évaluations : { learnerId, levelCode, family, status }) termine
     * l'élément si elle appartient à l'élève, porte sur le niveau de la séance, sur une famille qui vaut pour l'objectif
     * et a été remise (submitted ou graded).
     */
    static boolean attemptCompletes(JsonNode check, String learnerId, String levelCode, Set<String> families) {
        if (check == null || !check.isObject()) return false;
        String status = check.path("status").asText("");
        return learnerId.equalsIgnoreCase(check.path("learnerId").asText(""))
                && levelCode.equalsIgnoreCase(check.path("levelCode").asText(""))
                && families.contains(check.path("family").asText(""))
                && ("submitted".equals(status) || "graded".equals(status));
    }

    static String french(LocalDate date) {
        return FRENCH_DATE.format(date);
    }

    private static boolean same(String left, String right) {
        return clean(left).equalsIgnoreCase(clean(right));
    }

    private static String clean(String value) {
        return value == null ? "" : value.strip().replaceAll("\\s+", " ");
    }
}
