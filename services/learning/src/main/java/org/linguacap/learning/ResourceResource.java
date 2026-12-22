package org.linguacap.learning;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import java.net.URI;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;
import org.linguacap.common.IdentityClient;
import org.linguacap.common.ServiceClient;
import org.linguacap.learning.SchoolResourceRules.Staff;

/**
 * Ressources du professeur (EVO-014) : document PDF, image, son (fichier déposé chez Médias), lien https ou consigne,
 * réutilisables pour plusieurs élèves. Le professeur gère les siennes ; l'administration lit et gère celles d'un
 * professeur (?ownerId=). Une ressource se lit par son propriétaire, l'administration et l'élève qui l'a dans son
 * parcours ou dans une proposition ouverte ; son fichier est servi par une adresse signée de 300 s demandée à Médias
 * avec le jeton du lecteur.
 * <p>
 * EVO-126 : ressources partagées avec l'école ({@link SchoolResourceRules}) : scope=mine (les miennes) ou school (celles
 * de mon école actuelle) ; partage par défaut à la création pour un professeur d'école (shareWithSchool), modification
 * avec la version lue (409 si un collègue l'a modifiée entre-temps), partage et retrait du partage, copie personnelle,
 * historique. Médias garde les fichiers des ressources d'école à l'effacement de leur auteur (POST
 * /v1/internal/media/resource-files/school).
 */
@ApplicationScoped
@Path("/v1/learning/resources")
@Produces(MediaType.APPLICATION_JSON)
public class ResourceResource {
    private static final Logger LOG = Logger.getLogger(ResourceResource.class);
    static final Set<String> KINDS = Set.of("document", "image", "audio", "link", "instruction");
    static final Set<String> FILE_KINDS = Set.of("document", "image", "audio");
    private static final String HTTPS = "^https://[^\\s]{4,2040}$";
    /** Nom d'un auteur inconnu de la ressource (ressource ancienne lue par un collègue). */
    static final String UNKNOWN_AUTHOR = "Professeur de l’école";

    @Inject Actor actor;
    @Inject IdentityClient identities;
    @Inject ServiceClient services;
    @Inject ResourceStore store;

    @ConfigProperty(name = "lingua.services.media")
    String mediaUrl;

    /**
     * Ressources : scope=mine (par défaut : les miennes, personnelles et d'école dans mon école actuelle) ou school
     * (celles de mon école, 403 hors professeur d'une école) ; l'administration lit celles d'un professeur (ownerId).
     */
    @GET
    public ResourceList list(@QueryParam("scope") String scope, @QueryParam("ownerId") String ownerId) {
        UUID callerId = actor.id();
        Staff staff = staff(callerId);
        if (scope != null && !"mine".equals(scope) && !"school".equals(scope)) {
            throw HttpError.badRequest("Portée inconnue : mine (les miennes) ou school (celles de l’école).");
        }
        List<ResourceStore.ResourceRow> rows;
        if (ownerId != null) {
            UUID owner = LearnerAccess.parse(ownerId);
            if (!owner.equals(callerId) && !staff.admin()) throw HttpError.forbidden("Vous ne voyez que vos propres ressources.");
            rows = owner.equals(callerId) ? store.mine(owner, staff.schoolId()) : store.owned(owner);
        } else if ("school".equals(scope)) {
            if (staff.schoolId() == null) {
                if (staff.admin()) return new ResourceList(List.of());
                throw HttpError.forbidden(SchoolResourceRules.SCHOOL_ONLY);
            }
            rows = store.school(staff.schoolId());
        } else {
            rows = store.mine(callerId, staff.schoolId());
        }
        return new ResourceList(rows.stream().map(row -> full(staff, row, null)).toList());
    }

    /**
     * Création { …, shareWithSchool? } : partagée avec l'école par défaut pour un professeur membre actif d'une école
     * (sauf shareWithSchool faux) ; personnelle sinon.
     */
    @POST
    @Consumes(MediaType.APPLICATION_JSON)
    public Response create(ResourceRequest request) {
        UUID callerId = actor.id();
        Staff staff = staff(callerId);
        ResourceStore.Draft draft = draft(request, null, callerId);
        UUID schoolId = SchoolResourceRules.shareOnCreate(staff, request.shareWithSchool()) ? staff.schoolId() : null;
        if (schoolId != null) markSchool(callerId, draft.fileId(), schoolId);
        ResourceStore.ResourceRow row = store.create(editor(staff), draft, PathResource.today(), schoolId, "created");
        return Response.status(Response.Status.CREATED).entity(full(staff, row, null)).build();
    }

    /** Ressource avec l'adresse signée de son fichier (personnel qui la lit, élève qui y a accès). */
    @GET
    @Path("/{id}")
    public TeacherResource read(@PathParam("id") UUID id) {
        UUID callerId = actor.id();
        ResourceStore.ResourceRow row = store.byId(id);
        if (row == null) throw HttpError.notFound("Ressource introuvable.");
        JsonNode profile = identities.current(callerId);
        Staff staff = Staff.of(callerId, profile);
        boolean allowed = ("teacher".equals(staff.role()) || staff.admin()) && SchoolResourceRules.canRead(staff, row)
                || "learner".equals(staff.role()) && store.learnerHas(id, callerId);
        if (!allowed) throw HttpError.forbidden(SchoolResourceRules.NOT_SHARED_WITH_YOU);
        return full(staff, row, row.fileId() == null ? null : files(callerId, List.of(row.fileId())).get(row.fileId()));
    }

    /**
     * Modification { …, version } : la version lue est exigée pour une ressource d'école (400 sans elle, 409 si un autre
     * professeur l'a modifiée entre-temps) ; un nouveau fichier doit appartenir à celui qui modifie.
     */
    @PUT
    @Path("/{id}")
    @Consumes(MediaType.APPLICATION_JSON)
    public TeacherResource update(@PathParam("id") UUID id, ResourceRequest request) {
        UUID callerId = actor.id();
        Staff staff = staff(callerId);
        ResourceStore.ResourceRow row = existing(id);
        SchoolResourceRules.requireEdit(staff, row);
        if (request == null) throw HttpError.badRequest("Choisissez le genre de la ressource : document, image, son, lien ou consigne.");
        SchoolResourceRules.checkVersion(row, request.version());
        ResourceStore.Draft draft = draft(request, row, callerId);
        if (row.schoolId() != null && draft.fileId() != null && !draft.fileId().equals(row.fileId())) {
            markSchool(callerId, draft.fileId(), row.schoolId());
        }
        return full(staff, store.update(id, draft, editor(staff), request.version() == null ? null : request.version()), null);
    }

    @POST
    @Path("/{id}/archive")
    @Consumes(MediaType.APPLICATION_JSON)
    public TeacherResource archive(@PathParam("id") UUID id) {
        UUID callerId = actor.id();
        Staff staff = staff(callerId);
        ResourceStore.ResourceRow row = existing(id);
        SchoolResourceRules.checkArchive(staff, row);
        return full(staff, store.archive(id, editor(staff)), null);
    }

    /** Partage avec l'école de l'auteur (sans effet si elle l'est déjà) ; le fichier devient un fichier de l'école. */
    @POST
    @Path("/{id}/share")
    @Consumes(MediaType.APPLICATION_JSON)
    public TeacherResource share(@PathParam("id") UUID id, JsonNode body) {
        UUID callerId = actor.id();
        requireEmpty(body);
        Staff staff = staff(callerId);
        ResourceStore.ResourceRow row = existing(id);
        if (row.schoolId() != null) {
            SchoolResourceRules.requireRead(staff, row);
            return full(staff, row, null);
        }
        UUID schoolId = SchoolResourceRules.checkShare(staff, row);
        markSchool(callerId, row.fileId(), schoolId);
        return full(staff, store.share(id, schoolId, editor(staff)), null);
    }

    /** Retrait du partage par l'auteur ou le principal : la ressource redevient personnelle à son auteur. */
    @POST
    @Path("/{id}/unshare")
    @Consumes(MediaType.APPLICATION_JSON)
    public TeacherResource unshare(@PathParam("id") UUID id, JsonNode body) {
        UUID callerId = actor.id();
        requireEmpty(body);
        Staff staff = staff(callerId);
        ResourceStore.ResourceRow row = existing(id);
        if (row.schoolId() == null) {
            SchoolResourceRules.requireRead(staff, row);
            return full(staff, row, null);
        }
        SchoolResourceRules.checkUnshare(staff, row);
        ResourceStore.ResourceRow changed = store.share(id, null, editor(staff));
        try {
            markSchool(callerId, row.fileId(), null);
        } catch (WebApplicationException unavailable) {
            // Le fichier reste marqué de l'école : il est seulement gardé plus longtemps à l'effacement de son auteur.
            LOG.warn("Media school mark not removed");
        }
        return full(staff, changed, null);
    }

    /** Copie personnelle d'une ressource lisible (avant de quitter une école, ou pour l'adapter) : 201. */
    @POST
    @Path("/{id}/duplicate")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response duplicate(@PathParam("id") UUID id, JsonNode body) {
        UUID callerId = actor.id();
        requireEmpty(body);
        Staff staff = staff(callerId);
        ResourceStore.ResourceRow row = existing(id);
        SchoolResourceRules.requireRead(staff, row);
        String title = row.title().length() > 113 ? row.title().substring(0, 113).strip() : row.title();
        ResourceStore.Draft draft = new ResourceStore.Draft(row.kind(), title + " (copie)", row.instructions(), row.url(),
                row.fileId(), row.estimatedMinutes(), row.languageId(), row.levelCode());
        ResourceStore.ResourceRow copy = store.create(editor(staff), draft, PathResource.today(), null, "duplicated");
        return Response.status(Response.Status.CREATED).entity(full(staff, copy, null)).build();
    }

    /** Historique d'une ressource lisible par le personnel : versions, auteurs, changement et champs modifiés. */
    @GET
    @Path("/{id}/history")
    public ResourceHistory history(@PathParam("id") UUID id) {
        UUID callerId = actor.id();
        Staff staff = staff(callerId);
        ResourceStore.ResourceRow row = existing(id);
        SchoolResourceRules.requireRead(staff, row);
        List<ResourceStore.Revision> revisions = store.history(id);
        List<HistoryEntry> entries = new ArrayList<>();
        for (int index = 0; index < revisions.size(); index++) {
            ResourceStore.Revision revision = revisions.get(index);
            ResourceStore.Revision previous = index + 1 < revisions.size() ? revisions.get(index + 1) : null;
            List<String> fields = "edited".equals(revision.change()) && previous != null
                    ? SchoolResourceRules.changedFields(previous.snapshot(), revision.snapshot()) : List.of();
            entries.add(new HistoryEntry(revision.version(), text(revision.editedAt()),
                    new Person(revision.editedBy(), name(staff, revision.editedBy(), revision.editorName())), revision.change(),
                    fields));
        }
        return new ResourceHistory(entries);
    }

    // --- Lecture par les séances, les ajouts et les propositions --------------------------------------------------

    /**
     * Vues des ressources demandées (les ressources effacées sont absentes), avec l'adresse signée de leur fichier
     * pour l'appelant si signFiles. L'appelant a déjà le droit de lire la séance ou la proposition qui les cite.
     */
    Map<UUID, TeacherResourceView> views(UUID callerId, Collection<UUID> ids, boolean signFiles) {
        Map<UUID, TeacherResourceView> views = new LinkedHashMap<>();
        if (ids.isEmpty()) return views;
        Map<UUID, ResourceStore.ResourceRow> rows = store.byIds(new LinkedHashSet<>(ids));
        Map<UUID, ResourceFile> files = signFiles
                ? files(callerId, rows.values().stream().map(ResourceStore.ResourceRow::fileId)
                        .filter(java.util.Objects::nonNull).distinct().toList())
                : Map.of();
        rows.forEach((id, row) -> views.put(id, view(row, row.fileId() == null ? null : files.get(row.fileId()))));
        return views;
    }

    ResourceStore.ResourceRow row(UUID id) {
        return store.byId(id);
    }

    /**
     * Ressource que le professeur peut ajouter à un parcours ou proposer (PathResource, RecommendationResource) : la
     * sienne (personnelle), ou une ressource de son école actuelle (EVO-126) ; l'administration, toute ressource.
     * L'archivage est vérifié ensuite par l'appelant (409 « Cette ressource est archivée. »).
     */
    boolean usableBy(UUID callerId, ResourceStore.ResourceRow row) {
        // Ressource personnelle : son auteur seul (l'administration est admise par l'appelant), sans lire de profil.
        if (row.schoolId() == null) return row.ownerId().equals(callerId);
        return SchoolResourceRules.canRead(staff(callerId), row);
    }

    static TeacherResourceView view(ResourceStore.ResourceRow row, ResourceFile file) {
        return new TeacherResourceView(row.id(), row.kind(), row.title(), row.instructions(), row.url(),
                row.estimatedMinutes(), row.levelCode(), text(row.archivedAt()), file);
    }

    /**
     * Adresses signées des fichiers demandés, pour le lecteur (son jeton relayé à Médias). Vide sans jeton ou si
     * Médias ne répond pas : la ressource reste lisible sans son fichier.
     */
    Map<UUID, ResourceFile> files(UUID readerId, List<UUID> fileIds) {
        String token = actor.token();
        if (fileIds.isEmpty() || token.isEmpty()) return Map.of();
        Map<UUID, ResourceFile> files = new HashMap<>();
        try {
            var result = services.exchange(mediaUrl, "/v1/internal/media/resource-files/read-urls", "POST", readerId,
                    Map.of("ids", fileIds.stream().limit(50).map(UUID::toString).toList()), token, "", false,
                    actor.requestId());
            JsonNode body = result.body();
            JsonNode list = body != null && body.isObject() ? body.path("files") : body;
            if (result.status() != 200 || list == null || !list.isArray()) {
                LOG.warnf("Media resource read URLs returned HTTP %d", result.status());
                return Map.of();
            }
            for (JsonNode file : list) {
                try {
                    files.put(UUID.fromString(file.path("id").asText()), new ResourceFile(file.path("url").asText(),
                            file.path("mimeType").asText(), file.path("size").asLong(), file.path("expiresAt").asText()));
                } catch (IllegalArgumentException ignored) {
                    // Entrée illisible : ignorée.
                }
            }
        } catch (WebApplicationException unavailable) {
            LOG.warn("Media resource read URLs unavailable");
            return Map.of();
        }
        return files;
    }

    // --- Contrôles --------------------------------------------------------------------------------------------------

    /** Professeur ou administration seulement (403), avec son école (profil d'Identités). */
    private Staff staff(UUID callerId) {
        Staff staff = Staff.of(callerId, identities.current(callerId));
        if (!staff.teacher() && !staff.admin()) {
            throw HttpError.forbidden("Les ressources sont réservées aux professeurs et à l’administration.");
        }
        return staff;
    }

    private ResourceStore.ResourceRow existing(UUID id) {
        ResourceStore.ResourceRow row = store.byId(id);
        if (row == null) throw HttpError.notFound("Ressource introuvable.");
        return row;
    }

    private static ResourceStore.Editor editor(Staff staff) {
        return new ResourceStore.Editor(staff.id(), staff.name().isEmpty() ? null : staff.name());
    }

    private static void requireEmpty(JsonNode body) {
        if (body != null && body.isObject() && body.size() > 0) throw HttpError.badRequest("Aucun champ n’est attendu.");
    }

    /**
     * Contenu d'une ressource : current (modification) ou null (création) ; un nouveau fichier doit appartenir à celui
     * qui l'enregistre (editorId), le fichier déjà associé reste permis.
     */
    private ResourceStore.Draft draft(ResourceRequest request, ResourceStore.ResourceRow current, UUID editorId) {
        if (request == null || request.kind() == null || !KINDS.contains(request.kind())) {
            throw HttpError.badRequest("Choisissez le genre de la ressource : document, image, son, lien ou consigne.");
        }
        String title = request.title() == null ? "" : request.title().strip();
        if (title.length() < 2 || title.length() > 120) {
            throw HttpError.badRequest("Le titre compte de 2 à 120 caractères.");
        }
        String instructions = request.instructions() == null ? "" : request.instructions().strip();
        if (instructions.length() > 3000) throw HttpError.badRequest("La consigne tient en 3 000 caractères au plus.");
        if ("instruction".equals(request.kind()) && instructions.isEmpty()) {
            throw HttpError.badRequest("Écrivez la consigne.");
        }
        int minutes = request.estimatedMinutes() == null ? 10 : request.estimatedMinutes();
        if (minutes < 1 || minutes > 120) throw HttpError.badRequest("La durée estimée va de 1 à 120 minutes.");
        if (request.languageId() == null || !request.languageId().matches("[a-z]{2}")) {
            throw HttpError.badRequest("Indiquez la langue de la ressource.");
        }
        if (request.levelCode() != null && !request.levelCode().matches("[ABC][12]")) {
            throw HttpError.badRequest("Niveau inconnu.");
        }
        String url = null;
        if ("link".equals(request.kind())) {
            url = request.url() == null ? "" : request.url().strip();
            if (!httpsUrl(url)) throw HttpError.badRequest("Indiquez une adresse qui commence par https://.");
        } else if (request.url() != null && !request.url().isBlank()) {
            throw HttpError.badRequest("Seul un lien porte une adresse.");
        }
        UUID fileId = null;
        if (FILE_KINDS.contains(request.kind())) {
            if (request.fileId() == null) throw HttpError.badRequest("Déposez d’abord le fichier de la ressource.");
            fileId = LearnerAccess.parse(request.fileId());
            if (current == null || !fileId.equals(current.fileId())) checkFile(fileId, editorId, request.kind());
        } else if (request.fileId() != null) {
            throw HttpError.badRequest("Seuls un document, une image ou un son portent un fichier.");
        }
        return new ResourceStore.Draft(request.kind(), title, instructions, url, fileId, minutes, request.languageId(),
                request.levelCode());
    }

    /** Adresse https lisible, avec un domaine, sans espace ni identifiants. */
    static boolean httpsUrl(String value) {
        if (value == null || !value.matches(HTTPS)) return false;
        try {
            URI uri = URI.create(value);
            return uri.getHost() != null && !uri.getHost().isBlank() && uri.getUserInfo() == null;
        } catch (IllegalArgumentException invalid) {
            return false;
        }
    }

    /** Le fichier appartient à ownerId, est finalisé et du genre annoncé (Médias). */
    private void checkFile(UUID fileId, UUID ownerId, String kind) {
        var result = services.exchange(mediaUrl, "/v1/internal/media/resource-files/" + fileId + "?ownerId=" + ownerId,
                "GET", actor.id(), null, "", "", false, actor.requestId());
        if (result.status() == 404) throw HttpError.notFound("Fichier introuvable.");
        if (result.status() != 200) throw HttpError.unavailable("Le dépôt est momentanément indisponible. Réessayez.");
        if (!"available".equals(result.body().path("status").asText())) {
            throw HttpError.conflict("Le fichier n’est pas encore prêt : terminez le dépôt.");
        }
        if (!kind.equals(result.body().path("kind").asText())) {
            throw HttpError.unprocessable("Ce fichier ne correspond pas au genre de la ressource.");
        }
    }

    /**
     * École du fichier d'une ressource chez Médias (EVO-126) : posée avant le partage, la création ou la modification
     * d'une ressource d'école (503 si Médias ne répond pas : rien n'est partagé), retirée au retrait du partage.
     */
    private void markSchool(UUID callerId, UUID fileId, UUID schoolId) {
        if (fileId == null) return;
        Map<String, Object> body = new HashMap<>();
        body.put("fileIds", List.of(fileId.toString()));
        body.put("schoolId", schoolId == null ? null : schoolId.toString());
        ServiceClient.Result result = services.exchange(mediaUrl, "/v1/internal/media/resource-files/school", "POST",
                callerId, body, "", "", false, actor.requestId());
        if (result.status() != 200) {
            LOG.warnf("Media school mark returned HTTP %d", result.status());
            throw HttpError.unavailable("Le partage du fichier est momentanément indisponible. Réessayez.");
        }
    }

    /** Ressource vue par le personnel (ou par un élève qui y a accès), avec ses droits et son auteur. */
    private static TeacherResource full(Staff staff, ResourceStore.ResourceRow row, ResourceFile file) {
        boolean staffReader = (staff.teacher() || staff.admin()) && SchoolResourceRules.canRead(staff, row);
        Person author = new Person(row.ownerId(), name(staff, row.ownerId(), row.authorName()));
        Person updatedBy = row.updatedBy() == null ? null
                : new Person(row.updatedBy(), name(staff, row.updatedBy(), row.updatedByName()));
        return new TeacherResource(row.id(), row.ownerId(), row.kind(), row.title(), row.instructions(), row.url(),
                row.fileId(), row.estimatedMinutes(), row.languageId(), row.levelCode(), row.createdAt().toString(),
                row.updatedAt().toString(), text(row.archivedAt()), file, row.schoolId(), row.shared(), author, updatedBy,
                row.version(), staffReader && SchoolResourceRules.canEdit(staff, row),
                staffReader && SchoolResourceRules.canArchive(staff, row),
                staffReader && SchoolResourceRules.canToggle(staff, row));
    }

    /** Nom figé d'un auteur ; le sien pour l'appelant si l'écriture est antérieure à EVO-126 ; sinon un nom générique. */
    private static String name(Staff staff, UUID id, String frozen) {
        if (frozen != null && !frozen.isBlank()) return frozen;
        if (id != null && id.equals(staff.id()) && !staff.name().isEmpty()) return staff.name();
        return UNKNOWN_AUTHOR;
    }

    private static String text(Object value) {
        return value == null ? null : value.toString();
    }

    // --- Formes JSON (linguacap-react/src/integration/sessions.ts) ---------------------------------------------------

    /** shareWithSchool : création (EVO-126) ; version : modification (exigée pour une ressource d'école). */
    public record ResourceRequest(String kind, String title, String instructions, String url, String fileId,
                                  Integer estimatedMinutes, String languageId, String levelCode, Boolean shareWithSchool,
                                  Integer version) {
        public ResourceRequest(String kind, String title, String instructions, String url, String fileId,
                               Integer estimatedMinutes, String languageId, String levelCode) {
            this(kind, title, instructions, url, fileId, estimatedMinutes, languageId, levelCode, null, null);
        }
    }

    /** Adresse signée de 300 s, servie à un lecteur autorisé. */
    public record ResourceFile(String url, String mimeType, long size, String expiresAt) {}

    public record Person(UUID id, String name) {}

    /**
     * file : adresse signée (GET /learning/resources/{id}) ; null dans la liste ou sans fichier. EVO-126 : schoolId et
     * shared (ressource de l'école), author, updatedBy (dernier à l'avoir modifiée, ou null), version (à renvoyer au PUT),
     * canEdit, canArchive, canShare (bascule du partage) pour l'appelant.
     */
    public record TeacherResource(UUID id, UUID ownerId, String kind, String title, String instructions, String url,
                                  UUID fileId, int estimatedMinutes, String languageId, String levelCode,
                                  String createdAt, String updatedAt, String archivedAt, ResourceFile file,
                                  UUID schoolId, boolean shared, Person author, Person updatedBy, int version,
                                  boolean canEdit, boolean canArchive, boolean canShare) {}

    /** Ressource vue dans une séance ou une proposition : sans propriétaire ni dates. */
    public record TeacherResourceView(UUID id, String kind, String title, String instructions, String url,
                                      int estimatedMinutes, String levelCode, String archivedAt, ResourceFile file) {}

    public record ResourceList(List<TeacherResource> resources) {}

    /** Entrée de l'historique : change created, edited, shared, unshared, archived ou duplicated ; fields : champs modifiés. */
    public record HistoryEntry(int version, String editedAt, Person editor, String change, List<String> fields) {}

    public record ResourceHistory(List<HistoryEntry> revisions) {}
}
