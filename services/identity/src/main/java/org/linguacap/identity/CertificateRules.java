package org.linguacap.identity;

import java.security.SecureRandom;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.random.RandomGenerator;
import java.util.regex.Pattern;
import org.linguacap.common.Cefr;
import org.linguacap.common.HttpError;

/**
 * Certificats de langue et professeurs certifiés (EVO-108 à EVO-111, décisions du 16/12/2026), sans accès à la base :
 * testés unitairement.
 * <ul>
 *   <li>Certificat LinguaKlar : délivré à la réussite de l'examen de passage d'un niveau (A1 à B2), code public
 *   {@code LK-<niveau>-XXXX-XXXX} (alphabet sans 0, O, 1, I ni L), vérifiable par tous ;</li>
 *   <li>certificat externe (Goethe, telc, ÖSD, TestDaF, DSH, autre), niveau B1 à C2 : contrôles automatiques au dépôt,
 *   puis vérification par l'administration (droit certificates.verify) ;</li>
 *   <li>qualification d'un professeur : son meilleur certificat valide (LinguaKlar) ou vérifié (externe), B1 au moins ;
 *   il n'enseigne que les niveaux STRICTEMENT inférieurs (B1 → A1, A2 ; B2 → A1 à B1 ; C1 ou C2 → A1 à B2) ; un
 *   professeur déjà inscrit à la mise en production a 30 jours (certificate_deadline_at) pendant lesquels il enseigne
 *   comme avant ; ensuite, sans certificat vérifié, il garde ses élèves actuels mais ne prend plus de nouvel élève ;</li>
 *   <li>« Devenir professeur » : élève majeur titulaire d'un certificat LinguaKlar B1 ou plus.</li>
 * </ul>
 */
final class CertificateRules {
    /** Raison portée par les événements quand un élève devient professeur (« Devenir professeur »). */
    static final String BECAME_TEACHER = "became_teacher";
    static final String LINGUAKLAR = "linguaklar";
    static final String EXTERNAL = "external";
    /** Alphabet des codes : chiffres et lettres sans 0, 1, I, L ni O. */
    static final String ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
    static final Pattern CODE = Pattern.compile("LK-(A1|A2|B1|B2)-[" + ALPHABET + "]{4}-[" + ALPHABET + "]{4}");
    static final String NOT_FOUND = "Aucun certificat ne porte ce code.";
    /** Niveaux d'un certificat LinguaKlar : LinguaKlar s'arrête au B2. */
    static final List<String> ISSUED_LEVELS = List.of("A1", "A2", "B1", "B2");
    /** Compétences d'un certificat LinguaKlar, dans l'ordre du certificat. */
    static final List<String> SKILLS = List.of("lecture", "ecoute", "ecrit", "oral");
    /** Niveaux d'un certificat qui permet d'enseigner (B1 au moins). */
    static final List<String> TEACHING_LEVELS = List.of("B1", "B2", "C1", "C2");
    /** Plus haut niveau enseignable : celui sous lequel LinguaKlar certifie (B2). */
    static final String HIGHEST_TEACHABLE = "B2";
    /** Délai des professeurs déjà inscrits à la mise en production (posé par la migration, stocké par professeur). */
    static final int GRACE_DAYS = 30;
    /** Rappels du délai : J+7, J+14, J+21, J+27 et J+29 ; jour 0 à l'arrivée ; 30 : délai passé. */
    static final List<Integer> REMINDER_DAYS = List.of(7, 14, 21, 27, 29);
    static final int EXPIRED_DAY = 30;
    static final Set<String> QUALIFICATION_STATUSES = Set.of("qualified", "pending", "missing", "expired");
    /** Organismes reconnus et leur intitulé, dans l'ordre de présentation. */
    static final Map<String, String> ORGANIZATIONS = organizations();
    static final Set<String> EXTERNAL_STATUSES = Set.of("pending", "verified", "refused", "withdrawn");
    static final int NUMBER_MIN = 4;
    static final int NUMBER_MAX = 40;
    private static final Pattern NUMBER = Pattern.compile("[A-Za-z0-9][A-Za-z0-9 ./-]*");
    /** Plus ancienne date de délivrance acceptée pour un certificat externe. */
    static final LocalDate OLDEST_ISSUE = LocalDate.of(1950, 1, 1);
    static final int REASON_MAX = 500;
    static final int MOTIVATION_MAX = 2000;
    static final int EXAM_TITLE_MAX = 200;
    /** Contrôles automatiques signalés à l'administration (l'envoi n'est pas refusé). */
    static final String CHECK_DUPLICATE = "duplicate";
    static final String CHECK_OTHER_ORGANIZATION = "organization_other";
    static final String CHECK_OLD = "issued_long_ago";
    /** Au-delà de ce nombre d'années, le certificat est signalé ancien (contrôle d'alerte, pas de refus). */
    static final int OLD_YEARS = 15;
    private static final RandomGenerator RANDOM = new SecureRandom();

    /** Niveau d'un certificat qui permet d'enseigner (B1 à C2) ; faux pour null. */
    static boolean teachingLevel(String level) {
        return level != null && TEACHING_LEVELS.contains(level);
    }

    private CertificateRules() {}

    private static Map<String, String> organizations() {
        Map<String, String> organizations = new LinkedHashMap<>();
        organizations.put("goethe", "Goethe-Institut");
        organizations.put("telc", "telc");
        organizations.put("osd", "ÖSD");
        organizations.put("testdaf", "TestDaF");
        organizations.put("dsh", "DSH");
        organizations.put("other", "Autre organisme");
        return java.util.Collections.unmodifiableMap(organizations);
    }

    // ---- Codes ----

    /** Nouveau code d'un certificat LinguaKlar du niveau donné (A1 à B2). */
    static String newCode(String levelCode, RandomGenerator random) {
        StringBuilder code = new StringBuilder("LK-").append(levelCode).append('-');
        for (int index = 0; index < 8; index++) {
            if (index == 4) code.append('-');
            code.append(ALPHABET.charAt(random.nextInt(ALPHABET.length())));
        }
        return code.toString();
    }

    static String newCode(String levelCode) {
        return newCode(levelCode, RANDOM);
    }

    /**
     * Code saisi ramené à sa forme canonique (majuscules, espaces et séparateurs ignorés, adresse collée en entier
     * acceptée), comme l'interface : « lk b1 7kq4m2xa » → « LK-B1-7KQ4-M2XA ». null si ce n'est pas un code possible.
     */
    static String normalizeCode(String raw) {
        if (raw == null) return null;
        String tail = raw;
        int index = tail.toLowerCase(Locale.ROOT).lastIndexOf("certificat/");
        if (index >= 0) tail = tail.substring(index + "certificat/".length());
        String compact = tail.toUpperCase(Locale.ROOT).replaceAll("[^A-Z0-9]", "");
        if (compact.length() != 12) return null;
        String code = compact.substring(0, 2) + "-" + compact.substring(2, 4) + "-" + compact.substring(4, 8) + "-"
                + compact.substring(8, 12);
        return CODE.matcher(code).matches() ? code : null;
    }

    // ---- Délivrance (Évaluations → Identités) ----

    /** Niveau d'un certificat LinguaKlar : A1 à B2 (400 sinon). */
    static String issuedLevel(String levelCode) {
        String level = levelCode == null ? "" : levelCode.strip().toUpperCase(Locale.ROOT);
        if (!ISSUED_LEVELS.contains(level)) {
            throw HttpError.badRequest("Un certificat LinguaKlar porte un niveau de A1 à B2.");
        }
        return level;
    }

    /** Titre de l'examen, nettoyé (« Examen de passage B1 » par défaut). */
    static String examTitle(String title, String levelCode) {
        String text = title == null ? "" : title.strip().replaceAll("\\s+", " ");
        if (text.isEmpty()) return "Examen de passage " + levelCode;
        return text.length() > EXAM_TITLE_MAX ? text.substring(0, EXAM_TITLE_MAX).strip() : text;
    }

    /** Résultat d'une compétence (0 à 100). */
    record Skill(String skill, int score) {}

    /**
     * Résultats par compétence, dans l'ordre du certificat (lecture, écoute, écrit, oral) : compétence inconnue ou en
     * double refusée (400), note arrondie et bornée de 0 à 100.
     */
    static List<Skill> skills(List<SkillInput> input) {
        if (input == null) return List.of();
        Map<String, Integer> scores = new LinkedHashMap<>();
        for (SkillInput item : input) {
            if (item == null || item.skill() == null || !SKILLS.contains(item.skill()) || item.score() == null
                    || !Double.isFinite(item.score())) {
                throw HttpError.badRequest("Résultats invalides : compétence lecture, ecoute, ecrit ou oral et note de "
                        + "0 à 100.");
            }
            if (scores.containsKey(item.skill())) throw HttpError.badRequest("Une compétence est donnée deux fois.");
            scores.put(item.skill(), (int) Math.max(0, Math.min(100, Math.round(item.score()))));
        }
        List<Skill> skills = new ArrayList<>();
        for (String skill : SKILLS) if (scores.containsKey(skill)) skills.add(new Skill(skill, scores.get(skill)));
        return skills;
    }

    record SkillInput(String skill, Double score) {}

    // ---- Certificats externes ----

    /** Certificat externe contrôlé : organisme, niveau, numéro et date de délivrance. */
    record External(String organization, String levelCode, String certificateNumber, LocalDate issuedOn) {}

    /**
     * Contrôles automatiques qui refusent l'envoi (400) : organisme connu, niveau B1 à C2 (un certificat plus bas ne
     * permet pas d'enseigner), numéro de 4 à 40 caractères (lettres, chiffres, espaces, points, barres, tirets) qui
     * contient au moins un chiffre, date de délivrance passée.
     */
    static External checkExternal(String organization, String levelCode, String certificateNumber, String issuedOn,
                                  LocalDate today) {
        String org = organization == null ? "" : organization.strip().toLowerCase(Locale.ROOT);
        if (!ORGANIZATIONS.containsKey(org)) {
            throw HttpError.badRequest("Organisme inconnu : goethe, telc, osd, testdaf, dsh ou other.");
        }
        String level = levelCode == null ? "" : levelCode.strip().toUpperCase(Locale.ROOT);
        if (!Cefr.isLevel(level)) throw HttpError.badRequest("Le niveau du certificat va de A1 à C2.");
        if (!TEACHING_LEVELS.contains(level)) {
            throw HttpError.badRequest("Pour enseigner, le certificat doit être de niveau B1 au moins.");
        }
        String number = certificateNumber == null ? "" : certificateNumber.strip().replaceAll("\\s+", " ");
        if (number.length() < NUMBER_MIN || number.length() > NUMBER_MAX || !NUMBER.matcher(number).matches()
                || number.chars().noneMatch(Character::isDigit)) {
            throw HttpError.badRequest("Le numéro du certificat compte de 4 à 40 caractères (lettres, chiffres, espaces,"
                    + " points, barres ou tirets) et au moins un chiffre.");
        }
        LocalDate date;
        try {
            date = issuedOn == null ? null : LocalDate.parse(issuedOn.strip());
        } catch (java.time.format.DateTimeParseException error) {
            date = null;
        }
        if (date == null) throw HttpError.badRequest("Indiquez la date de délivrance du certificat (AAAA-MM-JJ).");
        if (date.isAfter(today)) throw HttpError.badRequest("La date de délivrance du certificat doit être passée.");
        if (date.isBefore(OLDEST_ISSUE)) throw HttpError.badRequest("La date de délivrance du certificat est invalide.");
        return new External(org, level, number, date);
    }

    /** Numéro comparé pour les doublons : majuscules, sans espaces ni ponctuation. */
    static String numberKey(String number) {
        return number == null ? "" : number.toUpperCase(Locale.ROOT).replaceAll("[^A-Z0-9]", "");
    }

    /**
     * Contrôles d'alerte montrés à l'administration, sans refuser l'envoi : duplicate (même organisme et même numéro sur
     * un autre compte), organization_other (organisme hors liste), issued_long_ago (délivré il y a plus de 15 ans).
     */
    static List<String> checks(String organization, LocalDate issuedOn, boolean duplicate, LocalDate today) {
        List<String> checks = new ArrayList<>();
        if (duplicate) checks.add(CHECK_DUPLICATE);
        if ("other".equals(organization)) checks.add(CHECK_OTHER_ORGANIZATION);
        if (issuedOn != null && issuedOn.isBefore(today.minusYears(OLD_YEARS))) checks.add(CHECK_OLD);
        return List.copyOf(checks);
    }

    static String organizationLabel(String organization) {
        return organization == null ? null : ORGANIZATIONS.getOrDefault(organization, ORGANIZATIONS.get("other"));
    }

    /**
     * Site officiel de vérification : goethe.de/verify (Goethe-Institut), telc.net (QR code du certificat) ; null pour
     * les autres (ÖSD : application « ÖSD Cert Checker » ; TestDaF, DSH et autres : contrôle manuel).
     */
    static String verifyUrl(String organization) {
        return switch (organization == null ? "" : organization) {
            case "goethe" -> "https://goethe.de/verify";
            case "telc" -> "https://www.telc.net/";
            default -> null;
        };
    }

    /** Filtre de la liste de l'administration : pending par défaut, verified, refused, withdrawn ou all. */
    static String statusFilter(String status) {
        if (status == null || status.isBlank()) return "pending";
        if ("all".equals(status) || EXTERNAL_STATUSES.contains(status)) return status;
        throw HttpError.badRequest("Filtre inconnu : pending, verified, refused, withdrawn ou all.");
    }

    /** Motif d'un refus ou d'un retrait : obligatoire, 500 caractères au plus. */
    static String reason(String reason, String missing) {
        String trimmed = reason == null ? "" : reason.strip();
        if (trimmed.isEmpty()) throw HttpError.badRequest(missing);
        if (trimmed.length() > REASON_MAX) throw HttpError.badRequest("Le motif compte 500 caractères au plus.");
        return trimmed;
    }

    // ---- Qualification d'un professeur ----

    /** Niveaux strictement inférieurs au niveau du certificat, jusqu'au B2 (B1 → A1, A2 ; C1 ou C2 → A1 à B2). */
    static List<String> teachableBelow(String certificateLevel) {
        int rank = Cefr.rank(certificateLevel);
        if (rank < Cefr.rank("B1")) return List.of();
        int highest = Math.min(rank - 1, Cefr.rank(HIGHEST_TEACHABLE));
        List<String> levels = new ArrayList<>();
        for (int index = 1; index <= highest; index++) levels.add(Cefr.levelOfRank(index));
        return List.copyOf(levels);
    }

    /** Plus haut niveau enseignable avec ce certificat (B1 → A2, C2 → B2), ou null. */
    static String teachableUpTo(String certificateLevel) {
        List<String> levels = teachableBelow(certificateLevel);
        return levels.isEmpty() ? null : levels.get(levels.size() - 1);
    }

    /** « Votre certificat B1 vous permet d’enseigner jusqu’au niveau A2. » */
    static String levelMessage(String certificateLevel) {
        String upTo = teachableUpTo(certificateLevel);
        if (upTo == null) return null;
        return "Votre certificat " + certificateLevel + " vous permet d’enseigner jusqu’au niveau " + upTo + ".";
    }

    /** Message pour un autre que le professeur (administration, principal) : « Le certificat B1 de ce professeur… ». */
    static String levelMessageForOthers(String certificateLevel) {
        String upTo = teachableUpTo(certificateLevel);
        if (upTo == null) return null;
        return "Le certificat " + certificateLevel + " de ce professeur lui permet d’enseigner jusqu’au niveau " + upTo
                + ".";
    }

    static final String PENDING_MESSAGE = "Votre certificat de langue est en cours de vérification : vous pourrez "
            + "accueillir de nouveaux élèves dès qu’il sera vérifié.";
    static final String EXPIRED_MESSAGE = "Le délai pour ajouter votre certificat de langue est passé : vous gardez vos "
            + "élèves actuels mais ne pouvez plus en accueillir de nouveaux. Ajoutez un certificat de niveau B1 au moins.";
    static final String MISSING_MESSAGE = "Pour accueillir des élèves, ajoutez un certificat de langue de niveau B1 au "
            + "moins, vérifié par LinguaKlar.";
    static final String OTHERS_MESSAGE = "Ce professeur n’a pas encore de certificat de langue vérifié : il ne peut pas "
            + "accueillir de nouvel élève.";

    // ---- Exemption du certificat (EVO-142) ----

    /** Niveaux qu'une exemption peut ouvrir : de A1 jusqu'au niveau choisi, au plus B2 (LinguaKlar s'arrête au B2). */
    static final List<String> EXEMPTION_LEVELS = List.of("A1", "A2", "B1", "B2");
    static final String EXEMPT_FORBIDDEN = "Seul le chef ou le supra administrateur peut retirer une exemption du "
            + "certificat.";

    /** Niveau maximal d'une exemption : A1 à B2 (400 sinon). */
    static String exemptionLevel(String levelCode) {
        String level = levelCode == null ? "" : levelCode.strip().toUpperCase(Locale.ROOT);
        if (!EXEMPTION_LEVELS.contains(level)) {
            throw HttpError.badRequest("Choisissez le niveau le plus haut que ce professeur peut enseigner, de A1 à B2.");
        }
        return level;
    }

    /** Niveaux ouverts par une exemption : de A1 jusqu'au niveau choisi inclus (B1 → A1, A2, B1). */
    static List<String> teachableUpToIncluded(String upTo) {
        int rank = Cefr.rank(upTo);
        if (rank < 1) return List.of();
        int highest = Math.min(rank, Cefr.rank(HIGHEST_TEACHABLE));
        List<String> levels = new ArrayList<>();
        for (int index = 1; index <= highest; index++) levels.add(Cefr.levelOfRank(index));
        return List.copyOf(levels);
    }

    /** « Votre exemption du certificat vous permet d’enseigner jusqu’au niveau B1. » */
    static String exemptionMessage(String upTo) {
        return upTo == null ? null : "Votre exemption du certificat vous permet d’enseigner jusqu’au niveau " + upTo + ".";
    }

    /**
     * Qui peut être exempté : un professeur (409 sinon), dont le compte n'est ni effacé ni en attente de validation, sans
     * exemption en cours (409 : seul le chef ou le supra administrateur la retire).
     */
    static void checkExemptable(Account target, boolean exempted) {
        if (target == null || target.erased()) throw HttpError.notFound("Compte introuvable.");
        if (!target.is("teacher")) throw HttpError.conflict("Seul un professeur peut être exempté du certificat de langue.");
        if (target.pending()) {
            throw HttpError.conflict("Ce professeur attend encore la validation de son inscription.");
        }
        if (exempted) {
            throw HttpError.conflict("Ce professeur est déjà exempté du certificat : seul le chef ou le supra "
                    + "administrateur peut retirer l’exemption.");
        }
    }

    /**
     * Qualification d'un compte. Pour un professeur : level et source (linguaklar ou external) de son meilleur
     * certificat, status qualified (certificat B1 au moins valide ou vérifié, ou exemption en cours), pending (certificat
     * externe à vérifier), expired (délai des professeurs déjà inscrits passé) ou missing ; deadline : fin du délai, ou
     * null ; teachableLevels : niveaux strictement inférieurs au certificat, ou de A1 au niveau de l'exemption inclus,
     * les plus étendus des deux (qualified), tous pendant le délai (il enseigne comme avant), aucun sinon ; restricted :
     * limité à teachableLevels (qualified seulement : ses élèves actuels restent suivis sans limite pendant le délai ou
     * après) ; acceptsNewLearners : qualified, ou délai pas encore passé ; exemptUpTo : niveau maximal de l'exemption en
     * cours (EVO-142), ou null. Un autre rôle n'est jamais limité (status null).
     */
    record Qualification(String role, String level, String source, List<String> teachableLevels, String status,
                         OffsetDateTime deadline, boolean restricted, boolean acceptsNewLearners, String exemptUpTo) {
        Qualification {
            teachableLevels = teachableLevels == null ? List.of() : List.copyOf(teachableLevels);
        }

        /** Sans exemption (comptes et certificats seuls). */
        Qualification(String role, String level, String source, List<String> teachableLevels, String status,
                      OffsetDateTime deadline, boolean restricted, boolean acceptsNewLearners) {
            this(role, level, source, teachableLevels, status, deadline, restricted, acceptsNewLearners, null);
        }

        boolean teacher() {
            return "teacher".equals(role);
        }

        boolean qualified() {
            return "qualified".equals(status);
        }

        /**
         * Titre de professeur pas encore acquis (EVO-142) : professeur sans certificat vérifié ni exemption. Ses élèves
         * voient « Professeur en attente de certificat ».
         */
        boolean titlePending() {
            return teacher() && !qualified();
        }

        /** L'exemption donne la qualification la plus favorable : elle ouvre plus de niveaux que le certificat. */
        boolean exemptionWins() {
            if (exemptUpTo == null) return false;
            String byCertificate = teachableUpTo(level);
            return byCertificate == null || Cefr.rank(exemptUpTo) > Cefr.rank(byCertificate);
        }

        /** Le niveau (A1 à C2) est permis : pas de limite, ou niveau enseignable. */
        boolean teaches(String levelCode) {
            return !restricted || levelCode == null || !Cefr.isLevel(levelCode) || teachableLevels.contains(levelCode);
        }

        String levelMessage() {
            if (!restricted) return null;
            return exemptionWins() ? exemptionMessage(exemptUpTo) : CertificateRules.levelMessage(level);
        }

        /** Pourquoi il ne prend pas de nouvel élève (adressé au professeur), ou null. */
        String newLearnerMessage() {
            if (acceptsNewLearners) return null;
            return switch (status == null ? "" : status) {
                case "pending" -> PENDING_MESSAGE;
                case "expired" -> EXPIRED_MESSAGE;
                default -> MISSING_MESSAGE;
            };
        }

        /**
         * Vue du professeur ; le délai n'est plus servi une fois qualifié (il ne le concerne plus) ; exemptUpTo : niveau
         * maximal de son exemption en cours (EVO-142), ou null.
         */
        IdentityResource.TeachingQualification view() {
            return teacher() ? new IdentityResource.TeachingQualification(level, source, teachableLevels, status,
                    qualified() ? null : IdentityStore.text(deadline), exemptUpTo) : null;
        }
    }

    /**
     * Qualification calculée : linguaklarLevel (meilleur certificat LinguaKlar valide) et externalLevel (meilleur
     * certificat externe vérifié), pending (un certificat externe attend la vérification), deadline (délai des
     * professeurs déjà inscrits), à l'instant now ; sans exemption.
     */
    static Qualification qualification(String role, String linguaklarLevel, String externalLevel, boolean pending,
                                       OffsetDateTime deadline, OffsetDateTime now) {
        return qualification(role, linguaklarLevel, externalLevel, pending, deadline, now, null);
    }

    /**
     * Qualification calculée avec l'exemption en cours (EVO-142, exemptUpTo : A1 à B2, ou null). Exemption et certificat
     * vérifié : la qualification la plus favorable des deux s'applique (les niveaux enseignables sont les plus étendus,
     * de A1 au plus haut des deux plafonds) ; level et source restent ceux du certificat (« Certifié B2 · telc » sur la
     * fiche), l'exemption est gardée à part : si le certificat est retiré, l'exemption suffit encore ; si l'exemption
     * est retirée, le certificat suffit encore.
     */
    static Qualification qualification(String role, String linguaklarLevel, String externalLevel, boolean pending,
                                       OffsetDateTime deadline, OffsetDateTime now, String exemptUpTo) {
        if (!"teacher".equals(role)) return new Qualification(role, null, null, Cefr.LEVELS, null, null, false, true);
        String exempt = exemptUpTo != null && EXEMPTION_LEVELS.contains(exemptUpTo) ? exemptUpTo : null;
        String level = null;
        String source = null;
        if (teachingLevel(linguaklarLevel)) {
            level = linguaklarLevel;
            source = LINGUAKLAR;
        }
        if (teachingLevel(externalLevel) && (level == null || Cefr.rank(externalLevel) > Cefr.rank(level))) {
            level = externalLevel;
            source = EXTERNAL;
        }
        if (level != null || exempt != null) {
            List<String> byCertificate = level == null ? List.of() : teachableBelow(level);
            List<String> byExemption = exempt == null ? List.of() : teachableUpToIncluded(exempt);
            List<String> teachable = byExemption.size() > byCertificate.size() ? byExemption : byCertificate;
            return new Qualification(role, level, source, teachable, "qualified", deadline, true, true, exempt);
        }
        boolean grace = deadline != null && deadline.isAfter(now);
        String status = pending ? "pending" : deadline != null && !grace ? "expired" : "missing";
        return new Qualification(role, null, null, grace ? Cefr.LEVELS : List.of(), status, deadline, false, grace);
    }

    /** Meilleur niveau parmi des codes (A1 à C2), ou null. */
    static String best(List<String> levels) {
        String best = null;
        for (String level : levels) {
            if (Cefr.isLevel(level) && (best == null || Cefr.rank(level) > Cefr.rank(best))) best = level;
        }
        return best;
    }

    // ---- Rappels du délai ----

    /**
     * Rappel dû à un professeur sans certificat vérifié : 0 sans délai (une fois, à l'arrivée) ou avant J+7 ; le jour du
     * délai le plus avancé atteint (7, 14, 21, 27, 29, en jours civils de Paris depuis le début du délai) ; 30 quand le
     * délai est passé. Le traitement quotidien n'envoie que le dernier rappel dû, une fois.
     */
    static int dueReminder(OffsetDateTime deadline, OffsetDateTime now) {
        if (deadline == null) return 0;
        if (!deadline.isAfter(now)) return EXPIRED_DAY;
        LocalDate start = deadline.minusDays(GRACE_DAYS).atZoneSameInstant(MinorRules.PARIS).toLocalDate();
        long elapsed = ChronoUnit.DAYS.between(start, now.atZoneSameInstant(MinorRules.PARIS).toLocalDate());
        int due = 0;
        for (int day : REMINDER_DAYS) if (elapsed >= day) due = day;
        return due;
    }

    /** Jours civils restants avant la fin du délai (0 le jour même). */
    static int daysLeft(OffsetDateTime deadline, OffsetDateTime now) {
        return MinorRules.daysLeft(deadline, now);
    }

    /** Jour de la fin du délai à Paris (AAAA-MM-JJ). */
    static String deadlineDay(OffsetDateTime deadline) {
        return deadline == null ? null : deadline.atZoneSameInstant(MinorRules.PARIS).toLocalDate().toString();
    }

    // ---- Devenir professeur ----

    /** Demande « Devenir professeur » contrôlée. */
    record Application(String motivation, List<String> languages) {}

    /**
     * Qui peut demander à devenir professeur : un élève actif (403 sinon), majeur déclaré (adult vrai, 400 sinon ; un
     * élève marqué « moins de 15 ans » est refusé, 403), titulaire d'un certificat LinguaKlar valide B1 ou plus (409),
     * sans demande en attente (409). Motivation obligatoire (2000 caractères au plus), langues enseignées ouvertes.
     */
    static Application checkApplication(Account caller, String motivation, List<String> languages, Boolean adult,
                                        String linguaklarLevel, boolean pendingApplication, Set<String> openLanguages) {
        if (!caller.is("learner") || !caller.active()) {
            throw HttpError.forbidden("Seuls les élèves peuvent demander à devenir professeur.");
        }
        if (caller.under15()) throw HttpError.forbidden("Il faut être majeur pour devenir professeur.");
        if (!teachingLevel(linguaklarLevel)) {
            throw HttpError.conflict("Pour devenir professeur, obtenez d’abord le certificat LinguaKlar B1 en réussissant "
                    + "l’examen de passage du niveau B1.");
        }
        if (pendingApplication) throw HttpError.conflict("Votre demande pour devenir professeur est déjà à l’étude.");
        if (!Boolean.TRUE.equals(adult)) {
            throw HttpError.badRequest("Confirmez que vous êtes majeur pour devenir professeur.");
        }
        String text = motivation == null ? "" : motivation.strip();
        if (text.isEmpty()) throw HttpError.badRequest("Expliquez en quelques mots pourquoi vous voulez enseigner.");
        if (text.length() > MOTIVATION_MAX) {
            throw HttpError.badRequest("Votre motivation doit tenir en " + MOTIVATION_MAX + " caractères.");
        }
        List<String> taught = new ArrayList<>();
        for (String language : languages == null ? List.<String>of() : languages) {
            String id = AccountRules.checkOpenLanguage(language, openLanguages);
            if (!taught.contains(id)) taught.add(id);
        }
        if (taught.isEmpty()) throw HttpError.badRequest("Indiquez au moins une langue que vous voulez enseigner.");
        return new Application(text, List.copyOf(taught));
    }

    /** Niveaux d'un profil enseignant permis par la qualification (400 avec le message du certificat sinon). */
    static void checkProfileLevels(Qualification qualification, List<String> levels) {
        if (qualification == null || !qualification.restricted() || levels == null) return;
        for (String level : levels) {
            if (!qualification.teaches(level)) throw HttpError.badRequest(qualification.levelMessage());
        }
    }
}
