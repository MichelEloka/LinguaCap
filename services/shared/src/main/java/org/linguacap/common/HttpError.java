package org.linguacap.common;

import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import java.util.LinkedHashMap;
import java.util.Map;

public final class HttpError {
    /** Code d'erreur d'un compte dont l'accès est restreint (vague 3 : inscription en attente, suppression programmée). */
    public static final String ACCOUNT_RESTRICTED = "ACCOUNT_RESTRICTED";
    /**
     * Code d'erreur d'une session reconnue (adresse vérifiée) qui n'a pas encore de compte LinguaKarl (EVO-097, première
     * connexion avec Google) : l'interface propose de terminer l'inscription.
     */
    public static final String SIGNUP_REQUIRED = "SIGNUP_REQUIRED";
    private static final String ERROR_CODE = "[A-Z][A-Z_]{0,63}";
    private static final String ACCESS_STATE = "[a-z][a-z_]{0,39}";

    private HttpError() {}

    public static WebApplicationException badRequest(String message) { return create(400, "INVALID_INPUT", message); }
    public static WebApplicationException unauthorized(String message) { return create(401, "UNAUTHENTICATED", message); }
    public static WebApplicationException forbidden(String message) { return create(403, "FORBIDDEN", message); }
    public static WebApplicationException notFound(String message) { return create(404, "NOT_FOUND", message); }
    public static WebApplicationException conflict(String message) { return create(409, "CONFLICT", message); }
    /** Fichier ou contenu reçu mais refusé par les règles métier (type, taille, signature). */
    public static WebApplicationException unprocessable(String message) { return create(422, "INVALID_FILE", message); }
    public static WebApplicationException unavailable(String message) { return create(503, "UNAVAILABLE", message); }

    /**
     * Compte restreint (§2.1 du plan de la vague 3) : 403 {@code { code: "ACCOUNT_RESTRICTED", state, message }}, où
     * {@code state} est l'état d'accès du compte ({@code pending_approval}, {@code deletion_scheduled}, puis d'autres
     * états plus tard). Utilisé par la garde de la passerelle et par la double garde d'Identités.
     *
     * <p>{@code code} est l'état d'accès (minuscules, par exemple {@code "pending_approval"}). Une valeur de la forme d'un
     * code d'erreur (majuscules, par exemple {@code "ACCOUNT_RESTRICTED"}) est prise comme code de l'erreur, sans état ;
     * toute autre valeur (vide, null, forme inconnue) donne {@code ACCOUNT_RESTRICTED} sans état. Le statut reste 403.
     */
    public static WebApplicationException restricted(String code, String message) {
        Map<String, Object> body = new LinkedHashMap<>();
        if (code != null && code.matches(ERROR_CODE)) {
            body.put("code", code);
        } else {
            body.put("code", ACCOUNT_RESTRICTED);
            if (code != null && code.matches(ACCESS_STATE)) body.put("state", code);
        }
        body.put("message", message);
        return build(403, body);
    }

    /** 403 {@code { code: "SIGNUP_REQUIRED", message }} : session reconnue, inscription à terminer. */
    public static WebApplicationException signupRequired(String message) {
        return create(403, SIGNUP_REQUIRED, message);
    }

    private static WebApplicationException create(int status, String code, String message) {
        return build(status, Map.of("code", code, "message", message));
    }

    private static WebApplicationException build(int status, Map<String, Object> body) {
        return new WebApplicationException(Response.status(status)
                .type(MediaType.APPLICATION_JSON_TYPE)
                .header("Cache-Control", "no-store")
                .entity(body).build());
    }
}
