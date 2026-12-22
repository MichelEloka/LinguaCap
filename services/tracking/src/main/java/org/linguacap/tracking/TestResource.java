package org.linguacap.tracking;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.linguacap.common.HttpError;
import org.linguacap.common.IdentityClient;
import org.linguacap.tracking.ExchangeRules.Caller;
import org.linguacap.tracking.ExchangeStore.Person;
import org.linguacap.tracking.ReportRules.Viewer;
import org.linguacap.tracking.ReportStore.NewReport;
import org.linguacap.tracking.TestStore.ResultRow;
import org.linguacap.tracking.TestStore.ReviewRow;

/**
 * Espace « Tests » (EVO-058). Le testeur (drapeau d'Identités lu dans GET /v1/me, indépendant du rôle, comptes de test
 * compris) donne son verdict sur chaque fonctionnalité de son profil : « ça marche », ou « ne marche pas » avec ce qui ne
 * va pas (un retour, signalement de catégorie bug et de cible feature, créé dans la même transaction) ; il propose des
 * idées d'amélioration (catégorie idea) et donne son avis sur les modules de cours. L'administration lit la synthèse,
 * les avis sur les modules et les marque « pris en compte » ; elle traite les retours dans les signalements
 * ({@code GET /reports?scope=queue&target=feature}).
 */
@Path("/v1/tests")
@Produces(MediaType.APPLICATION_JSON)
public class TestResource {
    /** Lignes d'historique servies par fonctionnalité (EVO-133). */
    static final int HISTORY_LIMIT = 200;

    @Inject ExchangeDirectory directory;
    @Inject TestStore store;
    @Inject ExchangeStore exchanges;
    @Inject ReportStore reportStore;
    @Inject ReportResource reports;

    /** Verdicts et avis du testeur (403 non testeur) ; ses retours : GET /reports?scope=mine&target=feature. */
    @GET
    @Path("/me")
    public MyTests me() {
        Caller caller = tester();
        List<TestResult> results = store.results(caller.id()).stream().map(TestResource::result).toList();
        List<ModuleReview> reviews = store.reviewsOf(caller.id()).stream().map(row -> review(row, null)).toList();
        return new MyTests(results, reviews);
    }

    /**
     * Verdict sur une fonctionnalité : ok (aucun retour) ; ko avec ce qui ne va pas (400 sinon), le retour est créé
     * (rejoué par clientId, 409 au-delà des débits des retours) puis le verdict enregistré, dans la même transaction.
     */
    @PUT
    @Path("/results")
    @Consumes(MediaType.APPLICATION_JSON)
    public ResultResponse result(ResultRequest request) {
        Caller caller = tester();
        if (request == null) throw HttpError.badRequest("Indiquez la fonctionnalité et votre verdict.");
        String featureId = ReportRules.featureId(request.featureId());
        String verdict = TestRules.verdict(request.verdict());
        UUID clientId = ExchangeRules.clientId(request.clientId());
        if (TestStore.OK.equals(verdict)) {
            return new ResultResponse(result(store.ok(caller.id(), caller.role(), featureId)), null);
        }
        String text = TestRules.failure(request.text());
        TestStore.Verdict saved = store.ko(NewReport.feature(caller.id(), caller.role(), ReportRules.BUG, featureId, null,
                "{}", text, clientId), OffsetDateTime.now());
        return new ResultResponse(result(saved.result()), reports.view(viewer(caller), saved.report().report(), List.of()));
    }

    /** Idée d'amélioration sur une fonctionnalité : 201, ou 200 et la même idée si clientId est rejoué ; 409 au-delà des débits. */
    @POST
    @Path("/ideas")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response idea(IdeaRequest request) {
        Caller caller = tester();
        if (request == null) throw HttpError.badRequest("Décrivez votre idée avant de l’envoyer.");
        String featureId = ReportRules.featureId(request.featureId());
        String text = TestRules.idea(request.text());
        UUID clientId = ExchangeRules.clientId(request.clientId());
        ReportStore.Created created = reportStore.create(NewReport.feature(caller.id(), caller.role(), ReportRules.IDEA,
                featureId, null, "{}", text, clientId), OffsetDateTime.now());
        return Response.status(created.replay() ? Response.Status.OK : Response.Status.CREATED)
                .entity(reports.view(viewer(caller), created.report(), List.of())).build();
    }

    /** Avis du testeur sur un module (un par module, remplacé à chaque envoi et remis « à lire » pour l'administration). */
    @PUT
    @Path("/module-reviews/{moduleId}")
    @Consumes(MediaType.APPLICATION_JSON)
    public ModuleReview saveReview(@PathParam("moduleId") String moduleIdValue, ReviewRequest request) {
        Caller caller = tester();
        String moduleId = TestRules.moduleId(moduleIdValue);
        if (request == null) throw HttpError.badRequest("Notez la qualité du module de 1 à 5.");
        TestStore.NewReview review = TestRules.review(caller.id(), caller.role(), moduleId, request.moduleTitle(),
                request.levelCode(), request.languageId(), request.trackVersionId(), request.rating(), request.opinion(),
                request.improvements());
        return review(store.saveReview(review), null);
    }

    // --- Administration ---------------------------------------------------------------------------------------------

    /** Synthèse de la recette (administration) : verdicts par fonctionnalité, activité des testeurs, notes des modules. */
    @GET
    @Path("/overview")
    public Overview overview() {
        TestRules.requireAdmin(directory.caller().role());
        TestStore.Overview overview = store.overview();
        List<FeatureSummary> features = overview.features().stream().map(line -> new FeatureSummary(line.featureId(),
                line.ok(), line.ko(), line.retest(), line.feedbackOpen(), line.ideasOpen(),
                MessageResource.instant(line.lastAt()))).toList();
        List<TesterSummary> testers = overview.testers().stream().map(line -> new TesterSummary(line.testerId(),
                line.role(), line.ok(), line.ko(), line.retest(), line.ideas(), line.reviews(),
                MessageResource.instant(line.lastActivityAt()))).toList();
        List<ModuleSummary> modules = overview.modules().stream().map(line -> new ModuleSummary(line.moduleId(),
                line.moduleTitle(), line.levelCode(), line.reviews(), line.average(), line.unhandled())).toList();
        return new Overview(features, testers, modules,
                new TodoCounts(overview.todo().feedback(), overview.todo().reviews()));
    }

    /**
     * Qui a marqué quoi (EVO-133, administration) : verdict courant de chaque testeur sur une fonctionnalité, avec son nom
     * et sa date, et l'historique des marques et changements d'état (« à retester » : l'administrateur qui a clos le
     * retour comme corrigé), plus récents d'abord, {@link #HISTORY_LIMIT} lignes au plus.
     */
    @GET
    @Path("/features/{featureId}/results")
    public FeatureResults featureResults(@PathParam("featureId") String featureIdValue) {
        TestRules.requireAdmin(directory.caller().role());
        String featureId = ReportRules.featureId(featureIdValue);
        List<TestStore.FeatureVerdict> verdicts = store.featureVerdicts(featureId);
        List<TestStore.VerdictEvent> events = store.featureHistory(featureId, HISTORY_LIMIT);
        Set<UUID> ids = new LinkedHashSet<>();
        for (TestStore.FeatureVerdict verdict : verdicts) ids.add(verdict.testerId());
        for (TestStore.VerdictEvent event : events) {
            ids.add(event.testerId());
            if (event.changedBy() != null) ids.add(event.changedBy());
        }
        Map<UUID, Person> people = exchanges.people(ids);
        List<TesterVerdict> results = verdicts.stream().map(verdict -> new TesterVerdict(
                ReportResource.person(verdict.testerId(), verdict.testerRole(), people), verdict.verdict(),
                MessageResource.instant(verdict.updatedAt()))).toList();
        List<VerdictChange> history = events.stream().map(event -> new VerdictChange(
                ReportResource.person(event.testerId(), event.testerRole(), people), event.verdict(),
                MessageResource.instant(event.at()), changedBy(event, people))).toList();
        return new FeatureResults(featureId, results, history);
    }

    /** Auteur d'un changement : le testeur lui-même, l'administrateur (« à retester »), ou null (effacé, inconnu). */
    private static ReportResource.PersonView changedBy(TestStore.VerdictEvent event, Map<UUID, Person> people) {
        if (event.changedBy() == null) return null;
        if (event.changedBy().equals(event.testerId())) return ReportResource.person(event.testerId(), event.testerRole(), people);
        return ReportResource.person(event.changedBy(), null, people);
    }

    /** Avis des testeurs sur les modules (d'un module si moduleId est donné), plus récents d'abord (administration). */
    @GET
    @Path("/module-reviews")
    public ModuleReviewList reviews(@QueryParam("moduleId") String moduleIdValue) {
        TestRules.requireAdmin(directory.caller().role());
        String moduleId = TestRules.moduleFilter(moduleIdValue);
        List<ReviewRow> rows = store.reviews(moduleId, ReportRules.LIST_LIMIT);
        Map<UUID, Person> people = people(rows);
        List<ModuleReview> reviews = new ArrayList<>();
        for (ReviewRow row : rows) reviews.add(review(row, people));
        return new ModuleReviewList(reviews);
    }

    /** Avis « pris en compte » par l'administration (404 inconnu). */
    @POST
    @Path("/module-reviews/{reviewId}/handle")
    @Consumes(MediaType.APPLICATION_JSON)
    public ModuleReview handle(@PathParam("reviewId") String reviewIdValue, JsonNode body) {
        Caller caller = directory.caller();
        TestRules.requireAdmin(caller.role());
        UUID reviewId = ExchangeRules.uuidOrNull(reviewIdValue);
        if (reviewId == null) throw HttpError.notFound("Avis introuvable.");
        ReviewRow row = store.handle(reviewId, caller.id());
        return review(row, people(List.of(row)));
    }

    // --- Aides ------------------------------------------------------------------------------------------------------

    /** Appelant testeur (403 sinon), d'après son profil chez Identités. */
    private Caller tester() {
        Caller caller = directory.caller();
        TestRules.requireTester(IdentityClient.tester(directory.me()));
        return caller;
    }

    private Viewer viewer(Caller caller) {
        return ReportResource.viewer(caller, directory.me());
    }

    private Map<UUID, Person> people(List<ReviewRow> rows) {
        Set<UUID> ids = new LinkedHashSet<>();
        for (ReviewRow row : rows) ids.add(row.reviewerId());
        return exchanges.people(ids);
    }

    static TestResult result(ResultRow row) {
        return new TestResult(row.featureId(), row.verdict(), MessageResource.instant(row.updatedAt()));
    }

    /** Avis servi : reviewer pour l'administration (people non null), null pour le testeur. */
    static ModuleReview review(ReviewRow row, Map<UUID, Person> people) {
        return new ModuleReview(row.id(), row.moduleId(), row.moduleTitle(), row.levelCode(), row.languageId(),
                row.trackVersionId(), row.rating(), row.opinion(), row.improvements(),
                MessageResource.instant(row.createdAt()), MessageResource.instant(row.updatedAt()),
                MessageResource.instant(row.handledAt()),
                people == null ? null : ReportResource.person(row.reviewerId(), row.reviewerRole(), people));
    }

    // --- Requêtes et réponses ------------------------------------------------------------------------------------

    /** text : ce qui ne va pas, obligatoire pour ko et ignoré pour ok ; clientId : le retour n'est créé qu'une fois. */
    public record ResultRequest(String featureId, String verdict, String text, String clientId) {}

    public record IdeaRequest(String featureId, String text, String clientId) {}

    public record ReviewRequest(String moduleTitle, String levelCode, String languageId, String trackVersionId,
                                Integer rating, String opinion, String improvements) {}

    public record TestResult(String featureId, String verdict, String updatedAt) {}

    /** report : retour créé pour ko, null pour ok. */
    public record ResultResponse(TestResult result, ReportResource.Report report) {}

    /** handledAt : « pris en compte » par l'administration, null à lire ; reviewer : administration seulement. */
    public record ModuleReview(UUID id, String moduleId, String moduleTitle, String levelCode, String languageId,
                               UUID trackVersionId, int rating, String opinion, String improvements, String createdAt,
                               String updatedAt, String handledAt, ReportResource.PersonView reviewer) {}

    public record MyTests(List<TestResult> results, List<ModuleReview> reviews) {}

    /** Verdict courant d'un testeur (EVO-133) : son nom (ou « Compte supprimé »), son verdict et sa date. */
    public record TesterVerdict(ReportResource.PersonView tester, String verdict, String updatedAt) {}

    /** Marque ou changement d'état (EVO-133) ; changedBy : le testeur, l'administrateur (« à retester »), ou null. */
    public record VerdictChange(ReportResource.PersonView tester, String verdict, String at, ReportResource.PersonView changedBy) {}

    public record FeatureResults(String featureId, List<TesterVerdict> results, List<VerdictChange> history) {}

    public record ModuleReviewList(List<ModuleReview> reviews) {}

    /** feedbackOpen : retours « ne marche pas » nouveaux ou en cours ; ideasOpen : idées nouvelles ou en cours. */
    public record FeatureSummary(String featureId, int ok, int ko, int retest, int feedbackOpen, int ideasOpen,
                                 String lastAt) {}

    public record TesterSummary(UUID testerId, String role, int ok, int ko, int retest, int ideas, int reviews,
                                String lastActivityAt) {}

    public record ModuleSummary(String moduleId, String moduleTitle, String levelCode, int reviews, double average,
                                int unhandled) {}

    /** feedback : retours des testeurs à l'état « nouveau » ; reviews : avis sur les modules non pris en compte. */
    public record TodoCounts(int feedback, int reviews) {}

    public record Overview(List<FeatureSummary> features, List<TesterSummary> testers, List<ModuleSummary> modules,
                           TodoCounts todo) {}
}
