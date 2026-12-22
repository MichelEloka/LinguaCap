package org.linguacap.identity;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.time.Duration;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;

/**
 * Courriels transactionnels d'Identités (Q1), envoyés par l'API HTTP de Resend : inscription validée, inscription
 * refusée, inscription demandée avec l'adresse d'un compte existant, suppression programmée, suppression effectuée.
 * Aucun contenu marketing.
 * <p>
 * Un message par genre, par compte et par jour au plus ; journal identity.mail_log sans adresse ni contenu (genre,
 * date, identifiant du fournisseur), effacé avec le compte. Sans RESEND_API_KEY, rien ne part : une ligne de journal
 * sans donnée personnelle le signale. Aucune adresse n'est écrite dans un journal ni dans une URL. Un échec d'envoi
 * n'interrompt jamais l'action qui l'a déclenché.
 * <p>
 * Liens d'authentification (invitation, confirmation d'inscription, invitation de suiveur, choix du mot de passe) :
 * Supabase prépare le lien sans l'envoyer et {@link #sendLink} l'achemine, ce qui libère les invitations de la limite
 * horaire d'e-mails de Supabase Auth. Ni journal (le compte n'existe pas encore) ni limite par jour : chaque envoi
 * porte un lien neuf. Le lien n'est jamais journalisé.
 */
@ApplicationScoped
class Mailer {
    private static final Logger LOG = Logger.getLogger(Mailer.class);
    static final String ENDPOINT = "https://api.resend.com/emails";
    private static final ZoneId PARIS = ZoneId.of("Europe/Paris");

    enum Kind {
        SIGNUP_APPROVED("signup_approved"), SIGNUP_REJECTED("signup_rejected"),
        DELETION_SCHEDULED("deletion_scheduled"), DELETION_DONE("deletion_done"),
        INVITATION("invitation"), SIGNUP_CONFIRMATION("signup_confirmation"),
        FOLLOWER_INVITATION("follower_invitation"), PASSWORD_SETUP("password_setup"),
        /** Inscription demandée avec l'adresse d'un compte existant (EVO-094) : rappel, sans rien changer au compte. */
        SIGNUP_KNOWN_ACCOUNT("signup_known_account"),
        /**
         * EVO-102 : rappel à l'élève de moins de 15 ans sans suiveur accepté (params deadline, daysLeft), au professeur
         * référent (mêmes params), et relance par lien d'activation du parent invité (params link, name, deadline).
         */
        MINOR_REMINDER("minor_reminder"), MINOR_REMINDER_TEACHER("minor_reminder_teacher"),
        FOLLOWER_REMINDER("follower_reminder"),
        /**
         * EVO-104 : professeur invité par le principal d'une école — lien d'activation d'une adresse inconnue (params
         * link, name, school), invitation d'un professeur inscrit (params school, principal), rappel à J+3 et J+7
         * (params school, expiresAt).
         */
        SCHOOL_TEACHER_ACCOUNT("school_teacher_account"), SCHOOL_TEACHER_INVITATION("school_teacher_invitation"),
        SCHOOL_TEACHER_REMINDER("school_teacher_reminder"),
        /** EVO-108 : certificat LinguaKarl délivré à la réussite de l'examen de passage (params level, code). */
        CERTIFICATE_ISSUED("certificate_issued"),
        /** EVO-134 : compte invité validé (params role) ou refusé (params message) par l'administration. */
        INVITED_ACCOUNT_APPROVED("invited_account_approved"), INVITED_ACCOUNT_REJECTED("invited_account_rejected");

        final String code;

        Kind(String code) {
            this.code = code;
        }
    }

    /** Message composé : objet, texte brut et HTML. */
    record Message(String subject, String text, String html) {}

    private final HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(4)).build();

    @Inject Database db;
    @Inject ObjectMapper json;
    @ConfigProperty(name = "lingua.mail.resend-key") Optional<String> resendKey;
    @ConfigProperty(name = "lingua.mail.from") Optional<String> from;
    @ConfigProperty(name = "lingua.site-url") Optional<String> siteUrl;

    /**
     * Envoie un message au titulaire d'un compte ; params : role (validation), message (refus), scheduledFor et
     * requestedBy (suppression programmée). recordLog faux pour le dernier message d'un compte effacé (le journal
     * a déjà été effacé avec lui). Renvoie vrai si Resend a accepté le message.
     */
    boolean send(Kind kind, UUID userId, String email, Map<String, String> params, boolean recordLog) {
        try {
            if (!validAddress(email)) return false;
            if (!ready()) {
                LOG.infof("Transactional mail %s not sent: RESEND_API_KEY is not configured", kind.code);
                return false;
            }
            if (recordLog && sentToday(userId, kind)) {
                LOG.infof("Transactional mail %s already sent today for this account", kind.code);
                return false;
            }
            Message message = compose(kind, params, appUrl(siteUrl.orElse("")));
            // Rejouer le même envoi le même jour ne crée pas de second message chez Resend.
            Sent sent = post(kind, email, message, kind.code + "/" + userId + "/" + LocalDate.now(PARIS));
            if (sent == null) return false;
            if (recordLog) log(userId, kind, sent.providerId());
            return true;
        } catch (RuntimeException error) {
            LOG.warnf("Transactional mail %s not sent (%s)", kind.code, error.getClass().getSimpleName());
            return false;
        }
    }

    /** Resend est configuré : les liens d'authentification partent par lui plutôt que par Supabase Auth. */
    boolean ready() {
        return !resendKey.orElse("").strip().isEmpty();
    }

    /**
     * Envoie un lien d'authentification préparé par Supabase (params : link, name facultatif). Ni journal ni limite par
     * jour ; renvoie vrai si Resend a accepté le message.
     */
    boolean sendLink(Kind kind, String email, Map<String, String> params) {
        try {
            if (!validAddress(email) || !ready()) return false;
            String link = params.get("link");
            if (link == null || !link.startsWith("http")) return false;
            return post(kind, email, compose(kind, params, appUrl(siteUrl.orElse(""))), null) != null;
        } catch (RuntimeException error) {
            LOG.warnf("Transactional mail %s not sent (%s)", kind.code, error.getClass().getSimpleName());
            return false;
        }
    }

    private record Sent(String providerId) {}

    private static boolean validAddress(String email) {
        return email != null && AccountRules.validEmail(AccountRules.normalizeEmail(email));
    }

    /** Appel à l'API de Resend ; null si le message n'est pas parti. */
    private Sent post(Kind kind, String email, Message message, String idempotencyKey) {
        try {
            Map<String, Object> body = Map.of("from", from.orElse("LinguaKarl <no-reply@notifications.emichfer.org>"),
                    "to", List.of(AccountRules.normalizeEmail(email)), "subject", message.subject(),
                    "text", message.text(), "html", message.html());
            HttpRequest.Builder request = HttpRequest.newBuilder(URI.create(ENDPOINT))
                    .timeout(Duration.ofSeconds(8))
                    .header("Authorization", "Bearer " + resendKey.orElse("").strip())
                    .header("Content-Type", "application/json")
                    .header("Accept", "application/json");
            if (idempotencyKey != null) request.header("Idempotency-Key", idempotencyKey);
            HttpResponse<String> response = client.send(
                    request.POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body))).build(),
                    HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() / 100 != 2) {
                LOG.warnf("Transactional mail %s refused by Resend (HTTP %d)", kind.code, response.statusCode());
                return null;
            }
            String providerId = providerId(response.body());
            LOG.infof("Transactional mail %s sent (%s)", kind.code, providerId == null ? "no id" : providerId);
            return new Sent(providerId);
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            return null;
        } catch (IOException error) {
            LOG.warnf("Transactional mail %s not sent (%s)", kind.code, error.getClass().getSimpleName());
            return null;
        }
    }

    /** Efface le journal des courriels de plus de 90 jours (traitement quotidien). */
    int purge() {
        return db.read("purge mail log", connection -> {
            try (PreparedStatement delete = connection.prepareStatement(
                    "delete from identity.mail_log where sent_at < now() - interval '90 days'")) {
                return delete.executeUpdate();
            }
        });
    }

    private boolean sentToday(UUID userId, Kind kind) {
        return db.read("read mail log", connection -> {
            try (PreparedStatement query = connection.prepareStatement("""
                    select 1 from identity.mail_log where user_id = ? and kind = ? and sent_at > now() - interval '1 day'
                    """)) {
                query.setObject(1, userId);
                query.setString(2, kind.code);
                try (ResultSet rows = query.executeQuery()) {
                    return rows.next();
                }
            }
        });
    }

    private void log(UUID userId, Kind kind, String providerId) {
        db.read("record mail", connection -> {
            try (PreparedStatement insert = connection.prepareStatement(
                    "insert into identity.mail_log (user_id, kind, provider_id) values (?, ?, ?)")) {
                insert.setObject(1, userId);
                insert.setString(2, kind.code);
                insert.setString(3, providerId);
                return insert.executeUpdate();
            }
        });
    }

    private String providerId(String body) {
        try {
            JsonNode id = json.readTree(body).path("id");
            String value = id.isTextual() ? id.asText() : null;
            return value != null && value.length() <= 120 && value.matches("[A-Za-z0-9_-]+") ? value : null;
        } catch (IOException error) {
            return null;
        }
    }

    /** Origine de l'application, déduite de l'adresse de la page d'activation (SITE_URL). */
    static String appUrl(String siteUrl) {
        try {
            URI uri = URI.create(siteUrl == null || siteUrl.isBlank() ? "http://localhost:5173" : siteUrl.strip());
            if (uri.getScheme() == null || uri.getRawAuthority() == null) return "https://linguakarl.emichfer.org";
            return uri.getScheme() + "://" + uri.getRawAuthority();
        } catch (IllegalArgumentException error) {
            return "https://linguakarl.emichfer.org";
        }
    }

    /** Date française d'une échéance, au fuseau de Paris (« 1er décembre 2026 », « 23 décembre 2026 »). */
    static String frenchDate(OffsetDateTime value) {
        LocalDate date = value.atZoneSameInstant(PARIS).toLocalDate();
        String day = date.getDayOfMonth() == 1 ? "1er" : String.valueOf(date.getDayOfMonth());
        return day + " " + date.format(DateTimeFormatter.ofPattern("MMMM yyyy", Locale.FRENCH));
    }

    /** Compose un message en français (texte et HTML, valeurs échappées). */
    static Message compose(Kind kind, Map<String, String> params, String appUrl) {
        List<String> paragraphs = new ArrayList<>();
        List<String> notes = new ArrayList<>();
        String subject;
        String action = null;
        String actionLabel = null;
        String linkNote = "Ce lien est personnel et ne sert qu’une fois.";
        switch (kind) {
            case INVITATION -> {
                String school = params.getOrDefault("school", "").strip();
                // EVO-117 : élève invité par un professeur dans son école, à l'image de l'école.
                subject = school.isEmpty() ? "Votre invitation à LinguaKarl" : "« " + school + " » vous invite sur LinguaKlar";
                paragraphs.add(school.isEmpty()
                        ? "Un compte LinguaKarl vous attend. Pour l’activer, confirmez votre adresse et choisissez "
                          + "votre mot de passe."
                        : "« " + school + " » vous invite à apprendre l’allemand sur LinguaKlar. Votre compte d’élève vous "
                          + "attend : pour l’activer, confirmez votre adresse et choisissez votre mot de passe.");
                action = params.get("link");
                actionLabel = "Activer mon compte";
                notes.add(linkNote + " S’il ne fonctionne plus, demandez à la personne qui vous a invité de vous "
                        + "renvoyer l’invitation.");
            }
            case FOLLOWER_INVITATION -> {
                subject = "Suivez les progrès d’un élève sur LinguaKarl";
                paragraphs.add("Un élève de LinguaKarl vous invite à suivre ses progrès en allemand. Pour accepter, "
                        + "activez votre compte en choisissant votre mot de passe.");
                action = params.get("link");
                actionLabel = "Activer mon compte";
                notes.add(linkNote + " S’il ne fonctionne plus, demandez à l’élève de vous renvoyer l’invitation.");
            }
            case SCHOOL_TEACHER_ACCOUNT -> {
                String school = params.getOrDefault("school", "");
                subject = school.isBlank() ? "Une école vous invite sur LinguaKarl"
                        : "« " + school + " » vous invite sur LinguaKarl";
                paragraphs.add((school.isBlank() ? "Le principal d’une école" : "Le principal de « " + school + " »")
                        + " vous invite à y enseigner l’allemand sur LinguaKlar. Votre compte de professeur vous attend : "
                        + "confirmez votre adresse et choisissez votre mot de passe ; vous ferez partie de l’école dès que "
                        + "l’équipe LinguaKlar aura validé votre compte.");
                action = params.get("link");
                actionLabel = "Activer mon compte";
                notes.add(linkNote + " S’il ne fonctionne plus, demandez au principal de l’école de vous renvoyer "
                        + "l’invitation.");
            }
            case SCHOOL_TEACHER_INVITATION -> {
                String school = params.getOrDefault("school", "");
                String principal = params.getOrDefault("principal", "");
                subject = school.isBlank() ? "Une école vous invite à la rejoindre"
                        : "« " + school + " » vous invite à la rejoindre";
                paragraphs.add((principal.isBlank() ? "Le principal" : principal + ", principal")
                        + (school.isBlank() ? " d’une école" : " de « " + school + " »")
                        + ", vous invite à rejoindre son école sur LinguaKarl.");
                paragraphs.add("Si vous acceptez, les élèves que vous accompagnez rejoindront l’école avec vous. "
                        + "L’invitation vaut 14 jours : répondez depuis votre espace, rubrique « Mon école ».");
                action = appUrl + "/espace/ecole";
                actionLabel = "Voir l’invitation";
            }
            case SCHOOL_TEACHER_REMINDER -> {
                String school = params.getOrDefault("school", "");
                String expires = params.getOrDefault("expiresAt", "");
                subject = school.isBlank() ? "Rappel : une école attend votre réponse"
                        : "Rappel : « " + school + " » attend votre réponse";
                paragraphs.add((school.isBlank() ? "Une école" : "« " + school + " »")
                        + " vous a invité à la rejoindre sur LinguaKarl et attend votre réponse.");
                paragraphs.add(expires.isBlank() ? "Acceptez ou refusez l’invitation depuis votre espace."
                        : "L’invitation vaut jusqu’au " + expires + " : acceptez-la ou refusez-la depuis votre espace.");
                action = appUrl + "/espace/ecole";
                actionLabel = "Voir l’invitation";
            }
            case CERTIFICATE_ISSUED -> {
                String level = params.getOrDefault("level", "");
                String code = params.getOrDefault("code", "");
                subject = level.isBlank() ? "Votre certificat LinguaKarl est délivré"
                        : "Votre certificat LinguaKarl " + level + " est délivré";
                paragraphs.add(level.isBlank() ? "Bravo : vous avez réussi l’examen de passage sur LinguaKarl."
                        : "Bravo : vous avez réussi l’examen de passage du niveau " + level + " sur LinguaKarl.");
                paragraphs.add((code.isBlank() ? "Votre certificat" : "Votre certificat porte le code " + code + " :")
                        + " toute personne peut le vérifier sur la page publique des certificats LinguaKarl. Vous pouvez "
                        + "aussi l’imprimer ou le télécharger depuis votre profil.");
                action = code.isBlank() ? appUrl + "/espace/profil?onglet=certificats" : appUrl + "/certificat/" + code;
                actionLabel = "Voir mon certificat";
            }
            case FOLLOWER_REMINDER -> {
                subject = "Rappel : un élève attend votre accord sur LinguaKarl";
                paragraphs.add("Un élève de moins de 15 ans vous a invité à suivre ses progrès en allemand sur LinguaKarl. "
                        + "Pour garder son compte, il a besoin qu’un parent ou un tuteur accepte de le suivre.");
                String deadline = params.getOrDefault("deadline", "");
                paragraphs.add(deadline.isBlank()
                        ? "Sans suiveur, son compte sera supprimé à l’échéance."
                        : "Sans suiveur d’ici le " + deadline + ", son compte sera supprimé.");
                paragraphs.add("Activez votre compte en choisissant votre mot de passe, puis acceptez l’invitation.");
                action = params.get("link");
                actionLabel = "Activer mon compte";
                notes.add(linkNote + " Vous ne connaissez pas cet élève ? Ignorez ce message.");
            }
            case MINOR_REMINDER -> {
                subject = "Votre compte LinguaKarl a besoin d’un suiveur";
                String deadline = params.getOrDefault("deadline", "");
                paragraphs.add("Comme vous avez moins de 15 ans, un parent ou un tuteur doit accepter de suivre vos "
                        + "progrès sur LinguaKarl.");
                paragraphs.add(deadline.isBlank()
                        ? "Sans suiveur à l’échéance, votre compte sera supprimé."
                        : "Sans suiveur d’ici le " + deadline + ", votre compte sera supprimé.");
                paragraphs.add("Invitez-le depuis « Mes suiveurs », ou demandez-lui d’accepter l’invitation qu’il a "
                        + "reçue.");
                action = appUrl + "/espace";
                actionLabel = "Ouvrir mon espace";
            }
            case MINOR_REMINDER_TEACHER -> {
                subject = "Un de vos élèves n’a pas encore de suiveur";
                String deadline = params.getOrDefault("deadline", "");
                paragraphs.add("Un élève de moins de 15 ans que vous accompagnez n’a pas encore de parent ou de tuteur "
                        + "qui suit ses progrès sur LinguaKarl.");
                paragraphs.add(deadline.isBlank()
                        ? "Sans suiveur à l’échéance, son compte sera supprimé."
                        : "Sans suiveur d’ici le " + deadline + ", son compte sera supprimé.");
                paragraphs.add("Vous pouvez inviter un suiveur depuis sa fiche.");
                action = appUrl + "/espace";
                actionLabel = "Ouvrir mon espace";
            }
            case SIGNUP_CONFIRMATION -> {
                subject = "Confirmez votre adresse pour LinguaKarl";
                // Accès immédiat (EVO-095) : l'espace s'ouvre dès l'adresse confirmée, sans attendre l'équipe.
                paragraphs.add("true".equals(params.get("immediate"))
                        ? "Merci pour votre inscription à LinguaKarl. Confirmez votre adresse et choisissez votre mot "
                          + "de passe : votre espace s’ouvre aussitôt."
                        : "Merci pour votre demande d’inscription à LinguaKarl. Confirmez votre adresse et "
                          + "choisissez votre mot de passe : l’équipe examinera ensuite votre demande.");
                action = params.get("link");
                actionLabel = "Confirmer mon adresse";
                notes.add(linkNote + " Vous n’êtes pas à l’origine de cette demande ? Ignorez ce message : sans "
                        + "confirmation, elle sera effacée.");
            }
            case PASSWORD_SETUP -> {
                subject = "Votre accès à LinguaKarl";
                paragraphs.add("Votre adresse a déjà un compte LinguaKarl. Pour y accéder, choisissez votre mot de passe "
                        + "avec le bouton ci-dessous.");
                action = params.get("link");
                actionLabel = "Choisir mon mot de passe";
                notes.add(linkNote);
            }
            case SIGNUP_KNOWN_ACCOUNT -> {
                subject = "Vous avez déjà un compte LinguaKarl";
                paragraphs.add("Une inscription à LinguaKarl vient d’être demandée avec votre adresse. Vous avez déjà "
                        + "un compte : il suffit de vous connecter.");
                paragraphs.add("Mot de passe oublié ? Sur la page de connexion, choisissez « Mot de passe oublié » "
                        + "pour en créer un nouveau.");
                action = appUrl + "/connexion";
                actionLabel = "Me connecter";
                notes.add("Vous n’êtes pas à l’origine de cette demande ? Ignorez ce message : rien n’a changé sur "
                        + "votre compte.");
            }
            case SIGNUP_APPROVED -> {
                subject = "Votre compte LinguaKarl est ouvert";
                paragraphs.add("Bonne nouvelle : l’équipe LinguaKarl a validé votre demande d’inscription. Votre compte est ouvert.");
                paragraphs.add("teacher".equals(params.get("role"))
                        ? "Connectez-vous avec l’adresse et le mot de passe choisis lors de l’inscription : un court "
                          + "questionnaire d’accueil prépare votre espace professeur."
                        : "Connectez-vous avec l’adresse et le mot de passe choisis lors de l’inscription : votre parcours "
                          + "commence par le choix de votre objectif.");
                action = appUrl + "/connexion";
                actionLabel = "Me connecter";
            }
            case INVITED_ACCOUNT_APPROVED -> {
                subject = "Votre compte LinguaKlar est ouvert";
                paragraphs.add("Bonne nouvelle : l’équipe LinguaKlar a validé le compte créé par votre invitation. "
                        + "Votre espace est ouvert.");
                paragraphs.add(switch (params.getOrDefault("role", "")) {
                    case "teacher" -> "Connectez-vous avec l’adresse et le mot de passe choisis : un court questionnaire "
                            + "d’accueil prépare votre espace professeur.";
                    case "follower" -> "Connectez-vous avec l’adresse et le mot de passe choisis, puis acceptez de suivre "
                            + "l’élève qui vous a invité.";
                    default -> "Connectez-vous avec l’adresse et le mot de passe choisis : votre parcours commence par "
                            + "le choix de votre objectif.";
                });
                action = appUrl + "/connexion";
                actionLabel = "Me connecter";
            }
            case INVITED_ACCOUNT_REJECTED -> {
                subject = "Votre compte LinguaKlar n’a pas été validé";
                paragraphs.add("Vous aviez été invité sur LinguaKlar. L’équipe a étudié le compte créé par cette "
                        + "invitation et ne peut pas l’ouvrir.");
                String message = params.get("message");
                if (message != null && !message.isBlank()) {
                    paragraphs.add("Message de l’équipe : « " + message.strip() + " »");
                }
                paragraphs.add("Les informations de ce compte ont été effacées. La personne qui vous a invité en est "
                        + "informée.");
            }
            case SIGNUP_REJECTED -> {
                subject = "Votre demande d’inscription à LinguaKarl";
                paragraphs.add("Nous avons étudié votre demande d’inscription à LinguaKarl et ne pouvons pas y donner suite.");
                String message = params.get("message");
                if (message != null && !message.isBlank()) {
                    paragraphs.add("Message de l’équipe : « " + message.strip() + " »");
                }
                paragraphs.add("Les informations de votre demande ont été effacées, ainsi que le compte créé pour vérifier "
                        + "votre adresse.");
            }
            case DELETION_SCHEDULED -> {
                subject = "Suppression de votre compte LinguaKarl programmée";
                String date = params.getOrDefault("scheduledFor", "");
                boolean self = !"admin".equals(params.get("requestedBy"));
                paragraphs.add(self
                        ? "La suppression de votre compte LinguaKarl est programmée pour le " + date + "."
                        : "L’administration de LinguaKarl a programmé la suppression de votre compte pour le " + date + ".");
                paragraphs.add("À cette date, votre profil, vos messages, vos réponses, vos enregistrements et vos fichiers "
                        + "seront effacés. Seules des statistiques anonymes seront conservées.");
                if (self) {
                    paragraphs.add("Vous avez changé d’avis, ou vous n’êtes pas à l’origine de cette demande ? Connectez-vous "
                            + "avant cette date et choisissez « Annuler la suppression ».");
                    action = appUrl + "/espace";
                    actionLabel = "Annuler la suppression";
                } else {
                    paragraphs.add("Pour toute question, contactez l’administration de LinguaKarl avant cette date.");
                }
            }
            case DELETION_DONE -> {
                subject = "Votre compte LinguaKarl a été supprimé";
                paragraphs.add("Votre compte LinguaKarl a été supprimé : votre profil, vos messages, vos réponses, vos "
                        + "enregistrements et vos fichiers ont été effacés. Seules des statistiques anonymes, qui ne "
                        + "permettent plus de vous identifier, sont conservées.");
                paragraphs.add("Ce message est le dernier que vous recevrez de LinguaKarl : votre adresse n’est pas conservée.");
            }
            default -> throw new IllegalArgumentException(kind.code);
        }
        String footer = "Ce message vous est envoyé par LinguaKarl à la suite d’une action sur votre compte. "
                + "Merci de ne pas y répondre.";
        String name = params.get("name") == null ? "" : params.get("name").strip();
        String greeting = name.isEmpty() || name.length() > 80 ? "Bonjour," : "Bonjour " + name + ",";
        StringBuilder text = new StringBuilder(greeting).append("\n\n");
        for (String paragraph : paragraphs) text.append(paragraph).append("\n\n");
        if (action != null) text.append(actionLabel).append(" : ").append(action).append("\n\n");
        for (String note : notes) text.append(note).append("\n\n");
        text.append("L’équipe LinguaKarl\n\n—\n").append(footer).append('\n');
        // EVO-117 : invitation d'une école, à son image (logo ou nom, « avec LinguaKlar », couleur de l'école).
        SchoolBrand brand = SchoolBrand.of(kind, params);
        if (brand != null) text.insert(0, "« " + brand.name() + " » avec LinguaKlar\n\n");

        // Charte « Cahier » : papier, encre, accent vert sapin ; le logo complet en tête (texte de secours « LinguaKarl »).
        StringBuilder html = new StringBuilder("""
                <!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>""")
                .append(escape(subject)).append("""
                </title></head><body style="margin:0;padding:24px;background:#f4f2ec;font-family:Arial,Helvetica,sans-serif;\
                color:#1d1c1a"><div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2ded4;\
                border-radius:8px;padding:28px">""");
        if (brand != null) {
            html.append(brand.header(appUrl));
        } else {
            html.append("<p style=\"margin:0 0 22px\"><img src=\"").append(escape(appUrl)).append("""
                    /brand/linguakarl-wordmark.png" alt="LinguaKarl" width="140" height="35" style="display:block;border:0;\
                    font-size:18px;font-weight:bold;color:#1d1c1a"></p>""");
        }
        html.append("<p style=\"margin:0 0 14px\">").append(escape(greeting)).append("</p>");
        for (String paragraph : paragraphs) {
            html.append("<p style=\"margin:0 0 14px;line-height:1.5\">").append(escape(paragraph).replace("\n", "<br>"))
                    .append("</p>");
        }
        if (action != null) {
            html.append("<p style=\"margin:22px 0\"><a href=\"").append(escape(action))
                    .append("\" style=\"display:inline-block;background:").append(brand == null ? "#1f5b47" : brand.accent())
                    .append(";color:#ffffff;text-decoration:none;"
                            + "padding:12px 20px;border-radius:6px;font-weight:bold\">").append(escape(actionLabel))
                    .append("</a></p>");
        }
        for (String note : notes) {
            html.append("<p style=\"margin:0 0 14px;line-height:1.5;font-size:14px;color:#6b675e\">")
                    .append(escape(note)).append("</p>");
        }
        html.append("<p style=\"margin:0 0 14px\">L’équipe LinguaKarl</p><p style=\"margin:24px 0 0;font-size:12px;"
                + "color:#6b675e\">").append(escape(footer)).append("</p></div></body></html>");
        return new Message(subject, text.toString(), html.toString());
    }

    /**
     * Image d'une école dans un courriel d'invitation (EVO-117) : params school (nom, requis), schoolLogo (adresse
     * publique https, facultative : sans elle, l'initiale de l'école sur sa couleur) et schoolColor (couleur de la palette
     * des écoles ; inconnue ou absente : vert sapin de LinguaKlar). Accent : teinte de la palette, texte blanc lisible
     * (contraste AA vérifié avec palettes.css).
     */
    record SchoolBrand(String name, String logoUrl, String accent) {
        static final Set<Kind> KINDS = Set.of(Kind.INVITATION, Kind.SCHOOL_TEACHER_ACCOUNT, Kind.SCHOOL_TEACHER_INVITATION,
                Kind.SCHOOL_TEACHER_REMINDER);
        static final Map<String, String> ACCENTS = Map.of("sapin", "#1f5b47", "marine", "#1d4f8b", "petrole", "#0f5f6b",
                "violet", "#5a3d8f", "bordeaux", "#8c2a3c", "framboise", "#9b2c64", "terracotta", "#9c3f1e",
                "ardoise", "#3e4a5d");

        static SchoolBrand of(Kind kind, Map<String, String> params) {
            String name = params.getOrDefault("school", "").strip();
            if (!KINDS.contains(kind) || name.isEmpty() || name.length() > 80) return null;
            String logo = params.getOrDefault("schoolLogo", "").strip();
            boolean usable = logo.startsWith("https://") && logo.length() <= 2048 && logo.chars().noneMatch(Character::isWhitespace);
            return new SchoolBrand(name, usable ? logo : null,
                    ACCENTS.getOrDefault(params.getOrDefault("schoolColor", "sapin"), "#1f5b47"));
        }

        /** En-tête : logo (ou initiale sur la couleur), nom de l'école, puis « avec LinguaKlar » et le petit logo. */
        String header(String appUrl) {
            String mark = logoUrl != null
                    ? "<img src=\"" + escape(logoUrl) + "\" alt=\"" + escape(name) + "\" width=\"56\" height=\"56\" "
                      + "style=\"display:block;border:0;border-radius:8px;object-fit:contain;background:#ffffff\">"
                    : "<span style=\"display:inline-block;width:56px;height:56px;line-height:56px;border-radius:8px;"
                      + "background:" + accent + ";color:#ffffff;font-size:26px;font-weight:bold;text-align:center\">"
                      + escape(name.substring(0, 1).toUpperCase(Locale.FRENCH)) + "</span>";
            return "<table role=\"presentation\" cellpadding=\"0\" cellspacing=\"0\" style=\"margin:0 0 22px;border-collapse:"
                    + "collapse\"><tr><td style=\"vertical-align:middle;padding:0 14px 0 0\">" + mark + "</td>"
                    + "<td style=\"vertical-align:middle\"><strong style=\"display:block;font-size:19px;color:#1d1c1a\">"
                    + escape(name) + "</strong><span style=\"display:block;margin-top:4px;font-size:13px;color:#6b675e\">"
                    + "avec <img src=\"" + escape(appUrl) + "/brand/linguakarl-wordmark.png\" alt=\"LinguaKlar\" "
                    + "width=\"80\" height=\"20\" style=\"vertical-align:middle;border:0\"></span></td></tr></table>";
        }
    }

    static String escape(String value) {
        StringBuilder escaped = new StringBuilder(value.length());
        for (char character : value.toCharArray()) {
            switch (character) {
                case '&' -> escaped.append("&amp;");
                case '<' -> escaped.append("&lt;");
                case '>' -> escaped.append("&gt;");
                case '"' -> escaped.append("&quot;");
                case '\'' -> escaped.append("&#39;");
                default -> escaped.append(character);
            }
        }
        return escaped.toString();
    }
}
