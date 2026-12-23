package org.linguacap.catalogue;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.DELETE;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import java.util.Iterator;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.linguacap.catalogue.QuizBankDocument.Changes;
import org.linguacap.catalogue.QuizBankDocument.Checks;
import org.linguacap.catalogue.QuizBankDocument.Content;
import org.linguacap.catalogue.QuizBankDocument.Question;
import org.linguacap.catalogue.QuizBankStore.ImportOptions;
import org.linguacap.catalogue.QuizBankStore.ImportResult;
import org.linguacap.catalogue.QuizBankStore.LevelBanks;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;
import org.linguacap.common.IdentityClient;
import org.linguacap.common.Secrets;

/**
 * Banques de quiz LinguaKlar par niveau (EVO-156) : historique des versions, brouillon modifiable, publication, retour à
 * une version et import d'un document (format : content/quiz/README.md). Réservé à l'administration qui a le droit
 * délégable « Quiz LinguaKlar » (quizzes.linguaklar) : la personne qui programme les quiz du soir choisit aussi leurs
 * questions. Évaluations lit la version publiée par la route interne {@link Internal}, qui reçoit aussi les imports faits
 * avec la clé de contenu (LINGUACAP_CONTENT_KEY, relayée par la passerelle).
 */
@Path("/v1/catalogue/quiz-banks")
@Produces(MediaType.APPLICATION_JSON)
public class QuizBankResource {
    static final String RIGHT = "quizzes.linguaklar";
    private static final Logger LOG = Logger.getLogger(QuizBankResource.class);
    private static final Set<String> SAVE_EXTRA = Set.of("revision");
    private static final Set<String> IMPORT_FIELDS = Set.of("bank", "dryRun", "publish", "replaceDraft");

    @Inject Actor actor;
    @Inject IdentityClient identities;
    @Inject QuizBankStore store;

    /** Thème des questions et son libellé. */
    public record Theme(String id, String label) {}

    /** Niveaux et leurs versions, avec les règles utiles à l'éditeur. */
    public record Overview(List<LevelBanks> levels, List<Theme> themes, int minQuestions, int maxQuestions, int maxCourseShare) {}

    /** Version, contrôle de complétude et écart avec la version publiée du niveau. */
    public record View(QuizBankDocument bank, Checks checks, Changes changes) {}

    public record CreateRequest(String levelId, UUID fromBankId) {}

    @GET
    public Overview overview() {
        requireOrganizer();
        return new Overview(store.overview(), QuizBankDocument.THEMES.stream()
                .map(theme -> new Theme(theme, QuizBankDocument.THEME_LABELS.get(theme))).toList(),
                QuizBankDocument.MIN_QUESTIONS, QuizBankDocument.MAX_QUESTIONS, QuizBankDocument.MAX_COURSE_SHARE);
    }

    /** Nouveau brouillon d'un niveau : copie de fromBankId, sinon de la version publiée, sinon vide. */
    @POST
    @Consumes(MediaType.APPLICATION_JSON)
    public Response create(CreateRequest request) {
        UUID editor = requireOrganizer();
        if (request == null || request.levelId() == null || request.levelId().isBlank()) {
            throw HttpError.badRequest("Indiquez le niveau de la banque de quiz.");
        }
        UUID id = store.create(request.levelId(), request.fromBankId(), editor);
        return Response.status(Response.Status.CREATED).entity(view(store.document(id))).build();
    }

    @GET
    @Path("/{bankId}")
    public View bank(@PathParam("bankId") UUID bankId) {
        requireOrganizer();
        return view(store.document(bankId));
    }

    /**
     * Enregistre le brouillon complet (titre, présentation, part des cours, note, questions) ; il peut rester incomplet,
     * la réponse liste ce qu'il reste à compléter. revision : celle que l'éditeur a lue (409 si le brouillon a changé).
     */
    @PUT
    @Path("/{bankId}")
    @Consumes(MediaType.APPLICATION_JSON)
    public View save(@PathParam("bankId") UUID bankId, JsonNode body) {
        UUID editor = requireOrganizer();
        Content content = QuizBankDocument.parse(body, false, SAVE_EXTRA);
        Integer revision = null;
        JsonNode value = body.get("revision");
        if (value != null && !value.isNull()) {
            if (!value.isInt() || value.asInt() < 1) throw HttpError.badRequest("revision : nombre entier attendu.");
            revision = value.asInt();
        }
        return view(store.save(bankId, content, revision, editor));
    }

    /** Abandonne un brouillon. */
    @DELETE
    @Path("/{bankId}")
    public Response discard(@PathParam("bankId") UUID bankId) {
        requireOrganizer();
        store.discard(bankId);
        return Response.noContent().build();
    }

    /** Publie un brouillon complet : les quiz suivants du niveau le tirent ; la version publiée précédente est retirée. */
    @POST
    @Path("/{bankId}/publish")
    @Consumes(MediaType.APPLICATION_JSON)
    public View publish(@PathParam("bankId") UUID bankId) {
        UUID editor = requireOrganizer();
        View view = view(store.publish(bankId, editor));
        LOG.infof("Quiz bank %s version %d published from the editor", view.bank().levelCode(), view.bank().number());
        return view;
    }

    /** Retour à une version retirée : sa copie exacte devient la version publiée (nouveau numéro, historique gardé). */
    @POST
    @Path("/{bankId}/restore")
    @Consumes(MediaType.APPLICATION_JSON)
    public View restore(@PathParam("bankId") UUID bankId) {
        UUID editor = requireOrganizer();
        View view = view(store.restore(bankId, editor));
        LOG.infof("Quiz bank %s restored as version %d", view.bank().levelCode(), view.bank().number());
        return view;
    }

    /**
     * Import d'un document au format 1 par l'administration (outil d'import des cours, fichier choisi dans l'éditeur) :
     * {@code { bank, dryRun?, publish?, replaceDraft? }}. Contrôlé, idempotent, à blanc avec dryRun.
     */
    @POST
    @Path("/import")
    @Consumes(MediaType.APPLICATION_JSON)
    public ImportResult importBank(JsonNode body) {
        UUID editor = requireOrganizer();
        return run(body, "import", editor);
    }

    static ImportResult run(QuizBankStore store, JsonNode body, String source, UUID by) {
        if (body == null || !body.isObject()) throw QuizBankDocument.invalid(List.of("Un objet JSON est attendu."));
        for (Iterator<String> names = body.fieldNames(); names.hasNext(); ) {
            String field = names.next();
            if (!IMPORT_FIELDS.contains(field)) throw HttpError.badRequest("Champ inconnu « " + field + " ».");
        }
        boolean dryRun = flag(body, "dryRun");
        boolean publish = flag(body, "publish");
        boolean replaceDraft = flag(body, "replaceDraft");
        Content content = QuizBankDocument.parse(body.get("bank"), true, Set.of());
        ImportResult result = store.importBank(content, new ImportOptions(dryRun, publish, replaceDraft, source, by));
        if (!dryRun) LOG.infof("Quiz bank %s import (%s): %s", result.levelCode(), source, result.outcome());
        return result;
    }

    private ImportResult run(JsonNode body, String source, UUID by) {
        return run(store, body, source, by);
    }

    private static boolean flag(JsonNode body, String field) {
        JsonNode value = body.get(field);
        if (value == null || value.isNull()) return false;
        if (!value.isBoolean()) throw HttpError.badRequest(field + " : true ou false attendu.");
        return value.asBoolean();
    }

    private View view(QuizBankDocument bank) {
        QuizBankDocument published = "draft".equals(bank.status()) ? store.published(bank.levelId()) : null;
        return new View(bank, QuizBankDocument.check(bank.content()), QuizBankDocument.changes(bank.questions(), published));
    }

    private UUID requireOrganizer() {
        UUID id = actor.id();
        if (!organizer(identities.current(id))) {
            throw HttpError.forbidden("Les banques de quiz LinguaKlar demandent le droit « Quiz LinguaKlar ».");
        }
        return id;
    }

    /** Administration avec le droit délégable « Quiz LinguaKlar » (supra-administration et chef l'ont d'office). */
    static boolean organizer(JsonNode me) {
        if (!"admin".equals(me.path("role").asText(""))) return false;
        for (JsonNode right : me.path("rights")) if (RIGHT.equals(right.asText())) return true;
        return false;
    }

    /**
     * Routes internes (non exposées telles quelles par la passerelle) : version publiée d'un niveau pour Évaluations
     * (quiz LinguaKlar et parties rapides), et import avec la clé de contenu. La clé, relayée par la passerelle dans
     * l'en-tête Authorization, est comparée en temps constant à LINGUACAP_CONTENT_KEY ; elle n'est jamais journalisée ni
     * renvoyée. Sans clé configurée (ou trop courte), l'import par clé est désactivé.
     */
    @Path("/v1/internal/quiz-banks")
    @Produces(MediaType.APPLICATION_JSON)
    public static class Internal {
        /** Longueur minimale d'une clé de contenu acceptée (une clé générée de 32 octets en compte 43 en base64). */
        static final int MIN_KEY_LENGTH = 32;

        @Inject Actor actor;
        @Inject QuizBankStore store;
        @ConfigProperty(name = "lingua.content-key") Optional<String> contentKey;

        /** Version publiée d'un niveau (code A1 ou identifiant a1), corrigés compris ; 404 sans version publiée. */
        @GET
        @Path("/published/{level}")
        public Published published(@PathParam("level") String level) {
            actor.id();
            if (level == null || !level.matches("[ABCabc][12]")) throw HttpError.badRequest("Niveau invalide.");
            QuizBankDocument bank = store.published(store.levelId(level));
            if (bank == null) throw HttpError.notFound("Aucune banque de quiz publiée pour ce niveau.");
            return new Published(bank.id(), bank.levelId(), bank.levelCode(), bank.number(), bank.courseShare(),
                    bank.contentHash(), bank.questions());
        }

        /** Import avec la clé de contenu : même document et mêmes options que l'import de l'administration. */
        @POST
        @Path("/import")
        @Consumes(MediaType.APPLICATION_JSON)
        public ImportResult importBank(JsonNode body) {
            actor.id();
            String expected = contentKey.map(String::strip).orElse("");
            if (expected.length() < MIN_KEY_LENGTH) {
                throw HttpError.forbidden("L’import par clé de contenu n’est pas activé.");
            }
            if (!Secrets.match(expected, actor.token())) {
                throw HttpError.unauthorized("Clé de contenu refusée.");
            }
            return run(store, body, "content_key", null);
        }
    }

    public record Published(UUID id, String levelId, String levelCode, int number, int courseShare, String contentHash,
                            List<Question> questions) {}
}
