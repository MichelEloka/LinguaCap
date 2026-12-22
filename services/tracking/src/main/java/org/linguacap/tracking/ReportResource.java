package org.linguacap.tracking;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.MissingNode;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.linguacap.common.HttpError;
import org.linguacap.common.IdentityClient;
import org.linguacap.common.Permissions;
import org.linguacap.common.ServiceClient;
import org.linguacap.tracking.ExchangeDirectory.Learner;
import org.linguacap.tracking.ExchangeRules.Caller;
import org.linguacap.tracking.ExchangeStore.Person;
import org.linguacap.tracking.ReportRules.Viewer;
import org.linguacap.tracking.ReportStore.EventRow;
import org.linguacap.tracking.ReportStore.ReportRow;

/**
 * Signalements (EVO-048) : tout utilisateur connecté signale un élément d'activité (même ancre que les questions sur le
 * cours, vérifiée au catalogue sans corrigé), un message d'un fil qu'il lit, une réponse à une question qu'il lit ou un
 * écran ; l'équipe traite la file (Q7) ; le signaleur suit ses signalements et reçoit un avis à la réponse et à la
 * clôture. Pendant un examen, le signalement reste permis et n'est servi qu'à l'administration.
 *
 * <p>Retours des testeurs (EVO-058) : un testeur signale aussi une fonctionnalité de son catalogue (cible
 * {@code feature}, bogue ou idée), traitée par l'administration seule ; ces retours sont servis par le filtre
 * {@code target=feature} et exclus sans lui de « Mes signalements » et de la file.
 */
@Path("/v1/reports")
@Produces(MediaType.APPLICATION_JSON)
public class ReportResource {
    @Inject ExchangeDirectory directory;
    @Inject ReportStore store;
    @Inject ExchangeStore exchanges;
    @Inject SchoolStore schools;
    @Inject GroupService groups;
    @Inject Pushes pushes;
    @Inject ServiceClient services;
    @Inject ObjectMapper json;

    @ConfigProperty(name = "lingua.services.catalogue") String catalogueUrl;

    /**
     * Nouveau signalement : 201, ou 200 et le signalement déjà enregistré si clientId est rejoué ; 400 forme, ancre ou
     * élément invalide ; 403 message d'un fil ou d'une question que l'appelant ne lit pas ; 404 activité ou message
     * introuvable ; 409 au-delà des débits (10 par jour, 3 ouverts sur un même élément).
     */
    @POST
    @Consumes(MediaType.APPLICATION_JSON)
    public Response create(CreateRequest request) {
        Caller caller = directory.caller();
        JsonNode me = directory.me();
        if (request == null || request.target() == null) throw HttpError.badRequest("Indiquez l’élément signalé.");
        String category = ReportRules.category(request.category());
        TargetInput target = request.target();
        String kind = ReportRules.targetKind(target.kind());
        ReportRules.checkReporter(caller.role(), kind);
        ReportRules.checkTester(IdentityClient.tester(me), kind);
        ReportRules.checkCategory(category, kind);
        String text = ReportRules.text(request.text());
        UUID clientId = ExchangeRules.clientId(request.clientId());
        String screenValue = request.screen() != null ? request.screen() : target.screen();
        String screen = ReportRules.screen(screenValue, ReportRules.SCREEN.equals(kind));
        String technical = ReportRules.technical(request.technical()).toString();
        ReportStore.NewReport report = switch (kind) {
            case ReportRules.ACTIVITY -> activity(caller, me, category, target, screen, technical, text, clientId);
            case ReportRules.MESSAGE -> message(caller, category, target, screen, technical, text, clientId);
            case ReportRules.QUESTION_MESSAGE -> questionMessage(caller, category, target, screen, technical, text, clientId);
            case ReportRules.FEATURE -> ReportStore.NewReport.feature(caller.id(), caller.role(), category,
                    ReportRules.featureId(target.featureId()), screen, technical, text, clientId);
            case ReportRules.PEER_MESSAGE -> peerMessage(caller, category, target, screen, technical, text, clientId);
            case ReportRules.WALL_POST -> wallPost(caller, category, target, screen, technical, text, clientId);
            case ReportRules.GROUP_MESSAGE -> groupMessage(caller, category, target, screen, technical, text, clientId);
            default -> screen(caller, me, category, target, screen, technical, text, clientId);
        };
        ReportStore.Created created = store.create(report, OffsetDateTime.now());
        Viewer viewer = viewer(caller, me);
        return Response.status(created.replay() ? Response.Status.OK : Response.Status.CREATED)
                .entity(view(viewer, created.report(), List.of())).build();
    }

    /**
     * « Mes signalements » ({@code scope=mine}, par défaut) ou file de l'équipe ({@code scope=queue} : administration,
     * ou permission Catalogue pour les contenus et supports d'activité hors examen), 200 au plus ; filtres d'état et de
     * catégorie ; nombres de nouveaux et d'en cours dans la même portée. {@code target=feature} : retours des testeurs
     * seulement (file : administration ; les siens : testeurs) ; sans ce filtre, ils sont exclus.
     */
    @GET
    public ReportList list(@QueryParam("scope") String scopeValue, @QueryParam("status") String statusValue,
                           @QueryParam("category") String categoryValue, @QueryParam("target") String targetValue) {
        Viewer viewer = viewer();
        String scope = ReportRules.scope(scopeValue, viewer);
        boolean feature = ReportRules.featureFilter(targetValue, scope, viewer, IdentityClient.tester(directory.me()));
        String status = ReportRules.statusFilter(statusValue);
        String category = ReportRules.categoryFilter(categoryValue);
        List<ReportRow> rows = store.list(viewer, scope, feature, status, category, ReportRules.LIST_LIMIT);
        ReportStore.Counts counts = store.counts(viewer, scope, feature);
        Map<UUID, Person> people = people(rows, List.of());
        List<Report> reports = new ArrayList<>();
        for (ReportRow row : rows) reports.add(view(viewer, row, List.of(), people));
        return new ReportList(reports, new Counts(counts.fresh(), counts.inProgress()));
    }

    /** Signalement et son historique (le signaleur : réponses et changements d'état seulement) ; 404 pour un tiers. */
    @GET
    @Path("/{id}")
    public Report get(@PathParam("id") String id) {
        Viewer viewer = viewer();
        ReportRow row = readable(viewer, reportId(id));
        return detail(viewer, row);
    }

    @POST
    @Path("/{id}/take")
    @Consumes(MediaType.APPLICATION_JSON)
    public Report take(@PathParam("id") String id, JsonNode body) {
        Viewer viewer = viewer();
        ReportRow row = handled(viewer, reportId(id));
        return detail(viewer, store.take(row.id(), viewer));
    }

    /** Réponse visible du signaleur (avis report_answered) ; clientId rejoué : le signalement tel qu'enregistré. */
    @POST
    @Path("/{id}/reply")
    @Consumes(MediaType.APPLICATION_JSON)
    public Report reply(@PathParam("id") String id, ReplyRequest request) {
        Viewer viewer = viewer();
        ReportRow row = handled(viewer, reportId(id));
        if (request == null) throw HttpError.badRequest("Écrivez votre réponse avant de l’envoyer.");
        String text = ReportRules.reply(request.text(), "La réponse");
        UUID clientId = ExchangeRules.clientId(request.clientId());
        return detail(viewer, store.reply(row.id(), viewer, text, clientId).report());
    }

    /** Note interne de l'équipe, jamais visible du signaleur. */
    @POST
    @Path("/{id}/note")
    @Consumes(MediaType.APPLICATION_JSON)
    public Report note(@PathParam("id") String id, NoteRequest request) {
        Viewer viewer = viewer();
        ReportRow row = handled(viewer, reportId(id));
        if (request == null) throw HttpError.badRequest("Écrivez votre note avant de l’enregistrer.");
        return detail(viewer, store.note(row.id(), viewer, ReportRules.reply(request.text(), "La note")));
    }

    /** Résolution : corrigé, doublon (duplicateOf), non reproductible, pas un problème ou autre ; avis au signaleur. */
    @POST
    @Path("/{id}/resolve")
    @Consumes(MediaType.APPLICATION_JSON)
    public Report resolve(@PathParam("id") String id, ResolveRequest request) {
        Viewer viewer = viewer();
        ReportRow row = handled(viewer, reportId(id));
        if (request == null) throw HttpError.badRequest("Choisissez une résolution.");
        String resolution = ReportRules.resolution(request.resolution());
        UUID duplicateOf = request.duplicateOf() == null || request.duplicateOf().isBlank() ? null
                : ExchangeRules.uuid(request.duplicateOf(), "Signalement d’origine invalide.");
        String text = ReportRules.optionalText(request.text());
        return detail(viewer, store.resolve(row.id(), viewer, resolution, text, duplicateOf));
    }

    /** Rejet (clos sans suite), message facultatif au signaleur ; avis au signaleur. */
    @POST
    @Path("/{id}/reject")
    @Consumes(MediaType.APPLICATION_JSON)
    public Report reject(@PathParam("id") String id, RejectRequest request) {
        Viewer viewer = viewer();
        ReportRow row = handled(viewer, reportId(id));
        String text = request == null ? null : ReportRules.optionalText(request.text());
        return detail(viewer, store.reject(row.id(), viewer, text));
    }

    @POST
    @Path("/{id}/reopen")
    @Consumes(MediaType.APPLICATION_JSON)
    public Report reopen(@PathParam("id") String id, JsonNode body) {
        Viewer viewer = viewer();
        ReportRow row = handled(viewer, reportId(id));
        return detail(viewer, store.reopen(row.id(), viewer));
    }

    /** Masquage du message signalé (administration seule) : « Message masqué par la modération » pour les autres. */
    @POST
    @Path("/{id}/hide-message")
    @Consumes(MediaType.APPLICATION_JSON)
    public Report hideMessage(@PathParam("id") String id, JsonNode body) {
        Viewer viewer = viewer();
        ReportRow row = handled(viewer, reportId(id));
        ReportRules.checkHide(viewer, row.targetKind());
        ReportRow hidden = store.hideMessage(row.id(), viewer);
        // EVO-145 : l'avis à l'auteur du message masqué part aussitôt sur son appareil s'il n'est pas connecté.
        if (pushes != null) pushes.dispatch(ExchangeStore.PUSH_WAIT);
        return detail(viewer, hidden);
    }

    /** Signalement vu par son auteur (réponses et clôture lues). */
    @POST
    @Path("/{id}/read")
    @Consumes(MediaType.APPLICATION_JSON)
    public Report read(@PathParam("id") String id, JsonNode body) {
        Viewer viewer = viewer();
        ReportRow row = readable(viewer, reportId(id));
        if (!viewer.id().equals(row.reporterId())) throw HttpError.forbidden("Seul l’auteur du signalement le marque comme lu.");
        return detail(viewer, store.markSeen(row.id(), viewer.id()));
    }

    // --- Cibles -----------------------------------------------------------------------------------------------------

    /**
     * Élément d'une activité de parcours, vérifié au catalogue comme une question sur le cours (ancre, extrait) ; sans
     * version de parcours (séquence du Ciné-club, partie d'un examen), forme contrôlée et extrait du signaleur.
     */
    private ReportStore.NewReport activity(Caller caller, JsonNode me, String category, TargetInput target, String screen,
                                           String technical, String text, UUID clientId) {
        String context = ReportRules.activityContext(target.context());
        UUID sessionId = "session".equals(context)
                ? ExchangeRules.uuid(target.sessionId(), "Indiquez la séance concernée.") : null;
        AnchorInput anchor = target.anchor() == null ? new AnchorInput("activity", null, null, null) : target.anchor();
        if (target.trackVersionId() == null || target.trackVersionId().isBlank()) {
            if (!ReportRules.UNVERIFIED_CONTEXTS.contains(context)) {
                throw HttpError.badRequest("Indiquez la version du parcours de l’activité.");
            }
            String activityId = ReportRules.looseActivityId(target.activityId(), true);
            ExchangeRules.Anchor checked = ReportRules.unverifiedAnchor(anchor.kind(), blank(anchor.ref()), anchor.index(),
                    anchor.excerpt());
            return new ReportStore.NewReport(caller.id(), caller.role(), category, ReportRules.ACTIVITY,
                    ExchangeDirectory.text(me, "languageId"), null, null, activityId, null, checked, checked.excerpt(),
                    context, sessionId, null, null, screen, technical, text, clientId);
        }
        UUID versionId = ExchangeRules.uuid(target.trackVersionId(), "Version de parcours invalide.");
        String activityId = ExchangeRules.activityId(target.activityId());
        JsonNode track = QuestionResource.track(services, catalogueUrl, caller.id(), versionId);
        if (track == null) throw HttpError.notFound("Cette activité est introuvable.");
        JsonNode activity = QuestionResource.activityOf(track, activityId);
        if (activity == null) throw HttpError.notFound("Cette activité est introuvable.");
        String title = activity.path("title").asText(activityId);
        JsonNode content = "activity".equals(anchor.kind()) || anchor.kind() == null ? MissingNode.getInstance()
                : QuestionResource.content(services, catalogueUrl, caller.id(), versionId, activityId);
        ExchangeRules.Anchor checked = ExchangeRules.anchor(anchor.kind() == null ? "activity" : anchor.kind(),
                blank(anchor.ref()), anchor.index(), anchor.excerpt(), title, content);
        String level = track.path("levelCode").asText("");
        return new ReportStore.NewReport(caller.id(), caller.role(), category, ReportRules.ACTIVITY,
                QuestionResource.languageOf(track), level.matches("[ABC][12]") ? level : null, versionId, activityId, title,
                checked, checked.excerpt(), context, sessionId, null, null, screen, technical, text, clientId);
    }

    /** Message d'un fil que l'appelant lit (403 sinon) ; un message masqué n'est signalable que par l'administration. */
    private ReportStore.NewReport message(Caller caller, String category, TargetInput target, String screen,
                                          String technical, String text, UUID clientId) {
        UUID messageId = ExchangeRules.uuid(target.messageId(), "Message signalé invalide.");
        ReportStore.MessageTarget message = store.messageTarget(messageId);
        if (message == null) throw HttpError.notFound("Ce message est introuvable.");
        if (ExchangeRules.FOLLOWER.equals(message.channel())) {
            // Fil élève ↔ suiveur : l'élève, le suiveur du lien actif ou l'administration (lecture) ; le personnel, jamais.
            ExchangeRules.followerThread(caller, message.learnerId(), message.followerId(), true, null);
            ExchangeDirectory.FollowLink link = directory.follow(message.followerId(), message.learnerId());
            ExchangeRules.followerThread(caller, message.learnerId(), message.followerId(), link != null && link.active(),
                    null);
        } else {
            // EVO-144 : un suiveur lit son propre fil avec l'équipe, aucun autre.
            boolean ownTeam = caller.id().equals(message.learnerId()) && ExchangeRules.TEAM.equals(message.channel());
            if (caller.follower() && !ownTeam) {
                throw HttpError.forbidden("Un suiveur n’accède qu’aux échanges avec les élèves qu’il suit.");
            }
            Learner learner = directory.owner(message.learnerId(), message.channel());
            ExchangeRules.thread(caller, learner.team(), message.channel());
        }
        if (message.hiddenAt() != null && !caller.admin()) throw HttpError.notFound("Ce message est introuvable.");
        if (caller.id().equals(message.authorId())) throw HttpError.badRequest("Vous ne pouvez pas signaler votre propre message.");
        return new ReportStore.NewReport(caller.id(), caller.role(), category, ReportRules.MESSAGE, null, null, null, null,
                null, null, ExchangeRules.clip(message.text(), ReportRules.EXCERPT_MAX), null, null, messageId, null,
                screen, technical, text, clientId);
    }

    /** Réponse ou relance d'une question que l'appelant lit (403 sinon). */
    private ReportStore.NewReport questionMessage(Caller caller, String category, TargetInput target, String screen,
                                                  String technical, String text, UUID clientId) {
        UUID messageId = ExchangeRules.uuid(target.questionMessageId(), "Réponse signalée invalide.");
        ReportStore.QuestionMessageTarget message = store.questionMessageTarget(messageId);
        if (message == null) throw HttpError.notFound("Cette réponse est introuvable.");
        Learner learner = directory.learner(message.learnerId());
        ExchangeRules.questionRole(caller, learner.team());
        if (message.hiddenAt() != null && !caller.admin()) throw HttpError.notFound("Cette réponse est introuvable.");
        if (caller.id().equals(message.authorId())) throw HttpError.badRequest("Vous ne pouvez pas signaler votre propre message.");
        return new ReportStore.NewReport(caller.id(), caller.role(), category, ReportRules.QUESTION_MESSAGE,
                message.languageId(), message.levelCode(), message.trackVersionId(), message.activityId(),
                message.activityTitle(), null, ExchangeRules.clip(message.text(), ReportRules.EXCERPT_MAX), null, null, null,
                messageId, screen, technical, text, clientId);
    }

    /**
     * Message entre élèves (EVO-100) : l'un des deux élèves de la conversation seulement (404 sinon, sans rien révéler) ;
     * jamais son propre message ; un message masqué n'est plus signalable.
     */
    private ReportStore.NewReport peerMessage(Caller caller, String category, TargetInput target, String screen,
                                              String technical, String text, UUID clientId) {
        UUID messageId = ExchangeRules.uuid(target.peerMessageId(), "Message signalé invalide.");
        SchoolStore.PeerRow message = schools.peerMessage(messageId);
        if (message == null || !caller.id().equals(message.senderId()) && !caller.id().equals(message.recipientId())
                || message.hidden()) {
            throw HttpError.notFound("Ce message est introuvable.");
        }
        if (caller.id().equals(message.senderId())) {
            throw HttpError.badRequest("Vous ne pouvez pas signaler votre propre message.");
        }
        return ReportStore.NewReport.peerMessage(caller.id(), caller.role(), category, messageId,
                ExchangeRules.clip(message.text(), ReportRules.EXCERPT_MAX), screen, technical, text, clientId);
    }

    /**
     * Message d'un groupe de discussion (EVO-129) : un membre du groupe seulement (404 sinon, sans rien révéler) ; jamais
     * son propre message ; un message masqué ou supprimé n'est plus signalable.
     */
    private ReportStore.NewReport groupMessage(Caller caller, String category, TargetInput target, String screen,
                                               String technical, String text, UUID clientId) {
        UUID messageId = ExchangeRules.uuid(target.groupMessageId(), "Message signalé invalide.");
        GroupStore.MessageRow message = groups.readableMessage(caller, messageId);
        if (message == null || message.hidden() || message.deleted()) throw HttpError.notFound("Ce message est introuvable.");
        if (caller.id().equals(message.authorId())) {
            throw HttpError.badRequest("Vous ne pouvez pas signaler votre propre message.");
        }
        return ReportStore.NewReport.groupMessage(caller.id(), caller.role(), category, messageId,
                ExchangeRules.clip(message.text(), ReportRules.EXCERPT_MAX), screen, technical, text, clientId);
    }

    /**
     * Publication du fil d'une école (EVO-100) : un membre actif de l'école (404 sinon) ; jamais la sienne ; une
     * publication masquée n'est plus signalable (hors administration).
     */
    private ReportStore.NewReport wallPost(Caller caller, String category, TargetInput target, String screen,
                                           String technical, String text, UUID clientId) {
        UUID postId = ExchangeRules.uuid(target.wallPostId(), "Publication signalée invalide.");
        SchoolStore.WallRow post = schools.wallPost(postId);
        SchoolRules.MemberRow membership = post == null || caller.admin() ? null : schools.membership(caller.id());
        boolean member = membership != null && membership.active() && membership.schoolId().equals(post.schoolId());
        if (post == null || !caller.admin() && (!member || post.hidden())) {
            throw HttpError.notFound("Cette publication est introuvable.");
        }
        if (caller.id().equals(post.authorId())) {
            throw HttpError.badRequest("Vous ne pouvez pas signaler votre propre message.");
        }
        return ReportStore.NewReport.wallPost(caller.id(), caller.role(), category, postId,
                ExchangeRules.clip(post.text(), ReportRules.EXCERPT_MAX), screen, technical, text, clientId);
    }

    /** Écran (modèle de route) ; pendant un examen, la partie citée (300 caractères au plus) et son identifiant. */
    private ReportStore.NewReport screen(Caller caller, JsonNode me, String category, TargetInput target, String screen,
                                         String technical, String text, UUID clientId) {
        String context = ReportRules.screenContext(target.context());
        String excerpt = target.anchor() == null ? "" : ReportRules.excerpt(target.anchor().excerpt());
        String activityId = ReportRules.looseActivityId(target.activityId(), false);
        return new ReportStore.NewReport(caller.id(), caller.role(), category, ReportRules.SCREEN,
                ExchangeDirectory.text(me, "languageId"), null, null, activityId, null, null, excerpt, context, null, null,
                null, screen, technical, text, clientId);
    }

    // --- Accès ------------------------------------------------------------------------------------------------------

    private Viewer viewer() {
        return viewer(directory.caller(), directory.me());
    }

    static Viewer viewer(Caller caller, JsonNode me) {
        // Liste positive : la permission Catalogue ne vaut que pour le personnel (jamais pour un élève ni un suiveur).
        return new Viewer(caller.id(), caller.role(), caller.staff() && Permissions.has(me, Permissions.CATALOGUE));
    }

    /** Signalement lisible par l'appelant (son auteur ou l'équipe qui le traite) ; 404 sinon, sans rien révéler. */
    private ReportRow readable(Viewer viewer, UUID id) {
        ReportRow row = store.report(id);
        if (!ReportRules.canRead(viewer, row.reporterId(), row.targetKind(), row.category(), row.context())) {
            throw HttpError.notFound("Signalement introuvable.");
        }
        return row;
    }

    /** Signalement traité par l'appelant ; son auteur seul reçoit 403, un tiers 404. */
    private ReportRow handled(Viewer viewer, UUID id) {
        ReportRow row = readable(viewer, id);
        if (!ReportRules.canHandle(viewer, row.targetKind(), row.category(), row.context())) {
            throw HttpError.forbidden("Ce signalement est traité par l’équipe LinguaKlar.");
        }
        return row;
    }

    private static UUID reportId(String value) {
        UUID id = ExchangeRules.uuidOrNull(value);
        if (id == null) throw HttpError.notFound("Signalement introuvable.");
        return id;
    }

    private static String blank(String value) {
        return value == null || value.isBlank() ? null : value;
    }

    // --- Formes -----------------------------------------------------------------------------------------------------

    private Report detail(Viewer viewer, ReportRow row) {
        List<EventRow> events = store.events(row.id());
        return view(viewer, row, events, people(List.of(row), events));
    }

    /** Signalement vu par l'appelant, sans historique (création, retour d'un testeur). */
    Report view(Viewer viewer, ReportRow row, List<EventRow> events) {
        return view(viewer, row, events, people(List.of(row), events));
    }

    private Map<UUID, Person> people(List<ReportRow> rows, List<EventRow> events) {
        Set<UUID> ids = new LinkedHashSet<>();
        for (ReportRow row : rows) {
            if (row.reporterId() != null) ids.add(row.reporterId());
            if (row.assigneeId() != null) ids.add(row.assigneeId());
        }
        for (EventRow event : events) if (event.authorId() != null) ids.add(event.authorId());
        return ids.isEmpty() ? new HashMap<>() : exchanges.people(ids);
    }

    /**
     * Signalement vu par l'appelant. Le signaleur qui ne traite pas : ni responsable, ni notes, réponses signées
     * « L'équipe LinguaKlar ». L'extrait d'un message masqué n'est servi qu'à l'administration.
     */
    Report view(Viewer viewer, ReportRow row, List<EventRow> events, Map<UUID, Person> people) {
        boolean staff = ReportRules.canHandle(viewer, row.targetKind(), row.category(), row.context());
        boolean mine = viewer.id().equals(row.reporterId());
        boolean hidden = row.messageHiddenAt() != null;
        String excerpt = hidden && !viewer.admin() ? "" : row.excerpt();
        ExchangeRules.Anchor anchor = row.anchor();
        AnchorView anchorView = anchor == null ? null
                : new AnchorView(anchor.kind(), anchor.ref(), anchor.index(), excerpt);
        // Message entre élèves ou publication du fil (EVO-100) : l'administration lit le texte entier du message signalé.
        String messageText = viewer.admin() && (ReportRules.PEER_MESSAGE.equals(row.targetKind())
                || ReportRules.WALL_POST.equals(row.targetKind()) || ReportRules.GROUP_MESSAGE.equals(row.targetKind()))
                ? row.targetText() : null;
        Target target = new Target(row.targetKind(), row.languageId(), row.levelCode(), row.trackVersionId(),
                row.activityId(), row.activityTitle(), anchorView, excerpt, row.context(), row.sessionId(), row.messageId(),
                row.questionMessageId(), hidden, link(viewer, row, mine), row.featureId(), row.peerMessageId(),
                row.wallPostId(), messageText, row.groupMessageId());
        PersonView reporter = staff ? person(row.reporterId(), row.reporterRole(), people) : null;
        PersonView assignee = staff && row.assigneeId() != null ? person(row.assigneeId(), null, people) : null;
        List<Event> views = new ArrayList<>();
        for (EventRow event : events) {
            if (!staff && !event.visibleToReporter()) continue;
            boolean own = viewer.id().equals(event.authorId());
            String name;
            String role;
            if (!staff && !(event.authorId() != null && event.authorId().equals(row.reporterId()))) {
                name = ExchangeRules.TEAM_NAME;
                role = "team";
            } else {
                PersonView author = person(event.authorId(), event.authorRole(), people);
                name = author.name();
                role = event.authorRole();
            }
            views.add(new Event(event.id(), event.kind(), event.status(), event.resolution(), event.text(), name, role, own,
                    event.visibleToReporter(), MessageResource.instant(event.createdAt())));
        }
        JsonNode technical = parse(row.technical());
        boolean canHide = viewer.admin() && row.messageExists() && !hidden && ReportRules.messageKind(row.targetKind());
        return new Report(row.id(), row.number(), row.category(), row.status(), row.resolution(), row.duplicateOf(),
                row.duplicateNumber(), target, row.screen(), staff || mine ? technical : null, row.text(), reporter,
                assignee, mine, mine && row.unseen(), staff, canHide, MessageResource.instant(row.createdAt()),
                MessageResource.instant(row.updatedAt()), views);
    }

    /**
     * Lien utile au lecteur : l'activité pour l'élève qui l'a signalée, sinon les messages ou les questions ; la
     * fonctionnalité dans l'espace « Tests » pour un retour de testeur.
     */
    private static String link(Viewer viewer, ReportRow row, boolean mine) {
        return switch (row.targetKind()) {
            case ReportRules.FEATURE -> row.featureId() == null ? null : ReportRules.featureLink(row.featureId());
            case ReportRules.ACTIVITY -> mine && viewer.learner() && row.trackVersionId() != null
                    && ("session".equals(row.context()) || "library".equals(row.context()))
                    ? ExchangeRules.link(row.context(), row.sessionId(), row.trackVersionId(), row.activityId()) : null;
            case ReportRules.MESSAGE -> "/espace/messages";
            case ReportRules.QUESTION_MESSAGE -> "/espace/questions";
            case ReportRules.PEER_MESSAGE -> mine ? ReportRules.PEERS_LINK : null;
            case ReportRules.WALL_POST -> mine ? ReportRules.WALL_LINK : null;
            case ReportRules.GROUP_MESSAGE -> mine ? ReportRules.GROUPS_LINK : null;
            default -> null;
        };
    }

    /** Personne citée (signaleur, responsable, auteur d'un avis sur un module) : nom retenu, ou mention d'effacement. */
    static PersonView person(UUID id, String role, Map<UUID, Person> people) {
        if (id == null) return new PersonView(null, ReportRules.DELETED_ACCOUNT, role);
        Person person = people.get(id);
        if (person == null) {
            return new PersonView(id, ExchangeRules.LEARNER.equals(role) ? ReportRules.DELETED_ACCOUNT
                    : ExchangeRules.FOLLOWER.equals(role) ? ExchangeRules.FORMER_FOLLOWER : ExchangeRules.FORMER_STAFF, role);
        }
        return new PersonView(id, person.name(), role == null ? person.role() : role);
    }

    private JsonNode parse(String technical) {
        try {
            return technical == null ? json.createObjectNode() : json.readTree(technical);
        } catch (java.io.IOException error) {
            return json.createObjectNode();
        }
    }

    // --- Requêtes et réponses ------------------------------------------------------------------------------------

    public record AnchorInput(String kind, String ref, Integer index, String excerpt) {}

    /**
     * Élément signalé ; screen accepté ici aussi (la forme du contrat le porte à la racine de la requête) ; featureId :
     * fonctionnalité du catalogue des testeurs (cible feature) ; peerMessageId, wallPostId (EVO-100) : message entre
     * élèves, publication du fil d'une école.
     */
    public record TargetInput(String kind, String trackVersionId, String activityId, AnchorInput anchor, String context,
                              String sessionId, String messageId, String questionMessageId, String screen,
                              String featureId, String peerMessageId, String wallPostId, String groupMessageId) {}

    public record CreateRequest(String category, TargetInput target, String screen, JsonNode technical, String text,
                                String clientId) {}

    public record ReplyRequest(String text, String clientId) {}

    public record NoteRequest(String text) {}

    public record ResolveRequest(String resolution, String text, String duplicateOf) {}

    public record RejectRequest(String text) {}

    public record AnchorView(String kind, String ref, Integer index, String excerpt) {}

    /**
     * messageHidden : message cité masqué par la modération ; link : écran utile au lecteur, ou null ; featureId :
     * fonctionnalité testée (cible feature), null ailleurs ; peerMessageId, wallPostId (EVO-100) : message entre élèves
     * ou publication du fil signalés ; messageText : leur texte entier, pour l'administration seule (null sinon).
     */
    public record Target(String kind, String languageId, String levelCode, UUID trackVersionId, String activityId,
                         String activityTitle, AnchorView anchor, String excerpt, String context, UUID sessionId,
                         UUID messageId, UUID questionMessageId, boolean messageHidden, String link, String featureId,
                         UUID peerMessageId, UUID wallPostId, String messageText, UUID groupMessageId) {}

    /** Personne citée : null id pour un compte supprimé (« Compte supprimé »). */
    public record PersonView(UUID id, String name, String role) {}

    /** authorRole « team » et authorName « L'équipe LinguaKlar » pour le signaleur qui ne traite pas. */
    public record Event(UUID id, String kind, String status, String resolution, String text, String authorName,
                        String authorRole, boolean mine, boolean visibleToReporter, String createdAt) {}

    /**
     * Signalement. reporter, assignee : équipe seulement (null pour le signaleur) ; technical : signaleur et équipe ;
     * unseen : réponse ou changement d'état non vus par le signaleur ; canHandle : l'appelant traite ce signalement ;
     * canHide : administration, message encore présent et non masqué ; events : vide dans les listes.
     */
    public record Report(UUID id, long number, String category, String status, String resolution, UUID duplicateOf,
                         Long duplicateOfNumber, Target target, String screen, JsonNode technical, String text,
                         PersonView reporter, PersonView assignee, boolean mine, boolean unseen, boolean canHandle,
                         boolean canHide, String createdAt, String updatedAt, List<Event> events) {}

    public record Counts(@JsonProperty("new") int fresh, int inProgress) {}

    public record ReportList(List<Report> reports, Counts counts) {}
}
