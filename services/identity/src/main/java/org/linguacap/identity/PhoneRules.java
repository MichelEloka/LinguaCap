package org.linguacap.identity;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.Comparator;
import java.util.List;
import java.util.regex.Pattern;
import org.linguacap.common.HttpError;
import org.linguacap.identity.IdentityResource.PhoneStatus;

/**
 * Règles de la vérification du téléphone par SMS (EVO-096), sans accès à la base ni au réseau : testées unitairement.
 * Numéro normalisé en E.164, code de 4 à 10 chiffres, débits qui protègent le crédit Twilio (par compte, par numéro et
 * pour toute la plateforme), un même numéro sur cinq comptes au plus, et ce que {@code GET /me} dit du téléphone.
 * Chaque refus d'un débit est un 409 qui dit quand réessayer.
 */
final class PhoneRules {
    /** Numéro E.164 : « + », indicatif du pays sans zéro initial, 8 à 15 chiffres en tout (contrainte de la base). */
    static final Pattern E164 = Pattern.compile("\\+[1-9][0-9]{7,14}");
    private static final Pattern CODE = Pattern.compile("[0-9]{4,10}");
    /** Saisie la plus longue lue avant normalisation (espaces et ponctuation compris). */
    static final int MAX_INPUT = 40;

    /** Attente entre deux envois réussis à un même compte. */
    static final Duration SEND_GAP = Duration.ofSeconds(30);
    /** Envois demandés par un compte : 3 par 10 minutes et 6 par 24 heures. */
    static final int SENDS_PER_SHORT_WINDOW = 3;
    static final Duration SHORT_WINDOW = Duration.ofMinutes(10);
    static final int SENDS_PER_DAY = 6;
    static final Duration DAY = Duration.ofHours(24);
    /** Envois vers un même numéro, tous comptes confondus, par 24 heures. */
    static final int SENDS_PER_NUMBER_PER_DAY = 5;
    /** Envois de toute la plateforme par heure. */
    static final int PLATFORM_SENDS_PER_HOUR = 300;
    static final Duration HOUR = Duration.ofHours(1);
    /** Essais de code d'un compte par heure. */
    static final int CHECKS_PER_HOUR = 10;
    /** Comptes qui peuvent porter le même numéro vérifié. */
    static final int ACCOUNTS_PER_NUMBER = 5;
    /** Durée de garde du journal identity.phone_checks (purge du traitement quotidien). */
    static final int CHECKS_KEPT_DAYS = 30;

    static final String INVALID_NUMBER = "Indiquez un numéro de téléphone complet, avec l’indicatif du pays "
            + "(par exemple +33 6 12 34 56 78).";
    static final String INVALID_CODE = "Indiquez le code reçu par SMS (4 à 10 chiffres).";
    static final String UNREACHABLE_NUMBER = "Ce numéro ne peut pas recevoir de code par SMS : vérifiez-le ou "
            + "indiquez un numéro de mobile.";
    static final String ALREADY_VERIFIED = "Ce numéro est déjà vérifié.";
    static final String NO_PENDING_NUMBER = "Demandez d’abord un code.";
    static final String WRONG_CODE = "Code incorrect.";
    static final String EXPIRED_CODE = "Ce code a expiré : demandez-en un nouveau.";
    static final String TOO_MANY_ACCOUNTS = "Ce numéro est déjà utilisé par " + ACCOUNTS_PER_NUMBER
            + " comptes : indiquez un autre numéro.";
    /** Limites propres à Twilio Verify (cinq envois et cinq essais par code, valable dix minutes). */
    static final String PROVIDER_SEND_LIMIT = "Trop de codes ont été envoyés à ce numéro : réessayez dans 10 minutes.";
    static final String PROVIDER_CHECK_LIMIT = "Trop d’essais avec ce code : demandez-en un nouveau dans 10 minutes.";
    static final String UNAVAILABLE = "La vérification du téléphone n’est pas disponible pour le moment.";

    private PhoneRules() {}

    /**
     * Tentatives d'envoi déjà enregistrées, lues sous verrou par PhoneStore à l'heure {@code now} de la base, de la plus
     * récente à la plus ancienne. lastSent : dernier envoi réussi du compte, ou null ; account : tentatives du compte
     * sur 24 heures ; number : tentatives vers ce numéro, tous comptes confondus, sur 24 heures ; platformFull : la
     * {@value #PLATFORM_SENDS_PER_HOUR}e tentative la plus récente de la plateforme dans l'heure, ou null tant que le
     * plafond n'est pas atteint ; otherAccounts : autres comptes qui portent déjà ce numéro vérifié.
     */
    record SendUsage(OffsetDateTime now, OffsetDateTime lastSent, List<OffsetDateTime> account,
                     List<OffsetDateTime> number, OffsetDateTime platformFull, int otherAccounts) {}

    /**
     * Seul champ attendu d'une demande : 400 pour un corps qui n'est pas un objet ou pour un champ inconnu. Renvoie le
     * texte du champ, ou null s'il manque ou n'est pas un texte (refusé ensuite par {@link #normalize} ou
     * {@link #checkCode}).
     */
    static String field(JsonNode body, String name) {
        if (body == null || !body.isObject()) throw HttpError.badRequest("Un objet JSON est attendu.");
        body.fieldNames().forEachRemaining(field -> {
            if (!name.equals(field)) throw HttpError.badRequest("Champ inconnu : " + field + ".");
        });
        JsonNode value = body.get(name);
        return value != null && value.isTextual() ? value.asText() : null;
    }

    /**
     * Numéro saisi ramené à la forme E.164 : espaces, points, tirets et parenthèses retirés (le « (0) » d'usage après
     * l'indicatif aussi), « 00 » initial remplacé par « + ». 400 s'il n'a pas l'indicatif du pays ou n'est pas complet.
     */
    static String normalize(String raw) {
        if (raw == null || raw.isBlank() || raw.length() > MAX_INPUT) throw HttpError.badRequest(INVALID_NUMBER);
        String number = raw.replace("(0)", "").replaceAll("[\\s\\u00A0\\u2007\\u202F.()\\-\\u2010\\u2011]", "");
        if (number.startsWith("00")) number = "+" + number.substring(2);
        if (!E164.matcher(number).matches()) throw HttpError.badRequest(INVALID_NUMBER);
        return number;
    }

    /** Code saisi, espaces retirés : 4 à 10 chiffres (400 sinon). */
    static String checkCode(String raw) {
        String code = raw == null || raw.length() > MAX_INPUT ? "" : raw.replaceAll("[\\s\\u00A0\\u2007\\u202F]", "");
        if (!CODE.matcher(code).matches()) throw HttpError.badRequest(INVALID_CODE);
        return code;
    }

    /** Langue du SMS : l'anglais pour qui a choisi l'interface anglaise, sinon le français. */
    static String locale(String nativeLanguage) {
        return "en".equals(nativeLanguage) ? "en" : "fr";
    }

    /** 409 si le compte a déjà vérifié ce numéro : aucun SMS n'est envoyé pour rien. */
    static void checkNotVerified(Account.Phone current, String number) {
        if (current.verified() && current.number().equals(number)) throw HttpError.conflict(ALREADY_VERIFIED);
    }

    /** 409 si le numéro est déjà celui de cinq autres comptes (à la demande du code, puis à sa vérification). */
    static void checkAccountsPerNumber(int otherAccounts) {
        if (otherAccounts >= ACCOUNTS_PER_NUMBER) throw HttpError.conflict(TOO_MANY_ACCOUNTS);
    }

    /**
     * Débits d'un nouvel envoi, du plus proche au plus large : 409 qui dit quand réessayer. Toute tentative compte,
     * réussie ou non (un numéro refusé par Twilio, une panne) ; seule l'attente de {@link #SEND_GAP} ne suit qu'un envoi
     * réussi, pour corriger aussitôt un numéro mal saisi.
     */
    static void checkSend(SendUsage usage) {
        checkAccountsPerNumber(usage.otherAccounts());
        OffsetDateTime now = usage.now();
        if (usage.lastSent() != null && usage.lastSent().plus(SEND_GAP).isAfter(now)) {
            throw HttpError.conflict("Un code vient de vous être envoyé : patientez encore "
                    + delay(Duration.between(now, usage.lastSent().plus(SEND_GAP))) + " avant d’en demander un autre.");
        }
        OffsetDateTime retry = retryAt(usage.account(), now, SHORT_WINDOW, SENDS_PER_SHORT_WINDOW);
        if (retry != null) {
            throw HttpError.conflict("Vous avez demandé trop de codes : réessayez dans "
                    + delay(Duration.between(now, retry)) + ".");
        }
        retry = retryAt(usage.account(), now, DAY, SENDS_PER_DAY);
        if (retry != null) {
            throw HttpError.conflict("Vous avez demandé trop de codes aujourd’hui : réessayez dans "
                    + delay(Duration.between(now, retry)) + ".");
        }
        retry = retryAt(usage.number(), now, DAY, SENDS_PER_NUMBER_PER_DAY);
        if (retry != null) {
            throw HttpError.conflict("Trop de codes ont été demandés pour ce numéro : réessayez dans "
                    + delay(Duration.between(now, retry)) + ".");
        }
        if (usage.platformFull() != null && usage.platformFull().plus(HOUR).isAfter(now)) {
            throw HttpError.conflict("La vérification du téléphone est très demandée en ce moment : réessayez dans "
                    + delay(Duration.between(now, usage.platformFull().plus(HOUR))) + ".");
        }
    }

    /** Débit des essais de code d'un compte (dates de la plus récente à la plus ancienne) : 409 au-delà de 10 par heure. */
    static void checkAttempt(OffsetDateTime now, List<OffsetDateTime> checks) {
        OffsetDateTime retry = retryAt(checks, now, HOUR, CHECKS_PER_HOUR);
        if (retry != null) {
            throw HttpError.conflict("Trop d’essais : réessayez dans " + delay(Duration.between(now, retry)) + ".");
        }
    }

    /**
     * Moment où une nouvelle tentative redevient possible, ou null si le plafond n'est pas atteint : la {@code limit}e
     * tentative la plus récente de la fenêtre doit en être sortie.
     */
    static OffsetDateTime retryAt(List<OffsetDateTime> attempts, OffsetDateTime now, Duration window, int limit) {
        OffsetDateTime since = now.minus(window);
        List<OffsetDateTime> recent = attempts.stream().filter(attempt -> attempt.isAfter(since))
                .sorted(Comparator.reverseOrder()).toList();
        return recent.size() < limit ? null : recent.get(limit - 1).plus(window);
    }

    /** Attente dite simplement, arrondie vers le haut : « 20 secondes », « 1 minute », « 7 minutes », « 3 heures ». */
    static String delay(Duration remaining) {
        long seconds = Math.max(1, remaining.toSeconds() + (remaining.toNanosPart() > 0 ? 1 : 0));
        if (seconds < 60) return seconds + (seconds == 1 ? " seconde" : " secondes");
        long minutes = (seconds + 59) / 60;
        if (minutes < 60) return minutes + (minutes == 1 ? " minute" : " minutes");
        long hours = (minutes + 59) / 60;
        return hours + (hours == 1 ? " heure" : " heures");
    }

    /**
     * La vérification est-elle demandée au compte ? Seulement quand Twilio est configuré et que le réglage l'exige, tant
     * que le numéro n'est pas vérifié ; jamais au supra administrateur ni au chef administrateur, qui ne doivent pas
     * pouvoir être bloqués.
     */
    static boolean required(Account account, boolean available, boolean requiredSetting) {
        return available && requiredSetting && !account.phone().verified()
                && !AdminRights.superAdmin(account) && !AdminRights.chief(account);
    }

    /** Téléphone du compte tel que {@code GET /me} le sert. */
    static PhoneStatus view(Account account, boolean available, boolean requiredSetting) {
        Account.Phone phone = account.phone();
        return new PhoneStatus(phone.number(), phone.pending(), phone.verified(),
                required(account, available, requiredSetting), available);
    }
}
