package org.linguacap.identity;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.databind.JsonNode;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.DELETE;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;

/**
 * Certificats de langue et professeurs certifiés (EVO-108 à EVO-110).
 * <ul>
 *   <li>Page publique, sans session : {@code GET /v1/public/certificates/{code}} (code normalisé : majuscules, espaces
 *   et tirets ignorés) ; 404 « Aucun certificat ne porte ce code. » (titulaire effacé compris) ;</li>
 *   <li>délivrance interne par Évaluations à la réussite d'un examen de passage ({@code POST
 *   /v1/internal/identity/certificates}, rejouable par tentative) et qualification interne d'un professeur
 *   ({@code GET /v1/internal/identity/teachers/{id}/teaching}) ;</li>
 *   <li>certificats du compte et qualification ({@code GET /v1/me/certificates}), certificats d'un profil
 *   ({@code GET /v1/users/{id}/certificates}, tout compte connecté, sans certificat retiré ni scan) ;</li>
 *   <li>dépôt d'un certificat externe avec son scan dans l'espace privé de Médias (réservation, finalisation, retrait
 *   avant la décision), comme la pièce d'identité d'un suiveur ;</li>
 *   <li>administration (droit certificates.verify) : certificats externes avec les contrôles automatiques, scan par une
 *   adresse signée de 60 secondes, vérification ou refus avec motif (le scan est effacé aussitôt), retrait d'un
 *   certificat LinguaKlar avec motif.</li>
 * </ul>
 */
@Path("/v1")
@Produces(MediaType.APPLICATION_JSON)
public class CertificateResource {
    private static final Logger LOG = Logger.getLogger(CertificateResource.class);

    @Inject Accounts accounts;
    @Inject Actor actor;
    @Inject CertificateStore certificates;
    @Inject IdentityDocuments documents;
    @Inject SupabaseInvites supabase;
    @Inject Mailer mailer;
    @Inject IdentityStore identities;

    // ---- Public ----

    @GET
    @Path("/public/certificates/{code}")
    public PublicCertificate publicCertificate(@PathParam("code") String code) {
        actor.id();
        String canonical = CertificateRules.normalizeCode(code);
        if (canonical == null) throw HttpError.notFound(CertificateRules.NOT_FOUND);
        CertificateStore.Certificate certificate = certificates.byCode(canonical);
        if (certificate == null) throw HttpError.notFound(CertificateRules.NOT_FOUND);
        return certificate.publicView();
    }

    // ---- Interne : CertificateInternalResource (préfixe /v1/internal/identity, comme les autres routes internes) ----

    // ---- Compte ----

    /** Certificats du compte (scan jamais servi) et, pour un professeur, sa qualification. */
    @GET
    @Path("/me/certificates")
    public MyCertificates mine() {
        Account caller = accounts.current();
        List<MyCertificate> items = certificates.mine(caller.id()).stream().map(CertificateStore.Certificate::mine)
                .toList();
        CertificateRules.Qualification qualification = caller.is("teacher") ? certificates.qualification(caller.id())
                : null;
        return new MyCertificates(items, qualification == null ? null : qualification.view());
    }

    /**
     * Certificats montrés sur le profil d'un compte (tout compte connecté) : certificats LinguaKlar valides en entier,
     * résumé des certificats externes vérifiés (organisme, niveau, année, badge « vérifié par LinguaKlar »), jamais un
     * certificat retiré, refusé ou à vérifier, jamais le scan. 404 pour un compte inconnu, effacé ou le supra
     * administrateur.
     */
    @GET
    @Path("/users/{userId}/certificates")
    public ProfileCertificates profile(@PathParam("userId") UUID userId) {
        Account caller = accounts.current();
        Account target = identities.findAccount(userId);
        if (target == null || target.erased() || !AdminRights.sees(caller, target)) {
            throw HttpError.notFound("Compte introuvable.");
        }
        List<CertificateStore.Certificate> shown = certificates.shown(userId);
        List<PublicCertificate> linguaklar = new ArrayList<>();
        List<ExternalSummary> external = new ArrayList<>();
        for (CertificateStore.Certificate certificate : shown) {
            if (certificate.linguaklar()) {
                linguaklar.add(certificate.publicView());
            } else {
                external.add(new ExternalSummary(CertificateRules.organizationLabel(certificate.organization()),
                        certificate.levelCode(), certificate.issuedOn() == null ? null : certificate.issuedOn().getYear(),
                        true));
            }
        }
        return new ProfileCertificates(linguaklar, external);
    }

    // ---- Certificat externe ----

    /**
     * Réserve le dépôt d'un certificat externe (201) : professeur, ou élève qui veut le devenir. Contrôles qui refusent
     * l'envoi (400) : organisme connu, niveau B1 à C2, forme du numéro, date passée ; 409 si un certificat attend déjà
     * la vérification. id : identifiant du certificat (finalisation, retrait).
     */
    @POST
    @Path("/me/language-certificates")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response reserve(ExternalRequest request) {
        Account caller = accounts.current();
        if (!caller.is("teacher") && !caller.is("learner")) {
            throw HttpError.forbidden("Les certificats de langue concernent les professeurs et les élèves qui veulent le "
                    + "devenir.");
        }
        if (request == null || request.mimeType() == null || request.size() == null) {
            throw HttpError.badRequest("Décrivez le certificat et son scan : organization, levelCode, certificateNumber, "
                    + "issuedOn, mimeType et size.");
        }
        CertificateRules.External external = CertificateRules.checkExternal(request.organization(),
                request.levelCode(), request.certificateNumber(), request.issuedOn(), LocalDate.now(MinorRules.PARIS));
        certificates.checkNoPending(caller.id());
        IdentityCheckResource.IdentityDocumentReservation reservation = documents.reserve(caller.id(),
                request.mimeType(), request.size(), IdentityDocuments.CERTIFICATE, accounts.requestId());
        CertificateStore.Certificate certificate;
        try {
            certificate = certificates.reserve(caller.id(), external, reservation.id());
        } catch (RuntimeException failure) {
            discard(caller.id(), List.of(reservation.id()), false);
            throw failure;
        }
        return Response.status(Response.Status.CREATED).entity(new Reservation(certificate.id(),
                reservation.uploadUrl(), reservation.maxBytes(), reservation.expiresAt())).build();
    }

    /** Contrôle le scan déposé et confie le certificat à l'administration ; rejouée, renvoie le même certificat. */
    @POST
    @Path("/me/language-certificates/{id}/finalize")
    @Consumes(MediaType.APPLICATION_JSON)
    public MyCertificate finalize(@PathParam("id") UUID id, JsonNode body) {
        DeletionResource.requireObject(body);
        Account caller = accounts.current();
        CertificateStore.Certificate certificate = certificates.own(caller.id(), id);
        if (certificate.linguaklar()) throw HttpError.notFound("Certificat introuvable.");
        if (!"uploading".equals(certificate.status())) {
            if ("pending".equals(certificate.status())) return certificate.mine();
            throw HttpError.conflict("Ce certificat a déjà été examiné.");
        }
        IdentityDocuments.Received received = documents.finalize(caller.id(), certificate.documentId(),
                accounts.token(), accounts.requestId());
        try {
            return certificates.submit(caller.id(), id, received.mimeType(), accounts.requestId()).mine();
        } catch (WebApplicationException refused) {
            // Un autre certificat attend déjà la vérification : le scan reçu est retiré.
            if (refused.getResponse().getStatus() == 409) discard(caller.id(), List.of(certificate.documentId()), false);
            throw refused;
        }
    }

    /** Retrait par son auteur avant la décision ; le scan est effacé aussitôt. 409 après la décision. */
    @DELETE
    @Path("/me/language-certificates/{id}")
    public Map<String, Boolean> withdraw(@PathParam("id") UUID id) {
        Account caller = accounts.current();
        UUID document = certificates.withdraw(caller.id(), id, accounts.requestId());
        discard(caller.id(), List.of(document), true);
        return Map.of("withdrawn", true);
    }

    // ---- Administration ----

    /** Certificats externes à vérifier (status pending par défaut), d'un autre état, ou tous (all). */
    @GET
    @Path("/admin/language-certificates")
    public Map<String, List<AdminCertificate>> list(@QueryParam("status") String status) {
        verifier();
        LocalDate today = LocalDate.now(MinorRules.PARIS);
        return Map.of("certificates", certificates.list(CertificateRules.statusFilter(status)).stream()
                .map(certificate -> admin(certificate, today)).toList());
    }

    /** Adresse signée de 60 secondes pour lire le scan ; 404 s'il n'est plus disponible (décision prise). */
    @GET
    @Path("/admin/language-certificates/{id}/file")
    public IdentityCheckResource.IdentityDocumentUrl file(@PathParam("id") UUID id) {
        Account caller = verifier();
        CertificateStore.Certificate certificate = certificates.find(id);
        if (!certificate.fileAvailable() || "erased".equals(certificate.userStatus())) {
            throw HttpError.notFound("Ce scan n’est plus disponible : la décision est prise ou le certificat retiré.");
        }
        return documents.readUrl(caller.id(), certificate.documentId(), accounts.token(), accounts.requestId());
    }

    @POST
    @Path("/admin/language-certificates/{id}/verify")
    @Consumes(MediaType.APPLICATION_JSON)
    public AdminCertificate verify(@PathParam("id") UUID id, JsonNode body) {
        DeletionResource.requireObject(body);
        Account caller = verifier();
        return decided(certificates.decide(id, caller.id(), true, null, accounts.requestId()), caller);
    }

    @POST
    @Path("/admin/language-certificates/{id}/refuse")
    @Consumes(MediaType.APPLICATION_JSON)
    public AdminCertificate refuse(@PathParam("id") UUID id, IdentityCheckResource.Refusal refusal) {
        Account caller = verifier();
        String reason = CertificateRules.reason(refusal == null ? null : refusal.reason(), "Indiquez le motif du refus.");
        return decided(certificates.decide(id, caller.id(), false, reason, accounts.requestId()), caller);
    }

    /** Retrait d'un certificat LinguaKlar avec motif (montré sur la page publique) ; 409 s'il est déjà retiré. */
    @POST
    @Path("/admin/certificates/{code}/revoke")
    @Consumes(MediaType.APPLICATION_JSON)
    public PublicCertificate revoke(@PathParam("code") String code, IdentityCheckResource.Refusal body) {
        Account caller = verifier();
        String canonical = CertificateRules.normalizeCode(code);
        if (canonical == null) throw HttpError.notFound(CertificateRules.NOT_FOUND);
        String reason = CertificateRules.reason(body == null ? null : body.reason(), "Indiquez le motif du retrait.");
        return certificates.revoke(canonical, caller.id(), reason, accounts.requestId()).publicView();
    }

    // ---- Exemption du certificat (EVO-142) ----

    /**
     * Exemption d'un professeur vue par l'administration (tout administrateur) : qualification, exemption en cours et
     * historique, et ce que l'appelant peut faire (canExempt : droit certificates.exempt ; canRevoke : chef ou supra
     * administrateur). 404 pour un compte inconnu ou effacé, 409 pour un compte qui n'est pas professeur.
     */
    @GET
    @Path("/admin/teachers/{teacherId}/certificate-exemption")
    public TeacherExemption exemption(@PathParam("teacherId") UUID teacherId) {
        Account caller = accounts.requireAdmin();
        return exemptionOf(caller, exemptionTarget(caller, teacherId));
    }

    /**
     * Exempte le professeur du certificat (droit certificates.exempt) : levelCode (A1 à B2, plus haut niveau enseigné,
     * inclus) et reason (motif obligatoire, 500 caractères au plus). 409 si une exemption est déjà en cours.
     */
    @POST
    @Path("/admin/teachers/{teacherId}/certificate-exemption")
    @Consumes(MediaType.APPLICATION_JSON)
    public TeacherExemption exempt(@PathParam("teacherId") UUID teacherId, ExemptionRequest request) {
        Account caller = accounts.requireAdmin();
        AdminRights.require(caller, AdminRights.CERTIFICATES_EXEMPT);
        Account teacher = exemptionTarget(caller, teacherId);
        String level = CertificateRules.exemptionLevel(request == null ? null : request.levelCode());
        String reason = CertificateRules.reason(request == null ? null : request.reason(),
                "Indiquez le motif de l’exemption.");
        certificates.exempt(teacher, caller.id(), level, reason, accounts.requestId());
        return exemptionOf(caller, teacher);
    }

    /**
     * Retire l'exemption en cours (chef ou supra administrateur seulement, 403 sinon), avec un motif obligatoire : le
     * professeur repasse au statut de ses certificats et de son délai. 409 sans exemption en cours.
     */
    @POST
    @Path("/admin/teachers/{teacherId}/certificate-exemption/revoke")
    @Consumes(MediaType.APPLICATION_JSON)
    public TeacherExemption revokeExemption(@PathParam("teacherId") UUID teacherId,
                                            IdentityCheckResource.Refusal body) {
        Account caller = accounts.requireAdmin();
        if (!AdminRights.chiefOrSuper(caller)) throw HttpError.forbidden(CertificateRules.EXEMPT_FORBIDDEN);
        Account teacher = exemptionTarget(caller, teacherId);
        String reason = CertificateRules.reason(body == null ? null : body.reason(),
                "Indiquez le motif du retrait de l’exemption.");
        certificates.revokeExemption(teacher.id(), caller.id(), reason, accounts.requestId());
        return exemptionOf(caller, teacher);
    }

    private Account exemptionTarget(Account caller, UUID teacherId) {
        Account target = identities.findAccount(teacherId);
        if (target == null || target.erased() || !AdminRights.sees(caller, target)) {
            throw HttpError.notFound("Compte introuvable.");
        }
        if (!target.is("teacher")) throw HttpError.conflict("Seul un professeur peut être exempté du certificat de langue.");
        return target;
    }

    private TeacherExemption exemptionOf(Account caller, Account teacher) {
        List<CertificateStore.Exemption> exemptions = certificates.exemptions(teacher.id());
        CertificateStore.Exemption current = !exemptions.isEmpty() && exemptions.get(0).current() ? exemptions.get(0)
                : null;
        CertificateRules.Qualification qualification = certificates.qualification(teacher.id());
        return new TeacherExemption(teacher.id(), teacher.displayName(),
                qualification == null ? null : qualification.view(), current == null ? null : current.view(),
                exemptions.stream().map(CertificateStore.Exemption::view).toList(),
                current == null && !teacher.pending() && AdminRights.can(caller, AdminRights.CERTIFICATES_EXEMPT),
                current != null && AdminRights.chiefOrSuper(caller));
    }

    // ---- Commun ----

    private Account verifier() {
        Account caller = accounts.requireAdmin();
        AdminRights.require(caller, AdminRights.CERTIFICATES_VERIFY);
        return caller;
    }

    private AdminCertificate decided(CertificateStore.Certificate certificate, Account caller) {
        discard(caller.id(), List.of(certificate.documentId()), true);
        return admin(certificates.find(certificate.id()), LocalDate.now(MinorRules.PARIS));
    }

    /**
     * Retire les scans chez Médias et efface leurs fichiers avec la clé d'administration ; une erreur est seulement
     * notée : le traitement quotidien reprend les fichiers restants. closed : les certificats sont clos (trace de
     * l'effacement).
     */
    private void discard(UUID actorId, List<UUID> documentIds, boolean closed) {
        try {
            List<IdentityDocuments.Stored> stored = documents.discard(actorId, documentIds, false, accounts.requestId());
            List<UUID> erased = IdentityCheckResource.erase(supabase, stored);
            documents.erased(actorId, erased, accounts.requestId());
            if (closed) certificates.erased(erased);
        } catch (WebApplicationException error) {
            LOG.warnf("Certificate scan erasure postponed (HTTP %d)", error.getResponse().getStatus());
        }
    }

    private static AdminCertificate admin(CertificateStore.Certificate certificate, LocalDate today) {
        return new AdminCertificate(certificate.id(), new CertificateUser(certificate.userId(), certificate.userName(),
                certificate.userRole()), certificate.organization(),
                CertificateRules.organizationLabel(certificate.organization()), certificate.levelCode(),
                certificate.certificateNumber(), certificate.issuedOn() == null ? null : certificate.issuedOn().toString(),
                IdentityStore.text(certificate.submittedAt()), certificate.status(),
                CertificateRules.verifyUrl(certificate.organization()),
                CertificateRules.checks(certificate.organization(), certificate.issuedOn(), certificate.duplicate(), today),
                certificate.fileAvailable(), IdentityStore.text(certificate.decidedAt()), certificate.refusalReason());
    }

    // ---- Formes ----

    /** Résultat d'une compétence : lecture, ecoute, ecrit ou oral, note de 0 à 100. */
    public record SkillScore(String skill, int score) {}

    /**
     * Certificat LinguaKlar vu par tous (forme de l'interface, src/integration/certificates.ts) : status valid ou revoked
     * (revokedAt, revokedReason) ; holderName : nom figé à la délivrance.
     */
    public record PublicCertificate(String code, String status, String holderName, String levelCode, String issuedAt,
                                    String examTitle, List<SkillScore> skills, String revokedAt, String revokedReason) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record SkillRequest(String skill, Double score) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record IssueRequest(UUID learnerId, String levelCode, UUID examAttemptId, String examTitle,
                               List<SkillRequest> skills) {}

    /**
     * Qualification servie aux autres services (voir {@link CertificateRules.Qualification}) ; exemptUpTo : niveau
     * maximal de l'exemption du certificat en cours (EVO-142), ou null.
     */
    public record InternalTeaching(UUID teacherId, String role, String level, String source, List<String> teachableLevels,
                                   String status, String deadline, boolean restricted, boolean acceptsNewLearners,
                                   String levelMessage, String newLearnerMessage, String exemptUpTo) {}

    /** Certificat du compte : LinguaKlar ({@link MyLinguaklarCertificate}) ou externe ({@link MyExternalCertificate}). */
    public interface MyCertificate {}

    public record MyLinguaklarCertificate(UUID id, String kind, String levelCode, String status, String code,
                                          String holderName, String issuedAt, String examTitle, List<SkillScore> skills,
                                          String revokedAt, String revokedReason) implements MyCertificate {}

    /**
     * Certificat externe du compte : status pending, verified, refused (refusalReason) ou withdrawn ; fileAvailable : le
     * scan est encore gardé (à vérifier) ; il n'est jamais servi à son auteur.
     */
    public record MyExternalCertificate(UUID id, String kind, String levelCode, String status, String organization,
                                        String organizationLabel, String certificateNumber, String issuedOn,
                                        String submittedAt, String decidedAt, String refusalReason,
                                        boolean fileAvailable) implements MyCertificate {}

    public record MyCertificates(List<MyCertificate> certificates, IdentityResource.TeachingQualification teaching) {}

    /** Résumé d'un certificat externe vérifié sur un profil : jamais le numéro ni le scan. */
    public record ExternalSummary(String organizationLabel, String levelCode, Integer year, boolean verified) {}

    public record ProfileCertificates(List<PublicCertificate> certificates, List<ExternalSummary> external) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record ExternalRequest(String organization, String levelCode, String certificateNumber, String issuedOn,
                                  String mimeType, Long size) {}

    /** Dépôt réservé : PUT ou POST direct du navigateur vers uploadUrl avec son jeton, avant expiresAt (30 minutes). */
    public record Reservation(UUID id, String uploadUrl, long maxBytes, String expiresAt) {}

    public record CertificateUser(UUID id, String displayName, String role) {}

    /**
     * Certificat externe vu par l'administration : verifyUrl (site officiel de vérification, ou null), checks (contrôles
     * d'alerte : duplicate, organization_other, issued_long_ago), fileAvailable (scan lisible : à vérifier).
     */
    public record AdminCertificate(UUID id, CertificateUser user, String organization, String organizationLabel,
                                   String levelCode, String certificateNumber, String issuedOn, String submittedAt,
                                   String status, String verifyUrl, List<String> checks, boolean fileAvailable,
                                   String decidedAt, String refusalReason) {}

    /** Demande d'exemption : levelCode A1 à B2 (plus haut niveau enseigné, inclus), reason obligatoire. */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record ExemptionRequest(String levelCode, String reason) {}

    /**
     * Exemption du certificat (EVO-142) : teachableLevels (A1 jusqu'à levelCode inclus), auteur (grantedByName,
     * « L’équipe LinguaKlar » pour le supra administrateur, null s'il a été effacé) ; revokedAt, revokedByName et
     * revokedReason si elle a été retirée.
     */
    public record ExemptionView(UUID id, String levelCode, List<String> teachableLevels, String reason, String grantedAt,
                                String grantedByName, String revokedAt, String revokedByName, String revokedReason) {}

    /**
     * Exemption d'un professeur vue par l'administration : teaching (qualification, exemption comprise), exemption en
     * cours ou null, history (toutes, la plus récente d'abord), canExempt et canRevoke pour l'appelant.
     */
    public record TeacherExemption(UUID teacherId, String teacherName, IdentityResource.TeachingQualification teaching,
                                   ExemptionView exemption, List<ExemptionView> history, boolean canExempt,
                                   boolean canRevoke) {}
}
