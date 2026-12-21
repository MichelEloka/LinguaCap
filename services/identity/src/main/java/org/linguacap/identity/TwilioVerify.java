package org.linguacap.identity;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;

/**
 * Codes de vérification par SMS de Twilio Verify (EVO-096), appelés par Identités seulement, pour un compte connecté :
 * Twilio crée le code, l'envoie, le garde dix minutes et le contrôle ; LinguaKarl ne le connaît jamais. Authentification
 * par le compte Twilio (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN) sur le service Verify TWILIO_VERIFY_SERVICE_SID.
 * <p>
 * En sommeil tant que l'une des trois valeurs manque : {@link #configured()} est faux et rien n'est appelé. Ni le
 * numéro ni le code ne sont journalisés ou placés dans une adresse : ils ne voyagent que dans le corps des requêtes ;
 * le journal ne garde que l'issue, le statut HTTP et le code d'erreur numérique de Twilio.
 */
@ApplicationScoped
class TwilioVerify {
    private static final Logger LOG = Logger.getLogger(TwilioVerify.class);
    static final Duration CONNECT_TIMEOUT = Duration.ofSeconds(4);
    static final Duration REQUEST_TIMEOUT = Duration.ofSeconds(10);
    /**
     * Codes d'erreur de Twilio pour un numéro qui ne peut pas recevoir le SMS : paramètre invalide (60200), numéro
     * invalide (60033, 21211), numéro qui n'est pas un mobile (21614), ligne fixe (60205).
     */
    static final Set<Integer> INVALID_NUMBER_CODES = Set.of(60200, 60033, 21211, 21614, 60205);
    /** Trop d'envois pour ce numéro (60203), trop d'essais pour ce code (60202), vérification introuvable (20404). */
    static final int MAX_SEND_ATTEMPTS = 60203;
    static final int MAX_CHECK_ATTEMPTS = 60202;
    static final int NOT_FOUND = 20404;

    /** Issue d'un envoi de code. */
    enum Sent { SENT, INVALID_NUMBER, RATE_LIMITED, UNAVAILABLE }

    /** Issue d'un essai de code. */
    enum Checked { APPROVED, REFUSED, EXPIRED, RATE_LIMITED, UNAVAILABLE }

    private final HttpClient client = HttpClient.newBuilder().connectTimeout(CONNECT_TIMEOUT).build();

    @Inject ObjectMapper json;
    @ConfigProperty(name = "lingua.twilio.account-sid") Optional<String> accountSid;
    @ConfigProperty(name = "lingua.twilio.auth-token") Optional<String> authToken;
    @ConfigProperty(name = "lingua.twilio.verify-service-sid") Optional<String> serviceSid;
    @ConfigProperty(name = "lingua.twilio.url", defaultValue = "https://verify.twilio.com") String url;

    /** Les trois valeurs de Twilio sont présentes : sinon la vérification du téléphone reste en sommeil. */
    boolean configured() {
        return present(accountSid) && present(authToken) && present(serviceSid);
    }

    private static boolean present(Optional<String> value) {
        return value != null && value.filter(text -> !text.isBlank()).isPresent();
    }

    /** Demande à Twilio d'envoyer un code par SMS au numéro (E.164), dans la langue donnée (fr ou en). */
    Sent send(String phone, String locale) {
        Map<String, String> form = new LinkedHashMap<>();
        form.put("To", phone);
        form.put("Channel", "sms");
        form.put("Locale", "en".equals(locale) ? "en" : "fr");
        HttpResponse<String> response = post("Verifications", form);
        Sent outcome = response == null ? Sent.UNAVAILABLE : sendOutcome(response.statusCode(), response.body());
        if (outcome != Sent.SENT) log("send", outcome.name(), response);
        return outcome;
    }

    /** Fait contrôler par Twilio le code saisi pour le numéro (E.164). */
    Checked check(String phone, String code) {
        Map<String, String> form = new LinkedHashMap<>();
        form.put("To", phone);
        form.put("Code", code);
        HttpResponse<String> response = post("VerificationCheck", form);
        Checked outcome = response == null ? Checked.UNAVAILABLE : checkOutcome(response.statusCode(), response.body());
        if (outcome != Checked.APPROVED && outcome != Checked.REFUSED) log("check", outcome.name(), response);
        return outcome;
    }

    /**
     * Issue d'un envoi d'après la réponse de Twilio : créé (2xx) ; numéro refusé (400, ou 403 pour une ligne fixe, avec
     * l'un des codes {@link #INVALID_NUMBER_CODES}) ; trop d'envois (429 ou code 60203) ; tout le reste (401 et 403
     * d'authentification ou de permission, 5xx, réponse illisible) rend la vérification indisponible.
     */
    Sent sendOutcome(int status, String body) {
        if (status / 100 == 2) return Sent.SENT;
        int twilioCode = errorCode(body);
        if (status == 429 || twilioCode == MAX_SEND_ATTEMPTS) return Sent.RATE_LIMITED;
        if ((status == 400 || status == 403) && INVALID_NUMBER_CODES.contains(twilioCode)) return Sent.INVALID_NUMBER;
        return Sent.UNAVAILABLE;
    }

    /**
     * Issue d'un essai d'après la réponse de Twilio : « approved » ; « pending » (code incorrect, le code reste
     * valable) ; vérification introuvable (404, code 20404 : code expiré, déjà utilisé ou jamais demandé) ou close ;
     * trop d'essais (429, code 60202) ; tout le reste rend la vérification indisponible.
     */
    Checked checkOutcome(int status, String body) {
        JsonNode answer = read(body);
        int twilioCode = answer.path("code").asInt(0);
        if (status == 429 || twilioCode == MAX_CHECK_ATTEMPTS) return Checked.RATE_LIMITED;
        if (status == 404 || twilioCode == NOT_FOUND) return Checked.EXPIRED;
        if (status / 100 != 2) return Checked.UNAVAILABLE;
        return switch (answer.path("status").asText("")) {
            case "approved" -> Checked.APPROVED;
            case "pending" -> Checked.REFUSED;
            case "expired", "canceled", "deleted" -> Checked.EXPIRED;
            case "max_attempts_reached" -> Checked.RATE_LIMITED;
            default -> Checked.UNAVAILABLE;
        };
    }

    /** Code d'erreur numérique de Twilio ({ "code": 60200, … }), ou 0 pour une réponse sans erreur ou illisible. */
    int errorCode(String body) {
        return read(body).path("code").asInt(0);
    }

    private JsonNode read(String body) {
        try {
            JsonNode answer = body == null || body.isBlank() ? null : json.readTree(body);
            return answer == null ? json.createObjectNode() : answer;
        } catch (IOException error) {
            return json.createObjectNode();
        }
    }

    /** Appel au service Verify (formulaire, authentification Basic) ; null si Twilio n'a pas répondu. */
    private HttpResponse<String> post(String resource, Map<String, String> form) {
        if (!configured()) return null;
        StringBuilder body = new StringBuilder();
        form.forEach((name, value) -> body.append(body.isEmpty() ? "" : "&").append(name).append('=')
                .append(URLEncoder.encode(value, StandardCharsets.UTF_8)));
        String credentials = Base64.getEncoder().encodeToString(
                (accountSid.orElseThrow().strip() + ":" + authToken.orElseThrow().strip()).getBytes(StandardCharsets.UTF_8));
        try {
            String base = url.strip().replaceAll("/+$", "");
            URI target = URI.create(base + "/v2/Services/"
                    + URLEncoder.encode(serviceSid.orElseThrow().strip(), StandardCharsets.UTF_8) + "/" + resource);
            return client.send(HttpRequest.newBuilder(target)
                    .timeout(REQUEST_TIMEOUT)
                    .header("Authorization", "Basic " + credentials)
                    .header("Content-Type", "application/x-www-form-urlencoded")
                    .header("Accept", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(body.toString())).build(),
                    HttpResponse.BodyHandlers.ofString());
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            return null;
        } catch (IOException | IllegalArgumentException error) {
            // Jamais le message de l'erreur : seule sa nature est journalisée.
            LOG.warnf("Twilio Verify call failed (%s)", error.getClass().getSimpleName());
            return null;
        }
    }

    /** Issue, statut HTTP et code d'erreur numérique de Twilio : ni numéro, ni code, ni corps de réponse. */
    private void log(String action, String outcome, HttpResponse<String> response) {
        if (response == null) {
            LOG.warnf("Twilio Verify %s: %s (no answer)", action, outcome);
        } else {
            LOG.warnf("Twilio Verify %s: %s (HTTP %d, code %d)", action, outcome, response.statusCode(),
                    errorCode(response.body()));
        }
    }
}
