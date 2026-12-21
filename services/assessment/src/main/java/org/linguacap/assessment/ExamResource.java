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
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;
import org.linguacap.common.IdentityClient;
import org.linguacap.common.ServiceClient;

/**
 * Bilan intermédiaire et examen blanc (DEV-061 à DEV-071) : l'élève ouvre une tentative sur la version attribuée,
 * enregistre ses réponses, dépose son oral par Médias et remet sa tentative ; le professeur référent ou le
 * correcteur désigné corrige l'écrit et l'oral avec la grille ; le résultat par compétence est calculé ici.
 * Examen de passage (EVO-017) : quand le niveau a une banque d'examens publiée, l'examen de fin de niveau tire un sujet
 * jamais passé et se déroule en quatre épreuves chronométrées côté serveur (règle « passage », ExamRules) ; sinon
 * l'examen blanc du cours garde sa règle (« course »).
 */
@Path("/v1/assessments")
@Produces(MediaType.APPLICATION_JSON)
public class ExamResource {
    private static final Logger LOG = Logger.getLogger(ExamResource.class);
    private static final Pattern REQUEST_KEY = Pattern.compile("[A-Za-z0-9_-]{8,128}");
    private static final Pattern PART_ID = Pattern.compile("[a-z0-9]+(-[a-z0-9]+)*");
    private static final Set<String> KINDS = Set.of("midterm", "final");
    private static final Pattern LEVEL_ID = Pattern.compile("[abc][12]");
    private static final Pattern LANGUAGE_ID = Pattern.compile("[a-z]{2}");

    @Inject Actor actor;
    @Inject ServiceClient services;
    @Inject ExamStore store;
    @Inject ObjectMapper mapper;
    @Inject IdentityClient identities;

    @ConfigProperty(name = "lingua.services.catalogue") String catalogueUrl;
    @ConfigProperty(name = "lingua.services.learning") String learningUrl;
    @ConfigProperty(name = "lingua.services.media") String mediaUrl;
    @ConfigProperty(name = "lingua.services.identity") String identityUrl;

    /** Tentatives d'un parcours, la plus récente d'abord : historique visible de l'élève et de ses professeurs. */
    @GET
    @Path("/exams")
    public List<ExamSummary> exams(@QueryParam("enrollmentId") UUID enrollmentId) {
        UUID callerId = actor.id();
        if (enrollmentId == null) throw HttpError.badRequest("Indiquez le parcours.");
        context(callerId, enrollmentId);
        List<ExamStore.Attempt> attempts = store.forEnrollment(enrollmentId).stream()
                .map(attempt -> reconcile(refreshed(attempt, callerId), callerId)).toList();
        Map<UUID, String> codes = certificates(attempts, callerId);
        return attempts.stream().map(attempt -> summary(mapper, attempt, codes.get(attempt.id()))).toList();
    }

    /** Ouvre la tentative de l'élève, ou reprend la tentative en cours. */
    @POST
    @Path("/exams")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response start(StartRequest request) {
        UUID learnerId = actor.id();
        if (request == null || request.enrollmentId() == null || !KINDS.contains(request.kind())) {
            throw HttpError.badRequest("Indiquez le parcours et l’évaluation : bilan ou examen blanc.");
        }
        JsonNode context = context(learnerId, request.enrollmentId());
        if (!learnerId.toString().equals(context.path("learnerId").asText())) {
            throw HttpError.forbidden("Seul l’élève passe son évaluation.");
        }
        // Une remise dont Apprentissage n'a pas été informé laisse le créneau « à faire » : l'élève qui revient l'ouvrir
        // rattrape la notification, même si l'ouverture est ensuite refusée (bilan déjà remis).
        store.forEnrollment(request.enrollmentId()).forEach(attempt -> reconcile(attempt, learnerId));
        String kind = request.kind();
        String refusal = startRefusal(context, kind);
        if (refusal != null) throw HttpError.conflict(refusal);
        boolean retake = retakeOfCompletedLevel(context, kind);
        List<ExamStore.Attempt> previous = store.forEnrollment(request.enrollmentId()).stream()
                .filter(attempt -> attempt.kind().equals(kind)).toList();
        boolean resuming = previous.stream().anyMatch(attempt -> "in_progress".equals(attempt.status()));
        if (!resuming) {
            if (previous.stream().anyMatch(attempt -> "submitted".equals(attempt.status()))) {
                throw HttpError.conflict("Votre dernière tentative attend sa correction.");
            }
            if ("midterm".equals(kind) && !previous.isEmpty()) throw HttpError.conflict("Le bilan intermédiaire est déjà remis.");
            if (previous.stream().anyMatch(attempt -> "validated".equals(attempt.decision()))) {
                throw HttpError.conflict("L’examen blanc est déjà validé.");
            }
        }
        UUID trackVersionId = UUID.fromString(context.path("trackVersionId").asText());
        // La reprise d'un niveau terminé n'a plus de créneau au calendrier : elle n'a pas d'échéance.
        String due = retake ? null : context.path("midterm".equals(kind) ? "midtermDueAt" : "finalDueAt").asText(null);
        OffsetDateTime dueAt = due == null ? null : OffsetDateTime.parse(due);
        if ("final".equals(kind)) {
            ExamStore.Attempt open = previous.stream().filter(attempt -> "in_progress".equals(attempt.status()))
                    .findFirst().orElse(null);
            if (open != null && open.passage()) {
                ExamStore.Attempt current = refreshed(open, learnerId);
                OffsetDateTime now = now();
                if ("in_progress".equals(current.status()) && ExamRules.expiredUnstarted(current.sections(), now)) {
                    current = redraw(current, learnerId, now);
                }
                return Response.ok(view(current, learnerId, true, false)).build();
            }
            if (open == null) {
                JsonNode bank = bank(trackVersionId, learnerId);
                if (bank != null) {
                    ExamStore.Attempt attempt = openPassage(learnerId, request.enrollmentId(), trackVersionId, dueAt,
                            bank, previous);
                    return Response.status(Response.Status.CREATED).entity(view(attempt, learnerId, true, false)).build();
                }
            }
        }
        JsonNode definition = services.request(catalogueUrl, "/v1/internal/tracks/" + trackVersionId
                + "/assessments/" + kind, "GET", learnerId, null);
        if (definition.path("parts").isEmpty()) throw HttpError.conflict("Cette évaluation n’a pas encore de contenu.");
        ExamStore.Attempt attempt = store.open(learnerId, request.enrollmentId(), trackVersionId, kind, definition,
                definition.path("passPercent").asInt(60), dueAt);
        return Response.status(resuming ? Response.Status.OK : Response.Status.CREATED)
                .entity(view(attempt, learnerId, true, false)).build();
    }

    /**
     * Banque d'examens de passage publiée du niveau du parcours (Catalogue), ou null : le niveau garde l'examen blanc
     * de son cours (repli, autres langues, transition).
     */
    private JsonNode bank(UUID trackVersionId, UUID callerId) {
        JsonNode track = services.request(catalogueUrl, "/v1/internal/tracks/" + trackVersionId, "GET", callerId, null);
        String levelId = track.path("levelId").asText("");
        String languageId = track.path("languageId").asText("");
        if (!LEVEL_ID.matcher(levelId).matches()) return null;
        String path = "/v1/internal/exams?level=" + levelId
                + (LANGUAGE_ID.matcher(languageId).matches() ? "&languageId=" + languageId : "");
        var result = services.exchange(catalogueUrl, path, "GET", callerId, null, "", "", false, actor.requestId());
        if (result.status() == 404) return null;
        if (result.status() != 200) {
            throw HttpError.unavailable("Les examens de passage sont temporairement indisponibles.");
        }
        return ExamVariants.bank(result.body()).isEmpty() ? null : result.body();
    }

    /**
     * Ouvre un examen de passage : 7 jours après un échec (Q10), sur un sujet tiré parmi ceux que l'élève n'a jamais
     * commencés (ExamVariants), avec ses quatre épreuves (Lesen prête).
     */
    private ExamStore.Attempt openPassage(UUID learnerId, UUID enrollmentId, UUID trackVersionId, OffsetDateTime dueAt,
                                          JsonNode bank, List<ExamStore.Attempt> previous) {
        OffsetDateTime now = now();
        OffsetDateTime retakeAfter = previous.stream().map(ExamStore.Attempt::retakeAfter)
                .filter(java.util.Objects::nonNull).max(OffsetDateTime::compareTo).orElse(null);
        String refusal = ExamVariants.retakeRefusal(retakeAfter, now);
        if (refusal != null) throw HttpError.conflict(refusal);
        ExamVariants.Variant chosen = ExamVariants.draw(ExamVariants.bank(bank),
                ExamVariants.taken(store.passagesOf(learnerId)), now);
        UUID bankId = UUID.fromString(bank.path("versionId").asText());
        JsonNode definition = variant(bankId, chosen.number(), learnerId);
        return store.openPassage(learnerId, enrollmentId, trackVersionId, definition,
                definition.path("passPercent").asInt(ExamRules.SECTION_PASS_PERCENT), dueAt, bankId, chosen.key(),
                ExamRules.initialSections(mapper, definition, now));
    }

    /** Sujet ouvert jamais commencé dans les 7 jours : nouveau tirage (même sujet si la banque n'est plus publiée). */
    private ExamStore.Attempt redraw(ExamStore.Attempt attempt, UUID learnerId, OffsetDateTime now) {
        JsonNode bank = bank(attempt.trackVersionId(), learnerId);
        if (bank == null) {
            return store.redraw(attempt.id(), attempt.definition(), attempt.variantVersionId(), attempt.variantKey(),
                    ExamRules.initialSections(mapper, attempt.definition(), now));
        }
        ExamVariants.Variant chosen = ExamVariants.draw(ExamVariants.bank(bank),
                ExamVariants.taken(store.passagesOf(learnerId)), now);
        UUID bankId = UUID.fromString(bank.path("versionId").asText());
        JsonNode definition = variant(bankId, chosen.number(), learnerId);
        return store.redraw(attempt.id(), definition, bankId, chosen.key(), ExamRules.initialSections(mapper, definition, now));
    }

    /** Sujet complet, corrigés compris (Catalogue, route interne) ; il est figé dans la tentative. */
    private JsonNode variant(UUID bankId, int number, UUID callerId) {
        JsonNode definition = services.request(catalogueUrl, "/v1/internal/exams/" + bankId + "/variants/" + number, "GET",
                callerId, null);
        if (definition.path("parts").isEmpty()) throw HttpError.conflict("Ce sujet d’examen n’a pas encore de contenu.");
        return definition;
    }

    /**
     * Commence une épreuve d'un examen de passage (élève) : échéance stricte = maintenant + durée de l'épreuve. 409 :
     * épreuve verrouillée, déjà commencée ou remise, délai dépassé.
     */
    @POST
    @Path("/exams/{id}/sections/{section}/start")
    @Consumes(MediaType.APPLICATION_JSON)
    public ExamView startSection(@PathParam("id") UUID id, @PathParam("section") String section) {
        UUID learnerId = actor.id();
        checkSectionId(section);
        ExamStore.Attempt attempt = passageOf(owned(learnerId, id));
        refreshed(attempt, learnerId);
        OffsetDateTime now = now();
        ExamStore.Attempt started = store.passage(id, current -> {
            if (!"in_progress".equals(current.status())) throw HttpError.conflict("Cette tentative est déjà remise.");
            ArrayNode sections = ExamRules.JsonArrays.copy(current.sections());
            ExamRules.refresh(sections, now);
            ExamRules.start(sections, section, now);
            return new ExamStore.PassageChange(sections, false, null, null, false);
        });
        return view(started, learnerId, true, false);
    }

    /**
     * Remet une épreuve en cours (élève, idempotent). La remise de la dernière épreuve remet la tentative, qui attend
     * sa correction.
     */
    @POST
    @Path("/exams/{id}/sections/{section}/submit")
    @Consumes(MediaType.APPLICATION_JSON)
    public ExamView submitSection(@PathParam("id") UUID id, @PathParam("section") String section,
                                  @HeaderParam("Idempotency-Key") String key) {
        UUID learnerId = actor.id();
        checkSectionId(section);
        if (key != null && !REQUEST_KEY.matcher(key).matches()) throw HttpError.badRequest("Clé de remise invalide.");
        String submitKey = key != null ? key : "section-" + UUID.randomUUID();
        ExamStore.Attempt attempt = passageOf(owned(learnerId, id));
        refreshed(attempt, learnerId);
        OffsetDateTime now = now();
        ExamStore.Attempt submitted = store.passage(id, current -> {
            if (!"in_progress".equals(current.status())) return null;
            ArrayNode sections = ExamRules.JsonArrays.copy(current.sections());
            boolean changed = ExamRules.refresh(sections, now);
            changed |= ExamRules.submit(sections, section, now);
            // L'épreuve suivante s'ouvre dès la remise : la réponse la montre « prête » sans attendre une nouvelle lecture.
            if (changed) changed |= ExamRules.refresh(sections, now);
            return settle(sections, changed, now, submitKey);
        });
        return view(reconcile(submitted, learnerId), learnerId, true, false);
    }

    /**
     * Qui rouvre une épreuve sur incident : le professeur référent, un professeur de l'école de l'élève (EVO-098 : canGrade
     * donné par Identités, comme pour corriger la copie) ou l'administration ; le correcteur désigné, inchangé, ne rouvre
     * pas.
     */
    static boolean mayReopen(UUID callerId, boolean admin, JsonNode right) {
        if (admin) return true;
        ReviewQueueResource.Grader grader = ReviewQueueResource.grader(callerId, false, right);
        return grader == ReviewQueueResource.Grader.REFERENT || grader == ReviewQueueResource.Grader.SCHOOL_TEACHER;
    }

    /**
     * Rouvre une épreuve sur incident (professeur référent, professeur de l'école de l'élève ou administration) : une
     * fois par épreuve, 1 à 30 minutes, tant qu'aucune épreuve suivante n'a commencé et que la copie n'est pas
     * corrigée. Annoncé à Suivi (assessment.exam_section_reopened, EVO-098) : épreuve et minutes, sans le motif.
     */
    @POST
    @Path("/exams/{id}/sections/{section}/reopen")
    @Consumes(MediaType.APPLICATION_JSON)
    public ExamView reopenSection(@PathParam("id") UUID id, @PathParam("section") String section, ReopenRequest request) {
        UUID callerId = actor.id();
        checkSectionId(section);
        ExamStore.Attempt attempt = passageOf(store.find(id));
        JsonNode right = rights(callerId, List.of(attempt.learnerId())).get(attempt.learnerId());
        if (!mayReopen(callerId, "admin".equals(identities.current(callerId).path("role").asText()), right)) {
            throw HttpError.forbidden("Seuls les professeurs de l’élève (référent ou de son école) et l’administration"
                    + " rouvrent une épreuve.");
        }
        if (request == null) throw HttpError.badRequest("Indiquez les minutes accordées et l’incident.");
        refreshed(attempt, callerId);
        OffsetDateTime now = now();
        ExamStore.Attempt reopened = store.passage(id, current -> {
            if ("graded".equals(current.status())) throw HttpError.conflict("Cette tentative est déjà corrigée.");
            ArrayNode sections = ExamRules.JsonArrays.copy(current.sections());
            if ("in_progress".equals(current.status())) ExamRules.refresh(sections, now);
            ExamRules.reopen(sections, section, request.extraMinutes(), request.reason(), now);
            return new ExamStore.PassageChange(sections, false, null, null, !"in_progress".equals(current.status()),
                    section, request.extraMinutes());
        });
        return view(reopened, callerId, true, right != null && right.path("canGrade").asBoolean());
    }

    /**
     * Épreuves échues fermées et tentative complète remise, à la lecture (une épreuve continue quand l'élève ferme la
     * page). Sans changement, aucune écriture.
     */
    private ExamStore.Attempt refreshed(ExamStore.Attempt attempt, UUID callerId) {
        if (!attempt.passage() || !"in_progress".equals(attempt.status())) return attempt;
        OffsetDateTime now = now();
        ArrayNode probe = ExamRules.JsonArrays.copy(attempt.sections());
        if (!ExamRules.refresh(probe, now) && !ExamRules.complete(probe)) return attempt;
        ExamStore.Attempt updated = store.passage(attempt.id(), current -> {
            if (!"in_progress".equals(current.status())) return null;
            ArrayNode sections = ExamRules.JsonArrays.copy(current.sections());
            return settle(sections, ExamRules.refresh(sections, now), now, "auto-" + UUID.randomUUID());
        });
        return reconcile(updated, callerId);
    }

    /** Remise de la tentative quand toutes ses épreuves sont fermées (à la fin de la dernière) ; sinon l'état seul. */
    private static ExamStore.PassageChange settle(ArrayNode sections, boolean changed, OffsetDateTime now, String key) {
        if (ExamRules.complete(sections)) {
            OffsetDateTime last = ExamRules.lastClose(sections);
            return new ExamStore.PassageChange(sections, true, last == null ? now : last, key, false);
        }
        return changed ? new ExamStore.PassageChange(sections, false, null, null, false) : null;
    }

    private static ExamStore.Attempt passageOf(ExamStore.Attempt attempt) {
        if (!attempt.passage()) throw HttpError.conflict("Cette évaluation n’a pas d’épreuves chronométrées.");
        return attempt;
    }

    private static void checkSectionId(String section) {
        if (!ExamRules.SECTIONS.contains(section)) throw HttpError.badRequest("Épreuve inconnue.");
    }

    private static OffsetDateTime now() {
        return OffsetDateTime.now(ZoneOffset.UTC);
    }

    /**
     * Tentative lue par son élève, par ceux qui la corrigent ou la lisent (référent, professeur de l'école, correcteur
     * désigné, administration, correcteur indépendant d'un examen de passage) ou par l'équipe du parcours. Un examen de
     * passage se lit par le référent et les professeurs de l'école sans pouvoir le corriger (EVO-109).
     */
    @GET
    @Path("/exams/{id}")
    public ExamView exam(@PathParam("id") UUID id) {
        UUID callerId = actor.id();
        ExamStore.Attempt attempt = store.find(id);
        if (callerId.equals(attempt.learnerId())) {
            ExamStore.Attempt current = reconcile(refreshed(attempt, callerId), callerId);
            return view(current, callerId, true, false, certificates(List.of(current), callerId).get(current.id()));
        }
        JsonNode right = rights(callerId, List.of(attempt.learnerId())).get(attempt.learnerId());
        boolean reader = CertificationRules.canRead(right);
        if (!reader) context(callerId, attempt.enrollmentId());
        ExamStore.Attempt current = reconcile(refreshed(attempt, callerId), callerId);
        boolean grader = CertificationRules.mayGrade(current.passage(), right, level(current));
        return view(current, callerId, reader, grader, certificates(List.of(current), callerId).get(current.id()));
    }

    /** Enregistre les réponses en cours : la tentative reprend là où l'élève l'a laissée. */
    @PUT
    @Path("/exams/{id}/answers")
    @Consumes(MediaType.APPLICATION_JSON)
    public ExamView save(@PathParam("id") UUID id, ProgressRequest request) {
        UUID learnerId = actor.id();
        ExamStore.Attempt attempt = refreshed(owned(learnerId, id), learnerId);
        if (request == null) throw HttpError.badRequest("Réponses requises.");
        if (attempt.passage()) {
            if (!"in_progress".equals(attempt.status())) throw HttpError.conflict(ExamRules.TIME_OVER);
            ExamRules.checkPassageProgress(attempt.definition(), attempt.sections(), attempt.answers(), attempt.texts(),
                    request.answers(), request.texts(), now());
        } else {
            ExamRules.checkProgress(attempt.definition(), request.answers(), request.texts());
        }
        return view(store.saveProgress(id, request.answers(), request.texts()), learnerId, false, false);
    }

    /** Réserve le dépôt direct de l'enregistrement d'une partie orale dans l'espace privé des productions. */
    @POST
    @Path("/exams/{id}/recordings")
    @Consumes(MediaType.APPLICATION_JSON)
    public JsonNode reserveRecording(@PathParam("id") UUID id, RecordingRequest request) {
        UUID learnerId = actor.id();
        ExamStore.Attempt attempt = refreshed(owned(learnerId, id), learnerId);
        if (!"in_progress".equals(attempt.status())) throw HttpError.conflict("Cette tentative est déjà remise.");
        if (request == null || request.partId() == null || !PART_ID.matcher(request.partId()).matches()) {
            throw HttpError.badRequest("Partie invalide.");
        }
        JsonNode part = ExamRules.part(attempt.definition(), request.partId());
        if (part == null || !ExamRules.ORAL.equals(part.path("mode").asText())) {
            throw HttpError.badRequest("Cette partie n’attend pas d’enregistrement.");
        }
        if (attempt.passage()) ExamRules.checkRecording(attempt.definition(), attempt.sections(), request.partId(), now());
        return forward(mediaUrl, "/v1/internal/media/productions", learnerId, Map.of("attemptId", id,
                "partId", request.partId(), "mimeType", String.valueOf(request.mimeType()), "size", request.size()));
    }

    /** Contrôle l'enregistrement reçu puis le rattache à la partie orale de la tentative. */
    @POST
    @Path("/exams/{id}/recordings/{productionId}/finalize")
    @Consumes(MediaType.APPLICATION_JSON)
    public ExamView finalizeRecording(@PathParam("id") UUID id, @PathParam("productionId") UUID productionId) {
        UUID learnerId = actor.id();
        ExamStore.Attempt attempt = refreshed(owned(learnerId, id), learnerId);
        if (!"in_progress".equals(attempt.status())) throw HttpError.conflict("Cette tentative est déjà remise.");
        JsonNode production = forward(mediaUrl, "/v1/internal/media/productions/" + productionId + "/finalize", learnerId, Map.of());
        if (!id.toString().equals(production.path("attemptId").asText()) || !"available".equals(production.path("status").asText())) {
            throw HttpError.conflict("Cet enregistrement ne correspond pas à cette tentative.");
        }
        if (attempt.passage()) {
            ExamRules.checkRecording(attempt.definition(), attempt.sections(), production.path("partId").asText(), now());
        }
        return view(store.attachRecording(id, production.path("partId").asText(), productionId), learnerId, true, false);
    }

    /**
     * Remise finale (DEV-066) : refusée tant qu'une production manque. Les questions fermées sont corrigées tout de
     * suite ; sans écrit ni oral, le résultat est immédiat. Rejouer la remise renvoie la même tentative.
     */
    @POST
    @Path("/exams/{id}/submit")
    @Consumes(MediaType.APPLICATION_JSON)
    public ExamView submit(@PathParam("id") UUID id, @HeaderParam("Idempotency-Key") String key) {
        UUID learnerId = actor.id();
        ExamStore.Attempt attempt = owned(learnerId, id);
        if (key == null || !REQUEST_KEY.matcher(key).matches()) throw HttpError.badRequest("Clé de remise invalide.");
        if (attempt.passage()) {
            // Un examen de passage se remet épreuve par épreuve ; il se remet seul à la fermeture de la dernière.
            ExamStore.Attempt current = refreshed(attempt, learnerId);
            if (!"in_progress".equals(current.status())) return view(reconcile(current, learnerId), learnerId, false, false);
            throw HttpError.conflict("Un examen de passage se remet épreuve par épreuve.");
        }
        if (!"in_progress".equals(attempt.status())) return view(reconcile(attempt, learnerId), learnerId, false, false);
        List<String> missing = ExamRules.missing(attempt.definition(), attempt.texts(), attempt.recordings());
        if (!missing.isEmpty()) throw HttpError.conflict(missing.get(0));
        ExamRules.Result result = ExamRules.needsGrading(attempt.definition()) ? null
                : ExamRules.result(attempt.definition(), ExamRules.closedScores(attempt.definition(), attempt.answers()),
                        attempt.passPercent(), attempt.kind());
        JsonNode review = result == null ? null : ExamRules.review(mapper, services.request(catalogueUrl,
                "/v1/internal/tracks/" + attempt.trackVersionId(), "GET", learnerId, null), result.weakCompetences());
        ExamStore.Attempt submitted = store.submit(id, key, result, review);
        notifyLearning(submitted, "submitted", learnerId);
        return view(submitted, learnerId, false, false);
    }

    /** File des corrections (DEV-068) : remises en attente que l'appelant est habilité à corriger. */
    @GET
    @Path("/grading")
    public List<QueueItem> queue() {
        UUID callerId = actor.id();
        // Examens de passage abandonnés en cours d'épreuve : leurs épreuves échues se ferment et la copie arrive ici.
        store.stalePassages().forEach(attempt -> refreshed(attempt, callerId));
        List<ExamStore.Attempt> waiting = store.awaitingGrading();
        if (waiting.isEmpty()) return List.of();
        Map<UUID, JsonNode> rights = ReviewQueueResource.rights(services, identityUrl, callerId,
                waiting.stream().map(ExamStore.Attempt::learnerId).toList());
        List<QueueItem> queue = new ArrayList<>();
        for (ExamStore.Attempt attempt : waiting) {
            JsonNode right = rights.get(attempt.learnerId());
            if (!queued(attempt, right, false)) continue;
            queue.add(new QueueItem(attempt.id(), attempt.learnerId(), right.path("displayName").asText(), attempt.kind(),
                    attempt.number(), attempt.definition().path("levelCode").asText(null),
                    attempt.definition().path("title").asText(), text(attempt.submittedAt()), text(attempt.dueAt()),
                    attempt.onTime(), variantLabel(attempt), attempt.passage()));
        }
        return queue;
    }

    /**
     * Copie qui attend l'appelant, d'après ses droits chez Identités. Examen de passage (EVO-109) : le correcteur
     * indépendant seulement (canGradeCertification) ; la cloche de l'administration ne compte que les élèves sans
     * correcteur désigné indépendant. Autres copies : référent, professeur de l'école, correcteur désigné,
     * administration (cloche : élèves sans référent ni correcteur, Q3), dans les niveaux que le certificat du
     * professeur lui permet de corriger (EVO-111).
     */
    static boolean queued(ExamStore.Attempt attempt, JsonNode right, boolean bellOfAdmin) {
        if (attempt.passage()) return CertificationRules.handlesCertification(right, bellOfAdmin);
        return ReviewQueueResource.handles(right, bellOfAdmin) && CertificationRules.levelAllowed(right, level(attempt));
    }

    /**
     * Copies hors examen de passage que l'appelant corrige ; {@code bellOfAdmin} : compte de la cloche de
     * l'administration (Q3). Règle partagée par la file /assessments/grading et la route interne d'attention.
     */
    static List<ExamStore.Attempt> gradable(List<ExamStore.Attempt> waiting, Map<UUID, JsonNode> rights, boolean bellOfAdmin) {
        return waiting.stream().filter(attempt -> !attempt.passage()
                && queued(attempt, rights.get(attempt.learnerId()), bellOfAdmin)).toList();
    }

    /** Copies d'examen de passage qui attendent l'appelant comme correcteur indépendant (EVO-109). */
    static List<ExamStore.Attempt> certificationCopies(List<ExamStore.Attempt> waiting, Map<UUID, JsonNode> rights,
                                                       boolean bellOfAdmin) {
        return waiting.stream().filter(attempt -> attempt.passage()
                && queued(attempt, rights.get(attempt.learnerId()), bellOfAdmin)).toList();
    }

    /** Niveau d'une copie (A1 à C2) lu dans la définition figée, ou null. */
    static String level(ExamStore.Attempt attempt) {
        if (attempt == null || attempt.definition() == null) return null;
        String code = CertificationRules.normalize(attempt.definition().path("levelCode").asText(null));
        return code != null ? code : CertificationRules.normalize(attempt.definition().path("levelId").asText(null));
    }

    /**
     * Correction par compétence (DEV-069, DEV-070) : chaque critère de la grille est noté, avec un commentaire par
     * partie et une appréciation générale. Le résultat et la décision sont calculés une fois toutes les parties notées.
     * Examen de passage (EVO-109) : correcteur indépendant seulement (403 sinon) ; validé, il donne le certificat
     * LinguaKarl du niveau (Identités), sans que l'indisponibilité d'Identités n'annule la correction. Autres copies :
     * dans les niveaux que le certificat du professeur lui permet de corriger (EVO-111, 403 avec le message d'Identités).
     */
    @POST
    @Path("/exams/{id}/grading")
    @Consumes(MediaType.APPLICATION_JSON)
    public ExamView grade(@PathParam("id") UUID id, GradingRequest request) {
        UUID graderId = actor.id();
        ExamStore.Attempt attempt = store.find(id);
        JsonNode right = rights(graderId, List.of(attempt.learnerId())).get(attempt.learnerId());
        CertificationRules.checkGrade(attempt.passage(), right, level(attempt));
        if (!"submitted".equals(attempt.status())) {
            throw HttpError.conflict("graded".equals(attempt.status()) ? "Cette tentative est déjà corrigée."
                    : "Cette tentative n’est pas encore remise.");
        }
        if (request == null || request.parts() == null || !request.parts().isObject()) {
            throw HttpError.badRequest("Notez chaque partie de la grille.");
        }
        String feedback = request.feedback() == null ? "" : request.feedback().strip();
        if (feedback.length() > 4000) throw HttpError.badRequest("L’appréciation compte 4 000 caractères au plus.");
        ObjectNode grading = mapper.createObjectNode();
        for (JsonNode part : attempt.definition().path("parts")) {
            if (ExamRules.CLOSED.equals(part.path("mode").asText())) continue;
            String partId = part.path("id").asText();
            JsonNode given = request.parts().path(partId);
            String comment = given.path("comment").asText("").strip();
            if (comment.length() > 2000) throw HttpError.badRequest("Un commentaire compte 2 000 caractères au plus.");
            JsonNode points = given.path("points");
            ObjectNode partGrading = grading.putObject(partId);
            if (points.isObject()) {
                partGrading.set("points", points.deepCopy());
            } else if (attempt.passage() && ExamRules.missingProduction(part, attempt.texts(), attempt.recordings())) {
                // Examen de passage : une production absente vaut 0, sans saisie.
                ObjectNode zero = partGrading.putObject("points");
                for (JsonNode criterion : part.path("criteria")) zero.put(criterion.path("id").asText(), 0);
            } else {
                partGrading.set("points", mapper.createObjectNode());
            }
            partGrading.put("comment", comment);
        }
        Map<String, ExamRules.Score> parts = new LinkedHashMap<>(ExamRules.closedScores(attempt.definition(), attempt.answers()));
        parts.putAll(ExamRules.gradedScores(attempt.definition(), grading));
        ExamRules.Result result;
        ArrayNode sections = null;
        if (attempt.passage()) {
            ExamRules.Passage passage = ExamRules.passageResult(mapper, attempt.definition(), attempt.sections(), parts);
            result = passage.result();
            sections = passage.sections();
        } else {
            result = ExamRules.result(attempt.definition(), parts, attempt.passPercent(), attempt.kind());
        }
        JsonNode track = services.request(catalogueUrl, "/v1/internal/tracks/" + attempt.trackVersionId(), "GET", graderId, null);
        ArrayNode review = ExamRules.review(mapper, track, result.weakCompetences());
        ExamStore.Attempt graded = store.grade(id, graderId, grading, result, review, feedback, sections);
        notifyLearning(graded, "graded", graderId);
        String code = null;
        if (CertificationRules.issues(graded)) {
            if (CertificationRules.certifiedLevel(graded.definition()) == null) {
                LOG.warn("Validated passage exam outside A1 to B2: no LinguaKarl certificate");
            } else {
                code = issue(graded, graderId);
            }
        }
        return view(graded, graderId, true, true, code);
    }

    /**
     * Certificats LinguaKarl des tentatives (EVO-108) : codes déjà délivrés ; un examen de passage validé sans
     * certificat (Identités indisponible à la correction) le redemande, Identités délivrant une seule fois par tentative.
     * Une indisponibilité laisse la tentative sans code, redemandé à la lecture suivante.
     */
    private Map<UUID, String> certificates(List<ExamStore.Attempt> attempts, UUID callerId) {
        List<ExamStore.Attempt> issuing = attempts.stream().filter(CertificationRules::issues).toList();
        if (issuing.isEmpty()) return Map.of();
        Map<UUID, String> codes = new HashMap<>(store.certificateCodes(issuing.stream().map(ExamStore.Attempt::id).toList()));
        for (ExamStore.Attempt attempt : issuing) {
            if (codes.containsKey(attempt.id()) || CertificationRules.certifiedLevel(attempt.definition()) == null) continue;
            String code = issue(attempt, callerId);
            if (code != null) codes.put(attempt.id(), code);
        }
        return codes;
    }

    /**
     * Demande le certificat à Identités (POST /v1/internal/identity/certificates, rejouable) et garde son code ; null si
     * Identités ne l'a pas délivré (indisponible, refus) : la correction reste acquise.
     */
    private String issue(ExamStore.Attempt attempt, UUID callerId) {
        ObjectNode body = CertificationRules.request(mapper, attempt);
        if (body == null) return null;
        try {
            var result = services.exchange(identityUrl, "/v1/internal/identity/certificates", "POST", callerId, body, "",
                    "", false, actor.requestId());
            String code = result.status() == 200 ? CertificationRules.code(result.body()) : null;
            if (code == null) {
                LOG.warnf("Identity certificate issuance returned HTTP %d", result.status());
                return null;
            }
            return store.saveCertificate(attempt.id(), attempt.learnerId(), code);
        } catch (WebApplicationException error) {
            LOG.warn("Identity certificate issuance unavailable");
            return null;
        }
    }

    /**
     * Ouverture ou reprise d'une tentative : sur un niveau en cours qui n'est pas en pause, ou pour l'examen blanc
     * « à consolider » d'un niveau terminé du parcours (l'élève a déjà ouvert le niveau suivant). Renvoie le refus,
     * ou null si la tentative est permise.
     */
    static String startRefusal(JsonNode context, String kind) {
        String status = context.path("status").asText();
        if ("active".equals(status)) {
            return "paused".equals(context.path("goalStatus").asText())
                    ? "Votre parcours est en pause : l’évaluation reprendra avec lui." : null;
        }
        if (retakeOfCompletedLevel(context, kind)) return null;
        return "completed".equals(status) ? "Ce niveau est terminé : seul un examen blanc à consolider peut encore être repris."
                : "Ce parcours n’est plus actif.";
    }

    static boolean retakeOfCompletedLevel(JsonNode context, String kind) {
        return "completed".equals(context.path("status").asText()) && "final".equals(kind)
                && "to_consolidate".equals(context.path("goalStatus").asText());
    }

    private ExamStore.Attempt owned(UUID learnerId, UUID id) {
        ExamStore.Attempt attempt = store.find(id);
        if (!learnerId.equals(attempt.learnerId())) throw HttpError.notFound("Tentative introuvable.");
        return attempt;
    }

    /** Contexte du parcours chez Apprentissage : l'appel échoue si l'appelant n'y a pas accès. */
    private JsonNode context(UUID callerId, UUID enrollmentId) {
        return services.request(learningUrl, "/v1/internal/learning/enrollments/" + enrollmentId, "GET", callerId, null);
    }

    private Map<UUID, JsonNode> rights(UUID callerId, List<UUID> learnerIds) {
        JsonNode list = services.request(identityUrl, "/v1/internal/identity/graders", "POST", callerId,
                Map.of("learnerIds", List.copyOf(new LinkedHashSet<>(learnerIds))));
        Map<UUID, JsonNode> rights = new HashMap<>();
        for (JsonNode right : list) rights.put(UUID.fromString(right.path("learnerId").asText()), right);
        return rights;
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

    /**
     * Termine le créneau du calendrier et met à jour l'objectif. Un échec est journalisé sans annuler la remise ;
     * l'accusé de réception manquant fait renvoyer la notification à la lecture suivante ({@link #reconcile}). Une
     * remise corrigée d'emblée (sans écrit ni oral) porte sa décision : elle vaut aussi notification de la correction.
     */
    private void notifyLearning(ExamStore.Attempt attempt, String event, UUID callerId) {
        Map<String, Object> body = new HashMap<>();
        body.put("kind", attempt.kind());
        body.put("attemptId", attempt.id());
        body.put("event", event);
        body.put("decision", attempt.decision());
        // Règle transmise pour un examen de passage seulement (le niveau suivant ne s'ouvre qu'à la réussite) ; absente,
        // Apprentissage applique la règle du cours.
        if (attempt.passage()) body.put("rule", ExamRules.PASSAGE);
        try {
            var result = services.exchange(learningUrl, "/v1/internal/learning/enrollments/" + attempt.enrollmentId()
                    + "/exam-events", "POST", callerId, body, "", "", false, actor.requestId());
            if (result.status() == 200) {
                store.acknowledge(attempt.id(), "graded".equals(attempt.status()) ? "graded" : "submitted");
            } else {
                LOG.warnf("Learning exam event returned HTTP %d", result.status());
            }
        } catch (WebApplicationException error) {
            LOG.warn("Learning exam event unavailable");
        }
    }

    /**
     * Notification perdue (Apprentissage indisponible au moment de la remise ou de la correction) : renvoyée à la
     * lecture de la tentative ou de la liste, ou à une nouvelle ouverture, jusqu'à l'accusé de réception.
     * Apprentissage traite chaque événement de façon idempotente.
     */
    private ExamStore.Attempt reconcile(ExamStore.Attempt attempt, UUID callerId) {
        if ("in_progress".equals(attempt.status()) || "graded".equals(attempt.learningAcked())) return attempt;
        if (attempt.learningAcked() == null) notifyLearning(attempt, "submitted", callerId);
        else if ("graded".equals(attempt.status())) notifyLearning(attempt, "graded", callerId);
        return attempt;
    }

    /** Vue d'une tentative avec le code de son certificat LinguaKarl déjà délivré (examen de passage validé), ou null. */
    private ExamView view(ExamStore.Attempt attempt, UUID callerId, boolean withFiles, boolean grader) {
        String code = CertificationRules.issues(attempt)
                ? store.certificateCodes(List.of(attempt.id())).get(attempt.id()) : null;
        return view(attempt, callerId, withFiles, grader, code);
    }

    private ExamView view(ExamStore.Attempt attempt, UUID callerId, boolean withFiles, boolean grader,
                          String certificateCode) {
        boolean owner = callerId.equals(attempt.learnerId());
        boolean graded = "graded".equals(attempt.status());
        // Examen de passage : l'élève ne reçoit que les parties de l'épreuve en cours (aucune après la remise).
        JsonNode definition = attempt.passage() && owner ? ExamRules.passageView(attempt.definition(), attempt.sections())
                : ExamRules.withoutAnswers(attempt.definition());
        Map<String, String> media = new LinkedHashMap<>();
        List<Recording> recordings = new ArrayList<>();
        if (withFiles && !actor.token().isEmpty()) {
            if (owner && "in_progress".equals(attempt.status())) media = placementFiles(definition, callerId);
            recordings = recordingFiles(attempt, callerId);
        }
        Map<String, ExamRules.Score> closed = owner && !graded ? Map.of()
                : ExamRules.closedScores(attempt.definition(), attempt.answers());
        Result result = graded ? new Result(attempt.scores(), attempt.percent(), attempt.decision(), attempt.review(),
                attempt.feedback(), comments(attempt.grading()), text(attempt.gradedAt()),
                attempt.passage() ? ExamRules.sectionScores(mapper, attempt.sections()) : null) : null;
        return new ExamView(attempt.id(), attempt.enrollmentId(), attempt.learnerId(), attempt.kind(), attempt.number(),
                attempt.status(), definition, attempt.answers(), attempt.texts(), recordings, media,
                closed.isEmpty() ? null : ExamRules.scoresNode(mapper, closed), text(attempt.dueAt()),
                text(attempt.startedAt()), text(attempt.submittedAt()), attempt.onTime(), result,
                grader && "submitted".equals(attempt.status()), rule(attempt), variantLabel(attempt),
                attempt.passage() ? ExamRules.sectionStates(attempt.sections(), owner, graded) : mapper.createArrayNode(),
                text(attempt.retakeAfter()), CertificationRules.issues(attempt) ? certificateCode : null);
    }

    private static String rule(ExamStore.Attempt attempt) {
        return attempt.passage() ? ExamRules.PASSAGE : ExamRules.COURSE;
    }

    /** « Sujet B » pour un examen de passage, null sinon. */
    private static String variantLabel(ExamStore.Attempt attempt) {
        if (!attempt.passage()) return null;
        String label = attempt.definition().path("label").asText("");
        return label.isEmpty() ? ExamVariants.label(attempt.definition().path("number").asInt()) : label;
    }

    /**
     * Adresses temporaires des supports de l'évaluation (sons d'écoute, images), pour l'élève qui la passe : ceux des
     * parties servies (examen de passage : l'épreuve en cours seulement).
     */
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
            LOG.warn("Media read grants unavailable for an exam");
        }
        return files;
    }

    /** Enregistrements oraux de la tentative, lisibles par leur élève et par les correcteurs habilités (DEV-065). */
    private List<Recording> recordingFiles(ExamStore.Attempt attempt, UUID callerId) {
        List<String> ids = new ArrayList<>();
        attempt.recordings().properties().forEach(entry -> ids.add(entry.getValue().asText()));
        List<Recording> recordings = new ArrayList<>();
        if (ids.isEmpty()) return recordings;
        try {
            var result = services.exchange(mediaUrl, "/v1/internal/media/productions/read-grants", "POST", callerId,
                    Map.of("ids", ids), actor.token(), "", false, actor.requestId());
            if (result.status() == 200) {
                for (JsonNode file : result.body()) {
                    recordings.add(new Recording(file.path("partId").asText(), file.path("id").asText(),
                            file.path("mimeType").asText(), file.path("url").asText(null)));
                }
            }
        } catch (WebApplicationException error) {
            LOG.warn("Media production grants unavailable");
        }
        return recordings;
    }

    private static Map<String, String> comments(JsonNode grading) {
        Map<String, String> comments = new LinkedHashMap<>();
        if (grading != null) grading.properties().forEach(entry -> comments.put(entry.getKey(), entry.getValue().path("comment").asText("")));
        return comments;
    }

    private static ExamSummary summary(ObjectMapper mapper, ExamStore.Attempt attempt, String certificateCode) {
        return new ExamSummary(attempt.id(), attempt.kind(), attempt.number(), attempt.status(),
                attempt.definition().path("title").asText(), text(attempt.startedAt()), text(attempt.submittedAt()),
                text(attempt.dueAt()), text(attempt.gradedAt()), attempt.onTime(), attempt.percent(), attempt.decision(),
                rule(attempt), variantLabel(attempt), text(attempt.retakeAfter()),
                attempt.passage() && "graded".equals(attempt.status()) ? ExamRules.sectionScores(mapper, attempt.sections())
                        : null, CertificationRules.issues(attempt) ? certificateCode : null);
    }

    private static String text(OffsetDateTime value) {
        return value == null ? null : value.toString();
    }

    public record StartRequest(UUID enrollmentId, String kind) {}

    public record ProgressRequest(JsonNode answers, JsonNode texts) {}

    public record RecordingRequest(String partId, String mimeType, long size) {}

    public record GradingRequest(JsonNode parts, String feedback) {}

    /** Réouverture d'une épreuve sur incident : minutes accordées (1 à 30) et incident (500 caractères au plus). */
    public record ReopenRequest(Integer extraMinutes, String reason) {}

    public record Recording(String partId, String productionId, String mimeType, String url) {}

    /**
     * sectionScores : examen de passage, points et pourcentage par épreuve [{section, points, max, percent, passed,
     * parts: [{id, teil, title, points, max, percent}]}] ; null sinon.
     */
    public record Result(JsonNode scores, Integer percent, String decision, JsonNode review, String feedback,
                         Map<String, String> comments, String gradedAt, JsonNode sectionScores) {}

    /**
     * canGrade : l'appelant peut corriger cette remise maintenant. closedScores : questions fermées, partie par partie.
     * rule : course ou passage ; variantLabel : « Sujet B » (passage) ; sections : état des épreuves d'un examen de
     * passage [{section, label, minutes, maxPoints, passPercent, status, startBy, startedAt, deadline, submittedAt,
     * extraMinutes, reopenedAt}] ([] sinon) ; retakeAfter : nouvel essai permis à partir de cette date (passage à
     * consolider). Examen de passage (EVO-109) : canGrade n'est vrai que pour le correcteur indépendant ;
     * certificateCode : code du certificat LinguaKarl délivré à la réussite (LK-B1-XXXX-XXXX), null tant qu'il ne l'est
     * pas et hors examen de passage validé.
     */
    public record ExamView(UUID id, UUID enrollmentId, UUID learnerId, String kind, int number, String status,
                           JsonNode definition, JsonNode answers, JsonNode texts, List<Recording> recordings,
                           Map<String, String> media, JsonNode closedScores, String dueAt, String startedAt,
                           String submittedAt, boolean onTime, Result result, boolean canGrade, String rule,
                           String variantLabel, JsonNode sections, String retakeAfter, String certificateCode) {}

    /** certificateCode : code du certificat LinguaKarl d'un examen de passage validé, ou null (EVO-108). */
    public record ExamSummary(UUID id, String kind, int number, String status, String title, String startedAt,
                              String submittedAt, String dueAt, String gradedAt, boolean onTime, Integer percent,
                              String decision, String rule, String variantLabel, String retakeAfter,
                              JsonNode sectionScores, String certificateCode) {}

    /**
     * variantLabel : « Sujet B » pour un examen de passage, null sinon ; certification : copie d'un examen de passage,
     * corrigée par un correcteur indépendant (EVO-109).
     */
    public record QueueItem(UUID id, UUID learnerId, String learnerName, String kind, int number, String levelCode,
                            String title, String submittedAt, String dueAt, boolean onTime, String variantLabel,
                            boolean certification) {}
}
