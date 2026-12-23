package org.linguacap.gateway;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.inject.Inject;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.*;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.linguacap.common.HttpError;
import org.linguacap.common.RequestLog;
import org.linguacap.common.Secrets;
import org.linguacap.common.ServiceClient;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;

@Path("/api/v1")
@Produces(MediaType.APPLICATION_JSON)
public class Gateway {
    private static final String SLUG = "[a-z0-9][a-z0-9-]{0,79}";
    /** Fonctionnalité du catalogue des testeurs (EVO-133), comme FeatureId du contrat : « profil.rubrique.fonction ». */
    private static final String FEATURE_ID = "(learner|teacher|follower|admin|common)(\\.[a-z0-9]+(-[a-z0-9]+)*){2}";
    private static final String UUID_PATH = "[0-9a-fA-F]{8}-(?:[0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}";
    private static final String LEVEL = "[abc][12]";
    /** Numéro de contrat d'un parcours. */
    private static final String NUMBER = "[1-9][0-9]{0,3}";
    /**
     * Lectures d'un élève relayées avec ?learnerId= (professeur référent ou administration ; pour le carnet de mots et
     * les séquences proposées du Ciné-club, aussi le correcteur désigné).
     */
    private static final List<String> LEARNER_READS = List.of("learning/progress", "learning/enrollment", "assessments/results",
            "tracking/messages", "assessments/exams", "learning/path", "learning/library", "assessments/placements",
            "assessments/missions", "learning/words", "learning/film-recommendations",
            // P2 : fils d'un élève (boîte du personnel), séries proposées, bilan des cartes.
            "messages/threads", "learning/practice-recommendations", "learning/cards/summary",
            // Vague 3 : cours proposés hors planning (EVO-014).
            "learning/course-recommendations",
            // EVO-066 : série de jours prévus tenus.
            "learning/streak",
            // EVO-130 : statistiques de l'élève (son référent ou l'administration, en lecture seule).
            "tracking/stats");
    /** Aide contextuelle (EVO-119) : une aide du catalogue de l'interface, identifiant en minuscules et tirets. */
    private static final String HELP_TIP = "help/tips/(?=.{1,60}$)[a-z][a-z0-9]*(-[a-z0-9]+)*";
    /** Lexique d'un module de la bibliothèque (V4) : lu aussi avec ?learnerId= par le référent ou l'administration. */
    private static final String LEXICON = "learning/library/" + UUID_PATH + "/modules/" + SLUG + "/lexicon";
    /** Fil de messages d'un élève et d'un canal (P2, EVO-012) ; canal follower : un fil par couple élève–suiveur (vague 4). */
    private static final String THREAD = "messages/threads/" + UUID_PATH + "/(teacher|reviewer|team|follower)";
    /** Fil du canal follower (EVO-022) : seul fil qui accepte le filtre followerId, en lecture comme en écriture. */
    private static final String FOLLOWER_THREAD = "messages/threads/" + UUID_PATH + "/follower";
    /** Réservation d'une photo de profil (Médias) ; jamais une ressource `media/{slug}` du catalogue des médias. */
    private static final String PROFILE_PHOTO = "media/profile-photo";
    /** Retrait d'une photo par l'administration. */
    private static final String ADMIN_PHOTO = "admin/users/" + UUID_PATH + "/photo";
    /** Note, mise de côté et rétablissement d'une carte de révision. */
    private static final String CARD_ACTION = "learning/cards/" + UUID_PATH + "/(review|suspend|unsuspend)";
    /** Dépôt d'un fichier de ressource du professeur (Médias, vague 3) ; jamais une ressource `media/{slug}` du catalogue. */
    private static final String RESOURCE_FILES = "media/resource-files";
    /** Ressource du professeur (Apprentissage, vague 3) : lue avec l'adresse signée de son fichier. */
    private static final String RESOURCE = "learning/resources/" + UUID_PATH;
    /** Épreuve d'un examen de passage (EVO-017) : début, remise, réouverture sur incident. */
    private static final String EXAM_SECTION = "assessments/exams/" + UUID_PATH + "/sections/(lesen|hoeren|schreiben|sprechen)";
    /** Tentative d'examen blanc (EVO-018, vague 4) ; ses épreuves n'ont pas de réouverture. */
    private static final String MOCK_EXAM = "assessments/mock-exams/" + UUID_PATH;
    private static final String MOCK_SECTION = MOCK_EXAM + "/sections/(lesen|hoeren|schreiben|sprechen)";
    /** Demande de suivi adressée à un professeur de l'annuaire (EVO-023). */
    private static final String TEACHER_REQUEST = "teacher-requests/" + UUID_PATH;
    /** École (EVO-098) : routes d'Identités sous son identifiant. */
    private static final String SCHOOL = "schools/" + UUID_PATH;
    /** EVO-102 : pièce d'identité d'un suiveur, vue et décidée par l'administration. */
    private static final String IDENTITY_CHECK = "admin/identity-checks/" + UUID_PATH;
    /** École vue par l'administration (EVO-098). */
    private static final String ADMIN_SCHOOL = "admin/schools/" + UUID_PATH;
    /** EVO-108 à EVO-111 : certificat de langue externe déposé par son titulaire. */
    private static final String MY_CERTIFICATE = "me/language-certificates/" + UUID_PATH;
    /** Certificat de langue externe vu et décidé par l'administration. */
    private static final String ADMIN_CERTIFICATE = "admin/language-certificates/" + UUID_PATH;
    /** Demande « Devenir professeur » décidée par l'administration. */
    private static final String TEACHER_APPLICATION = "admin/teacher-applications/" + UUID_PATH;
    /** EVO-142 : exemption du certificat d'un professeur (administration). */
    private static final String CERTIFICATE_EXEMPTION = "admin/teachers/" + UUID_PATH + "/certificate-exemption";
    /**
     * Code d'un certificat LinguaKlar lu sans session : lettres, chiffres, tirets et espaces (saisie tolérée) ; Identités le
     * normalise et en vérifie la forme. Dans l'adresse d'un retrait (administration) : sans espace.
     */
    private static final String CERTIFICATE_CODE = "[A-Za-z0-9 -]{1,40}";
    private static final String REVOKED_CODE = "[A-Za-z0-9-]{1,40}";
    /**
     * Texte cherché (écoles, EVO-098) : 80 caractères au plus, sans caractère de contrôle ; Identités en vérifie le sens
     * (2 caractères au moins). Seul paramètre relayé encodé, ses valeurs étant libres.
     */
    private static final String SEARCH_TEXT = "[^\\p{Cntrl}]{1,80}";
    /** Code d'invitation d'une école dans l'adresse publique : lettres et chiffres (Identités en vérifie la forme). */
    private static final String SCHOOL_CODE = "[A-Za-z0-9]{1,16}";
    /** Conversation entre deux élèves d'une école (EVO-100), désignée par l'autre élève. */
    private static final String PEER = "peers/" + UUID_PATH;
    /** Message d'un fil ou d'un groupe désigné par son identifiant (EVO-129) : réaction, suppression. */
    private static final String MESSAGE = "messages/" + UUID_PATH;
    /** Groupe de discussion (EVO-129). */
    private static final String GROUP = "groups/" + UUID_PATH;
    /** Curseur d'une page du journal ou du fil d'une école : « <microsecondes>_<uuid> », relayé tel quel. */
    private static final String SCHOOL_CURSOR = "\\d{1,19}_[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}";
    private static final String DAY = "\\d{4}-\\d{2}-\\d{2}";
    /** Journal d'une école (EVO-099) : auteur, élève, jours de Paris inclus, page. */
    private static final Map<String, String> SCHOOL_JOURNAL_FILTERS = Map.of("teacherId", UUID_PATH, "learnerId", UUID_PATH,
            "from", DAY, "to", DAY, "cursor", SCHOOL_CURSOR);
    /** Classement d'une école (EVO-101) : niveau visé et période. */
    private static final Map<String, String> RANKING_FILTERS = Map.of("level", "[ABC][12]", "period", "progress|week");
    /** Fil d'une école et historique d'un élève : page seulement. */
    private static final Map<String, String> CURSOR_FILTERS = Map.of("cursor", SCHOOL_CURSOR);
    /**
     * Routes permises à un compte dont l'accès est restreint (`access.state` autre que `open` : inscription en attente,
     * suppression programmée, compte désactivé par la personne) ; toute autre route répond 403 ACCOUNT_RESTRICTED sans
     * être relayée. Liste fermée, appelée à s'étendre avec de nouveaux états (EVO-050) sans changer la garde.
     */
    static final Set<String> RESTRICTED_ROUTES = Set.of("GET me", "GET me/deletion", "POST me/deletion", "POST me/deletion/cancel",
            "GET me/export", "POST me/signup/withdraw", "POST me/reactivation", "GET me/invitation");
    /**
     * Seule route relayée pour une session reconnue qui n'a pas encore de compte LinguaKlar (EVO-097, première connexion
     * avec Google) : terminer son inscription. La session est revérifiée auprès de Supabase et son adresse vérifiée part
     * avec la demande. Le profil est lu comme pour toute route (la garde des comptes restreints s'applique) ; seule la
     * réponse 403 SIGNUP_REQUIRED d'Identités, « pas encore de compte », laisse passer cette route.
     */
    static final String SIGNUP_COMPLETION = "signup/completion";
    /** Corps d’une demande d’inscription publique : 8 Ko au plus (présentation et école à créer, EVO-098). */
    private static final int SIGNUP_MAX_BYTES = 8192;
    private static final ZoneId PILOT_ZONE = ZoneId.of("Europe/Paris");
    /** Instant UTC d'une page plus ancienne (forme toISOString) : relayé tel quel, sans caractère à encoder. */
    private static final String INSTANT = "\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d{1,9})?Z";
    /** Taille d'une page, de 1 à 50. */
    private static final String PAGE_LIMIT = "[1-9]|[1-4][0-9]|50";
    /** Pagination des fils de messages et des avis. */
    private static final Map<String, String> PAGE_FILTERS = Map.of("before", INSTANT, "limit", PAGE_LIMIT);
    /** Fil du canal follower (vague 4) : pagination et suiveur du fil (exigé par Suivi pour ce canal). */
    private static final Map<String, String> FOLLOWER_PAGE_FILTERS = Map.of("before", INSTANT, "limit", PAGE_LIMIT, "followerId", UUID_PATH);
    /** Écriture et accusé de lecture dans un fil du canal follower : seul paramètre relayé avec une écriture. */
    private static final Map<String, String> FOLLOWER_WRITE_FILTERS = Map.of("followerId", UUID_PATH);
    /** Rubrique du catalogue des fonctionnalités (EVO-091) : « <profil>.<rubrique> ». */
    private static final String FEEDBACK_AREA = "(learner|teacher|follower|admin|common)\\.[a-z0-9]+(-[a-z0-9]+)*";
    /** Contenu noté (EVO-091) : identifiant de module, de cours, d'activité ou d'examen, ou rubrique de fonctionnalité. */
    private static final String RATING_REF = "[a-z0-9][a-z0-9.-]{0,79}";
    private static final String FEEDBACK_ROLE = "learner|teacher|follower|staff|admin";
    private static final String RATING_KIND = "module|course|exercise|exam|feature";
    /** Filtres acceptés par le tableau de bord des indicateurs, chacun avec sa forme stricte. */
    private static final Map<String, String> KPI_FILTERS = Map.of("from", "\\d{4}-\\d{2}-\\d{2}", "to", "\\d{4}-\\d{2}-\\d{2}",
            "startLevel", "A0|[ABC][12]", "level", "[ABC][12]", "template", "standard|intensive|custom",
            "kind", "accompanied|autonomous");
    /**
     * Lectures à filtres nommés : chaque paramètre est facultatif, présent une fois au plus et de forme stricte. Ciné-club :
     * films d'une langue et d'un niveau, agrégation de l'élève (niveau, élève consulté). P2 : questions sur le cours (activité
     * de toutes versions, ou boîte de réception par état), avis, espace exercices d'un niveau, cartes du jour (révision de
     * module : séance), genre des versions publiées (cours par défaut, banques de l'espace exercices ; jamais `exam`).
     * Vague 3 : ressources d'un professeur (administration), signalements (portée, état, catégorie), demandes d'inscription
     * et suppressions par état, comptes de l’administration par statut (inscriptions en attente et comptes effacés compris).
     * Vague 4 : examens blancs d'un niveau (élève, ou élève consulté), annuaire (langue, niveau), demandes de suivi par état.
     * EVO-098 : recherche d'écoles (texte), écoles de l'administration (texte, état).
     */
    private static final Map<String, Map<String, String>> FILTERS = Map.ofEntries(Map.entry("tracking/kpis", KPI_FILTERS),
            Map.entry("tracks", Map.of("kind", "course|practice|certification")),
            Map.entry("films", Map.of("languageId", "[a-z]{2}", "level", "[ABC][12]")),
            Map.entry("learning/cine", Map.of("level", "[ABC][12]", "learnerId", UUID_PATH)),
            Map.entry("questions", Map.of("trackVersionId", UUID_PATH, "activityId", "(?=.{1,80}$)[a-z0-9]+(-[a-z0-9]+)*",
                    "status", "open|answered|closed", "learnerId", UUID_PATH)),
            Map.entry("notifications", PAGE_FILTERS),
            Map.entry("learning/practice", Map.of("level", "[ABC][12]", "learnerId", UUID_PATH)),
            Map.entry("learning/cards", Map.of("context", "deck|session", "sessionId", UUID_PATH, "limit", PAGE_LIMIT)),
            Map.entry("learning/resources", Map.of("ownerId", UUID_PATH)),
            Map.entry("reports", Map.of("scope", "mine|queue", "status", "new|in_progress|resolved|rejected",
                    "category", "bug|content|media|inappropriate|other|idea", "target", "feature")),
            Map.entry("tests/module-reviews", Map.of("moduleId", "[a-z0-9][a-z0-9-]{0,79}")),
            // EVO-091 : avis et notes (administration) : boîte de réception, indicateurs, notes d'un contenu.
            Map.entry("feedback/inbox", Map.of("status", "new|handled", "kind", "app|feature|rating|nps", "role", FEEDBACK_ROLE,
                    "area", FEEDBACK_AREA, "targetKind", RATING_KIND)),
            Map.entry("feedback/kpis", Map.of("from", "\\d{4}-\\d{2}-\\d{2}", "to", "\\d{4}-\\d{2}-\\d{2}", "role", FEEDBACK_ROLE,
                    "level", "[ABC][12]", "targetKind", RATING_KIND)),
            Map.entry("feedback/ratings", Map.of("targetKind", RATING_KIND, "targetRef", RATING_REF)),
            Map.entry("admin/signups", Map.of("status", "email_pending|awaiting_approval|approved|rejected|expired|withdrawn")),
            Map.entry("admin/deletions", Map.of("status", "scheduled|cancelled|waiting|processing|failed|done")),
            Map.entry("admin/users", Map.of("status", "active|disabled|pending|erased")),
            Map.entry("assessments/mock-exams", Map.of("level", "[ABC][12]", "learnerId", UUID_PATH)),
            Map.entry("teachers", Map.of("languageId", "[a-z]{2}", "level", "[ABC][12]")),
            Map.entry("teacher-requests", Map.of("status", "pending|accepted|declined|cancelled|expired|withdrawn")),
            Map.entry("schools/search", Map.of("q", SEARCH_TEXT)),
            Map.entry("admin/schools", Map.of("q", SEARCH_TEXT, "status", "active|suspended|deleted")),
            // EVO-099 : journal de l'administration (auteur, élève, école, type exact ou producteur, jours, page).
            Map.entry("admin/journal", Map.of("actorId", UUID_PATH, "learnerId", UUID_PATH, "schoolId", UUID_PATH,
                    "type", "[a-z]+(\\.[a-z0-9_]{1,70})?", "from", DAY, "to", DAY, "cursor", SCHOOL_CURSOR)),
            // EVO-102 : pièces d'identité des suiveurs (administration).
            Map.entry("admin/identity-checks", Map.of("status", "pending|verified|refused|withdrawn|expired|all")),
            // EVO-108 à EVO-111 : certificats externes à vérifier et demandes « Devenir professeur » (administration).
            Map.entry("admin/language-certificates", Map.of("status", "pending|verified|refused|withdrawn|all")),
            Map.entry("admin/teacher-applications", Map.of("status", "pending|approved|refused|all")),
            // Lot C (EVO-122, EVO-126) : bibliothèque des quiz (mes quiz, quiz de l'école), parties passées.
            Map.entry("live/quizzes", LiveRoutes.QUIZ_FILTERS), Map.entry("live/games", LiveRoutes.GAME_FILTERS));
    private static final UUID HEALTH_ACTOR = new UUID(0, 0);
    /** Acteur anonyme des lectures publiques (aucune session) : le service appelé ne lit jamais d'identité. */
    private static final UUID PUBLIC_ACTOR = new UUID(0, 0);
    /** Réponse publique réussie : données en lecture seule, mises en cache cinq minutes par le navigateur et le proxy. */
    private static final String PUBLIC_CACHE = "public, max-age=300";
    /** Rôles ouverts à l'inscription (EVO-092) : une minute seulement, pour qu'une fermeture se voie vite. */
    private static final String SIGNUP_SETTINGS_CACHE = "public, max-age=60";
    /** Écoles lues sans session à l'inscription (EVO-098) : une minute, pour qu'une suspension se voie vite. */
    private static final String SCHOOLS_CACHE = "public, max-age=60";
    /** Certificat LinguaKlar vérifié sans session (EVO-108) : une minute, pour qu'un retrait se voie vite. */
    private static final String CERTIFICATE_CACHE = "public, max-age=60";

    @Inject ServiceClient services;
    @Inject SupabaseAuth auth;
    @Inject OpenProfiles openProfiles;
    @ConfigProperty(name = "lingua.services.identity") String identity;
    @ConfigProperty(name = "lingua.services.catalogue") String catalogue;
    @ConfigProperty(name = "lingua.services.media") String media;
    @ConfigProperty(name = "lingua.services.learning") String learning;
    @ConfigProperty(name = "lingua.services.assessment") String assessment;
    @ConfigProperty(name = "lingua.services.tracking") String tracking;
    @ConfigProperty(name = "lingua.origin-secret") Optional<String> originSecret;
    @ConfigProperty(name = "lingua.cloud-run") boolean cloudRun;
    @Context HttpHeaders headers;
    @Context UriInfo uri;

    @GET
    @Path("health")
    public Response health() {
        verifyOrigin();
        String requestId = RequestLog.current();
        var checks = List.of(identity, catalogue, media, learning, assessment, tracking).stream()
                .map(service -> CompletableFuture.supplyAsync(() -> services.exchange(service, "/q/health/ready",
                                "GET", HEALTH_ACTOR, null, "", "", false, requestId).status() == 200)
                        .exceptionally(failure -> false)).toList();
        boolean ready = checks.stream().map(CompletableFuture::join).reduce(true, Boolean::logicalAnd);
        return response(200, Map.of("status", ready ? "ok" : "degraded"), requestId);
    }

    /**
     * Langues et niveaux publiés, sans session (vitrine, page de connexion, pied de page) : seule route métier relayée
     * sans {@code auth.verify}. Le secret de liaison du proxy reste exigé ; aucun paramètre n'est relayé ; ni jeton
     * d'utilisateur ni adresse ne partent vers le catalogue.
     */
    @GET
    @Path("public/languages")
    public Response publicLanguages() {
        verifyOrigin();
        if (!uri.getQueryParameters().isEmpty()) throw HttpError.badRequest("Paramètre de recherche invalide.");
        String requestId = RequestLog.current();
        var result = services.exchange(catalogue, "/v1/public/languages", "GET", PUBLIC_ACTOR, null, "", "", false, requestId);
        return Response.status(result.status()).type(MediaType.APPLICATION_JSON_TYPE)
                .header("Cache-Control", result.status() == 200 ? PUBLIC_CACHE : "no-store")
                .header("X-Request-Id", requestId).entity(result.body()).build();
    }

    /**
     * Emplacements publicitaires des pages publiques (fiches gratuites, EVO-090), sans session : lecture seule, traitée
     * comme {@code public/languages} (secret du proxy exigé, aucun paramètre, acteur anonyme), réponse d'Identités sans
     * donnée personnelle, mise en cache 5 minutes.
     */
    @GET
    @Path("public/ads")
    public Response publicAds() {
        verifyOrigin();
        if (!uri.getQueryParameters().isEmpty()) throw HttpError.badRequest("Paramètre de recherche invalide.");
        String requestId = RequestLog.current();
        var result = services.exchange(identity, "/v1/public/ads", "GET", PUBLIC_ACTOR, null, "", "", false, requestId);
        return Response.status(result.status()).type(MediaType.APPLICATION_JSON_TYPE)
                .header("Cache-Control", result.status() == 200 ? PUBLIC_CACHE : "no-store")
                .header("X-Request-Id", requestId).entity(result.body()).build();
    }

    /**
     * Rôles ouverts à l'inscription publique (EVO-092), sans session : lecture seule, traitée comme {@code public/ads}
     * (secret du proxy exigé, aucun paramètre, acteur anonyme), réponse d'Identités sans donnée personnelle, mise en
     * cache une minute.
     */
    @GET
    @Path("public/signup-settings")
    public Response publicSignupSettings() {
        verifyOrigin();
        if (!uri.getQueryParameters().isEmpty()) throw HttpError.badRequest("Paramètre de recherche invalide.");
        String requestId = RequestLog.current();
        var result = services.exchange(identity, "/v1/public/signup-settings", "GET", PUBLIC_ACTOR, null, "", "", false,
                requestId);
        return Response.status(result.status()).type(MediaType.APPLICATION_JSON_TYPE)
                .header("Cache-Control", result.status() == 200 ? SIGNUP_SETTINGS_CACHE : "no-store")
                .header("X-Request-Id", requestId).entity(result.body()).build();
    }

    /**
     * Écoles cherchées sans session (EVO-098, inscription) : traitée comme {@code public/signup-settings} (secret du proxy
     * exigé, acteur anonyme, mise en cache une minute), seul q (texte cherché) est relayé, encodé ; réponse d'Identités
     * sans nom de personne.
     */
    @GET
    @Path("public/schools")
    public Response publicSchools() {
        verifyOrigin();
        String query = "";
        for (var entry : uri.getQueryParameters().entrySet()) {
            if (!entry.getKey().equals("q") || entry.getValue().size() != 1 || !entry.getValue().get(0).matches(SEARCH_TEXT)) {
                throw HttpError.badRequest("Paramètre de recherche invalide.");
            }
            query = "?q=" + encode(entry.getValue().get(0));
        }
        String requestId = RequestLog.current();
        var result = services.exchange(identity, "/v1/public/schools" + query, "GET", PUBLIC_ACTOR, null, "", "", false,
                requestId);
        return Response.status(result.status()).type(MediaType.APPLICATION_JSON_TYPE)
                .header("Cache-Control", result.status() == 200 ? SCHOOLS_CACHE : "no-store")
                .header("X-Request-Id", requestId).entity(result.body()).build();
    }

    /**
     * École d'un code d'invitation actif, sans session (EVO-098, inscription) : aucun paramètre, code de lettres et de
     * chiffres seulement (404 sinon, sans appel), acteur anonyme, mise en cache une minute.
     */
    @GET
    @Path("public/schools/code/{code}")
    public Response publicSchoolCode(@PathParam("code") String code) {
        verifyOrigin();
        if (!uri.getQueryParameters().isEmpty()) throw HttpError.badRequest("Paramètre de recherche invalide.");
        if (code == null || !code.matches(SCHOOL_CODE)) throw HttpError.notFound("Code inconnu.");
        String requestId = RequestLog.current();
        var result = services.exchange(identity, "/v1/public/schools/code/" + code, "GET", PUBLIC_ACTOR, null, "", "",
                false, requestId);
        return Response.status(result.status()).type(MediaType.APPLICATION_JSON_TYPE)
                .header("Cache-Control", result.status() == 200 ? SCHOOLS_CACHE : "no-store")
                .header("X-Request-Id", requestId).entity(result.body()).build();
    }

    /**
     * Certificat LinguaKlar d'un code, vérifié par tout le monde sans session (EVO-108, page {@code /certificat/<code>}) :
     * lecture seule, aucun paramètre, code de lettres, de chiffres, de tirets et d'espaces seulement (404 sinon, sans
     * appel), relayé encodé ; acteur anonyme, mise en cache une minute. La réponse d'Identités ne porte que le nom figé à
     * la délivrance, jamais l'identifiant du compte.
     */
    @GET
    @Path("public/certificates/{code}")
    public Response publicCertificate(@PathParam("code") String code) {
        verifyOrigin();
        if (!uri.getQueryParameters().isEmpty()) throw HttpError.badRequest("Paramètre de recherche invalide.");
        if (code == null || !code.matches(CERTIFICATE_CODE)) throw HttpError.notFound("Aucun certificat ne porte ce code.");
        String requestId = RequestLog.current();
        var result = services.exchange(identity, "/v1/public/certificates/" + encode(code), "GET", PUBLIC_ACTOR, null, "", "",
                false, requestId);
        return Response.status(result.status()).type(MediaType.APPLICATION_JSON_TYPE)
                .header("Cache-Control", result.status() == 200 ? CERTIFICATE_CACHE : "no-store")
                .header("X-Request-Id", requestId).entity(result.body()).build();
    }

    /**
     * Demande d'inscription publique (EVO-016) : seconde route métier sans session, traitée comme {@code public/languages}.
     * Le secret de liaison du proxy reste exigé ; aucun paramètre n'est relayé ; le corps (un objet JSON de 8 Ko au plus)
     * part tel quel vers Identités, qui vérifie l'anti-robot (Turnstile) et les débits. Ni jeton d'utilisateur, ni adresse
     * de session, ni adresse IP ne sont transmis ; acteur anonyme. Réponse jamais mise en cache.
     */
    @POST
    @Path("public/signup")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response publicSignup(JsonNode body) {
        verifyOrigin();
        if (!uri.getQueryParameters().isEmpty()) throw HttpError.badRequest("Paramètre de recherche invalide.");
        if (body == null || !body.isObject()) throw HttpError.badRequest("Un objet JSON est attendu.");
        if (body.toString().getBytes(StandardCharsets.UTF_8).length > SIGNUP_MAX_BYTES) {
            throw HttpError.badRequest("La demande d’inscription est trop volumineuse.");
        }
        String requestId = RequestLog.current();
        var result = services.exchange(identity, "/v1/public/signup", "POST", PUBLIC_ACTOR, body, "", "", false, requestId);
        return response(result.status(), result.body(), requestId);
    }

    /**
     * Import d'une banque de quiz LinguaKlar (EVO-156). Avec la clé de contenu ({@code Authorization: ContentKey <clé>}) :
     * relayé à la route interne du Catalogue, qui compare la clé à LINGUACAP_CONTENT_KEY (jamais journalisée ni renvoyée),
     * sans session ni profil. Sinon : routage ordinaire (session d'un administrateur avec le droit « Quiz LinguaKlar »).
     */
    @POST
    @Path(QuizBankRoutes.IMPORT)
    @Consumes(MediaType.APPLICATION_JSON)
    public Response importQuizBank(JsonNode body) {
        String key = QuizBankRoutes.contentKey(headers.getHeaderString(HttpHeaders.AUTHORIZATION));
        if (key == null) return forward("POST", QuizBankRoutes.IMPORT, body);
        verifyOrigin();
        if (!uri.getQueryParameters().isEmpty()) throw HttpError.badRequest("Paramètre de recherche invalide.");
        if (key.isEmpty() || key.length() > 512 || !key.chars().allMatch(ch -> ch >= 33 && ch <= 126)) {
            throw HttpError.unauthorized("Clé de contenu refusée.");
        }
        if (body == null || !body.isObject()) throw HttpError.badRequest("Un objet JSON est attendu.");
        String requestId = RequestLog.current();
        var result = services.exchange(catalogue, "/v1/internal/quiz-banks/import", "POST", PUBLIC_ACTOR, body, key, "", false,
                requestId);
        return response(result.status(), result.body(), requestId);
    }

    @GET
    @Path("{path:.+}")
    public Response read(@PathParam("path") String path) { return forward("GET", path, null); }

    @POST
    @Path("{path:.+}")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response create(@PathParam("path") String path, JsonNode body) { return forward("POST", path, body); }

    @PUT
    @Path("{path:.+}")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response update(@PathParam("path") String path, JsonNode body) { return forward("PUT", path, body); }

    /** Modification partielle (Ciné-club : mot du carnet). */
    @PATCH
    @Path("{path:.+}")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response patch(@PathParam("path") String path, JsonNode body) { return forward("PATCH", path, body); }

    /** Suppression, sans corps (Ciné-club : mot du carnet). */
    @DELETE
    @Path("{path:.+}")
    public Response delete(@PathParam("path") String path) { return forward("DELETE", path, null); }

    private Response forward(String method, String path, JsonNode body) {
        verifyOrigin();
        String base = destination(path, method);
        String requestId = RequestLog.current();
        // Le profil (GET me) revérifie toujours la session : il recopie chez Identités l'adresse vérifiée par Supabase.
        boolean completion = method.equals("POST") && path.equals(SIGNUP_COMPLETION);
        var user = auth.verify(headers.getHeaderString(HttpHeaders.AUTHORIZATION),
                method.equals("GET") && path.equals("me") || completion);
        if (!path.equals("me") && !openProfiles.recentlyOpen(user.id())) {
            var profile = call(identity, "/v1/me", "GET", user, null, requestId);
            // Pas encore de compte LinguaKlar : seule l'inscription à terminer continue (EVO-097).
            boolean signupRequired = completion && profile.status() == 403 && profile.body() != null
                    && HttpError.SIGNUP_REQUIRED.equals(profile.body().path("code").asText());
            if (profile.status() != 200 && !signupRequired) return response(profile.status(), profile.body(), requestId);
            if (!signupRequired) {
                // Garde centrale des comptes restreints (vague 3) : avant tout relais, et même pour une requête mal formée.
                String state = restrictedState(profile.body());
                if (state != null && !RESTRICTED_ROUTES.contains(method + " " + path)) {
                    return response(403, HttpError.restricted(state, restrictedMessage(state)).getResponse().getEntity(), requestId);
                }
                if (state == null) openProfiles.remember(user.id());
            }
        }
        String learnerQuery = "";
        var params = uri.getQueryParameters();
        // Vague 4 : l'écriture et l'accusé de lecture d'un fil du canal follower relaient aussi followerId.
        Map<String, String> named = method.equals("GET") ? filtersOf(path)
                : method.equals("POST") && path.matches(FOLLOWER_THREAD + "(/read)?") ? FOLLOWER_WRITE_FILTERS : null;
        if (!params.isEmpty() && named != null) {
            Map<String, String> allowed = named;
            StringBuilder filters = new StringBuilder();
            for (var entry : params.entrySet()) {
                String pattern = allowed.get(entry.getKey());
                if (pattern == null || entry.getValue().size() != 1 || !entry.getValue().get(0).matches(pattern)) {
                    throw HttpError.badRequest(path.equals("tracking/kpis") ? "Filtre d’indicateur invalide."
                            : "Paramètre de recherche invalide.");
                }
                // Le texte cherché (EVO-098) est libre : il part encodé ; les autres valeurs, de forme stricte, telles quelles.
                String value = entry.getKey().equals("q") ? encode(entry.getValue().get(0)) : entry.getValue().get(0);
                filters.append(filters.isEmpty() ? "?" : "&").append(entry.getKey()).append('=').append(value);
            }
            learnerQuery = filters.toString();
        } else if (!params.isEmpty()) {
            // Seuls learnerId (lectures d'un élève) et enrollmentId (tentatives d'un parcours) sont relayés.
            String name = path.equals("assessments/exams") ? "enrollmentId" : "learnerId";
            String value = params.getFirst(name);
            boolean learnerRead = LEARNER_READS.contains(path) || path.matches(LEXICON);
            if (!method.equals("GET") || !learnerRead
                    || params.size() != 1 || value == null || !value.matches(UUID_PATH) || params.get(name).size() != 1) {
                throw HttpError.badRequest("Paramètre de recherche invalide.");
            }
            learnerQuery = "?" + name + "=" + value;
        }
        if (!method.equals("GET") && !method.equals("DELETE") && (body == null || !body.isObject())) {
            throw HttpError.badRequest("Un objet JSON est attendu.");
        }
        ServiceClient.Result result;
        try {
            result = call(base, "/v1/" + path + learnerQuery, method, user, body, requestId);
        } finally {
            // Une écriture chez Identités peut changer l'accès d'un compte : la garde relit alors chaque profil.
            if (!method.equals("GET") && base.equals(identity)) openProfiles.forgetAll();
        }
        if (result.status() == 200 && method.equals("GET") && path.equals("me/export")) {
            // Export des données (EVO-049) : téléchargé comme un fichier, nommé d'après le jour du pilote.
            return Response.status(200).type(MediaType.APPLICATION_JSON_TYPE)
                    .header("Cache-Control", "no-store").header("X-Request-Id", requestId)
                    .header("Content-Disposition", "attachment; filename=\"linguaklar-mes-donnees-" + LocalDate.now(PILOT_ZONE) + ".json\"")
                    .entity(result.body()).build();
        }
        return response(result.status(), result.body(), requestId);
    }

    /**
     * État d'accès restreint lu dans la réponse de {@code /v1/me}, ou null si l'accès est ouvert. Sans {@code access}
     * (Identités antérieure à la vague 3) ou avec {@code access: null}, l'accès reste ouvert comme avant. Sinon, seul
     * l'état {@code open} ouvre l'accès : tout autre état, un état absent ou illisible restreint le compte (« unknown »).
     */
    static String restrictedState(JsonNode profile) {
        JsonNode access = profile == null ? null : profile.get("access");
        if (access == null || access.isNull()) return null;
        JsonNode state = access.isObject() ? access.get("state") : null;
        if (state == null || !state.isTextual()) return "unknown";
        return state.asText().equals("open") ? null : state.asText();
    }

    private static String restrictedMessage(String state) {
        return switch (state) {
            case "pending_approval" -> "Votre demande d’inscription attend la validation de l’équipe LinguaKlar.";
            case "deletion_scheduled" -> "La suppression de ce compte est programmée : annulez-la pour retrouver votre espace.";
            case "deactivated" -> "Vous avez désactivé ce compte : réactivez-le pour retrouver votre espace.";
            default -> "L’accès à ce compte est restreint pour le moment.";
        };
    }

    /**
     * Filtres nommés d'une lecture : route exacte, ou fil de messages (pagination ; suiveur du fil pour le seul canal
     * follower) ; null si la route n'en a pas.
     */
    private static Map<String, String> filtersOf(String path) {
        { Map<String, String> lotA = ClassRoutes.filters(path); if (lotA != null) return lotA; }
        if (GameRoutes.filters(path) != null) return GameRoutes.filters(path);
        if (MeetingRoutes.filters(path) != null) return MeetingRoutes.filters(path); // EVO-137 : rencontres en ligne.
        if (FILTERS.containsKey(path)) return FILTERS.get(path);
        if (path.matches(FOLLOWER_THREAD)) return FOLLOWER_PAGE_FILTERS;
        // EVO-099 à EVO-101 : journal et classement d'une école, fil et historique (page), conversation entre élèves.
        if (path.matches(SCHOOL + "/journal")) return SCHOOL_JOURNAL_FILTERS;
        if (path.matches(SCHOOL + "/ranking")) return RANKING_FILTERS;
        if (path.matches(SCHOOL + "/wall") || path.matches("learners/" + UUID_PATH + "/history")) return CURSOR_FILTERS;
        if (path.matches(PEER + "/messages")) return PAGE_FILTERS;
        // EVO-129 : page d'un groupe de discussion.
        if (path.matches(GROUP + "/messages")) return PAGE_FILTERS;
        return path.matches(THREAD) ? PAGE_FILTERS : null;
    }

    private String destination(String path, String method) {
        { String lotA = ClassRoutes.target(method, path, identity, learning, tracking); if (lotA != null) return lotA; }
        if (LiveRoutes.target(path, method) != null) return assessment; // Lot C : quiz en direct (EVO-122, EVO-126).
        String games = GameRoutes.service(method, path); if (games != null) return games.equals(GameRoutes.TRACKING) ? tracking : learning;
        if (MeetingRoutes.learning(method, path)) return learning; // EVO-137 : rencontres en ligne prof-élève.
        if (QuizBankRoutes.catalogue(method, path)) return catalogue; // EVO-156 : banques de quiz LinguaKlar.
        if (ClassmateRoutes.service(method, path) != null) return tracking; // EVO-151 : profil d'un camarade.
        if (method.equals("GET")) {
            if (path.equals("me") || path.equals("learners") || path.matches("learners/" + UUID_PATH)) return identity;
            if (path.equals("invitations") || path.equals("admin/users") || path.matches("admin/users/" + UUID_PATH)
                    || path.equals("admin/ads") || path.equals("admin/signup-settings")) {
                return identity;
            }
            if (path.equals("levels") || path.equals("tracks") || path.matches("lessons/" + SLUG)) return catalogue;
            if (path.equals("catalogue/levels") || path.matches("catalogue/versions/" + UUID_PATH + "(/checks)?")) return catalogue;
            if (path.equals("media/uploads")) return media;
            if (path.equals("media") || path.matches("media/" + SLUG) && !path.equals(PROFILE_PHOTO) && !path.equals(RESOURCE_FILES)
                    || path.matches("media/" + SLUG + "/versions/[1-9][0-9]{0,3}")) {
                return media;
            }
            if (path.equals("learning/goal") || path.equals("learning/progress") || path.equals("learning/enrollment")
                    || path.equals("learning/templates") || path.matches("learning/sessions/" + UUID_PATH)
                    || path.matches("learning/enrollments/" + UUID_PATH + "/(proposal|diagnostic)")) return learning;
            if (path.equals("assessments/results") || path.equals("assessments/grading") || path.equals("assessments/exams")
                    || path.matches("assessments/exams/" + UUID_PATH)) return assessment;
            if (path.equals("tracking/overview") || path.equals("tracking/messages") || path.equals("tracking/kpis")
                    || path.matches("tracking/learners/" + UUID_PATH)) return tracking;
            // Parcours multi-niveaux : langues, test de niveau, entraînement, parcours, contrats, ajouts et bibliothèque.
            if (path.equals("me/teacher")) return identity;
            // EVO-117 : invitation qui a ouvert le compte (page d'activation à l'image d'une école, page d'attente).
            if (path.equals("me/invitation")) return identity;
            if (path.equals("languages") || path.equals("catalogue/placement-tests")
                    || path.matches("catalogue/placement-tests/" + UUID_PATH)) return catalogue;
            if (path.equals("assessments/placements") || path.matches("assessments/placements/" + UUID_PATH)
                    || path.equals("assessments/practice") || path.matches("assessments/practice/" + UUID_PATH)) return assessment;
            if (path.equals("learning/onboarding") || path.equals("learning/path") || path.equals("learning/contracts/pending")
                    || path.matches("learning/paths/" + UUID_PATH + "/(proposal|contracts|additions)")
                    || path.equals("learning/library") || path.matches("learning/library/" + UUID_PATH + "/activities/" + SLUG)) {
                return learning;
            }
            // V4 : corrigé par question, répétition orale, missions, file de corrections et lexique du module.
            if (path.matches("assessments/(exercises|speech|missions)/" + UUID_PATH) || path.equals("assessments/missions")
                    || path.equals("assessments/reviews")) return assessment;
            if (path.matches(LEXICON)) return learning;
            // Ciné-club : films publiés, édition des films, agrégation de l'élève, carnet de mots et séquences proposées.
            if (path.equals("films") || path.matches("films/" + SLUG)
                    || path.equals("catalogue/films") || path.matches("catalogue/films/" + SLUG)) return catalogue;
            if (path.equals("learning/cine") || path.equals("learning/words")
                    || path.equals("learning/film-recommendations")) return learning;
            // P2 : messagerie, questions sur le cours et notifications (Suivi), espace exercices et cartes (Apprentissage).
            if (path.equals("messages/threads") || path.matches(THREAD) || path.equals("questions")
                    || path.matches("questions/" + UUID_PATH) || path.equals("notifications")
                    || path.equals("notifications/summary") || path.equals("notifications/settings")
                    || path.equals("notifications/push")) return tracking;
            // EVO-081 : contacts en ligne.
            if (path.equals("presence")) return tracking;
            // EVO-129 : groupes de discussion (liste, contacts, détail, page de messages).
            if (path.equals("groups") || path.equals("groups/contacts") || path.matches(GROUP)
                    || path.matches(GROUP + "/messages")) return tracking;
            if (path.equals("learning/practice") || path.equals("learning/practice-recommendations")
                    || path.equals("learning/cards") || path.equals("learning/cards/summary")
                    || path.equals("learning/cards/settings") || path.equals("learning/streak")) return learning;
            // EVO-128 : langue des consignes (réglage général et choix par cours).
            if (path.equals("learning/instruction-language")) return learning;
            // Vague 3 : suppression et export (permis en état restreint), demandes d'inscription et suppressions (administration),
            // modifications de séance, ressources et cours proposés (EVO-014), signalements (EVO-048).
            if (path.equals("me/deletion") || path.equals("me/export") || path.equals("admin/signups")
                    || path.matches("admin/signups/" + UUID_PATH) || path.equals("admin/deletions")) return identity;
            if (path.matches("learning/paths/" + UUID_PATH + "/adjustments") || path.equals("learning/resources")
                    || path.matches(RESOURCE) || path.equals("learning/course-recommendations")) return learning;
            if (path.equals("reports") || path.matches("reports/" + UUID_PATH)) return tracking;
            // EVO-058 : testeurs (verdicts, avis sur les modules) et synthèse de la recette.
            if (path.equals("tests/me") || path.equals("tests/overview") || path.equals("tests/module-reviews")) return tracking;
            // EVO-133 : qui a marqué quoi, verdicts et historique d'une fonctionnalité (administration).
            if (path.matches("tests/features/" + FEATURE_ID + "/results")) return tracking;
            // EVO-091 : avis et notes (mes retours ; boîte de réception, indicateurs et notes d'un contenu de l'administration).
            if (path.equals("feedback/me") || path.equals("feedback/inbox") || path.equals("feedback/kpis")
                    || path.equals("feedback/ratings") || path.matches("feedback/" + UUID_PATH)) return tracking;
            // Vague 4 : examens blancs et réglage d'auto-évaluation (EVO-018), suiveurs (EVO-022), annuaire et demandes (EVO-023).
            if (path.equals("assessments/mock-exams") || path.matches(MOCK_EXAM)
                    || path.matches("assessments/grading-settings/" + UUID_PATH)) return assessment;
            if (path.equals("me/followers") || path.equals("me/followed") || path.matches("learners/" + UUID_PATH + "/followers")
                    || path.equals("teachers") || path.equals("me/directory-card") || path.equals("teacher-requests")
                    || path.matches(TEACHER_REQUEST) || path.matches("admin/teachers/" + UUID_PATH + "/directory")
                    // EVO-073 : avis des élèves sur un professeur.
                    || path.matches("teachers/" + UUID_PATH + "/reviews")) return identity;
            if (path.matches("tracking/followed/" + UUID_PATH)) return tracking;
            // EVO-098 : écoles (recherche, mon école) et écoles de l'administration.
            if (path.equals("schools/search") || path.equals("schools/mine") || path.equals("admin/schools")
                    || path.matches(ADMIN_SCHOOL)) return identity;
            // EVO-103 et EVO-104 : aperçu avant de rejoindre une école, invitations de professeurs (principal, reçues).
            if (path.equals("schools/join-impact") || path.matches(SCHOOL + "/teacher-invitations")
                    || path.equals("me/school-invitations")) return identity;
            // EVO-099 à EVO-101 (Suivi) : journal d'une école et de l'administration, historique d'un élève, camarades,
            // classement, fil de l'école, conversations entre élèves.
            if (path.matches(SCHOOL + "/(journal|classmates|ranking|wall)") || path.equals("admin/journal")
                    || path.matches("learners/" + UUID_PATH + "/history") || path.equals("peers/threads")
                    || path.matches(PEER + "/messages") || path.equals("me/ranking")) return tracking;
            // EVO-102 : pièce d'identité du suiveur ; pièces à vérifier, adresse signée d'une pièce et élèves de moins
            // de 15 ans sans suiveur (administration).
            if (path.equals("me/identity-check") || path.equals("admin/identity-checks")
                    || path.matches(IDENTITY_CHECK + "/file") || path.equals("admin/minors")) return identity;
            // EVO-108 à EVO-111 : mes certificats et ma qualification, certificats d'un profil, ma demande « Devenir
            // professeur » ; certificats externes à vérifier, adresse signée d'un scan et demandes (administration).
            if (path.equals("me/certificates") || path.matches("users/" + UUID_PATH + "/certificates")
                    || path.equals("me/teacher-application") || path.equals("admin/language-certificates")
                    || path.matches(ADMIN_CERTIFICATE + "/file") || path.equals("admin/teacher-applications")) return identity;
            // EVO-142 : exemption du certificat d'un professeur (administration).
            if (path.matches(CERTIFICATE_EXEMPTION)) return identity;
            // EVO-119 (Suivi) : choix d'aide contextuelle du compte ; EVO-130 : statistiques de l'élève.
            if (path.equals("help") || path.equals("tracking/stats")) return tracking;
        }
        if (method.equals("POST")) {
            if (path.equals("invitations") || path.matches("invitations/" + UUID_PATH + "/(resend|cancel)")) return identity;
            if (path.equals("levels") || path.matches("catalogue/levels/" + LEVEL + "/versions")
                    || path.matches("catalogue/versions/" + UUID_PATH + "/(publish|retire)")) return catalogue;
            if (path.equals("media/uploads") || path.matches("media/uploads/" + UUID_PATH + "/finalize")) return media;
            if (path.equals("assessments/quiz")) return assessment;
            if (path.equals("learning/enrollments")
                    || path.matches("learning/enrollments/" + UUID_PATH + "/(proposal/validate|pause|resume|diagnostic)")) {
                return learning;
            }
            if (path.equals("assessments/diagnostics") || path.equals("assessments/exams")
                    || path.matches("assessments/exams/" + UUID_PATH + "/(submit|recordings|grading)")
                    || path.matches("assessments/exams/" + UUID_PATH + "/recordings/" + UUID_PATH + "/finalize")) return assessment;
            if (path.equals("tracking/messages")) return tracking;
            if (path.equals("catalogue/placement-tests") || path.matches("catalogue/placement-tests/" + UUID_PATH + "/publish")) {
                return catalogue;
            }
            if (path.equals("assessments/placements") || path.matches("assessments/placements/" + UUID_PATH + "/submit")
                    || path.equals("assessments/practice") || path.matches("assessments/practice/" + UUID_PATH + "/submit")) {
                return assessment;
            }
            // L'estimation est testée avant les motifs à identifiant.
            if (path.equals("learning/paths/estimate") || path.equals("learning/paths")) return learning;
            if (path.matches("learning/paths/" + UUID_PATH + "/(proposal/validate|pause|resume|advance|contracts|additions)")
                    || path.matches("learning/paths/" + UUID_PATH + "/contracts/" + NUMBER + "/(accept|reject)")
                    || path.matches("learning/paths/" + UUID_PATH + "/additions/" + UUID_PATH + "/remove")) return learning;
            // V4 : « speech/recordings » ne correspond jamais au motif d'identifiant (UUID hexadécimal).
            if (path.equals("assessments/exercises") || path.equals("assessments/speech")
                    || path.equals("assessments/speech/recordings") || path.equals("assessments/missions")
                    || path.matches("assessments/speech/" + UUID_PATH + "/review")
                    || path.matches("assessments/missions/" + UUID_PATH + "/(recordings|submit|review)")
                    || path.matches("assessments/(speech|missions)/" + UUID_PATH + "/recordings/" + UUID_PATH + "/finalize")) {
                return assessment;
            }
            if (path.matches("catalogue/films/" + SLUG + "/(publish|retire)")) return catalogue;
            if (path.equals("learning/words") || path.equals("learning/film-recommendations")
                    || path.matches("learning/film-recommendations/" + UUID_PATH + "/dismiss")) return learning;
            // P2 : messages et accusés de lecture, questions, avis lus ; photo de profil ; séries proposées et cartes.
            if (path.matches(THREAD + "(/read)?") || path.equals("questions")
                    || path.matches("questions/" + UUID_PATH + "/(messages|close|read)")
                    || path.equals("notifications/read") || path.equals("notifications/push/subscription/remove")
                    || path.equals("notifications/push/dispatch")) {
                return tracking;
            }
            if (path.equals(PROFILE_PHOTO) || path.matches(PROFILE_PHOTO + "/" + UUID_PATH + "/finalize")) return media;
            // EVO-129 : « en train d'écrire », suppression d'un message par son auteur (fils et groupes) ; groupes
            // (création, membres, retrait, départ, messages, accusé de lecture).
            if (path.equals("messages/typing") || path.matches(MESSAGE + "/delete")) return tracking;
            // EVO-129 : pièces jointes (réservation, contrôle, adresses de lecture), tenues par Médias pour Suivi.
            if (path.equals("messages/attachments") || path.matches("messages/attachments/" + UUID_PATH + "/finalize")
                    || path.equals("messages/attachments/links")) return tracking;
            if (path.equals("groups") || path.matches(GROUP + "/(members|leave|messages|read)")
                    || path.matches(GROUP + "/members/" + UUID_PATH + "/remove")) return tracking;
            // EVO-066 : félicitation d'un palier de la série montrée à l'élève.
            if (path.equals("learning/streak/celebrations")) return learning;
            if (path.equals("learning/practice-recommendations")
                    || path.matches("learning/practice-recommendations/" + UUID_PATH + "/dismiss")
                    || path.matches(CARD_ACTION)) return learning;
            // Vague 3 : inscription retirée, suppression demandée ou annulée (permises en état restreint), désactivation de
            // son compte et sa réactivation (EVO-071, permise en état « deactivated ») ; textes juridiques
            // acceptés par un compte existant (compte ouvert, §7.6) ; décisions de l'administration sur les demandes
            // d'inscription et les suppressions.
            if (path.equals(SIGNUP_COMPLETION)) return identity;
            if (path.equals("me/signup/withdraw") || path.equals("me/deletion") || path.equals("me/deletion/cancel")
                    || path.equals("me/deactivation") || path.equals("me/reactivation") || path.equals("me/terms")
                    || path.matches("admin/signups/" + UUID_PATH + "/(approve|reject)")
                    || path.matches("admin/users/" + UUID_PATH + "/(deletion(/cancel)?|super-admin)")) return identity;
            // EVO-096 : vérification du téléphone par SMS (compte ouvert, comme me/terms) : code demandé, puis code saisi.
            if (path.equals("me/phone/code") || path.equals("me/phone/verification")) return identity;
            // EVO-014 : modifications de séance, ressources du professeur, cours proposés et fichiers des ressources.
            if (path.matches("learning/paths/" + UUID_PATH + "/adjustments")
                    || path.matches("learning/paths/" + UUID_PATH + "/adjustments/" + UUID_PATH + "/cancel")
                    || path.equals("learning/resources") || path.matches(RESOURCE + "/archive")
                    || path.equals("learning/course-recommendations")
                    || path.matches("learning/course-recommendations/" + UUID_PATH + "/(dismiss|done)")) return learning;
            if (path.equals(RESOURCE_FILES) || path.matches(RESOURCE_FILES + "/" + UUID_PATH + "/finalize")) return media;
            // EVO-048 : signalements et leur traitement.
            if (path.equals("tests/ideas") || path.matches("tests/module-reviews/" + UUID_PATH + "/handle")) return tracking;
            // EVO-091 : avis, invitation à noter, note de recommandation ; réponse, « traité » et réouverture (administration).
            // EVO-127 : « Plus tard » ou « Ne plus demander pour ceci » sur une demande d'avis facultative.
            if (path.equals("feedback") || path.equals("feedback/prompts") || path.equals("feedback/nps")
                    || path.equals("feedback/prompts/dismiss")
                    || path.matches("feedback/" + UUID_PATH + "/(reply|handle|reopen)")) return tracking;
            if (path.equals("reports")
                    || path.matches("reports/" + UUID_PATH + "/(take|reply|note|resolve|reject|reopen|hide-message|read)")) {
                return tracking;
            }
            // EVO-017 : épreuves d'un examen de passage.
            if (path.matches(EXAM_SECTION + "/(start|submit|reopen)")) return assessment;
            // Vague 4 : examens blancs (EVO-018).
            if (path.equals("assessments/mock-exams") || path.matches(MOCK_SECTION + "/(start|submit)")
                    || path.matches(MOCK_EXAM + "/(recordings|abandon|grading|self-assessment)")
                    || path.matches(MOCK_EXAM + "/recordings/" + UUID_PATH + "/finalize")) return assessment;
            // EVO-022 : suiveurs invités, acceptés, refusés ou retirés ; EVO-023 : demandes de suivi et leurs décisions ;
            // EVO-072 : fin de l'accompagnement par l'élève ou par son professeur.
            if (path.equals("me/followers") || path.matches("me/followers/" + UUID_PATH + "/(revoke|accept|decline)")
                    || path.equals("me/teacher/leave") || path.matches("learners/" + UUID_PATH + "/release")
                    // EVO-073 et EVO-074 : demandes d'avis du professeur, avis masqué ou rendu visible par l'administration.
                    || path.equals("me/review-requests") || path.matches("admin/teacher-reviews/" + UUID_PATH + "/(hide|show)")
                    || path.matches("me/followed/" + UUID_PATH + "/(accept|leave)")
                    || path.matches("learners/" + UUID_PATH + "/followers")
                    || path.matches("learners/" + UUID_PATH + "/followers/" + UUID_PATH + "/revoke")
                    || path.equals("teacher-requests") || path.matches(TEACHER_REQUEST + "/(accept|decline|cancel|withdraw)")) {
                return identity;
            }
            // EVO-098 : écoles (création, demandes, code, réponses, retrait, départ, code renouvelé, principal) et
            // décisions de l'administration (suspension, réactivation, suppression, principal).
            if (path.equals("schools") || path.equals("schools/join") || path.equals("schools/requests/cancel")
                    || path.matches(SCHOOL + "/(requests|leave|code|principal)")
                    || path.matches(SCHOOL + "/requests/" + UUID_PATH + "/(accept|refuse)")
                    || path.matches(SCHOOL + "/members/" + UUID_PATH + "/remove")
                    || path.matches(ADMIN_SCHOOL + "/(suspend|reactivate|deletion|principal)")) return identity;
            // EVO-104 : invitations de professeurs par le principal, réponses du professeur, retrait par l'administration.
            if (path.matches(SCHOOL + "/teacher-invitations")
                    || path.matches(SCHOOL + "/teacher-invitations/" + UUID_PATH + "/(cancel|resend)")
                    || path.matches("me/school-invitations/" + UUID_PATH + "/(accept|decline)")
                    || path.matches(ADMIN_SCHOOL + "/members/" + UUID_PATH + "/remove")) return identity;
            // EVO-100 (Suivi) : publication et masquage sur le fil d'une école, message à un autre élève et accusé de lecture ;
            // EVO-145 : lecture du fil de l'école (non-lus de l'onglet « École »).
            if (path.matches(SCHOOL + "/wall") || path.matches(SCHOOL + "/wall/" + UUID_PATH + "/hide")
                    || path.matches(SCHOOL + "/wall/read") || path.matches(PEER + "/(messages|read)")) return tracking;
            // EVO-102 : dépôt de la pièce d'identité d'un suiveur (réservation, finalisation) ; décision de l'administration.
            if (path.equals("me/identity-document") || path.matches("me/identity-document/" + UUID_PATH + "/finalize")
                    || path.matches(IDENTITY_CHECK + "/(verify|refuse)")) return identity;
            // EVO-108 à EVO-111 : dépôt d'un certificat externe (réservation, finalisation), décision et retrait d'un
            // certificat LinguaKlar (administration), demande « Devenir professeur » et sa décision.
            if (path.equals("me/language-certificates") || path.matches(MY_CERTIFICATE + "/finalize")
                    || path.matches(ADMIN_CERTIFICATE + "/(verify|refuse)")
                    || path.matches("admin/certificates/" + REVOKED_CODE + "/revoke")
                    || path.equals("me/teacher-application") || path.matches(TEACHER_APPLICATION + "/(approve|refuse)")) {
                return identity;
            }
            // EVO-142 : exemption du certificat d'un professeur et son retrait (administration).
            if (path.matches(CERTIFICATE_EXEMPTION) || path.matches(CERTIFICATE_EXEMPTION + "/revoke")) return identity;
            // EVO-119 (Suivi) : « Revoir toutes les aides ».
            if (path.equals("help/reset")) return tracking;
        }
        if (method.equals("PUT")) {
            if (path.equals("learning/goal")) return learning;
            if (path.matches("assessments/exams/" + UUID_PATH + "/answers")) return assessment;
            if (path.matches("catalogue/levels/" + LEVEL) || path.matches("catalogue/versions/" + UUID_PATH)) return catalogue;
            if (path.matches("media/" + SLUG) && !path.equals("media/uploads") && !path.equals(PROFILE_PHOTO)
                    && !path.equals(RESOURCE_FILES)) return media;
            if (path.matches("learning/sessions/" + UUID_PATH + "/activities/" + SLUG + "/progress")
                    || path.matches("learning/enrollments/" + UUID_PATH + "/(availability|starting-point)")) return learning;
            if (path.matches("admin/users/" + UUID_PATH + "/(status|role|permissions|teacher|reviewer|testing|rights|rank|ads)")
                    || path.equals("admin/ads") || path.equals("admin/signup-settings")) return identity;
            if (path.equals("tests/results") || path.matches("tests/module-reviews/" + SLUG)) return tracking;
            // EVO-091 : note d'un contenu (une par compte et par contenu) ou d'une fonctionnalité.
            if (path.matches("feedback/ratings/(module|course|exercise|exam)/" + SLUG)
                    || path.matches("feedback/ratings/feature/" + FEEDBACK_AREA)) return tracking;
            if (path.equals("me/language") || path.equals("me/teacher-profile") || path.equals("me/native-language")) {
                return identity;
            }
            if (path.matches("catalogue/placement-tests/" + UUID_PATH)) return catalogue;
            if (path.matches("assessments/(placements|practice)/" + UUID_PATH + "/answers")) return assessment;
            if (path.matches("learning/paths/" + UUID_PATH + "/(objective|availability)")) return learning;
            if (path.matches("assessments/missions/" + UUID_PATH)) return assessment;
            if (path.matches("catalogue/films/" + SLUG)) return catalogue;
            // P2 : profil modifiable, réglages des avis et des cartes.
            if (path.equals("me/profile")) return identity;
            if (path.equals("notifications/settings") || path.equals("notifications/push/subscription")) return tracking;
            // EVO-081 : battement « En ligne » de l'interface.
            if (path.equals("presence")) return tracking;
            if (path.equals("learning/cards/settings")) return learning;
            // EVO-128 : langue des consignes choisie par l'élève.
            if (path.equals("learning/instruction-language")) return learning;
            // Vague 3 : ressource du professeur modifiée (EVO-014).
            if (path.matches(RESOURCE)) return learning;
            // Vague 4 : réponses d'un examen blanc et réglage d'auto-évaluation ; élève de moins de 15 ans ; annuaire.
            if (path.matches(MOCK_EXAM + "/answers") || path.matches("assessments/grading-settings/" + UUID_PATH)) return assessment;
            // EVO-074 : avis d'un élève sur son professeur, actuel ou ancien.
            if (path.matches("learners/" + UUID_PATH + "/under-15") || path.matches("admin/teachers/" + UUID_PATH + "/directory")
                    || path.matches("teachers/" + UUID_PATH + "/review")) {
                return identity;
            }
            // EVO-098 : école (nom et description, réglages, référent d'un élève) ; école vue par l'administration.
            if (path.matches(SCHOOL) || path.matches(SCHOOL + "/settings")
                    || path.matches(SCHOOL + "/learners/" + UUID_PATH + "/referent") || path.matches(ADMIN_SCHOOL)) {
                return identity;
            }
            // Logo de l'école (principal ; l'administration le retire) ; consentement à l'analyse d'utilisation.
            if (path.matches(SCHOOL + "/logo") || path.matches(ADMIN_SCHOOL + "/logo") || path.equals("me/analytics-consent")) {
                return identity;
            }
            // EVO-101 (Suivi) : se retirer du classement de son école, ou y revenir.
            if (path.equals("me/ranking")) return tracking;
            // EVO-119 (Suivi) : choix pour une aide contextuelle, aide activée ou coupée.
            if (path.matches(HELP_TIP) || path.equals("help/settings")) return tracking;
            // EVO-129 : réaction par émoji sur un message (fils et groupes) ; nom, image et rôle d'un membre d'un groupe.
            if (path.matches(MESSAGE + "/reaction")) return tracking;
            if (path.matches(GROUP) || path.matches(GROUP + "/photo")
                    || path.matches(GROUP + "/members/" + UUID_PATH)) return tracking;
        }
        if ((method.equals("PATCH") || method.equals("DELETE")) && path.matches("learning/words/" + UUID_PATH)) return learning;
        // P2 : retrait d'une photo de profil par l'administration (modération).
        if (method.equals("DELETE") && path.matches(ADMIN_PHOTO)) return identity;
        // EVO-102 : retrait par le suiveur de sa pièce d'identité en attente.
        if (method.equals("DELETE") && path.equals("me/identity-check")) return identity;
        // EVO-108 : retrait par son titulaire d'un certificat externe pas encore décidé.
        if (method.equals("DELETE") && path.matches(MY_CERTIFICATE)) return identity;
        throw HttpError.notFound("Cette route API est inconnue.");
    }

    private ServiceClient.Result call(String target, String path, String method, SupabaseAuth.Account user,
                                      JsonNode body, String requestId) {
        // Le jeton Supabase de l'utilisateur ne part que vers Médias, directement ou via la séance d'Apprentissage
        // qui demande les adresses temporaires de ses supports : les politiques Storage s'appliquent à l'utilisateur.
        // Les évaluations lisent et déposent aussi des fichiers privés (sons d'écoute, enregistrements oraux), comme le
        // test de niveau, l'entraînement et les activités de la bibliothèque (adresses temporaires des supports).
        // V4 : missions et répétitions orales (enregistrements de l'élève) et sons du lexique de la bibliothèque.
        // P2 : cartes du jour et carte renvoyée après une note, une suspension ou une réactivation (sons segmentés du
        // lexique) ; profil (Identités vérifie et associe la photo chez Médias pour le compte de l'utilisateur) et retrait
        // d'une photo par l'administration.
        // Vague 3 : ressource du professeur et cours proposés (adresses signées de leurs fichiers, demandées à Médias avec le
        // jeton du lecteur) ; les épreuves d'un examen de passage suivent le préfixe des examens. Jamais pour les
        // signalements, l'inscription, la suppression ni l'export.
        // Vague 4 : examens blancs (adresses signées des supports, dépôt de l'oral) ; jamais pour le réglage d'auto-évaluation,
        // les suiveurs, la synthèse du suiveur, l'annuaire ni les demandes de suivi.
        // EVO-102 : finalisation de la pièce d'identité d'un suiveur (Médias la lit avec son jeton) et adresse signée de la
        // pièce pour l'administration (signée avec son jeton) ; jamais pour la réservation, la décision ni les mineurs.
        // EVO-108 : de même pour le scan d'un certificat externe (finalisation par son titulaire, adresse signée pour
        // l'administration) ; jamais pour la réservation, la décision, le retrait ni la demande « Devenir professeur ».
        String token = target.equals(media) || method.equals("GET") && path.matches("/v1/learning/sessions/" + UUID_PATH)
                || method.equals("GET") && path.matches("/v1/" + RESOURCE)
                || method.equals("GET") && path.matches("/v1/learning/course-recommendations([?]learnerId=" + UUID_PATH + ")?")
                || path.startsWith("/v1/assessments/exams") || path.startsWith("/v1/assessments/placements")
                || path.startsWith("/v1/assessments/mock-exams")
                || path.startsWith("/v1/assessments/practice")
                || path.startsWith("/v1/assessments/missions") || path.startsWith("/v1/assessments/speech")
                || method.equals("GET") && path.matches("/v1/learning/library/" + UUID_PATH + "/activities/" + SLUG)
                || method.equals("GET") && path.matches("/v1/" + LEXICON + "([?]learnerId=" + UUID_PATH + ")?")
                || method.equals("GET") && path.matches("/v1/learning/cards([?].*)?")
                || method.equals("POST") && path.matches("/v1/" + CARD_ACTION)
                || method.equals("PUT") && path.equals("/v1/me/profile")
                || method.equals("DELETE") && path.matches("/v1/" + ADMIN_PHOTO)
                || method.equals("POST") && path.matches("/v1/me/identity-document/" + UUID_PATH + "/finalize")
                || method.equals("GET") && path.matches("/v1/" + IDENTITY_CHECK + "/file")
                || method.equals("POST") && path.matches("/v1/" + MY_CERTIFICATE + "/finalize")
                || method.equals("GET") && path.matches("/v1/" + ADMIN_CERTIFICATE + "/file")
                // EVO-129 : image d'un groupe (Médias l'attribue et efface la précédente avec le jeton de l'auteur) ; pièces
                // jointes : dépôt, contrôle et effacement avec le jeton de leur auteur, adresses signées avec celui du lecteur.
                || method.equals("PUT") && path.matches("/v1/" + GROUP + "/photo")
                || method.equals("POST") && (path.equals("/v1/messages/attachments") || path.equals("/v1/messages/attachments/links")
                        || path.matches("/v1/messages/attachments/" + UUID_PATH + "/finalize")
                        || path.matches("/v1/" + MESSAGE + "/delete"))
                || GameRoutes.needsUserToken(method, path)
                ? user.token() : "";
        // L'adresse vérifiée ne part qu'avec le profil et avec l'inscription à terminer (EVO-097), qui en a besoin.
        String email = path.equals("/v1/me") || method.equals("POST") && path.equals("/v1/" + SIGNUP_COMPLETION)
                ? user.email() : "";
        String key = path.equals("/v1/assessments/quiz") || path.equals("/v1/assessments/diagnostics")
                || path.equals("/v1/assessments/exercises")
                || path.matches("/v1/assessments/(exams|placements|practice|missions)/" + UUID_PATH + "/submit")
                || path.matches("/v1/" + EXAM_SECTION + "/submit") || path.matches("/v1/" + MOCK_SECTION + "/submit")
                ? headers.getHeaderString("Idempotency-Key") : null;
        if (key != null && !key.matches("[A-Za-z0-9._-]{1,128}")) {
            throw HttpError.badRequest("Clé de remise invalide.");
        }
        return services.exchange(target, path, method, user.id(), body, token, email, user.emailVerified(), requestId, key == null ? "" : key);
    }

    /** Valeur libre d'un paramètre (texte cherché) encodée pour l'adresse relayée : espaces en %20. */
    static String encode(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8).replace("+", "%20");
    }

    private void verifyOrigin() {
        if ((cloudRun || originSecret.isPresent())
                && !Secrets.match(originSecret.orElse(null), headers.getHeaderString("X-Linguacap-Origin"))) {
            throw HttpError.forbidden("Origine API non autorisée.");
        }
    }

    private static Response response(int status, Object body, String requestId) {
        return Response.status(status).type(MediaType.APPLICATION_JSON_TYPE)
                .header("Cache-Control", "no-store").header("X-Request-Id", requestId).entity(body).build();
    }
}
