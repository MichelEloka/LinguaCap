package org.linguacap.assessment;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.HeaderParam;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.linguacap.assessment.MockStore.Attempt;
import org.linguacap.assessment.MockStore.Change;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;
import org.linguacap.common.IdentityClient;
import org.linguacap.common.ServiceClient;

/**
 * Examens blancs complets d'entraînement (EVO-018) au format des certificats (EVO-020), décision Q8 = A : l'élève choisit
 * un sujet de la banque « mock » du niveau ou un modèle de certification de l'espace exercices (P2) ; le sujet est figé
 * dans la tentative ; les épreuves se passent dans l'ordre du format, chronométrées par le serveur (MockRules) ; le
 * corrigé n'est servi qu'à la fin ; les productions sont notées par le professeur référent, le correcteur désigné ou
 * l'administration, sinon par l'élève (« estimation personnelle »), et toujours par l'élève quand son réglage
 * d'auto-évaluation est actif (GradingSettingsResource). Une tentative ouverte à la fois ; nouvel essai du même sujet
 * 12 heures après. Aucune décision de parcours : deux événements pour Suivi seulement.
 */
@Path("/v1/assessments/mock-exams")
@Produces(MediaType.APPLICATION_JSON)
public class MockExamResource {
    private static final Logger LOG = Logger.getLogger(MockExamResource.class);
    private static final Pattern LEVEL_CODE = Pattern.compile("[ABC][12]");
    private static final Pattern PART_ID = Pattern.compile("[a-z0-9]+(-[a-z0-9]+)*");
    private static final Pattern SUBJECT_KEY = Pattern.compile("[abc][12]-(m[0-9]{1,2}|c[1-9])");
    private static final Pattern FAMILY = Pattern.compile("[a-z]{2,20}");
    private static final Pattern LANGUAGE = Pattern.compile("[a-z]{2}");
    private static final DateTimeFormatter RETRY_TIME = DateTimeFormatter.ofPattern("d/MM 'à' HH'h'mm", Locale.FRENCH);

    @Inject Actor actor;
    @Inject ServiceClient services;
    @Inject IdentityClient identities;
    @Inject MockStore store;
    @Inject ObjectMapper mapper;

    @ConfigProperty(name = "lingua.services.catalogue") String catalogueUrl;
    @ConfigProperty(name = "lingua.services.media") String mediaUrl;
    @ConfigProperty(name = "lingua.services.identity") String identityUrl;

    /**
     * Examens blancs d'un niveau : sujets publiés regroupés par format (modèles LinguaKlar en dernier), avec les tentatives
     * de l'élève sur chacun, et sa tentative ouverte. learnerId : fiche d'un élève (référent, correcteur désigné,
     * administration ; 403 sinon, suiveur compris).
     */
    @GET
    public MockExamList list(@QueryParam("level") String level, @QueryParam("learnerId") UUID learnerId) {
        UUID callerId = actor.id();
        if (level == null || !LEVEL_CODE.matcher(level).matches()) throw HttpError.badRequest("Niveau invalide (A1 à C2).");
        UUID target = learnerId == null ? callerId : learnerId;
        if (!target.equals(callerId)) {
            JsonNode right = right(callerId, target);
            if (right == null) throw HttpError.notFound("Élève introuvable.");
            if (!right.path("canGrade").asBoolean()) {
                throw HttpError.forbidden("Seuls les professeurs de l’élève, son correcteur désigné et l’administration"
                        + " voient ses examens blancs.");
            }
        }
        JsonNode catalogue = services.request(catalogueUrl, "/v1/internal/mock-exams?level="
                + level.toLowerCase(Locale.ROOT), "GET", callerId, null);
        OffsetDateTime now = now();
        List<Attempt> attempts = store.forLearner(target).stream()
                .map(attempt -> attempt.open() ? refreshed(attempt, callerId) : attempt).toList();
        Map<String, List<MockSubject>> byFamily = new LinkedHashMap<>();
        for (String source : List.of("mock", "models")) {
            JsonNode bank = catalogue.path(source);
            if (!bank.isObject()) continue;
            UUID versionId = UUID.fromString(bank.path("versionId").asText());
            for (JsonNode subject : bank.path("subjects")) {
                String key = subject.path("key").asText();
                JsonNode format = subject.path("format");
                String family = format.path("family").asText("linguacap");
                List<MockAttemptSummary> mine = attempts.stream().filter(attempt -> key.equals(attempt.subjectKey()))
                        .map(attempt -> summary(attempt, now)).toList();
                int partsSeen = 0;
                if (MockRules.MODEL.equals(subject.path("source").asText())) {
                    List<String> lessons = new ArrayList<>();
                    subject.path("lessonIds").forEach(lesson -> lessons.add(lesson.asText()));
                    partsSeen = store.seenLessons(target, lessons).size();
                }
                byFamily.computeIfAbsent(family, ignored -> new ArrayList<>()).add(new MockSubject(
                        subject.path("source").asText(), versionId, integer(subject.path("number")),
                        integer(subject.path("model")), key, subject.path("title").asText(""), format,
                        subject.path("totalMinutes").asInt(), integer(subject.path("writtenMinutes")),
                        subjectSections(subject.path("sections"), format), partsSeen, mine));
            }
        }
        List<MockFormatGroup> formats = new ArrayList<>();
        byFamily.entrySet().stream().sorted(Comparator.comparingInt(entry -> MockRules.familyRank(entry.getKey())))
                .forEach(entry -> formats.add(new MockFormatGroup(entry.getKey(), MockRules.familyLabel(entry.getKey()),
                        entry.getValue())));
        MockAttemptSummary open = attempts.stream().filter(Attempt::open).findFirst()
                .map(attempt -> summary(attempt, now)).orElse(null);
        return new MockExamList(level, formats, open);
    }

    /** Épreuves d'un sujet, sans contenu : préparation de l'oral pour Sprechen. */
    private ArrayNode subjectSections(JsonNode sections, JsonNode format) {
        ArrayNode list = mapper.createArrayNode();
        int preparation = Math.max(0, format.path("oral").path("preparationMinutes").asInt(0));
        for (JsonNode section : sections) {
            ObjectNode item = list.addObject().put("section", section.path("section").asText())
                    .put("label", section.path("label").asText(""))
                    .put("minutes", section.path("minutes").asInt())
                    .put("maxPoints", section.path("maxPoints").asInt())
                    .put("passPercent", section.path("passPercent").asInt(MockRules.DEFAULT_PASS_PERCENT));
            if (ExamRules.ORAL_SECTION.equals(section.path("section").asText())) item.put("preparationMinutes", preparation);
        }
        return list;
    }

    /**
     * Ouvre une tentative (élève) : 201 ; 200 si la même tentative est déjà ouverte ; 409 si une autre est ouverte, ou
     * moins de 12 heures après la dernière remise du même sujet ; 404 sujet inconnu.
     */
    @POST
    @Consumes(MediaType.APPLICATION_JSON)
    public Response start(MockStartRequest request) {
        UUID learnerId = actor.id();
        if (request == null || request.levelCode() == null || !LEVEL_CODE.matcher(request.levelCode()).matches()
                || !MockRules.MOCK.equals(request.source()) && !MockRules.MODEL.equals(request.source())
                || request.number() == null || request.number() < 1
                || request.number() > (MockRules.MODEL.equals(request.source()) ? 9 : 99)) {
            throw HttpError.badRequest("Indiquez le niveau, la source (mock ou model) et le numéro du sujet.");
        }
        if (!"learner".equals(identities.current(learnerId).path("role").asText())) {
            throw HttpError.forbidden("Seul un élève passe un examen blanc.");
        }
        String levelId = request.levelCode().toLowerCase(Locale.ROOT);
        boolean mock = MockRules.MOCK.equals(request.source());
        String key = levelId + (mock ? "-m" : "-c") + request.number();
        Attempt open = store.openOf(learnerId);
        if (open != null) open = refreshed(open, learnerId);
        if (open != null && open.open()) {
            if (key.equals(open.subjectKey())) return Response.ok(view(open, learnerId, null, true)).build();
            throw HttpError.conflict("Un examen blanc est déjà en cours : terminez-le ou abandonnez-le avant d’en"
                    + " commencer un autre.");
        }
        OffsetDateTime now = now();
        for (Attempt previous : store.forLearner(learnerId)) {
            if (!key.equals(previous.subjectKey())) continue;
            OffsetDateTime retry = retryAfter(previous);
            if (retry != null && now.isBefore(retry)) {
                throw HttpError.conflict("Vous pourrez refaire ce sujet le " + RETRY_TIME.format(retry) + " (UTC), 12 heures"
                        + " après votre dernier passage.");
            }
        }
        JsonNode catalogue = services.request(catalogueUrl, "/v1/internal/mock-exams?level=" + levelId, "GET", learnerId,
                null);
        JsonNode bank = catalogue.path(mock ? "mock" : "models");
        boolean listed = false;
        for (JsonNode subject : bank.path("subjects")) listed |= key.equals(subject.path("key").asText());
        if (!bank.isObject() || !listed) throw HttpError.notFound("Cet examen blanc n’est pas publié pour ce niveau.");
        UUID versionId = UUID.fromString(bank.path("versionId").asText());
        JsonNode definition = services.request(catalogueUrl, mock
                ? "/v1/internal/mock-exams/" + versionId + "/subjects/" + request.number()
                : "/v1/internal/mock-exams/models/" + versionId + "/" + request.number(), "GET", learnerId, null);
        if (definition.path("parts").isEmpty()) throw HttpError.conflict("Ce sujet n’a pas encore de contenu.");
        String family = definition.path("format").path("family").asText("linguacap");
        String languageId = definition.path("languageId").asText(bank.path("languageId").asText(""));
        if (!FAMILY.matcher(family).matches() || !LANGUAGE.matcher(languageId).matches()
                || !SUBJECT_KEY.matcher(key).matches()) {
            throw HttpError.unavailable("Les examens blancs sont temporairement indisponibles.");
        }
        MockStore.Opening opening = store.open(learnerId, languageId, request.levelCode(), request.source(), versionId, key,
                family, definition, MockRules.initialSections(mapper, definition, now), now.plus(MockRules.START_WINDOW));
        if (!opening.created()) {
            if (key.equals(opening.attempt().subjectKey())) {
                return Response.ok(view(opening.attempt(), learnerId, null, true)).build();
            }
            throw HttpError.conflict("Un examen blanc est déjà en cours : terminez-le ou abandonnez-le avant d’en"
                    + " commencer un autre.");
        }
        return Response.status(Response.Status.CREATED).entity(view(opening.attempt(), learnerId, null, true)).build();
    }

    /**
     * Tentative : l'élève (pendant : épreuve en cours sans corrigé ; après : corrigé et résultat) ; son référent, son
     * correcteur désigné et l'administration ; 403 pour tout autre compte (suiveur compris).
     */
    @GET
    @Path("/{id}")
    public MockExam exam(@PathParam("id") UUID id) {
        UUID callerId = actor.id();
        Attempt attempt = store.find(id);
        if (callerId.equals(attempt.learnerId())) return view(refreshed(attempt, callerId), callerId, null, true);
        JsonNode right = graderRight(callerId, attempt);
        return view(refreshed(attempt, callerId), callerId, right, true);
    }

    /** Réponses et productions écrites de l'épreuve en cours (409 hors épreuve ou après l'échéance + 60 s). */
    @PUT
    @Path("/{id}/answers")
    @Consumes(MediaType.APPLICATION_JSON)
    public MockExam save(@PathParam("id") UUID id, MockAnswersRequest request) {
        UUID learnerId = actor.id();
        Attempt attempt = refreshed(owned(learnerId, id), learnerId);
        if (request == null) throw HttpError.badRequest("Réponses requises.");
        if (!attempt.open()) throw HttpError.conflict(ExamRules.TIME_OVER);
        OffsetDateTime now = now();
        Attempt saved = store.change(id, current -> {
            if (!current.open()) throw HttpError.conflict(ExamRules.TIME_OVER);
            ExamRules.checkPassageProgress(current.definition(), current.sections(), current.answers(), current.texts(),
                    request.answers(), request.texts(), now);
            Change change = new Change();
            change.answers = request.answers();
            change.texts = request.texts();
            return change;
        });
        return view(saved, learnerId, null, false);
    }

    /** Commence une épreuve prête : échéance stricte = maintenant + durée ; la tentative expire 48 h après la première. */
    @POST
    @Path("/{id}/sections/{section}/start")
    @Consumes(MediaType.APPLICATION_JSON)
    public MockExam startSection(@PathParam("id") UUID id, @PathParam("section") String section) {
        UUID learnerId = actor.id();
        checkSectionId(section);
        refreshed(owned(learnerId, id), learnerId);
        OffsetDateTime now = now();
        Attempt started = store.change(id, current -> {
            if (!current.open()) throw HttpError.conflict("Cet examen blanc est terminé.");
            ArrayNode sections = ExamRules.JsonArrays.copy(current.sections());
            MockRules.advance(sections, now, current.expiresAt());
            boolean first = ExamRules.firstStart(sections) == null;
            ExamRules.start(sections, section, now);
            Change change = new Change();
            change.sections = sections;
            if (first) change.expiresAt = now.plus(MockRules.EXPIRY);
            return change;
        });
        return view(started, learnerId, null, true);
    }

    /**
     * Remet l'épreuve en cours (idempotent ; l'en-tête Idempotency-Key est accepté et ignoré). La remise de la dernière
     * remet la tentative : parties fermées corrigées tout de suite, productions en attente de leur note.
     */
    @POST
    @Path("/{id}/sections/{section}/submit")
    @Consumes(MediaType.APPLICATION_JSON)
    public MockExam submitSection(@PathParam("id") UUID id, @PathParam("section") String section,
                                  @HeaderParam("Idempotency-Key") String ignored) {
        UUID learnerId = actor.id();
        checkSectionId(section);
        Attempt attempt = refreshed(owned(learnerId, id), learnerId);
        if (!attempt.open()) return view(attempt, learnerId, null, true);
        OffsetDateTime now = now();
        ArrayNode probe = ExamRules.JsonArrays.copy(attempt.sections());
        MockRules.advance(probe, now, attempt.expiresAt());
        try {
            ExamRules.submit(probe, section, now);
        } catch (WebApplicationException refused) {
            // Refus confirmé sur la ligne verrouillée ci-dessous.
        }
        MockRules.advance(probe, now, attempt.expiresAt());
        Boolean selfAssess = ExamRules.complete(probe)
                ? selfAssessDecision(store, services, identityUrl, attempt.learnerId(), learnerId) : null;
        Attempt submitted = store.change(id, current -> {
            if (!current.open()) return null;
            ArrayNode sections = ExamRules.JsonArrays.copy(current.sections());
            boolean changed = MockRules.advance(sections, now, current.expiresAt());
            changed |= ExamRules.submit(sections, section, now);
            if (changed) MockRules.advance(sections, now, current.expiresAt());
            return settle(mapper, current, sections, changed, now, selfAssess);
        });
        return view(submitted, learnerId, null, true);
    }

    /** Réserve le dépôt de l'enregistrement d'une partie orale (épreuve en cours, jusqu'à 5 min après l'échéance). */
    @POST
    @Path("/{id}/recordings")
    @Consumes(MediaType.APPLICATION_JSON)
    public JsonNode reserveRecording(@PathParam("id") UUID id, MockRecordingRequest request) {
        UUID learnerId = actor.id();
        Attempt attempt = refreshed(owned(learnerId, id), learnerId);
        if (!attempt.open()) throw HttpError.conflict("Cet examen blanc est terminé.");
        if (request == null || request.partId() == null || !PART_ID.matcher(request.partId()).matches()) {
            throw HttpError.badRequest("Partie invalide.");
        }
        JsonNode part = ExamRules.part(attempt.definition(), request.partId());
        if (part == null || !ExamRules.ORAL.equals(part.path("mode").asText())) {
            throw HttpError.badRequest("Cette partie n’attend pas d’enregistrement.");
        }
        ExamRules.checkRecording(attempt.definition(), attempt.sections(), request.partId(), now());
        return forward(mediaUrl, "/v1/internal/media/productions", learnerId, Map.of("attemptId", id,
                "partId", request.partId(), "mimeType", String.valueOf(request.mimeType()), "size", request.size()));
    }

    /** Contrôle l'enregistrement reçu par Médias puis le rattache à la partie orale. */
    @POST
    @Path("/{id}/recordings/{productionId}/finalize")
    @Consumes(MediaType.APPLICATION_JSON)
    public MockExam finalizeRecording(@PathParam("id") UUID id, @PathParam("productionId") UUID productionId) {
        UUID learnerId = actor.id();
        Attempt attempt = refreshed(owned(learnerId, id), learnerId);
        if (!attempt.open()) throw HttpError.conflict("Cet examen blanc est terminé.");
        JsonNode production = forward(mediaUrl, "/v1/internal/media/productions/" + productionId + "/finalize", learnerId,
                Map.of());
        if (!id.toString().equals(production.path("attemptId").asText()) || !"available".equals(production.path("status").asText())) {
            throw HttpError.conflict("Cet enregistrement ne correspond pas à cet examen blanc.");
        }
        String partId = production.path("partId").asText();
        OffsetDateTime now = now();
        Attempt attached = store.change(id, current -> {
            if (!current.open()) throw HttpError.conflict("Cet examen blanc est terminé.");
            ExamRules.checkRecording(current.definition(), current.sections(), partId, now);
            Change change = new Change();
            change.recordings = mapper.createObjectNode().put(partId, productionId.toString());
            return change;
        });
        return view(attached, learnerId, null, true);
    }

    /** Abandon (élève) : l'épreuve en cours se ferme ; le corrigé des épreuves remises est servi ; aucun résultat. */
    @POST
    @Path("/{id}/abandon")
    @Consumes(MediaType.APPLICATION_JSON)
    public MockExam abandon(@PathParam("id") UUID id) {
        UUID learnerId = actor.id();
        Attempt attempt = refreshed(owned(learnerId, id), learnerId);
        if (MockRules.ABANDONED.equals(attempt.status())) return view(attempt, learnerId, null, true);
        if (!attempt.open()) throw HttpError.conflict("Cet examen blanc est déjà remis.");
        OffsetDateTime now = now();
        Attempt abandoned = store.change(id, current -> {
            if (!current.open()) return null;
            ArrayNode sections = ExamRules.JsonArrays.copy(current.sections());
            MockRules.advance(sections, now, current.expiresAt());
            MockRules.abandon(sections, now);
            Change change = new Change();
            change.sections = sections;
            change.status = MockRules.ABANDONED;
            return change;
        });
        return view(abandoned, learnerId, null, true);
    }

    /**
     * Correction des productions (professeur référent, correcteur désigné, administration) : chaque critère de la grille
     * de chaque production, un commentaire par partie et une appréciation ; une production absente vaut 0. 409 si
     * l'élève s'auto-évalue, si la tentative n'est pas remise ou déjà corrigée.
     */
    @POST
    @Path("/{id}/grading")
    @Consumes(MediaType.APPLICATION_JSON)
    public MockExam grade(@PathParam("id") UUID id, MockGradingRequest request) {
        UUID graderId = actor.id();
        Attempt attempt = store.find(id);
        if (graderId.equals(attempt.learnerId())) {
            throw HttpError.forbidden("Votre professeur ou votre correcteur corrige cet examen blanc.");
        }
        JsonNode right = graderRight(graderId, attempt);
        CertificationRules.checkLevel(right, attempt.levelCode());
        attempt = refreshed(attempt, graderId);
        checkGradable(attempt, false);
        if (request == null) throw HttpError.badRequest("Notez chaque partie de la grille.");
        String feedback = request.feedback() == null ? "" : request.feedback().strip();
        if (feedback.length() > MockRules.MAX_FEEDBACK) throw HttpError.badRequest("L’appréciation compte 4 000 caractères au plus.");
        ObjectNode parts = MockRules.gradingParts(mapper, attempt.definition(), attempt.texts(), attempt.recordings(),
                request.parts());
        String role = graderRole(graderId, "admin".equals(identities.current(graderId).path("role").asText()), right);
        OffsetDateTime now = now();
        Attempt graded = store.change(id, current -> {
            checkGradable(current, false);
            return grading(mapper, current, parts, feedback, role, graderId, now);
        });
        return view(graded, graderId, right, true);
    }

    /**
     * Auto-évaluation de l'élève (sans correcteur, ou réglage actif) : chaque critère de la grille de chaque production ;
     * le résultat devient une « estimation personnelle ».
     */
    @POST
    @Path("/{id}/self-assessment")
    @Consumes(MediaType.APPLICATION_JSON)
    public MockExam selfAssess(@PathParam("id") UUID id, MockSelfAssessmentRequest request) {
        UUID learnerId = actor.id();
        Attempt attempt = refreshed(owned(learnerId, id), learnerId);
        checkGradable(attempt, true);
        if (request == null) throw HttpError.badRequest("Évaluez chaque production avec sa grille.");
        ObjectNode parts = MockRules.selfAssessment(mapper, attempt.definition(), attempt.texts(), attempt.recordings(),
                request.parts());
        OffsetDateTime now = now();
        Attempt graded = store.change(id, current -> {
            checkGradable(current, true);
            return grading(mapper, current, parts, null, MockRules.SELF, null, now);
        });
        return view(graded, learnerId, null, true);
    }

    private static void checkGradable(Attempt attempt, boolean self) {
        if (MockRules.GRADED.equals(attempt.status())) throw HttpError.conflict("Cet examen blanc est déjà corrigé.");
        if (!MockRules.SUBMITTED.equals(attempt.status())) throw HttpError.conflict("Cet examen blanc n’est pas encore remis.");
        if (self && !attempt.selfAssessed()) {
            throw HttpError.conflict("Votre professeur ou votre correcteur corrige les productions de cet examen blanc.");
        }
        if (!self && attempt.selfAssessed()) throw HttpError.conflict("L’élève s’auto-évalue sur cet examen blanc.");
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Avancement et remise, partagés avec la file des corrections et la route interne

    /**
     * Avance une tentative ouverte à l'instant présent (échéances, pause, Sprechen dans les 24 heures, expiration) et la
     * remet quand toutes ses épreuves sont fermées ; une tentative jamais commencée dans les 24 heures est abandonnée.
     * Sans changement, aucune écriture.
     */
    static Attempt refreshed(MockStore store, ObjectMapper mapper, ServiceClient services, String identityUrl,
                             Attempt attempt, UUID callerId) {
        if (!attempt.open()) return attempt;
        OffsetDateTime now = now();
        ArrayNode probe = ExamRules.JsonArrays.copy(attempt.sections());
        boolean unstarted = ExamRules.expiredUnstarted(probe, now);
        boolean changed = !unstarted && MockRules.advance(probe, now, attempt.expiresAt());
        if (!unstarted && !changed && !ExamRules.complete(probe)) return attempt;
        Boolean selfAssess = !unstarted && ExamRules.complete(probe)
                ? selfAssessDecision(store, services, identityUrl, attempt.learnerId(), callerId) : null;
        return store.change(attempt.id(), current -> {
            if (!current.open()) return null;
            ArrayNode sections = ExamRules.JsonArrays.copy(current.sections());
            if (ExamRules.expiredUnstarted(sections, now)) {
                MockRules.abandon(sections, now);
                Change change = new Change();
                change.sections = sections;
                change.status = MockRules.ABANDONED;
                return change;
            }
            return settle(mapper, current, sections, MockRules.advance(sections, now, current.expiresAt()), now, selfAssess);
        });
    }

    private Attempt refreshed(Attempt attempt, UUID callerId) {
        return refreshed(store, mapper, services, identityUrl, attempt, callerId);
    }

    /**
     * Productions de l'élève en auto-évaluation (décision Q8) : réglage actif, ou ni professeur référent ni correcteur
     * désigné. Identités indisponible : null (les productions vont au correcteur, l'administration à défaut).
     */
    static Boolean selfAssessDecision(MockStore store, ServiceClient services, String identityUrl, UUID learnerId,
                                      UUID callerId) {
        MockStore.Setting setting = store.setting(learnerId);
        if (setting != null && setting.selfAssess()) return true;
        try {
            JsonNode right = ReviewQueueResource.rights(services, identityUrl, callerId, List.of(learnerId)).get(learnerId);
            return right == null || !right.hasNonNull("teacherId") && !right.hasNonNull("reviewerId");
        } catch (WebApplicationException unavailable) {
            LOG.warn("Identity graders unavailable when submitting a mock exam");
            return null;
        }
    }

    /** Remise quand toutes les épreuves sont fermées ; sinon le nouvel état des épreuves, ou rien. */
    static Change settle(ObjectMapper mapper, Attempt current, ArrayNode sections, boolean changed, OffsetDateTime now,
                         Boolean selfAssess) {
        if (ExamRules.complete(sections)) {
            OffsetDateTime at = ExamRules.lastClose(sections);
            if (at == null || at.isAfter(now)) at = now;
            MockRules.Scoring scoring = MockRules.scoring(current.definition(), current.answers(), current.texts(),
                    current.recordings());
            Change change = new Change();
            change.sections = sections;
            change.submittedAt = at;
            change.scores = MockRules.scoresNode(mapper, scoring);
            change.result = MockRules.result(mapper, current.definition(), sections, scoring.parts(), scoring.pending());
            change.events.add(MockStore.SUBMITTED_EVENT);
            if (scoring.pending().isEmpty()) {
                change.status = MockRules.GRADED;
                change.gradedAt = now;
                change.selfAssessed = false;
                change.events.add(MockStore.GRADED_EVENT);
            } else {
                change.status = MockRules.SUBMITTED;
                change.selfAssessed = selfAssess != null && selfAssess;
            }
            return change;
        }
        if (!changed) return null;
        Change change = new Change();
        change.sections = sections;
        return change;
    }

    /** Notes des productions posées : résultat complet selon la règle du format. */
    static Change grading(ObjectMapper mapper, Attempt current, ObjectNode parts, String feedback, String role,
                          UUID graderId, OffsetDateTime now) {
        MockRules.Scoring scoring = MockRules.graded(current.definition(), current.answers(), parts);
        ObjectNode grading = mapper.createObjectNode();
        grading.set("parts", parts);
        grading.put("graderRole", role);
        Change change = new Change();
        change.status = MockRules.GRADED;
        change.gradedAt = now;
        change.scores = MockRules.scoresNode(mapper, scoring);
        change.result = MockRules.result(mapper, current.definition(), current.sections(), scoring.parts(), Set.of());
        change.grading = grading;
        change.feedback = feedback;
        change.graderId = graderId;
        change.events.add(MockStore.GRADED_EVENT);
        return change;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Vues

    private MockExam view(Attempt attempt, UUID callerId, JsonNode right, boolean withFiles) {
        boolean owner = callerId.equals(attempt.learnerId());
        JsonNode definition = MockRules.view(attempt.definition(), attempt.sections(), attempt.status());
        Map<String, String> media = new LinkedHashMap<>();
        List<ExamResource.Recording> recordings = new ArrayList<>();
        if (withFiles && !actor.token().isEmpty()) {
            if (owner && attempt.open()) media = placementFiles(definition, callerId);
            recordings = recordingFiles(attempt, callerId);
        }
        ObjectNode grading = null;
        if (attempt.grading() != null) {
            grading = mapper.createObjectNode();
            grading.set("parts", attempt.grading().path("parts").deepCopy());
            grading.put("feedback", attempt.feedback());
            grading.put("graderRole", attempt.graderRole());
        }
        boolean submitted = MockRules.SUBMITTED.equals(attempt.status());
        // EVO-111 : un professeur ne corrige que les niveaux que son certificat lui permet d'enseigner.
        boolean canGrade = !owner && right != null && right.path("canGrade").asBoolean() && submitted && !attempt.selfAssessed()
                && CertificationRules.levelAllowed(right, attempt.levelCode());
        boolean canSelfAssess = owner && submitted && attempt.selfAssessed();
        return new MockExam(attempt.id(), attempt.learnerId(), attempt.levelCode(), attempt.source(), attempt.subjectKey(),
                attempt.definition().path("title").asText(""), attempt.definition().path("format"), attempt.status(),
                ExamRules.sectionStates(attempt.sections(), true, false), definition, attempt.answers(), attempt.texts(),
                recordings, media, attempt.open() ? null : attempt.result(),
                MockRules.review(mapper, attempt.definition(), attempt.answers(), attempt.sections(), attempt.status()),
                grading, attempt.selfAssessed(), canGrade, canSelfAssess, grader(attempt, owner ? null : right, callerId),
                text(attempt.expiresAt()), text(attempt.startedAt()), text(attempt.submittedAt()),
                text(attempt.gradedAt()), text(future(retryAfter(attempt), now())));
    }

    /** Qui corrigera les productions : référent ou correcteur désigné ; null en auto-évaluation ou sans production. */
    private String grader(Attempt attempt, JsonNode right, UUID callerId) {
        if (attempt.selfAssessed() || MockRules.ABANDONED.equals(attempt.status())) return null;
        String role = attempt.graderRole();
        if (MockRules.GRADED.equals(attempt.status())) {
            return "teacher".equals(role) || "reviewer".equals(role) ? role : null;
        }
        JsonNode rights = right;
        if (rights == null) {
            if (attempt.open()) {
                MockStore.Setting setting = store.setting(attempt.learnerId());
                if (setting != null && setting.selfAssess()) return null;
            }
            try {
                rights = right(callerId, attempt.learnerId());
            } catch (WebApplicationException unavailable) {
                return null;
            }
        }
        if (rights == null) return null;
        if (rights.hasNonNull("teacherId")) return "teacher";
        return rights.hasNonNull("reviewerId") ? "reviewer" : null;
    }

    private static MockAttemptSummary summary(Attempt attempt, OffsetDateTime now) {
        return new MockAttemptSummary(attempt.id(), attempt.levelCode(), attempt.source(), attempt.subjectKey(),
                attempt.definition().path("title").asText(""), attempt.family(), attempt.status(),
                text(attempt.startedAt()), text(attempt.submittedAt()), text(attempt.gradedAt()),
                text(attempt.expiresAt()), attempt.selfAssessed(), text(future(retryAfter(attempt), now)),
                attempt.open() ? null : attempt.result());
    }

    static OffsetDateTime retryAfter(Attempt attempt) {
        return MockRules.retryAfter(attempt.status(), attempt.submittedAt(), attempt.updatedAt(), attempt.sections());
    }

    private static OffsetDateTime future(OffsetDateTime value, OffsetDateTime now) {
        return value != null && value.isAfter(now) ? value : null;
    }

    private Attempt owned(UUID learnerId, UUID id) {
        Attempt attempt = store.find(id);
        if (!learnerId.equals(attempt.learnerId())) throw HttpError.notFound("Examen blanc introuvable.");
        return attempt;
    }

    /** Droit de l'appelant sur l'élève de la tentative : correcteur habilité, sinon 403. */
    private JsonNode graderRight(UUID callerId, Attempt attempt) {
        JsonNode right = right(callerId, attempt.learnerId());
        if (right == null || !right.path("canGrade").asBoolean()) {
            throw HttpError.forbidden("Seuls l’élève, ses professeurs, son correcteur désigné et l’administration"
                    + " voient cet examen blanc.");
        }
        return right;
    }

    private JsonNode right(UUID callerId, UUID learnerId) {
        return ReviewQueueResource.rights(services, identityUrl, callerId, List.of(learnerId)).get(learnerId);
    }

    /**
     * Rôle de qui corrige : référent ou professeur de l'école de l'élève (teacher, EVO-098), correcteur désigné
     * (reviewer), sinon administration (admin).
     */
    static String graderRole(UUID graderId, boolean admin, JsonNode right) {
        ReviewQueueResource.Grader grader = ReviewQueueResource.grader(graderId, admin, right);
        if (grader == ReviewQueueResource.Grader.REVIEWER) return "reviewer";
        if (grader == ReviewQueueResource.Grader.REFERENT || grader == ReviewQueueResource.Grader.SCHOOL_TEACHER) {
            return "teacher";
        }
        return "admin";
    }

    private static void checkSectionId(String section) {
        if (!ExamRules.SECTIONS.contains(section)) throw HttpError.badRequest("Épreuve inconnue.");
    }

    private static Integer integer(JsonNode value) {
        return value == null || !value.isInt() ? null : value.asInt();
    }

    private static OffsetDateTime now() {
        return OffsetDateTime.now(ZoneOffset.UTC);
    }

    private static String text(OffsetDateTime value) {
        return value == null ? null : value.toString();
    }

    /** Appel interne avec le jeton de l'utilisateur (politiques Storage) ; les refus métier sont relayés tels quels. */
    private JsonNode forward(String base, String path, UUID callerId, Object body) {
        var result = services.exchange(base, path, "POST", callerId, body, actor.token(), "", false, actor.requestId());
        if (result.status() >= 400) {
            throw new WebApplicationException(Response.status(result.status()).type(MediaType.APPLICATION_JSON_TYPE)
                    .entity(result.body()).build());
        }
        return result.body();
    }

    /** Adresses temporaires des supports des parties servies (épreuve en cours), par « assetId@version ». */
    private Map<String, String> placementFiles(JsonNode definition, UUID callerId) {
        Map<String, Map<String, Object>> wanted = new LinkedHashMap<>();
        for (JsonNode part : definition.path("parts")) {
            for (JsonNode placement : part.path("placements")) {
                wanted.put(placement.path("assetId").asText() + "@" + placement.path("assetVersion").asInt(),
                        Map.of("assetId", placement.path("assetId").asText(), "version", placement.path("assetVersion").asInt()));
            }
        }
        Map<String, String> files = new LinkedHashMap<>();
        if (wanted.isEmpty()) return files;
        try {
            var result = services.exchange(mediaUrl, "/v1/internal/media/read-grants", "POST", callerId,
                    Map.of("items", List.copyOf(wanted.values())), actor.token(), "", false, actor.requestId());
            if (result.status() == 200) {
                for (JsonNode file : result.body()) {
                    files.put(file.path("assetId").asText() + "@" + file.path("version").asInt(), file.path("url").asText());
                }
            }
        } catch (WebApplicationException error) {
            LOG.warn("Media read grants unavailable for a mock exam");
        }
        return files;
    }

    /** Enregistrements oraux de la tentative, lisibles par l'élève et par les correcteurs habilités. */
    private List<ExamResource.Recording> recordingFiles(Attempt attempt, UUID callerId) {
        List<String> ids = new ArrayList<>();
        attempt.recordings().properties().forEach(entry -> ids.add(entry.getValue().asText()));
        List<ExamResource.Recording> recordings = new ArrayList<>();
        if (ids.isEmpty()) return recordings;
        try {
            var result = services.exchange(mediaUrl, "/v1/internal/media/productions/read-grants", "POST", callerId,
                    Map.of("ids", ids), actor.token(), "", false, actor.requestId());
            if (result.status() == 200) {
                for (JsonNode file : result.body()) {
                    recordings.add(new ExamResource.Recording(file.path("partId").asText(), file.path("id").asText(),
                            file.path("mimeType").asText(), file.path("url").asText(null)));
                }
            }
        } catch (WebApplicationException error) {
            LOG.warn("Media production grants unavailable for a mock exam");
        }
        return recordings;
    }

    public record MockStartRequest(String levelCode, String source, Integer number) {}

    public record MockAnswersRequest(JsonNode answers, JsonNode texts) {}

    public record MockRecordingRequest(String partId, String mimeType, long size) {}

    public record MockGradingRequest(JsonNode parts, String feedback) {}

    public record MockSelfAssessmentRequest(JsonNode parts) {}

    /** Liste des examens blancs d'un niveau (MockExamList du contrat 1.16.0). */
    public record MockExamList(String levelCode, List<MockFormatGroup> formats, MockAttemptSummary open) {}

    public record MockFormatGroup(String family, String label, List<MockSubject> subjects) {}

    /** Sujet sans contenu (MockSubject) : number pour un sujet de la banque, model pour un modèle P2, l'autre null. */
    public record MockSubject(String source, UUID versionId, Integer number, Integer model, String key, String title,
                              JsonNode format, int totalMinutes, Integer writtenMinutes, JsonNode sections, int partsSeen,
                              List<MockAttemptSummary> attempts) {}

    public record MockAttemptSummary(UUID id, String levelCode, String source, String subjectKey, String title,
                                     String family, String status, String startedAt, String submittedAt, String gradedAt,
                                     String expiresAt, boolean selfAssessed, String retryAfter, JsonNode result) {}

    /** Tentative (MockExam du contrat 1.16.0). */
    public record MockExam(UUID id, UUID learnerId, String levelCode, String source, String subjectKey, String title,
                           JsonNode format, String status, JsonNode sections, JsonNode definition, JsonNode answers,
                           JsonNode texts, List<ExamResource.Recording> recordings, Map<String, String> media,
                           JsonNode result, JsonNode review, JsonNode grading, boolean selfAssessed, boolean canGrade,
                           boolean canSelfAssess, String grader, String expiresAt, String startedAt, String submittedAt,
                           String gradedAt, String retryAfter) {}
}
