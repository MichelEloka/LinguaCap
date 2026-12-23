package org.linguacap.tracking;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.MediaType;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import org.jboss.logging.Logger;
import org.linguacap.common.HttpError;
import org.linguacap.common.RequestLog;
import org.linguacap.tracking.ExchangeDirectory.Learner;
import org.linguacap.tracking.ExchangeRules.Caller;
import org.linguacap.tracking.ExchangeStore.AvisRow;

/**
 * Centre de notifications (EVO-011). Le résumé {@code GET /notifications/summary} compte les « À traiter » en direct à
 * chaque lecture, chez leur propriétaire : messages non lus, questions et signalements (vague 3) dans Suivi, contrats à
 * décider chez Apprentissage, remises à corriger chez Évaluations, demandes d'inscription et suppressions en attente
 * chez Identités (administration) ; appels parallèles, 2 s ; une source injoignable est signalée, jamais comptée 0.
 * Aucun compte ne dépend du traitement périodique. Les avis (faits passés) sont importés à la lecture
 * (NotificationFeed) puis servis ici, hors catégories masquées.
 *
 * <p>Suiveur (EVO-022) : jamais du personnel ; son seul « À traiter » est celui des messages non lus de ses fils avec
 * les élèves qu'il suit (liens actifs lus chez Identités). Professeur (EVO-023) : demandes de suivi reçues, comptées
 * chez Identités ({@code teacherRequests}, absent avant son déploiement : rien n'est affiché) ; invitations d'école
 * reçues ({@code school_invitations}, EVO-106, vers « Mon école »).
 *
 * <p>Administration (EVO-058) : retours des testeurs à l'état « nouveau » et avis sur les modules non pris en compte
 * ({@code tests}, détail { feedback, reviews }), hors de l'élément des signalements. Avis et notes (EVO-091) : avis à
 * traiter ({@code feedback}, détail { new, lowRated } : contenus en alerte, comptes de test exclus).
 *
 * <p>Certificats et professeurs certifiés (EVO-109 à EVO-111) : certificats de langue externes à vérifier
 * ({@code language_certificates}) et demandes « Devenir professeur » ({@code teacher_applications}), comptés chez
 * Identités pour l'administration qui en a le droit ; copies d'examen de passage à corriger par un correcteur
 * indépendant ({@code certification_grading}), comptées chez Évaluations.
 *
 * <p>Notifications sur l'appareil (EVO-138) : chaque lecture du résumé retient les « À traiter » vus par la personne
 * ({@link AttentionWatch#remember}) ; hors connexion, seuls les nouveaux éléments lui sont annoncés ({@link AttentionWatch}),
 * relevés aussi à chaque {@code POST /notifications/push/dispatch}.
 */
@Path("/v1/notifications")
@Produces(MediaType.APPLICATION_JSON)
public class NotificationResource {
    private static final Logger LOG = Logger.getLogger(NotificationResource.class);
    /** Attente maximale de l'import des avis par une lecture (le passage continue ensuite en arrière-plan). */
    static final Duration FEED_WAIT = Duration.ofMillis(1500);

    @Inject ExchangeDirectory directory;
    @Inject ExchangeStore store;
    @Inject AttentionClient attention;
    @Inject NotificationFeed feed;
    @Inject ReportStore reports;
    @Inject TestStore tests;
    @Inject FeedbackStore feedback;
    @Inject SchoolStore schools;
    @Inject Pushes pushes;
    @Inject GroupStore groups;
    @Inject AttentionWatch watch;

    /** Signalements « ce mot existe » à relire (EVO-160) : onglet du lexique LinguaKlar. */
    static final String WORD_REPORTS_LINK = "/espace/quiz-linguaklar/lexique?onglet=signalements";
    static final Duration DISPATCH_IMPORT_WAIT = Duration.ofSeconds(3);
    static final Duration DISPATCH_WAIT = Duration.ofSeconds(4);

    @GET
    @Path("/summary")
    public Summary summary() {
        // L'import des avis (s'il est dû) avance pendant que les comptes sont lus ; il est attendu avant les avis non lus.
        CompletableFuture<NotificationFeed.Result> imported = feed.start();
        Caller caller = directory.caller();
        long deadline = System.nanoTime() + AttentionClient.TIMEOUT.toNanos();
        String requestId = RequestLog.active();
        // Liste positive : le suiveur, l'élève et tout rôle inconnu n'ont ni corrections ni comptes à traiter.
        boolean staffCorrections = caller.staff() && (caller.teacher() || caller.admin() || caller.correction());
        CompletableFuture<JsonNode> contracts = caller.learner() || caller.teacher() || caller.admin()
                ? attention.contracts(caller.id(), requestId) : null;
        CompletableFuture<JsonNode> corrections = staffCorrections ? attention.corrections(caller.id(), requestId) : null;
        CompletableFuture<JsonNode> accounts = caller.admin() || caller.teacher()
                ? attention.accounts(caller.id(), requestId) : null;

        List<Todo> todo = new ArrayList<>();
        List<String> unavailable = new ArrayList<>();
        Map<String, Integer> local = new LinkedHashMap<>();
        try {
            local = caller.learner() ? learnerCounts(caller) : caller.follower() ? followerCounts(caller) : staffCounts(caller);
        } catch (WebApplicationException error) {
            LOG.warnf("Exchange counts unavailable (HTTP %d)", error.getResponse().getStatus());
            if (caller.learner()) unavailable.addAll(List.of("messages", "answers"));
            else if (caller.follower()) unavailable.add("messages");
            else unavailable.addAll(List.of("questions", "messages"));
        }
        NotificationFeed.await(imported, FEED_WAIT);
        List<String> muted = store.muted(caller.id());
        int unreadUpdates = store.unreadAvis(caller.id(), muted);

        Integer watchedWords = null;
        if (contracts != null) {
            JsonNode body = AttentionClient.await(contracts, deadline, "learning");
            int count = AttentionClient.count(body, "contractsToDecide");
            if (count < 0) unavailable.add("contracts");
            else add(todo, "contracts", count, caller.learner() ? "/espace/contrat" : "/espace/contrats", null);
            // EVO-160 : mots signalés « ce mot existe » à relire (administrateur qui a le droit « Quiz LinguaKlar »).
            if (caller.admin() && body != null && body.has("wordReports")) {
                int words = AttentionClient.count(body, "wordReports");
                if (words < 0) {
                    unavailable.add("word_reports");
                } else {
                    watchedWords = words;
                    add(todo, "word_reports", words, WORD_REPORTS_LINK, null);
                }
            }
        }
        // EVO-138 : comptes suivis (sources lues ci-dessous), point de départ des annonces sur l'appareil.
        JsonNode watchedCorrections = null;
        JsonNode watchedAccounts = null;
        Integer watchedReports = null;
        Integer watchedTests = null;
        Integer watchedFeedback = null;
        Integer watchedLow = null;
        if (corrections != null) {
            JsonNode body = AttentionClient.await(corrections, deadline, "assessment");
            watchedCorrections = body;
            int copies = AttentionClient.count(body, "copies");
            int missions = AttentionClient.count(body, "missions");
            int oral = AttentionClient.count(body, "oral");
            if (copies < 0 || missions < 0 || oral < 0) {
                unavailable.add("corrections");
            } else {
                Map<String, Integer> detail = new LinkedHashMap<>();
                detail.put("copies", copies);
                detail.put("missions", missions);
                detail.put("oral", oral);
                add(todo, "corrections", copies + missions + oral, "/espace/corrections", detail);
            }
            // EVO-109 : copies d'examen de passage qui attendent l'appelant comme correcteur indépendant.
            certificationGrading(todo, unavailable, body);
        }
        if (caller.learner()) {
            add(todo, "answers", local.getOrDefault("answers", 0), "/espace/questions", null);
        } else if (!caller.follower()) {
            add(todo, "questions", local.getOrDefault("questions", 0), "/espace/questions", null);
        }
        // Groupes de discussion (EVO-129) : leurs non-lus comptent avec ceux des fils.
        int groupUnread = 0;
        if (!caller.admin() && !caller.follower() && groups != null && !unavailable.contains("messages")) {
            try {
                groupUnread = groups.unread(caller.id());
            } catch (WebApplicationException error) {
                LOG.warn("Group unread count unavailable");
            }
        }
        add(todo, "messages", local.getOrDefault("messages", 0) + groupUnread, "/espace/messages", null);
        // Messages entre élèves d'une école (EVO-100) : non lus de l'élève.
        if (caller.learner() && schools != null) {
            try {
                add(todo, "peers", schools.peerUnread(caller.id()), ReportRules.PEERS_LINK, null);
            } catch (WebApplicationException error) {
                unavailable.add("peers");
            }
        }
        // EVO-146 : demandes d'adhésion qui attendent le principal (jusqu'ici annoncées sur l'appareil, absentes de la cloche).
        if (caller.teacher() && schools != null) {
            try {
                add(todo, "school_requests", schools.pendingRequests(caller.id()), "/espace/ecole?onglet=demandes", null);
            } catch (WebApplicationException error) {
                unavailable.add("school_requests");
            }
        }
        // Signalements (EVO-048) : nouveaux et pris en charge par l'appelant, dans sa portée (administration : tous ;
        // permission Catalogue : contenus et supports d'activité hors examen).
        ReportRules.Viewer viewer = ReportResource.viewer(caller, directory.me());
        if (viewer.handler()) {
            try {
                watchedReports = reports.todo(viewer);
                add(todo, "reports", watchedReports, "/espace/signalements", null);
            } catch (WebApplicationException error) {
                unavailable.add("reports");
            }
        }
        // Recette (EVO-058) : retours des testeurs nouveaux et avis sur les modules à lire, pour l'administration.
        if (caller.admin()) {
            try {
                TestStore.Todo pending = tests.todo();
                watchedTests = pending.feedback() + pending.reviews();
                Map<String, Integer> detail = new LinkedHashMap<>();
                detail.put("feedback", pending.feedback());
                detail.put("reviews", pending.reviews());
                add(todo, "tests", pending.feedback() + pending.reviews(), "/espace/tests?onglet=retours", detail);
            } catch (WebApplicationException error) {
                unavailable.add("tests");
            }
            // Avis et notes (EVO-091) : avis à traiter, contenus en alerte en détail.
            try {
                FeedbackStore.Todo pending = feedback.todo();
                watchedFeedback = pending.fresh();
                watchedLow = pending.lowRated();
                Map<String, Integer> detail = new LinkedHashMap<>();
                detail.put("new", pending.fresh());
                detail.put("lowRated", pending.lowRated());
                add(todo, "feedback", pending.fresh(), FeedbackRules.BOX_LINK, detail);
            } catch (WebApplicationException error) {
                unavailable.add("feedback");
            }
        }
        if (accounts != null) {
            JsonNode body = AttentionClient.await(accounts, deadline, "identity");
            if (body == null) {
                unavailable.addAll(caller.admin() ? List.of("signups", "deletions") : List.of("teacher_requests"));
            } else if (!body.isEmpty()) {
                // Demandes de suivi reçues (EVO-023) : compte absent avant le déploiement d'Identités, rien n'est affiché.
                if (body.has("teacherRequests")) {
                    int requests = AttentionClient.count(body, "teacherRequests");
                    int late = AttentionClient.count(body, "teacherRequestsOverdue");
                    if (requests < 0) unavailable.add("teacher_requests");
                    else add(todo, "teacher_requests", requests, "/espace/demandes", late > 0 ? Map.of("overdue", late) : null);
                }
                // Invitations d'école reçues par le professeur (EVO-106), absentes avant le déploiement d'Identités.
                if (body.has("schoolInvitations")) {
                    int invitations = AttentionClient.count(body, "schoolInvitations");
                    if (invitations < 0) unavailable.add("school_invitations");
                    else add(todo, "school_invitations", invitations, "/espace/ecole", null);
                }
            }
            if (body != null && !body.isEmpty() && caller.admin()) {
                watchedAccounts = body;
                int signups = AttentionClient.count(body, "signupsToReview");
                int overdue = AttentionClient.count(body, "signupsOverdue");
                int deletions = AttentionClient.count(body, "deletionsWaiting");
                // Demandes en attente depuis plus de 14 jours : la cloche passe en rouge (detail.overdue).
                if (signups < 0) unavailable.add("signups");
                else add(todo, "signups", signups, "/espace/utilisateurs?onglet=demandes",
                        overdue > 0 ? Map.of("overdue", overdue) : null);
                if (deletions < 0) unavailable.add("deletions");
                else add(todo, "deletions", deletions, "/espace/utilisateurs?onglet=suppressions", null);
                // EVO-102 : élèves de moins de 15 ans sans suiveur à moins de 7 jours de l'échéance ; pièces d'identité
                // des suiveurs à vérifier (administrateur qui a le droit « identities.verify » seulement).
                if (body.has("minorsDue")) {
                    int minors = AttentionClient.count(body, "minorsDue");
                    if (minors < 0) unavailable.add("minors");
                    else add(todo, "minors", minors, "/espace/utilisateurs?onglet=mineurs", null);
                }
                if (body.has("identityChecks")) {
                    int identityChecks = AttentionClient.count(body, "identityChecks");
                    if (identityChecks < 0) unavailable.add("identity_checks");
                    else add(todo, "identity_checks", identityChecks, "/espace/utilisateurs?onglet=identites", null);
                }
                // EVO-110 et EVO-111 : certificats externes à vérifier, demandes « Devenir professeur ».
                certificationAccounts(todo, unavailable, body);
            }
        }
        // EVO-138 : ce que la personne voit ici ne lui sera pas annoncé sur ses appareils.
        if (watch != null) {
            watch.remember(caller.id(), PushRules.watched(watchedCorrections, watchedAccounts, watchedReports, watchedTests,
                    watchedFeedback, watchedLow, watchedWords));
        }
        int total = unreadUpdates + todo.stream().mapToInt(Todo::count).sum();
        return new Summary(total, todo, unreadUpdates, unavailable, Instant.now().toString());
    }

    /** Avis du compte, les plus récents d'abord (hors catégories masquées) ; nextBefore : page plus ancienne. */
    @GET
    public Page items(@QueryParam("before") String beforeValue, @QueryParam("limit") Integer limitValue) {
        Caller caller = directory.caller();
        var before = ExchangeRules.before(beforeValue);
        int limit = ExchangeRules.limit(limitValue);
        if (before == null) feed.refresh(FEED_WAIT);
        List<AvisRow> rows = store.avis(caller.id(), store.muted(caller.id()), before, limit + 1);
        boolean more = rows.size() > limit;
        List<AvisRow> page = more ? rows.subList(0, limit) : rows;
        List<Item> items = page.stream().map(row -> new Item(row.id(), row.kind(), row.title(), row.body(), row.link(),
                row.learnerId(), MessageResource.instant(row.createdAt()), MessageResource.instant(row.readAt()))).toList();
        return new Page(items, more && !page.isEmpty() ? MessageResource.instant(page.get(page.size() - 1).createdAt()) : null);
    }

    /** Avis lus : les identifiants donnés (100 au plus ; ceux d'un autre destinataire sont ignorés) ou tous. */
    @POST
    @Path("/read")
    @Consumes(MediaType.APPLICATION_JSON)
    public ReadResult read(ReadRequest request) {
        Caller caller = directory.caller();
        boolean all = request != null && Boolean.TRUE.equals(request.all());
        List<UUID> ids = new ArrayList<>();
        if (request != null && request.ids() != null) {
            if (request.ids().size() > 100) throw HttpError.badRequest("100 avis au plus à la fois.");
            for (String id : request.ids()) ids.add(ExchangeRules.uuid(id, "Identifiant d’avis invalide."));
        }
        if (!all && ids.isEmpty()) throw HttpError.badRequest("Indiquez les avis lus (ids) ou tous (all).");
        return new ReadResult(store.markAvisRead(caller.id(), ids, all, store.muted(caller.id())));
    }

    @GET
    @Path("/settings")
    public Settings settings() {
        return new Settings(store.muted(directory.caller().id()));
    }

    @PUT
    @Path("/settings")
    @Consumes(MediaType.APPLICATION_JSON)
    public Settings saveSettings(Settings request) {
        Caller caller = directory.caller();
        List<String> muted = ExchangeRules.muted(request == null ? null : request.muted());
        return new Settings(store.saveMuted(caller.id(), muted));
    }

    // --- Notifications push sur l'appareil (EVO-063) ---------------------------------------------------------------

    /** Clé publique VAPID à donner au navigateur (applicationServerKey) ; null tant que l'envoi n'est pas configuré. */
    @GET
    @Path("/push")
    public PushSettings push() {
        directory.caller();
        return new PushSettings(pushes.publicKey());
    }

    /**
     * Enregistre l'appareil du compte (PushSubscription du navigateur) : adresse d'un service push connu, clés de
     * chiffrement valides. Une adresse déjà connue passe à ce compte ; 10 appareils au plus par compte. 204.
     */
    @PUT
    @Path("/push/subscription")
    @Consumes(MediaType.APPLICATION_JSON)
    public void subscribe(PushSubscription request) {
        Caller caller = directory.caller();
        if (pushes.publicKey() == null) {
            throw HttpError.unavailable("Les notifications sur l’appareil ne sont pas encore disponibles.");
        }
        Pushes.Subscription subscription;
        try {
            subscription = Pushes.validated(request == null ? null : request.endpoint(),
                    request == null || request.keys() == null ? null : request.keys().p256dh(),
                    request == null || request.keys() == null ? null : request.keys().auth());
        } catch (IllegalArgumentException error) {
            throw HttpError.badRequest(error.getMessage());
        }
        try {
            pushes.subscribe(caller.id(), subscription);
        } catch (IllegalStateException error) {
            LOG.errorf("Push subscription failed: %s", error.getMessage());
            throw HttpError.unavailable("L’appareil n’a pas pu être enregistré. Réessayez dans un instant.");
        }
    }

    /** Retire l'appareil de ce compte (déconnexion, désactivation) ; sans effet sur un appareil inconnu. 204. */
    @POST
    @Path("/push/subscription/remove")
    @Consumes(MediaType.APPLICATION_JSON)
    public void unsubscribe(PushEndpoint request) {
        Caller caller = directory.caller();
        String endpoint = request == null ? null : request.endpoint();
        if (endpoint == null || endpoint.isBlank() || endpoint.length() > WebPush.MAX_ENDPOINT) {
            throw HttpError.badRequest("Indiquez l’adresse d’envoi de l’appareil (endpoint).");
        }
        try {
            pushes.unsubscribe(caller.id(), endpoint);
        } catch (IllegalStateException error) {
            LOG.errorf("Push unsubscription failed: %s", error.getMessage());
            throw HttpError.unavailable("L’appareil n’a pas pu être retiré. Réessayez dans un instant.");
        }
    }

    /**
     * Envoi immédiat (EVO-078), demandé par l'interface après une action : importe les avis en attente (événements des
     * autres services) et vide la file des notifications push, dans la requête (au plus quelques secondes). 204.
     */
    @POST
    @Path("/push/dispatch")
    public void dispatch() {
        directory.caller();
        if (pushes.publicKey() == null) return;
        feed.refresh(DISPATCH_IMPORT_WAIT);
        // EVO-138 : nouveaux « À traiter » des comptes hors connexion (relevé de 20 s en 20 s au plus).
        watch.request(DISPATCH_IMPORT_WAIT, false);
        pushes.dispatch(DISPATCH_WAIT);
    }

    // --- Comptes en direct du Suivi -------------------------------------------------------------------------------

    /**
     * Élève : messages non lus (fils du personnel et fils de ses suiveurs) et réponses non vues à ses questions.
     */
    private Map<String, Integer> learnerCounts(Caller caller) {
        Map<String, Integer> counts = new LinkedHashMap<>();
        counts.put("messages", store.unread(List.of(caller.id()), null, caller.id(), true)
                + store.followerUnread(List.of(caller.id()), null, caller.id(), true));
        counts.put("answers", store.unseenAnswers(caller.id()));
        return counts;
    }

    /**
     * Suiveur : messages non lus des élèves qu'il suit, liens actifs seulement (lus chez Identités, sans cache), et ceux
     * de l'équipe dans son propre fil (EVO-144).
     */
    private Map<String, Integer> followerCounts(Caller caller) {
        Set<UUID> followed = new LinkedHashSet<>();
        for (ExchangeDirectory.FollowLink link : directory.followLinksOfFollower(caller.id())) {
            if (link.active() && caller.id().equals(link.followerId())) followed.add(link.learnerId());
        }
        Map<String, Integer> counts = new LinkedHashMap<>();
        counts.put("messages", store.followerUnread(followed, caller.id(), caller.id(), false)
                + store.unread(List.of(caller.id()), ExchangeRules.TEAM, caller.id(), true));
        return counts;
    }

    /**
     * Personnel : messages des élèves non lus dans ses fils (professeur référent : fils « teacher » de ses élèves ;
     * correcteur désigné : fils « reviewer » ; administration : fils de l'équipe, avec le droit messages.team seulement,
     * EVO-144) et questions ouvertes auxquelles il répond (administration : élèves autonomes sans correcteur, Q8). Un
     * professeur ou un membre du personnel compte aussi les messages de l'équipe dans son propre fil (EVO-144).
     */
    private Map<String, Integer> staffCounts(Caller caller) {
        int messages = 0;
        int questions = 0;
        if (!caller.admin()) messages += store.unread(List.of(caller.id()), ExchangeRules.TEAM, caller.id(), true);
        if (caller.teacher()) {
            Set<UUID> learners = directory.roster().keySet();
            messages += store.unread(learners, ExchangeRules.TEACHER, caller.id(), false);
            questions += store.openQuestions(learners);
        }
        if (caller.correction()) {
            Set<UUID> reviewed = directory.reviewed().keySet();
            messages += store.unread(reviewed, ExchangeRules.REVIEWER, caller.id(), false);
            questions += store.openQuestions(reviewed);
        }
        if (caller.admin()) {
            if (caller.teamWriter()) messages += store.unread(null, ExchangeRules.TEAM, caller.id(), false);
            List<UUID> asking = store.learnersWithOpenQuestions();
            List<UUID> orphans = new ArrayList<>();
            for (Learner learner : directory.learners(asking).values()) {
                if (ExchangeRules.ADMIN.equals(ExchangeRules.responder(learner.team()))) orphans.add(learner.id());
            }
            questions += store.openQuestions(orphans);
        }
        Map<String, Integer> counts = new LinkedHashMap<>();
        counts.put("messages", messages);
        counts.put("questions", questions);
        return counts;
    }

    /**
     * « À traiter » de la certification chez Identités, pour l'administration (EVO-110, EVO-111) : certificats de langue
     * externes à vérifier ({@code languageCertificates}, seulement avec le droit « certificates.verify ») et demandes
     * « Devenir professeur » à décider ({@code teacherApplications}, avec « signups.decide »). Champs absents (droit
     * manquant, Identités pas encore déployé) : rien n'est affiché ; un compte illisible rend l'élément indisponible.
     */
    static void certificationAccounts(List<Todo> todo, List<String> unavailable, JsonNode body) {
        if (body == null) return;
        if (body.has("languageCertificates")) {
            int certificates = AttentionClient.count(body, "languageCertificates");
            if (certificates < 0) unavailable.add("language_certificates");
            else add(todo, "language_certificates", certificates, "/espace/utilisateurs?onglet=certificats", null);
        }
        if (body.has("teacherApplications")) {
            int applications = AttentionClient.count(body, "teacherApplications");
            if (applications < 0) unavailable.add("teacher_applications");
            else add(todo, "teacher_applications", applications, "/espace/utilisateurs?onglet=demandes", null);
        }
    }

    /**
     * Copies d'examen de passage à corriger par l'appelant, correcteur indépendant (EVO-109 : administration qui a le
     * droit « certificates.grade » ou correcteur désigné), comptées par Évaluations ({@code certification}). Champ
     * absent (Évaluations pas encore déployé) : rien n'est affiché, sans rendre les corrections indisponibles.
     */
    static void certificationGrading(List<Todo> todo, List<String> unavailable, JsonNode body) {
        if (body == null || !body.has("certification")) return;
        int copies = AttentionClient.count(body, "certification");
        if (copies < 0) unavailable.add("certification_grading");
        else add(todo, "certification_grading", copies, "/espace/corrections?onglet=certification", null);
    }

    /** « À traiter » : une ligne par genre ayant au moins un élément. */
    private static void add(List<Todo> todo, String kind, int count, String link, Map<String, Integer> detail) {
        if (count > 0) todo.add(new Todo(kind, count, link, detail));
    }

    public record Todo(String kind, int count, String link, Map<String, Integer> detail) {}

    public record Summary(int total, List<Todo> todo, int unreadUpdates, List<String> unavailable, String checkedAt) {}

    public record Item(UUID id, String kind, String title, String body, String link, UUID learnerId, String createdAt,
                       String readAt) {}

    public record Page(List<Item> items, String nextBefore) {}

    public record ReadRequest(List<String> ids, Boolean all) {}

    public record ReadResult(int unreadUpdates) {}

    public record Settings(List<String> muted) {}

    public record PushSettings(String publicKey) {}

    public record PushKeys(String p256dh, String auth) {}

    /** Forme de PushSubscription.toJSON() ; expirationTime est accepté et ignoré. */
    public record PushSubscription(String endpoint, Long expirationTime, PushKeys keys) {}

    public record PushEndpoint(String endpoint) {}
}
