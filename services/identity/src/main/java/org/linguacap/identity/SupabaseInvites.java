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
import java.time.OffsetDateTime;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.linguacap.common.HttpError;

/**
 * Appels d'administration à Supabase avec la clé secrète, détenue par Identités seulement : liens d'activation,
 * suppression d'un utilisateur Auth et effacement d'objets Storage aux chemins listés par Médias (EVO-049). Aucune
 * adresse n'est journalisée ni placée dans une URL : elles ne voyagent que dans le corps des requêtes.
 * <p>
 * Liens d'activation : quand Resend est configuré, Supabase prépare le lien sans l'envoyer (generate_link, hors de la
 * limite horaire d'e-mails de Supabase Auth, qui bloquait les invitations au-delà de quelques envois) et
 * {@link Mailer#sendLink} l'achemine. Sans Resend, ou s'il refuse le message, Supabase Auth envoie lui-même le lien
 * par son SMTP (/invite, /recover).
 */
@ApplicationScoped
class SupabaseInvites {
    private static final Logger LOG = Logger.getLogger(SupabaseInvites.class);
    /** Objets effacés par requête Storage (lots de 100, §5.4). */
    static final int STORAGE_BATCH = 100;
    private final HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(4)).build();

    /** Raison de l'envoi : choisit le texte du message. */
    enum Purpose {
        INVITATION(Mailer.Kind.INVITATION, true), SIGNUP(Mailer.Kind.SIGNUP_CONFIRMATION, false),
        FOLLOWER(Mailer.Kind.FOLLOWER_INVITATION, true),
        /** Relance d'un parent invité par un élève de moins de 15 ans qui n'a pas encore de suiveur (EVO-102). */
        FOLLOWER_REMINDER(Mailer.Kind.FOLLOWER_REMINDER, true),
        /** Professeur invité par le principal d'une école, à une adresse inconnue (EVO-104). */
        SCHOOL_TEACHER(Mailer.Kind.SCHOOL_TEACHER_ACCOUNT, true);

        final Mailer.Kind kind;
        /** Le nom saisi par l'inviteur salue la personne ; jamais celui d'une inscription publique (adresse non vérifiée). */
        final boolean greetByName;

        Purpose(Mailer.Kind kind, boolean greetByName) {
            this.kind = kind;
            this.greetByName = greetByName;
        }
    }

    /** Lien préparé par Supabase : compte Auth et adresse du lien (jamais journalisée). */
    record Link(UUID userId, String url) {}

    @Inject ObjectMapper json;
    @Inject Mailer mailer;
    @ConfigProperty(name = "lingua.supabase.url") Optional<String> supabaseUrl;
    @ConfigProperty(name = "lingua.supabase.admin-key") Optional<String> adminKey;
    @ConfigProperty(name = "lingua.site-url") Optional<String> siteUrl;

    void requireConfigured() {
        if (!configured() || siteUrl.filter(value -> !value.isBlank()).isEmpty()) {
            throw HttpError.unavailable("L’envoi d’invitations Supabase reste à configurer.");
        }
    }

    /** Adresse et clé d'administration présentes (suppression d'utilisateurs, Storage). */
    boolean configured() {
        return supabaseUrl.filter(value -> !value.isBlank()).isPresent()
                && adminKey.filter(value -> !value.isBlank()).isPresent();
    }

    /**
     * Envoie le lien d'activation et renvoie l'identifiant Auth du compte.
     * Si la personne a déjà validé son adresse (lien ouvert, invitation ensuite annulée ou expirée),
     * Supabase refuse une nouvelle invitation : un lien de choix du mot de passe la remplace.
     */
    UUID send(String email, String displayName, UUID knownUserId) {
        return send(email, displayName, knownUserId, Map.of());
    }

    /** brand (EVO-117) : image de l'école de l'invitation (school, schoolLogo, schoolColor), vide sinon. */
    UUID send(String email, String displayName, UUID knownUserId, Map<String, String> brand) {
        UUID userId = deliver(email, displayName, knownUserId, Purpose.INVITATION, false, brand);
        if (userId == null) {
            throw HttpError.conflict("Cette adresse a déjà un compte d’authentification : la personne peut se "
                    + "connecter, ou choisir un mot de passe avec « Mot de passe oublié ».");
        }
        return userId;
    }

    /**
     * Lien d'activation d'une inscription publique (EVO-016). Renvoie null, sans rien envoyer, si l'adresse a déjà un
     * compte d'authentification inconnu de LinguaKlar : la demande est alors abandonnée en silence (aucune
     * énumération des comptes). 409 si la limite d'envoi est atteinte, 503 si Supabase est indisponible.
     */
    UUID sendSignup(String email, String displayName, UUID knownUserId, boolean immediate) {
        return deliver(email, displayName, knownUserId, Purpose.SIGNUP, immediate);
    }

    /**
     * Renvoie un lien encore valable à la demande du formulaire d'inscription (EVO-094) : celui d'une inscription pas
     * encore confirmée (signup) ou d'une invitation en cours. Mêmes réponses que {@link #sendSignup}.
     */
    UUID sendAgain(String email, String displayName, UUID knownUserId, boolean signup, boolean immediate) {
        return deliver(email, displayName, knownUserId, signup ? Purpose.SIGNUP : Purpose.INVITATION, signup && immediate);
    }

    /** Lien d'activation d'un suiveur invité par un élève : mêmes règles que {@link #sendSignup}. */
    UUID sendFollower(String email, String displayName, UUID knownUserId) {
        return deliver(email, displayName, knownUserId, Purpose.FOLLOWER, false);
    }

    /**
     * Relance d'un parent invité qui n'a pas encore activé son compte (EVO-102) : lien d'activation neuf et échéance de
     * l'élève ; mêmes règles que {@link #sendFollower}.
     */
    UUID sendFollowerReminder(String email, String displayName, UUID knownUserId, OffsetDateTime deadline) {
        return deliver(email, displayName, knownUserId, Purpose.FOLLOWER_REMINDER, false,
                Map.of("deadline", Mailer.frenchDate(deadline)));
    }

    /**
     * Lien d'activation d'un professeur invité par le principal d'une école (EVO-104) : le message nomme l'école ;
     * mêmes réponses que {@link #send} (409 si l'adresse a déjà un compte d'authentification inconnu de LinguaKlar).
     */
    UUID sendSchoolTeacher(String email, String displayName, UUID knownUserId, String schoolName) {
        return sendSchoolTeacher(email, displayName, knownUserId, Map.of("school", schoolName == null ? "" : schoolName));
    }

    /** brand (EVO-117) : nom, logo et couleur de l'école, pour un message à son image. */
    UUID sendSchoolTeacher(String email, String displayName, UUID knownUserId, Map<String, String> brand) {
        UUID userId = deliver(email, displayName, knownUserId, Purpose.SCHOOL_TEACHER, false, brand);
        if (userId == null) {
            throw HttpError.conflict("Cette adresse a déjà un compte d’authentification : la personne peut se "
                    + "connecter, ou choisir un mot de passe avec « Mot de passe oublié ».");
        }
        return userId;
    }

    /** immediate : inscription à accès immédiat (EVO-095), le message de confirmation l'annonce. */
    private UUID deliver(String email, String displayName, UUID knownUserId, Purpose purpose, boolean immediate) {
        return deliver(email, displayName, knownUserId, purpose, immediate, Map.of());
    }

    /** extra : paramètres propres au message (échéance d'une relance). */
    private UUID deliver(String email, String displayName, UUID knownUserId, Purpose purpose, boolean immediate,
                         Map<String, String> extra) {
        if (mailer != null && mailer.ready()) {
            try {
                return deliverByMail(email, displayName, knownUserId, purpose, immediate, extra);
            } catch (MailRefused refused) {
                LOG.warnf("Auth link email %s not delivered through Resend: Supabase Auth sends it instead",
                        refused.kind.code);
            }
        }
        return deliverBySupabase(email, displayName, knownUserId);
    }

    /**
     * Le lien préparé par Supabase est envoyé par Resend. MailRefused (Supabase Auth envoie alors lui-même) si Resend
     * refuse le message ou si generate_link répond autrement qu'attendu.
     */
    private UUID deliverByMail(String email, String displayName, UUID knownUserId, Purpose purpose, boolean immediate,
                               Map<String, String> extra) {
        HttpResponse<String> response = call("POST", "/auth/v1/admin/generate_link", Map.of("type", "invite",
                "email", email, "data", Map.of("display_name", displayName), "redirect_to", siteUrl.orElseThrow()), false);
        String name = purpose.greetByName ? displayName : null;
        if (response.statusCode() / 100 == 2) {
            Link link = expected(link(response), purpose.kind);
            mail(purpose.kind, email, name, link.url(), immediate, extra);
            return link.userId();
        }
        String code = errorCode(response);
        if ("email_exists".equals(code) || "user_already_exists".equals(code)) {
            if (knownUserId == null) return null;
            HttpResponse<String> recovery = call("POST", "/auth/v1/admin/generate_link",
                    Map.of("type", "recovery", "email", email, "redirect_to", siteUrl.orElseThrow()), false);
            if (recovery.statusCode() / 100 != 2) {
                LOG.warnf("Supabase generate_link (recovery) returned HTTP %d (%s)", recovery.statusCode(),
                        errorCode(recovery));
                throw new MailRefused(Mailer.Kind.PASSWORD_SETUP);
            }
            mail(Mailer.Kind.PASSWORD_SETUP, email, name, expected(link(recovery), Mailer.Kind.PASSWORD_SETUP).url(), false,
                    Map.of());
            return knownUserId;
        }
        LOG.warnf("Supabase generate_link returned HTTP %d (%s)", response.statusCode(), code);
        throw new MailRefused(purpose.kind);
    }

    private static Link expected(Link link, Mailer.Kind kind) {
        if (link == null) throw new MailRefused(kind);
        return link;
    }

    private void mail(Mailer.Kind kind, String email, String name, String url, boolean immediate,
                      Map<String, String> extra) {
        Map<String, String> params = new HashMap<>(extra);
        params.put("link", url);
        if (name != null) params.put("name", name);
        if (immediate) params.put("immediate", "true");
        if (!mailer.sendLink(kind, email, params)) throw new MailRefused(kind);
    }

    /** Le lien n'est pas parti par Resend : l'envoi repasse par Supabase Auth. */
    static final class MailRefused extends RuntimeException {
        final Mailer.Kind kind;

        MailRefused(Mailer.Kind kind) {
            super(null, null, false, false);
            this.kind = kind;
        }
    }

    /** Réponse de generate_link : identifiant du compte et action_link, à la racine ou sous user/properties ; null sinon. */
    Link link(HttpResponse<String> response) {
        try {
            JsonNode body = json.readTree(response.body());
            String id = body.path("id").asText(body.path("user").path("id").asText(""));
            String url = body.path("action_link").asText(body.path("properties").path("action_link").asText(""));
            if (!url.startsWith("http")) throw new IllegalArgumentException("action_link");
            return new Link(UUID.fromString(id), url);
        } catch (IOException | IllegalArgumentException error) {
            LOG.warnf("Supabase generate_link answer not understood (%s)", error.getClass().getSimpleName());
            return null;
        }
    }

    /** Envoi par Supabase Auth lui-même (SMTP du projet), soumis à sa limite horaire d'e-mails. */
    private UUID deliverBySupabase(String email, String displayName, UUID knownUserId) {
        HttpResponse<String> response = call("POST", "/auth/v1/invite",
                Map.of("email", email, "data", Map.of("display_name", displayName)), true);
        if (response.statusCode() / 100 == 2) {
            try {
                return UUID.fromString(json.readTree(response.body()).path("id").asText());
            } catch (IOException | IllegalArgumentException error) {
                throw HttpError.unavailable("L’envoi de l’invitation n’a pas abouti. Réessaie plus tard.");
            }
        }
        String code = errorCode(response);
        if ("email_exists".equals(code) || "user_already_exists".equals(code)) {
            if (knownUserId == null) return null;
            HttpResponse<String> recovery = call("POST", "/auth/v1/recover", Map.of("email", email), true);
            if (recovery.statusCode() / 100 == 2) return knownUserId;
            throw failure(recovery, errorCode(recovery));
        }
        throw failure(response, code);
    }

    /**
     * Supprime l'utilisateur Supabase Auth (adresse, mot de passe, sessions, métadonnées). Un utilisateur déjà absent
     * compte comme supprimé : l'opération est rejouable.
     */
    void deleteUser(UUID userId) {
        requireAdmin();
        HttpResponse<String> response = call("DELETE", "/auth/v1/admin/users/" + userId, null, false);
        int status = response.statusCode();
        if (status / 100 == 2 || status == 404) return;
        LOG.warnf("Supabase Auth user deletion returned HTTP %d (%s)", status, errorCode(response));
        throw HttpError.unavailable("La suppression du compte d’authentification n’a pas abouti.");
    }

    /**
     * Efface des objets d'un espace Storage par lots de 100 (DELETE /storage/v1/object/{bucket}) et renvoie le nombre
     * d'objets effacés. Un objet ou un espace déjà absent n'est pas une erreur.
     */
    int deleteObjects(String bucket, List<String> paths) {
        requireAdmin();
        int deleted = 0;
        for (int from = 0; from < paths.size(); from += STORAGE_BATCH) {
            List<String> batch = paths.subList(from, Math.min(paths.size(), from + STORAGE_BATCH));
            HttpResponse<String> response = call("DELETE", "/storage/v1/object/" + bucket,
                    Map.of("prefixes", batch), false);
            if (response.statusCode() / 100 == 2) {
                deleted += countArray(response.body());
                continue;
            }
            if (missingBucket(response)) return deleted;
            LOG.warnf("Supabase Storage deletion in %s returned HTTP %d", bucket, response.statusCode());
            throw HttpError.unavailable("L’effacement des fichiers n’a pas abouti.");
        }
        return deleted;
    }

    private void requireAdmin() {
        if (!configured()) throw HttpError.unavailable("L’accès d’administration à Supabase reste à configurer.");
    }

    /** Requête d'administration ; withRedirect ajoute le retour vers la page d'activation (liens Auth). */
    private HttpResponse<String> call(String method, String path, Object body, boolean withRedirect) {
        String base = supabaseUrl.orElseThrow().replaceAll("/+$", "");
        String key = adminKey.orElseThrow();
        String query = withRedirect
                ? "?redirect_to=" + URLEncoder.encode(siteUrl.orElseThrow(), StandardCharsets.UTF_8) : "";
        try {
            HttpRequest.Builder request = HttpRequest.newBuilder(URI.create(base + path + query))
                    .timeout(Duration.ofSeconds(10))
                    .header("apikey", key)
                    .header("Accept", "application/json");
            if (!key.startsWith("sb_secret_")) {
                request.header("Authorization", "Bearer " + key);
            }
            if (body == null) {
                request.method(method, HttpRequest.BodyPublishers.noBody());
            } else {
                request.header("Content-Type", "application/json")
                        .method(method, HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body)));
            }
            return client.send(request.build(), HttpResponse.BodyHandlers.ofString());
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            throw HttpError.unavailable("L’appel à Supabase a été interrompu.");
        } catch (IOException | IllegalArgumentException error) {
            LOG.warnf("Supabase request %s %s failed (%s)", method, pathFamily(path), error.getClass().getSimpleName());
            throw HttpError.unavailable("L’envoi de l’invitation n’a pas abouti. Réessaie plus tard.");
        }
    }

    /** Chemin journalisé sans identifiant (famille de la route seulement). */
    private static String pathFamily(String path) {
        return path.replaceAll("[0-9a-fA-F]{8}-[0-9a-fA-F-]{27}", "{id}");
    }

    private boolean missingBucket(HttpResponse<String> response) {
        if (response.statusCode() == 404) return true;
        if (response.statusCode() != 400) return false;
        try {
            JsonNode error = json.readTree(response.body());
            return "Bucket not found".equalsIgnoreCase(error.path("error").asText(""))
                    || "Bucket not found".equalsIgnoreCase(error.path("message").asText(""));
        } catch (IOException error) {
            return false;
        }
    }

    private int countArray(String body) {
        try {
            JsonNode deleted = json.readTree(body);
            return deleted.isArray() ? deleted.size() : 0;
        } catch (IOException error) {
            return 0;
        }
    }

    private String errorCode(HttpResponse<String> response) {
        try {
            JsonNode error = json.readTree(response.body());
            return error.path("error_code").asText(error.path("code").asText(""));
        } catch (IOException error) {
            return "";
        }
    }

    private RuntimeException failure(HttpResponse<String> response, String code) {
        LOG.warnf("Supabase Auth email request returned HTTP %d (%s)", response.statusCode(), code);
        if (response.statusCode() == 429 || code.startsWith("over_email_send_rate_limit")) {
            // Limite d'envoi de Supabase Auth : celle de tout le projet par heure, ou celle d'une adresse par minute.
            return HttpError.conflict("Trop d’e-mails ont été envoyés en peu de temps : l’invitation est enregistrée, "
                    + "renvoyez-la dans quelques minutes.");
        }
        return HttpError.unavailable("L’envoi de l’invitation n’a pas abouti. Réessaie plus tard.");
    }
}
