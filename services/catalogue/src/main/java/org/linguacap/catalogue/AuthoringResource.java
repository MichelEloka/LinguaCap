package org.linguacap.catalogue;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;
import org.linguacap.common.IdentityClient;
import org.linguacap.common.Permissions;
import org.linguacap.common.ServiceClient;

/**
 * Édition du catalogue (DEV-047 à DEV-058) : niveaux (et leurs équivalences avec les certificats connus, EVO-019),
 * brouillons de parcours, contrôle de complétude, publication et retrait. Réservé à l'administration et à la permission
 * Catalogue. Une banque d'examens de passage (EVO-017) ou d'examens blancs (EVO-018, EVO-020 : sujets avec leur format) se
 * lit, se contrôle et se publie ici comme les autres genres ; ses sujets ne sont servis ailleurs qu'à Évaluations (routes
 * internes de TrackResource).
 */
@Path("/v1/catalogue")
@Produces(MediaType.APPLICATION_JSON)
public class AuthoringResource {
    private static final String LEVEL_ID = "[abc][12]";
    private static final Map<String, String> KIND_NAMES = Map.of(VersionDocument.COURSE, "un cours",
            VersionDocument.PRACTICE, "une banque d’entraînement", VersionDocument.CERTIFICATION, "un modèle de certification",
            VersionDocument.EXAM, "une banque d’examens de passage", VersionDocument.MOCK, "une banque d’examens blancs");

    @Inject Actor actor;
    @Inject IdentityClient identities;
    @Inject AuthoringStore store;
    @Inject ServiceClient services;
    @ConfigProperty(name = "lingua.services.media") String mediaUrl;

    @GET
    @Path("/levels")
    public List<AuthoringStore.LevelView> levels() {
        requireEditor();
        return store.levels();
    }

    @PUT
    @Path("/levels/{levelId}")
    @Consumes(MediaType.APPLICATION_JSON)
    public List<AuthoringStore.LevelView> updateLevel(@PathParam("levelId") String levelId, LevelChange change) {
        requireEditor();
        if (!levelId.matches(LEVEL_ID) || change == null) throw HttpError.badRequest("Niveau invalide.");
        String title = VersionDocument.text(change.title());
        String description = VersionDocument.text(change.description());
        if (title.isEmpty() || title.length() > 120 || description.length() > 2000
                || change.position() != null && (change.position() < 1 || change.position() > 50)) {
            throw HttpError.badRequest("Vérifiez le titre, la description et la position du niveau.");
        }
        String prerequisite = change.prerequisiteLevelId();
        if (prerequisite != null && (!prerequisite.matches(LEVEL_ID) || prerequisite.equals(levelId))) {
            throw HttpError.badRequest("Le prérequis doit être un autre niveau.");
        }
        // Équivalences (EVO-019) : champ absent = liste inchangée (import, déplacement d'un niveau) ; [] la vide.
        store.updateLevel(levelId, title, description, change.position(), prerequisite,
                LevelCertificates.normalize(change.certificates()));
        return store.levels();
    }

    /**
     * Nouveau brouillon, vide ou copié d'une version publiée (DEV-058), du genre demandé (EVO-045) : cours (par défaut),
     * banque d'entraînement (practice), modèles de certification ou banque d'examens de passage (exam, EVO-017) ; une
     * copie garde le genre de sa source.
     */
    @POST
    @Path("/levels/{levelId}/versions")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response createDraft(@PathParam("levelId") String levelId, DraftRequest request) {
        UUID editor = requireEditor();
        if (!levelId.matches(LEVEL_ID)) throw HttpError.badRequest("Niveau invalide.");
        String kind = request == null || request.kind() == null ? null : VersionDocument.kind(request.kind());
        UUID id = store.createDraft(levelId, kind, request == null ? null : request.fromVersionId(), editor);
        return Response.status(Response.Status.CREATED).entity(store.document(id)).build();
    }

    @GET
    @Path("/versions/{versionId}")
    public VersionDocument version(@PathParam("versionId") UUID versionId) {
        requireEditor();
        return store.document(versionId);
    }

    /** Enregistre le brouillon complet ; il peut rester incomplet et se reprendre plus tard (DEV-055). */
    @PUT
    @Path("/versions/{versionId}")
    @Consumes(MediaType.APPLICATION_JSON)
    public SavedVersion save(@PathParam("versionId") UUID versionId, DraftContent content) {
        requireEditor();
        if (content == null) throw HttpError.badRequest("Le document de version est requis.");
        // Le genre est celui de la version ; un document qui annonce un autre genre (import d'une banque dans le brouillon
        // d'un cours, ou l'inverse) est refusé sans rien enregistrer.
        String kind = store.kind(versionId);
        if (content.kind() != null && !kind.equals(VersionDocument.kind(content.kind()))) {
            throw HttpError.conflict("Ce document est " + KIND_NAMES.get(content.kind()) + " ; cette version est "
                    + KIND_NAMES.get(kind) + ".");
        }
        // Une banque d'examens (de passage ou blancs) ne contient que ses sujets ; ses réglages sont facultatifs. Les autres
        // genres n'en ont pas.
        boolean exam = VersionDocument.EXAM.equals(kind) || VersionDocument.MOCK.equals(kind);
        List<VersionDocument.Module> modules = exam && content.modules() == null ? List.of() : content.modules();
        VersionDocument.checkStructure(kind, content.settings(), content.diagnostic(), modules, content.assessments(),
                content.variants());
        store.save(versionId, content.settings(), content.diagnostic(), modules, content.assessments(), content.variants());
        VersionDocument saved = store.document(versionId);
        return new SavedVersion(saved, checks(saved));
    }

    /** Ce qu'il reste à compléter avant de publier (DEV-056). */
    @GET
    @Path("/versions/{versionId}/checks")
    public VersionDocument.Checks checks(@PathParam("versionId") UUID versionId) {
        requireEditor();
        return checks(store.document(versionId));
    }

    /**
     * Publie un brouillon complet (DEV-057). La version publiée précédente du niveau est retirée des nouvelles
     * attributions ; ses élèves gardent leur version. La réponse liste les versions de médias à publier.
     */
    @POST
    @Path("/versions/{versionId}/publish")
    @Consumes(MediaType.APPLICATION_JSON)
    public AuthoringStore.Published publish(@PathParam("versionId") UUID versionId) {
        UUID editor = requireEditor();
        VersionDocument document = store.document(versionId);
        if (!"draft".equals(document.status())) throw HttpError.conflict("Seul un brouillon se publie.");
        VersionDocument.Checks checks = checks(document);
        if (!checks.publishable()) {
            throw HttpError.conflict("Le parcours n’est pas prêt : " + checks.issues().get(0).message()
                    + (checks.issues().size() > 1 ? " (" + checks.issues().size() + " points à compléter)" : ""));
        }
        List<VersionDocument.MediaRef> media = document.mediaRefs();
        if (!media.isEmpty()) {
            // Les fichiers référencés deviennent lisibles par les élèves inscrits : ils sont publiés avant le parcours.
            var result = services.exchange(mediaUrl, "/v1/internal/media/publish", "POST", editor,
                    Map.of("items", media), "", "", false, actor.requestId());
            if (result.status() == 404 || result.status() == 409) {
                JsonNode message = result.body().path("message");
                throw HttpError.conflict(message.isTextual() ? message.asText() : "Un média du parcours est introuvable.");
            }
            if (result.status() != 200) {
                throw HttpError.unavailable("La médiathèque est indisponible : réessayez la publication.");
            }
        }
        return store.publish(versionId, media);
    }

    @POST
    @Path("/versions/{versionId}/retire")
    @Consumes(MediaType.APPLICATION_JSON)
    public AuthoringStore.VersionSummary retire(@PathParam("versionId") UUID versionId) {
        requireEditor();
        return store.retire(versionId);
    }

    /**
     * Contrôles du genre ; pour une banque d'examens ou d'examens blancs, aussi les numéros de sujets déjà publiés avec un
     * autre contenu (un sujet renouvelé prend un nouveau numéro).
     */
    private VersionDocument.Checks checks(VersionDocument document) {
        VersionDocument.Checks checks = VersionDocument.check(document.kind(), document.settings(), document.diagnostic(),
                document.modules(), document.assessments(), document.variants());
        boolean bank = VersionDocument.EXAM.equals(document.kind()) || VersionDocument.MOCK.equals(document.kind());
        if (!bank || !"draft".equals(document.status())) return checks;
        List<Integer> changed = store.changedVariants(document.id());
        if (changed.isEmpty()) return checks;
        List<VersionDocument.Issue> issues = new java.util.ArrayList<>(checks.issues());
        issues.add(new VersionDocument.Issue("variants", AuthoringStore.changedVariantsMessage(changed)));
        return new VersionDocument.Checks(false, List.copyOf(issues));
    }

    private UUID requireEditor() {
        UUID id = actor.id();
        if (!Permissions.canEditCatalogue(identities.current(id))) {
            throw HttpError.forbidden("L’édition du catalogue requiert la permission Catalogue.");
        }
        return id;
    }

    /**
     * Réglages d'un niveau. certificates (EVO-019) : équivalences avec les certificats connus, 12 au plus ; absent (null),
     * la liste reste inchangée ; [] la vide.
     */
    public record LevelChange(String title, String description, Integer position, String prerequisiteLevelId,
                              List<LevelCertificates.Certificate> certificates) {
        public LevelChange(String title, String description, Integer position, String prerequisiteLevelId) {
            this(title, description, position, prerequisiteLevelId, null);
        }
    }

    /**
     * kind : course (par défaut), practice, certification, exam ou mock (examens blancs) ; une copie (fromVersionId)
     * garde le genre de sa source.
     */
    public record DraftRequest(UUID fromVersionId, String kind) {
        public DraftRequest(UUID fromVersionId) {
            this(fromVersionId, null);
        }
    }

    /**
     * kind : facultatif ; s'il est présent, il doit être celui de la version enregistrée (409 sinon). variants : sujets
     * d'une banque d'examens de passage (EVO-017) ou d'examens blancs (EVO-018, chacun avec son format), seulement pour
     * les genres exam et mock (400 sinon) ; ces banques n'ont ni module, ni diagnostic, ni évaluation, et leurs réglages
     * sont facultatifs.
     */
    public record DraftContent(VersionDocument.Settings settings, VersionDocument.Diagnostic diagnostic,
                               List<VersionDocument.Module> modules, List<VersionDocument.Assessment> assessments,
                               String kind, List<VersionDocument.ExamVariant> variants) {
        public DraftContent(VersionDocument.Settings settings, VersionDocument.Diagnostic diagnostic,
                            List<VersionDocument.Module> modules, List<VersionDocument.Assessment> assessments) {
            this(settings, diagnostic, modules, assessments, null, null);
        }

        public DraftContent(VersionDocument.Settings settings, VersionDocument.Diagnostic diagnostic,
                            List<VersionDocument.Module> modules, List<VersionDocument.Assessment> assessments,
                            String kind) {
            this(settings, diagnostic, modules, assessments, kind, null);
        }
    }

    public record SavedVersion(VersionDocument version, VersionDocument.Checks checks) {}
}
