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

/**
 * Ressources du professeur (EVO-014) : document PDF, image, son (fichier déposé chez Médias), lien https ou consigne,
 * réutilisables pour plusieurs élèves. Le professeur gère les siennes ; l'administration lit et gère celles d'un
 * professeur (?ownerId=). Une ressource se lit par son propriétaire, l'administration et l'élève qui l'a dans son
 * parcours ou dans une proposition ouverte ; son fichier est servi par une adresse signée de 300 s demandée à Médias
 * avec le jeton du lecteur.
 */
@ApplicationScoped
@Path("/v1/learning/resources")
@Produces(MediaType.APPLICATION_JSON)
public class ResourceResource {
    private static final Logger LOG = Logger.getLogger(ResourceResource.class);
    static final Set<String> KINDS = Set.of("document", "image", "audio", "link", "instruction");
    static final Set<String> FILE_KINDS = Set.of("document", "image", "audio");
    private static final String HTTPS = "^https://[^\\s]{4,2040}$";

    @Inject Actor actor;
    @Inject IdentityClient identities;
    @Inject ServiceClient services;
    @Inject ResourceStore store;

    @ConfigProperty(name = "lingua.services.media")
    String mediaUrl;

    /** Ressources du professeur appelant ; l'administration lit celles d'un professeur (ownerId) ou les siennes. */
    @GET
    public ResourceList list(@QueryParam("ownerId") String ownerId) {
        UUID callerId = actor.id();
        String role = staffRole(callerId);
        UUID owner = callerId;
        if (ownerId != null) {
            owner = LearnerAccess.parse(ownerId);
            if (!owner.equals(callerId) && !"admin".equals(role)) {
                throw HttpError.forbidden("Vous ne voyez que vos propres ressources.");
            }
        }
        return new ResourceList(store.owned(owner).stream().map(row -> full(row, null)).toList());
    }

    @POST
    @Consumes(MediaType.APPLICATION_JSON)
    public Response create(ResourceRequest request) {
        UUID callerId = actor.id();
        staffRole(callerId);
        ResourceStore.Draft draft = draft(request, callerId);
        ResourceStore.ResourceRow row = store.create(callerId, draft, PathResource.today());
        return Response.status(Response.Status.CREATED).entity(full(row, null)).build();
    }

    /** Ressource avec l'adresse signée de son fichier (propriétaire, administration, élève qui y a accès). */
    @GET
    @Path("/{id}")
    public TeacherResource read(@PathParam("id") UUID id) {
        UUID callerId = actor.id();
        ResourceStore.ResourceRow row = store.byId(id);
        if (row == null) throw HttpError.notFound("Ressource introuvable.");
        if (!row.ownerId().equals(callerId)) {
            String role = identities.current(callerId).path("role").asText();
            boolean allowed = "admin".equals(role) || "learner".equals(role) && store.learnerHas(id, callerId);
            if (!allowed) throw HttpError.forbidden("Cette ressource n’est pas partagée avec vous.");
        }
        return full(row, row.fileId() == null ? null : files(callerId, List.of(row.fileId())).get(row.fileId()));
    }

    @PUT
    @Path("/{id}")
    @Consumes(MediaType.APPLICATION_JSON)
    public TeacherResource update(@PathParam("id") UUID id, ResourceRequest request) {
        UUID callerId = actor.id();
        ResourceStore.ResourceRow row = managed(callerId, id);
        return full(store.update(id, draft(request, row.ownerId())), null);
    }

    @POST
    @Path("/{id}/archive")
    @Consumes(MediaType.APPLICATION_JSON)
    public TeacherResource archive(@PathParam("id") UUID id) {
        UUID callerId = actor.id();
        managed(callerId, id);
        return full(store.archive(id), null);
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

    /** Professeur ou administration seulement (403). */
    private String staffRole(UUID callerId) {
        String role = identities.current(callerId).path("role").asText();
        if (!"teacher".equals(role) && !"admin".equals(role)) {
            throw HttpError.forbidden("Les ressources sont réservées aux professeurs et à l’administration.");
        }
        return role;
    }

    /** Ressource modifiable par l'appelant : la sienne, ou celle d'un professeur pour l'administration. */
    private ResourceStore.ResourceRow managed(UUID callerId, UUID id) {
        String role = staffRole(callerId);
        ResourceStore.ResourceRow row = store.byId(id);
        if (row == null) throw HttpError.notFound("Ressource introuvable.");
        if (!row.ownerId().equals(callerId) && !"admin".equals(role)) {
            throw HttpError.forbidden("Vous ne gérez que vos propres ressources.");
        }
        return row;
    }

    private ResourceStore.Draft draft(ResourceRequest request, UUID ownerId) {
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
            checkFile(fileId, ownerId, request.kind());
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

    /** Le fichier appartient au propriétaire de la ressource, est finalisé et du genre annoncé (Médias). */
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

    private static TeacherResource full(ResourceStore.ResourceRow row, ResourceFile file) {
        return new TeacherResource(row.id(), row.ownerId(), row.kind(), row.title(), row.instructions(), row.url(),
                row.fileId(), row.estimatedMinutes(), row.languageId(), row.levelCode(), row.createdAt().toString(),
                row.updatedAt().toString(), text(row.archivedAt()), file);
    }

    private static String text(Object value) {
        return value == null ? null : value.toString();
    }

    // --- Formes JSON (linguacap-react/src/integration/sessions.ts) ---------------------------------------------------

    public record ResourceRequest(String kind, String title, String instructions, String url, String fileId,
                                  Integer estimatedMinutes, String languageId, String levelCode) {}

    /** Adresse signée de 300 s, servie à un lecteur autorisé. */
    public record ResourceFile(String url, String mimeType, long size, String expiresAt) {}

    /** file : adresse signée (GET /learning/resources/{id}) ; null dans la liste ou sans fichier. */
    public record TeacherResource(UUID id, UUID ownerId, String kind, String title, String instructions, String url,
                                  UUID fileId, int estimatedMinutes, String languageId, String levelCode,
                                  String createdAt, String updatedAt, String archivedAt, ResourceFile file) {}

    /** Ressource vue dans une séance ou une proposition : sans propriétaire ni dates. */
    public record TeacherResourceView(UUID id, String kind, String title, String instructions, String url,
                                      int estimatedMinutes, String levelCode, String archivedAt, ResourceFile file) {}

    public record ResourceList(List<TeacherResource> resources) {}
}
