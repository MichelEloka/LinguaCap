package org.linguacap.identity;

import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.linguacap.common.HttpError;
import org.linguacap.identity.TeacherRequestRules.TeacherFacts;

/**
 * Annuaire des professeurs (EVO-023, décisions Q3 = A et Q4 = A) : fiches factuelles des professeurs disponibles, sans
 * avis, sans tarif, sans adresse ni contact, réservées aux élèves autonomes connectés (et à l'administration) ; aperçu
 * de sa fiche par le professeur avec les raisons d'absence ; masquage par l'administration. Un élève accompagné, un
 * professeur, un membre de l'équipe ou un suiveur reçoivent 403.
 */
@Path("/v1")
@Produces(MediaType.APPLICATION_JSON)
public class DirectoryResource {
    private static final ZoneId PARIS = ZoneId.of("Europe/Paris");

    @Inject Accounts accounts;
    @Inject TeacherRequestStore store;

    /**
     * Professeurs listés pour la langue de l'élève (l'administration peut filtrer une langue), et pour un niveau s'il
     * est demandé : « Disponible » avant « Peu de places », ordre aléatoire stable pour la journée. Les professeurs
     * comptes de test ne sont listés que pour un testeur, un compte de test ou l'administration (EVO-058).
     */
    @GET
    @Path("/teachers")
    public Map<String, List<DirectoryTeacher>> teachers(@QueryParam("languageId") String languageId,
                                                        @QueryParam("level") String level) {
        Account caller = accounts.current();
        TeacherRequestRules.checkDirectoryReader(caller);
        String language = caller.is("learner") ? TeacherRequestRules.learnerLanguage(caller) : language(languageId);
        String levelCode = TeacherRequestRules.checkLevel(level);
        List<TeacherFacts> listed = TeacherRequestRules.directory(store.activeTeachers(), language, levelCode,
                LocalDate.now(PARIS), caller.id(), caller.seesTestAccounts());
        return Map.of("teachers", listed.stream().map(TeacherRequestRules::card).toList());
    }

    /** Fiche du professeur telle que les élèves la verraient, et pourquoi elle n'est pas listée. */
    @GET
    @Path("/me/directory-card")
    public DirectoryCard mine() {
        Account caller = accounts.current();
        if (!caller.is("teacher")) throw HttpError.forbidden("Cette fiche est réservée aux professeurs.");
        return card(caller.id());
    }

    @GET
    @Path("/admin/teachers/{id}/directory")
    public DirectoryCard teacher(@PathParam("id") UUID teacherId) {
        accounts.requireAdmin();
        return card(teacherId);
    }

    /** Masque ou rétablit une fiche (modération) ; motif interne facultatif de 300 caractères. */
    @PUT
    @Path("/admin/teachers/{id}/directory")
    @Consumes(MediaType.APPLICATION_JSON)
    public DirectoryCard visibility(@PathParam("id") UUID teacherId, DirectoryVisibility change) {
        Account caller = accounts.requireAdmin();
        AdminRights.require(caller, AdminRights.ACCOUNTS_EDIT);
        if (change == null || change.hidden() == null) throw HttpError.badRequest("Indiquez hidden (vrai ou faux).");
        String reason = TeacherRequestRules.checkText(change.reason(), TeacherRequestRules.HIDDEN_REASON_LENGTH,
                "Le motif");
        store.setHidden(caller.id(), teacherId, change.hidden(), reason, accounts.requestId());
        return card(teacherId);
    }

    private DirectoryCard card(UUID teacherId) {
        TeacherFacts teacher = store.teacher(teacherId);
        if (teacher == null) throw HttpError.notFound("Professeur introuvable.");
        List<String> reasons = TeacherRequestRules.reasons(teacher);
        return new DirectoryCard(reasons.isEmpty(), reasons, TeacherRequestRules.card(teacher),
                teacher.hidden() ? new Hidden(IdentityStore.text(teacher.hiddenAt()), teacher.hiddenReason()) : null);
    }

    private static String language(String languageId) {
        if (languageId == null || languageId.isBlank()) return null;
        String code = languageId.strip().toLowerCase(java.util.Locale.ROOT);
        if (!AccountRules.KNOWN_LANGUAGES.contains(code)) throw HttpError.badRequest("Langue inconnue.");
        return code;
    }

    /**
     * Fiche de l'annuaire : availability open ou few (2 places ou moins) ; since : arrivée sur LinguaKlar ;
     * gradingDelayHours et courseCreationMode : réponses du questionnaire, ou null ; testAccount : compte de test
     * (EVO-058), jamais servi à un vrai compte ; learners : élèves suivis aujourd'hui ; average et reviewCount : moyenne
     * au dixième (null sans avis) et nombre des avis visibles de ses élèves (EVO-073) ; schoolName : nom de l'école
     * active dont il est membre (EVO-098), ou null, gardé pour la compatibilité ; school : cette école avec son logo et
     * sa couleur (EVO-105), ou null ; levels : niveaux enseignés, limités aux niveaux enseignables du certificat
     * (EVO-109) ; certification : certificat vérifié du professeur (niveau, source linguaklar ou external), ou null ;
     * certificatePending (EVO-142) : titre de professeur pas encore acquis (ni certificat vérifié ni exemption), la fiche
     * porte « Professeur en attente de certificat » à la place du badge « Certifié ».
     */
    public record DirectoryTeacher(UUID id, String displayName, String photoUrl, String bio, List<String> languages,
                                   List<String> levels, Integer gradingDelayHours, String courseCreationMode,
                                   String availability, String since, boolean testAccount, int learners,
                                   BigDecimal average, int reviewCount, String schoolName, DirectorySchool school,
                                   DirectoryCertification certification, boolean certificatePending) {}

    /** Certificat d'un professeur de l'annuaire (EVO-109) : level B1 à C2, source linguaklar ou external. */
    public record DirectoryCertification(String level, String source) {}

    /** École d'un professeur de l'annuaire (EVO-105) : logoUrl null sans logo. */
    public record DirectorySchool(UUID id, String name, String logoUrl, String color) {}

    /** reasons : raisons d'absence (DirectoryReason), vide quand la fiche est listée ; hidden : masquage, ou null. */
    public record DirectoryCard(boolean listed, List<String> reasons, DirectoryTeacher card, Hidden hidden) {}

    public record Hidden(String at, String reason) {}

    public record DirectoryVisibility(Boolean hidden, String reason) {}
}
