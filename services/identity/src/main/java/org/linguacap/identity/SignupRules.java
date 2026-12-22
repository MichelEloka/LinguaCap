package org.linguacap.identity;

import com.fasterxml.jackson.databind.JsonNode;
import java.net.URI;
import java.net.URISyntaxException;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;
import org.linguacap.common.HttpError;

/**
 * Règles de l'inscription publique (EVO-016, Q9), sans accès à la base : testées unitairement. Nom, adresse, rôle (élève
 * autonome ou professeur), 15 ans au moins, conditions et confidentialité acceptées dans leur version courante, jeton
 * anti-robot ; pour un professeur, un lien professionnel facultatif en https. EVO-149 (22/12/2026) : la langue apprise
 * (élève), les langues enseignées et la présentation (professeur) ne sont plus demandées à l'inscription mais une seule
 * fois, à la construction du profil (accueil de l'élève, questionnaire du professeur). Elles restent acceptées, et
 * contrôlées, quand une ancienne interface les envoie encore.
 */
final class SignupRules {
    /** Corps d'une demande publique : 8 Ko au plus (présentation du professeur et description d'une école, EVO-098). */
    static final int MAX_BODY_BYTES = 8192;
    static final int MAX_MOTIVATION = 1000;
    static final int MAX_LANGUAGES = 5;
    static final int MAX_LINK = 300;
    static final int MAX_CAPTCHA_TOKEN = 2048;
    /** Plafond global de demandes enregistrées par heure (409 au-delà). */
    static final int GLOBAL_PER_HOUR = 60;
    /** Demandes par adresse sur 30 jours : au-delà, ignorées en silence. */
    static final int PER_ADDRESS_30_DAYS = 3;
    /** Demande vérifiée qui attend l'administration depuis plus longtemps : rappel dans la cloche. */
    static final int OVERDUE_DAYS = 14;
    static final Set<String> STATUSES = Set.of("email_pending", "awaiting_approval", "approved", "rejected", "expired",
            "withdrawn");
    /** Réponse unique de la demande publique, que l'adresse soit connue ou non (aucune énumération des comptes). */
    static final String ACCEPTED_MESSAGE = "Si cette adresse peut être utilisée, vous allez recevoir un e-mail pour "
            + "confirmer votre adresse et choisir votre mot de passe.";
    private static final Set<String> FIELDS = Set.of("role", "displayName", "email", "languageId", "languages",
            "motivation", "link", "termsVersion", "privacyVersion", "adult", "captchaToken", "school", "analyticsConsent");
    /** Champs refusés quand une session termine son inscription : son adresse est déjà vérifiée, pas d'anti-robot. */
    private static final Set<String> SESSION_FORBIDDEN = Set.of("email", "captchaToken");
    /**
     * Lien encore valable redemandé par le formulaire (EVO-094 : demande non confirmée, invitation en cours) : renvoyé
     * au plus toutes les 5 minutes, six envois au plus par lien.
     */
    static final int RESEND_MINUTES = 5;
    static final int RESEND_MAX_SENDS = 6;
    /** Version des textes juridiques : « AAAA-MM » ou, depuis le 16/12/2026, « AAAA-MM-JJ ». */
    private static final Pattern VERSION = Pattern.compile("[0-9]{4}-[0-9]{2}(-[0-9]{2})?");
    private static final Pattern LINK = Pattern.compile("https://[^\\s]{4," + MAX_LINK + "}");

    private SignupRules() {}

    /**
     * Demande validée et normalisée. learner : languageId (null depuis EVO-149, choisie à l'accueil) ; teacher : link
     * (ou null), languages (vide) et motivation (vide) depuis EVO-149 ; school : intention d'école (EVO-098), ou null.
     */
    record SignupForm(String role, String displayName, String email, String languageId, List<String> languages,
                      String motivation, String link, String termsVersion, String privacyVersion, String captchaToken,
                      SchoolRules.Intent school, boolean analyticsConsent) {
        /** Demande sans école. */
        SignupForm(String role, String displayName, String email, String languageId, List<String> languages,
                   String motivation, String link, String termsVersion, String privacyVersion, String captchaToken) {
            this(role, displayName, email, languageId, languages, motivation, link, termsVersion, privacyVersion,
                    captchaToken, null, false);
        }

        /** Demande sans décision sur l'analyse d'utilisation (non coché : pas d'accord). */
        SignupForm(String role, String displayName, String email, String languageId, List<String> languages,
                   String motivation, String link, String termsVersion, String privacyVersion, String captchaToken,
                   SchoolRules.Intent school) {
            this(role, displayName, email, languageId, languages, motivation, link, termsVersion, privacyVersion,
                    captchaToken, school, false);
        }

        boolean learner() {
            return "learner".equals(role);
        }

        /** Intention d'école contrôlée en base (l'école d'un code y est résolue). */
        SignupForm withSchool(SchoolRules.Intent checked) {
            return new SignupForm(role, displayName, email, languageId, languages, motivation, link, termsVersion,
                    privacyVersion, captchaToken, checked, analyticsConsent);
        }

        /** Intention d'école gardée sur la demande (identity.signup_requests.school_intent), ou null. */
        String schoolIntent() {
            return school == null ? null : SchoolStore.write(school.data());
        }
    }

    /**
     * Valide la demande publique : 400 pour un champ absent, inconnu ou invalide ; 409 pour une langue pas encore
     * ouverte ou des textes juridiques qui ont changé depuis l'affichage du formulaire.
     */
    static SignupForm check(JsonNode body, Set<String> openLanguages, String currentTermsVersion) {
        return check(body, openLanguages, currentTermsVersion, null);
    }

    /**
     * Inscription à terminer par une session déjà reconnue (EVO-097, première connexion avec Google) : mêmes règles,
     * sans adresse (celle de la session, vérifiée, est reprise telle quelle) ni vérification anti-robot (la session
     * en tient lieu). 400 si l'un de ces deux champs est envoyé.
     */
    static SignupForm checkCompletion(JsonNode body, String verifiedEmail, Set<String> openLanguages,
                                      String currentTermsVersion) {
        String email = AccountRules.normalizeEmail(verifiedEmail);
        if (!AccountRules.validEmail(email)) {
            throw HttpError.forbidden("L’adresse de cette session n’est pas vérifiée : reconnectez-vous.");
        }
        return check(body, openLanguages, currentTermsVersion, email);
    }

    /** sessionEmail null : demande publique (adresse et anti-robot attendus) ; sinon inscription d'une session. */
    private static SignupForm check(JsonNode body, Set<String> openLanguages, String currentTermsVersion,
                                    String sessionEmail) {
        if (body == null || !body.isObject()) throw HttpError.badRequest("La demande doit être un objet JSON.");
        boolean session = sessionEmail != null;
        body.fieldNames().forEachRemaining(field -> {
            if (!FIELDS.contains(field) || session && SESSION_FORBIDDEN.contains(field)) {
                throw HttpError.badRequest("Champ inconnu : " + field + ".");
            }
        });
        String role = text(body, "role");
        if (!"learner".equals(role) && !"teacher".equals(role)) {
            throw HttpError.badRequest("Choisissez « J’apprends une langue » ou « J’enseigne ».");
        }
        String displayName = AccountRules.checkDisplayName(text(body, "displayName"));
        String email = session ? sessionEmail : AccountRules.normalizeEmail(text(body, "email"));
        if (!AccountRules.validEmail(email)) throw HttpError.badRequest("L’adresse e-mail est invalide.");
        if (!body.path("adult").isBoolean() || !body.path("adult").asBoolean()) {
            throw HttpError.badRequest("L’inscription est réservée aux personnes de 15 ans ou plus.");
        }
        String terms = text(body, "termsVersion");
        String privacy = text(body, "privacyVersion");
        if (terms == null || privacy == null || !VERSION.matcher(terms).matches() || !VERSION.matcher(privacy).matches()) {
            throw HttpError.badRequest("Acceptez les conditions d’utilisation et la politique de confidentialité.");
        }
        if (!terms.equals(currentTermsVersion) || !privacy.equals(currentTermsVersion)) {
            throw HttpError.conflict("Les conditions d’utilisation ou la politique de confidentialité ont changé : "
                    + "rechargez la page pour lire la version en vigueur.");
        }
        String token = session ? "" : text(body, "captchaToken");
        if (!session && (token == null || token.isBlank() || token.length() > MAX_CAPTCHA_TOKEN)) {
            throw HttpError.badRequest("Validez la vérification anti-robot.");
        }
        if ("learner".equals(role)) {
            if (present(body, "languages") || present(body, "motivation") || present(body, "link")) {
                throw HttpError.badRequest("La présentation et les langues enseignées concernent les professeurs.");
            }
            // EVO-149 : langue choisie à l'accueil de l'élève ; une ancienne interface peut encore l'envoyer.
            String languageId = present(body, "languageId")
                    ? AccountRules.checkOpenLanguage(text(body, "languageId"), openLanguages) : null;
            return new SignupForm(role, displayName, email, languageId, List.of(), "", null, terms, privacy, token,
                    SchoolRules.checkIntent(body.get("school"), role), analyticsConsent(body));
        }
        if (present(body, "languageId")) {
            throw HttpError.badRequest("Un professeur indique les langues qu’il enseigne.");
        }
        // EVO-149 : langues enseignées et présentation demandées au questionnaire du professeur ; facultatives ici.
        List<String> languages = present(body, "languages") ? checkLanguages(body.get("languages"), openLanguages)
                : List.of();
        String motivation = checkMotivation(text(body, "motivation"));
        String link = checkLink(text(body, "link"));
        return new SignupForm(role, displayName, email, null, languages, motivation, link, terms, privacy, token,
                SchoolRules.checkIntent(body.get("school"), role), analyticsConsent(body));
    }

    /** Accord facultatif à l'analyse d'utilisation : absent ou faux, pas d'accord ; autre chose qu'un booléen : 400. */
    static boolean analyticsConsent(JsonNode body) {
        JsonNode value = body.get("analyticsConsent");
        if (value == null || value.isNull()) return false;
        if (!value.isBoolean()) {
            throw HttpError.badRequest("Indiquez si vous acceptez l’analyse de votre utilisation (vrai ou faux).");
        }
        return value.asBoolean();
    }

    /** Langues enseignées : une à cinq, connues et ouvertes, sans doublon (ordre conservé). */
    static List<String> checkLanguages(JsonNode value, Set<String> openLanguages) {
        if (value == null || !value.isArray() || value.isEmpty()) {
            throw HttpError.badRequest("Indiquez au moins une langue enseignée.");
        }
        Set<String> languages = new LinkedHashSet<>();
        for (JsonNode item : value) {
            if (!item.isTextual()) throw HttpError.badRequest("Langue enseignée invalide.");
            languages.add(AccountRules.checkOpenLanguage(item.asText(), openLanguages));
        }
        if (languages.size() > MAX_LANGUAGES) {
            throw HttpError.badRequest("Indiquez " + MAX_LANGUAGES + " langues enseignées au plus.");
        }
        return List.copyOf(new ArrayList<>(languages));
    }

    /**
     * Présentation du professeur envoyée par une ancienne interface (EVO-149 : facultative, vide sinon) : 1 000
     * caractères au plus, fins de ligne unifiées, sans caractère de contrôle.
     */
    static String checkMotivation(String motivation) {
        String text = motivation == null ? "" : motivation.replace("\r\n", "\n").replace('\r', '\n')
                .replaceAll("[ \\t\\u00A0]+\\n", "\n").replaceAll("\\n{3,}", "\n\n").strip();
        if (text.codePoints().anyMatch(point -> point != '\n' && point != '\t' && AccountRules.forbiddenCharacter(point))) {
            throw HttpError.badRequest("La présentation contient des caractères non autorisés.");
        }
        if (text.codePointCount(0, text.length()) > MAX_MOTIVATION) {
            throw HttpError.badRequest("La présentation doit tenir en " + MAX_MOTIVATION + " caractères.");
        }
        return text;
    }

    /** Lien professionnel facultatif : adresse https complète (hôte présent), 300 caractères au plus ; vide : aucun. */
    static String checkLink(String link) {
        if (link == null || link.isBlank()) return null;
        String value = link.strip();
        if (!LINK.matcher(value).matches()) {
            throw HttpError.badRequest("Le lien doit être une adresse complète commençant par https://.");
        }
        try {
            URI uri = new URI(value);
            if (uri.getHost() == null || !uri.getHost().contains(".") || uri.getUserInfo() != null) {
                throw HttpError.badRequest("Le lien doit être une adresse complète commençant par https://.");
            }
        } catch (URISyntaxException error) {
            throw HttpError.badRequest("Le lien doit être une adresse complète commençant par https://.");
        }
        return value;
    }

    /** Motif interne d'une décision (500 caractères) ; requis pour un refus. */
    static String checkDecisionNote(String note, boolean required) {
        String text = AccountRules.checkReason(note);
        if (required && text.isEmpty()) throw HttpError.badRequest("Indiquez le motif du refus (interne).");
        return text.isEmpty() ? null : text;
    }

    /** Message facultatif à la personne refusée, repris dans le courriel : 1 000 caractères au plus. */
    static String checkApplicantMessage(String message) {
        if (message == null || message.isBlank()) return null;
        String text = message.replace("\r\n", "\n").replace('\r', '\n').strip();
        if (text.codePoints().anyMatch(point -> point != '\n' && point != '\t' && AccountRules.forbiddenCharacter(point))) {
            throw HttpError.badRequest("Le message contient des caractères non autorisés.");
        }
        if (text.codePointCount(0, text.length()) > MAX_MOTIVATION) {
            throw HttpError.badRequest("Le message doit tenir en " + MAX_MOTIVATION + " caractères.");
        }
        return text;
    }

    /** Un lien déjà envoyé peut-il repartir ? Pas avant RESEND_MINUTES, ni au-delà de RESEND_MAX_SENDS envois. */
    static boolean mayResend(java.time.OffsetDateTime lastSentAt, int sendCount, java.time.OffsetDateTime now) {
        if (sendCount >= RESEND_MAX_SENDS) return false;
        return lastSentAt == null || !lastSentAt.plusMinutes(RESEND_MINUTES).isAfter(now);
    }

    /**
     * Sort d'une nouvelle demande pour une adresse : null si elle peut être enregistrée, sinon la raison pour laquelle
     * aucune demande n'est créée (même réponse 202). Depuis EVO-094, la personne n'est plus laissée sans nouvelles :
     * « account » reçoit un rappel (« vous avez déjà un compte »), « open_request » et « invitation » reçoivent de
     * nouveau leur lien ; seul « address_limit » reste sans envoi. knownAccount : profil existant pour cette adresse ;
     * openRequest : demande ouverte ; recentRequests : demandes des 30 derniers jours ; invitationStatus : statut de
     * l'invitation de l'adresse (null si aucune) ; signupInvitation : invitation née d'une inscription.
     */
    static String silentReason(boolean knownAccount, boolean openRequest, int recentRequests, String invitationStatus,
                               boolean signupInvitation) {
        if (knownAccount) return "account";
        if (openRequest) return "open_request";
        if (recentRequests >= PER_ADDRESS_30_DAYS) return "address_limit";
        if ("accepted".equals(invitationStatus)) return "account";
        // Invitation d'un professeur ou de l'administration en cours : elle reste la voie d'accès.
        if ("pending".equals(invitationStatus) && !signupInvitation) return "invitation";
        return null;
    }

    private static boolean present(JsonNode body, String field) {
        JsonNode value = body.get(field);
        if (value == null || value.isNull()) return false;
        if (value.isTextual()) return !value.asText().isBlank();
        return !(value.isArray() && value.isEmpty());
    }

    private static String text(JsonNode body, String field) {
        JsonNode value = body.get(field);
        if (value == null || value.isNull()) return null;
        if (!value.isTextual()) throw HttpError.badRequest("Champ invalide : " + field + ".");
        return value.asText();
    }
}
