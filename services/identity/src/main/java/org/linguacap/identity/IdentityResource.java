package org.linguacap.identity;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.NullNode;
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
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.linguacap.common.HttpError;
import org.linguacap.identity.AccountRules.ProfileUpdate;

@Path("/v1")
@Produces(MediaType.APPLICATION_JSON)
public class IdentityResource {
    @Inject Accounts accounts;
    @Inject IdentityStore store;
    @Inject ProfilePhotos photos;
    @Inject ObjectMapper json;
    @Inject PersonalExport exports;
    @Inject SignupStore signups;
    @Inject Erasure erasure;
    @Inject PhoneSettings phoneSettings;
    @Inject SchoolStore schools;
    @Inject MinorStore minors;
    @Inject CertificateStore certificates;
    @Inject InvitationReviewStore reviews;
    @Inject InvitationStore invitations;
    @Inject ClassStore classes;

    @ConfigProperty(name = "lingua.languages.open", defaultValue = "de")
    String openLanguages;

    /** Version courante des conditions d'utilisation et de la politique de confidentialité (§7.6). */
    @ConfigProperty(name = "lingua.terms.version", defaultValue = "2026-12-26")
    String termsVersion;

    /**
     * Profil de l'appelant et son état d'accès (access) : open, pending_approval (inscription en attente),
     * deletion_scheduled (suppression programmée) ou deactivated (désactivé par la personne, EVO-071). Répond 200 dans
     * ces quatre cas ; la passerelle restreint ensuite les autres routes. Un compte désactivé par l'administration ou
     * supprimé reste refusé (403).
     */
    @GET
    @Path("/me")
    public CurrentProfile me() {
        return current(accounts.currentAnyAccess());
    }

    /**
     * Acceptation des textes juridiques dans leur version courante par un compte existant (§7.6, Q9) : fenêtre à la
     * connexion, sans blocage. 400 si une version n'est pas la version courante ; rejouée, aucun doublon.
     */
    @POST
    @Path("/me/terms")
    @Consumes(MediaType.APPLICATION_JSON)
    public Map<String, Boolean> acceptTerms(TermsAcceptance body) {
        Account caller = accounts.current();
        if (body == null) throw HttpError.badRequest("Indiquez les versions des textes acceptés.");
        String version = AccountRules.checkTermsAcceptance(body.termsVersion(), body.privacyVersion(), termsVersion);
        store.acceptTerms(caller.id(), version);
        accounts.forget();
        return Map.of("termsPending", false);
    }

    /**
     * Export des données personnelles (EVO-049, Q3) : document JSON assemblé par Identités avec la part de chaque
     * service, sans les fichiers audio ni les images. Permis en état restreint ; 3 par jour (409).
     */
    @GET
    @Path("/me/export")
    public Response export() {
        Account caller = accounts.currentAnyAccess();
        PersonalExport.Document document = exports.build(caller, accounts.requestId());
        return Response.ok(document.body(), MediaType.APPLICATION_JSON_TYPE)
                .header("Content-Disposition", "attachment; filename=\"" + document.fileName() + "\"")
                .header("Cache-Control", "no-store")
                .build();
    }

    /**
     * Désactivation de son propre compte (EVO-071) : plus visible de personne, données gardées, demandes de suivi en
     * attente retirées ; la personne le réactive en se reconnectant. 409 pour le supra administrateur et le dernier
     * administrateur actif. Renvoie le profil dans l'état « deactivated ».
     */
    @POST
    @Path("/me/deactivation")
    @Consumes(MediaType.APPLICATION_JSON)
    public CurrentProfile deactivate(JsonNode body) {
        DeletionResource.requireObject(body);
        Account caller = accounts.current();
        store.selfDeactivate(caller.id(), accounts.requestId());
        accounts.forget();
        return current(accounts.currentAnyAccess());
    }

    /** Réactivation d'un compte désactivé par la personne elle-même (EVO-071), permise dans l'état « deactivated ». */
    @POST
    @Path("/me/reactivation")
    @Consumes(MediaType.APPLICATION_JSON)
    public CurrentProfile reactivate(JsonNode body) {
        DeletionResource.requireObject(body);
        Account caller = accounts.currentAnyAccess();
        store.reactivate(caller.id(), accounts.requestId());
        accounts.forget();
        return current(accounts.currentAnyAccess());
    }

    /**
     * Retrait de sa demande par une personne inscrite en attente de validation (EVO-016) : la demande est close et le
     * compte effacé aussitôt (profil, compte Supabase, acceptations), sans courriel.
     */
    @POST
    @Path("/me/signup/withdraw")
    @Consumes(MediaType.APPLICATION_JSON)
    public Map<String, Boolean> withdrawSignup(JsonNode body) {
        DeletionResource.requireObject(body);
        Account caller = accounts.currentAnyAccess();
        UUID deletionId = signups.withdraw(caller, accounts.requestId());
        erasure.run(deletionId);
        accounts.forget();
        return Map.of("withdrawn", true);
    }

    /** Langue apprise par l'élève autonome (l'élève accompagné reçoit celle de son professeur). */
    @PUT
    @Path("/me/language")
    @Consumes(MediaType.APPLICATION_JSON)
    public CurrentProfile language(LanguageChoice request) {
        Account caller = accounts.current();
        String languageId = AccountRules.checkLanguageChoice(caller,
                request == null ? null : request.languageId(), open());
        store.chooseLanguage(caller, languageId, accounts.requestId());
        return current(store.findAccount(caller.id()));
    }

    /** Langue maternelle (EVO-070) : fr ou en, langue de l'interface et des traductions de mots ; modifiable à tout moment. */
    @PUT
    @Path("/me/native-language")
    @Consumes(MediaType.APPLICATION_JSON)
    public CurrentProfile nativeLanguage(NativeLanguageChoice request) {
        Account caller = accounts.current();
        store.chooseNativeLanguage(caller, AccountRules.checkNativeLanguage(request == null ? null : request.nativeLanguage()));
        accounts.forget();
        return current(store.findAccount(caller.id()));
    }

    /** Questionnaire d'accueil du professeur : langues et niveaux enseignés, disponibilité et présentation. */
    @PUT
    @Path("/me/teacher-profile")
    @Consumes(MediaType.APPLICATION_JSON)
    public CurrentProfile teacherProfile(JsonNode body) {
        Account caller = accounts.current();
        if (!caller.is("teacher")) {
            throw HttpError.forbidden("Le profil enseignant est réservé aux professeurs.");
        }
        TeacherProfileRequest request = teacherProfileRequest(body);
        // Sans clé « bio », la présentation (commune avec « Mon profil ») reste celle enregistrée.
        if (!body.has("bio")) {
            request = new TeacherProfileRequest(request.languages(), request.levels(), request.maxLearners(),
                    request.gradingDelayHours(), caller.bio(), request.acceptingNewStudents(), request.courseCreationMode(),
                    request.directoryListed());
        }
        TeacherProfileRequest checked = AccountRules.checkTeacherProfile(request, open());
        // EVO-109 : niveaux enseignés limités par le certificat du professeur (strictement inférieurs, 400 sinon).
        if (certificates != null) CertificateRules.checkProfileLevels(certificates.qualification(caller.id()), checked.levels());
        AccountRules.checkProfileRate(store.profileChanges(caller.id()));
        store.saveTeacherProfile(caller.id(), checked, accounts.requestId());
        return current(store.findAccount(caller.id()));
    }

    /**
     * Profil de l'appelant (EVO-015) : nom affiché, présentation et photo, chaque clé facultative (absente :
     * inchangée). photoId null retire la photo ; un identifiant associe une photo finalisée par Médias. L'adresse
     * e-mail et le mot de passe ne passent jamais par ce service : ils se changent dans Supabase Auth.
     */
    @PUT
    @Path("/me/profile")
    @Consumes(MediaType.APPLICATION_JSON)
    public CurrentProfile profile(JsonNode body) {
        Account caller = accounts.current();
        ProfileUpdate update = AccountRules.checkProfileUpdate(caller, profileRequest(body));
        if (update.isEmpty()) return current(caller);
        AccountRules.checkProfileRate(store.profileChanges(caller.id()));
        String photoUrl = update.photoChange()
                ? photos.setCurrent(caller.id(), caller.id(), update.photoId(), accounts.token(), accounts.requestId())
                : caller.photoUrl();
        store.updateProfile(caller.id(), caller.id(), update, photoUrl, accounts.requestId());
        return current(store.findAccount(caller.id()));
    }

    private static final Set<String> PROFILE_FIELDS = Set.of("displayName", "bio", "photoId");

    private static ProfileUpdate profileRequest(JsonNode body) {
        if (body == null || !body.isObject()) throw HttpError.badRequest("Le profil doit être un objet JSON.");
        body.fieldNames().forEachRemaining(field -> {
            if (!PROFILE_FIELDS.contains(field)) throw HttpError.badRequest("Champ de profil inconnu : " + field + ".");
        });
        String displayName = null;
        if (body.has("displayName")) {
            JsonNode value = body.get("displayName");
            if (!value.isTextual() && !value.isNull()) throw HttpError.badRequest("Indiquez votre nom.");
            displayName = value.isNull() ? "" : value.asText();
        }
        String bio = null;
        if (body.has("bio")) {
            JsonNode value = body.get("bio");
            if (!value.isTextual() && !value.isNull()) throw HttpError.badRequest("La présentation doit être un texte.");
            bio = value.isNull() ? "" : value.asText();
        }
        UUID photoId = null;
        if (body.has("photoId") && !body.get("photoId").isNull()) {
            JsonNode value = body.get("photoId");
            try {
                if (!value.isTextual()) throw new IllegalArgumentException();
                photoId = UUID.fromString(value.asText());
            } catch (IllegalArgumentException error) {
                throw HttpError.badRequest("Photo invalide.");
            }
        }
        return new ProfileUpdate(displayName, bio, body.has("photoId"), photoId);
    }

    private TeacherProfileRequest teacherProfileRequest(JsonNode body) {
        if (body == null || !body.isObject()) {
            throw HttpError.badRequest("Le questionnaire doit être un objet JSON.");
        }
        if ((body.has("acceptingNewStudents") || body.has("courseCreationMode"))
                && (!body.path("acceptingNewStudents").isBoolean() || !body.path("courseCreationMode").isTextual())) {
            throw HttpError.badRequest("Indiquez votre disponibilité et comment vous souhaitez construire vos cours.");
        }
        if (body.has("directoryListed") && !body.get("directoryListed").isBoolean()) {
            throw HttpError.badRequest("Indiquez si vous souhaitez figurer dans la recherche de l’annuaire.");
        }
        try {
            return json.treeToValue(body, TeacherProfileRequest.class);
        } catch (JsonProcessingException error) {
            throw HttpError.badRequest("Vérifiez les réponses du questionnaire.");
        }
    }

    /**
     * Invitation qui a ouvert le compte de l'appelant (EVO-117) : rôle, auteur et, pour une invitation d'école, l'école à
     * l'image de laquelle la page d'activation s'affiche (nom, logo, couleur). Permise en état restreint (compte invité
     * en attente de validation, EVO-134). 404 si le compte n'a pas été ouvert par une invitation.
     */
    @GET
    @Path("/me/invitation")
    public InvitationOrigin invitation() {
        Account caller = accounts.currentAnyAccess();
        InvitationOrigin origin = invitations == null ? null : invitations.originOf(caller.id());
        if (origin == null) throw HttpError.notFound("Aucune invitation n’a ouvert ce compte.");
        return origin;
    }

    /**
     * Professeur référent de l'élève connecté, ou null pour un élève autonome. certificatePending (EVO-142) : son titre
     * de professeur n'est pas encore acquis (ni certificat vérifié ni exemption) : l'élève voit « Professeur en attente
     * de certificat » à côté de son nom.
     */
    @GET
    @Path("/me/teacher")
    public JsonNode teacher() {
        Account caller = accounts.current();
        if (!caller.is("learner")) {
            throw HttpError.forbidden("Cette information est réservée aux élèves.");
        }
        if (!caller.accompanied()) return NullNode.getInstance();
        Account teacher = store.findAccount(caller.teacherId());
        if (teacher == null) return NullNode.getInstance();
        TeacherProfile profile = store.teacherProfile(teacher.id());
        if (profile == null) profile = TeacherProfile.EMPTY;
        CertificateRules.Qualification qualification = certificates == null ? null
                : certificates.qualification(teacher.id());
        return json.valueToTree(new TeacherCard(teacher.id(), teacher.displayName(), profile.bio(),
                profile.gradingDelayHours(), profile.languages(), teacher.photoUrl(),
                qualification != null && qualification.titlePending()));
    }

    /**
     * Élèves visibles : tous pour l'administration ; pour un professeur, ses élèves (référent) et les élèves de son
     * école active (EVO-098), chacun avec schoolId. Ses élèves personnels hors école ne sont vus que de lui.
     */
    @GET
    @Path("/learners")
    public List<Profile> learners() {
        Account caller = accounts.current();
        if (caller.is("admin")) return store.learners(null);
        if (caller.is("teacher")) return store.learners(caller.id());
        throw HttpError.forbidden("La liste des élèves est réservée aux professeurs et administrateurs.");
    }

    /**
     * L'élève quitte son professeur référent (EVO-072) : il redevient autonome, garde parcours, cartes et historique, et
     * peut choisir un autre professeur dans l'annuaire. 409 sans professeur. Renvoie le profil sans professeur.
     */
    @POST
    @Path("/me/teacher/leave")
    @Consumes(MediaType.APPLICATION_JSON)
    public CurrentProfile leaveTeacher(JsonNode body) {
        DeletionResource.requireObject(body);
        Account caller = accounts.current();
        store.endAccompaniment(caller, caller.id(), "learner_left", accounts.requestId());
        accounts.forget();
        return current(accounts.current());
    }

    /**
     * Le professeur référent laisse l'un de ses élèves (EVO-072) : l'élève redevient autonome et en est prévenu. 404
     * pour un élève qui n'est pas le sien.
     */
    @POST
    @Path("/learners/{id}/release")
    @Consumes(MediaType.APPLICATION_JSON)
    public Map<String, Boolean> releaseLearner(@PathParam("id") UUID id, JsonNode body) {
        DeletionResource.requireObject(body);
        Account caller = accounts.current();
        store.endAccompaniment(caller, id, "teacher_left", accounts.requestId());
        return Map.of("released", true);
    }

    @GET
    @Path("/learners/{id}")
    public Profile learner(@PathParam("id") UUID id) {
        Account caller = accounts.current();
        Account learner = store.findAccount(id);
        // Une inscription en attente et un compte supprimé ne sont plus des élèves consultables (EVO-016, EVO-049) ;
        // le suiveur, même lié, n'y a pas accès (vague 4). Un professeur de la même école active le voit (EVO-098) ;
        // teacherId reste son référent.
        SchoolStore.Context school = schools == null || learner == null ? SchoolStore.Context.NONE
                : schools.context(caller.id(), id);
        AccountRules.checkLearnerView(caller, learner, school.sameSchool());
        return learner.toProfile(school.learnerSchoolId());
    }

    /** Profil de l'appelant ; le profil enseignant n'est joint qu'aux professeurs (vide avant le questionnaire). */
    private CurrentProfile current(Account account) {
        TeacherProfile teacherProfile = null;
        if (account.is("teacher")) {
            teacherProfile = store.teacherProfile(account.id());
            if (teacherProfile == null) teacherProfile = TeacherProfile.EMPTY;
        }
        return new CurrentProfile(account.id(), account.displayName(), account.role(),
                account.permissions().stream().sorted().toList(), account.languageId(),
                account.is("learner") ? account.teacherId() : null, teacherProfile,
                account.email(), account.bio(), account.photoId(), account.photoUrl(), access(account),
                AccountRules.termsPending(account, termsVersion), account.tester(), account.testAccount(),
                AdminRights.superAdmin(account) || AdminRights.chief(account) ? account.adminRank() : null,
                List.copyOf(AdminRights.effective(account)), account.nativeLanguage(),
                ads(account), phone(account), school(account), analyticsConsent(account), minor(account),
                teaching(account), classCount(account), pendingValidation(account));
    }

    /**
     * EVO-149 : compte ouvert par l'accès immédiat dont l'inscription attend encore l'examen de l'équipe (il sera supprimé
     * avec ses données s'il est refusé) ; null sinon. Seuls élèves et professeurs s'inscrivent.
     */
    private PendingValidation pendingValidation(Account account) {
        if (signups == null || !account.active() || !account.is("learner") && !account.is("teacher")) return null;
        return signups.underReview(account.id());
    }

    /** Classes actives d'un élève ou d'un professeur (EVO-120) : l'élève voit « Mes classes » dès la première. */
    private int classCount(Account account) {
        if (classes == null || !account.is("learner") && !account.is("teacher")) return 0;
        return classes.activeCount(account.id());
    }

    /** Qualification d'un professeur (EVO-109, EVO-110) : certificat, niveaux enseignables, délai ; null sinon. */
    private TeachingQualification teaching(Account account) {
        if (certificates == null || !account.is("teacher")) return null;
        CertificateRules.Qualification qualification = certificates.qualification(account.id());
        return qualification == null ? null : qualification.view();
    }

    /** Accord à l'analyse d'utilisation (plan des écoles §9). */
    private IdentityStore.AnalyticsConsent analyticsConsent(Account account) {
        return store.analyticsConsent(account.id());
    }

    /**
     * Donner ou retirer l'accord à l'analyse d'utilisation { granted } (tout compte ouvert) : sans accord, le compte est
     * écarté des indicateurs et statistiques de l'administration.
     */
    @PUT
    @Path("/me/analytics-consent")
    @Consumes(MediaType.APPLICATION_JSON)
    public IdentityStore.AnalyticsConsent analyticsConsentChange(JsonNode body) {
        Account caller = accounts.current();
        if (body == null || !body.isObject() || !body.path("granted").isBoolean()) {
            throw HttpError.badRequest("Indiquez granted (vrai ou faux).");
        }
        body.fieldNames().forEachRemaining(field -> {
            if (!"granted".equals(field)) throw HttpError.badRequest("Champ inconnu : " + field + ".");
        });
        return store.setAnalyticsConsent(caller, body.path("granted").asBoolean());
    }

    /**
     * Échéance d'un élève de moins de 15 ans (EVO-102) : { deadline, followerAccepted, daysLeft } ; deadline null dès
     * qu'un suiveur a accepté le lien. Absente pour les autres comptes.
     */
    private IdentityCheckResource.MinorStatus minor(Account account) {
        if (minors == null || !account.is("learner") || !account.under15()) return null;
        MinorStore.Minor minor = minors.minor(account.id());
        return minor == null ? null : minor.view(java.time.OffsetDateTime.now());
    }

    /**
     * École du compte (EVO-098) : { id, name, role, status }, status pending pour une demande ; null sans école.
     * Seuls élèves et professeurs en ont une.
     */
    private SchoolResource.MySchool school(Account account) {
        if (schools == null || !account.is("learner") && !account.is("teacher")) return null;
        SchoolRules.Membership membership = schools.membership(account.id());
        return membership == null ? null : membership.view();
    }

    /**
     * Téléphone du compte (EVO-096). Sans le composant (ressource construite à la main par un test), la vérification
     * est en sommeil, comme sans Twilio.
     */
    private PhoneStatus phone(Account account) {
        return phoneSettings == null ? PhoneRules.view(account, false, false) : phoneSettings.view(account);
    }

    /** Publicités du compte (EVO-085) : réglage du compte et réglage général de la plateforme. */
    private Ads ads(Account account) {
        List<String> placements = AccountRules.adPlacements(account, store.adSettings());
        return new Ads(!placements.isEmpty(), account.is("learner") && account.under15(), placements);
    }

    /** État d'accès calculé à chaque lecture (§2.1) ; aucun traitement périodique ne le fait basculer. */
    private Access access(Account account) {
        String state = AccountRules.accessState(account);
        if (AccountRules.ACCESS_DELETION.equals(state)) {
            Account.OpenDeletion deletion = account.deletion();
            return new Access(state, null, new DeletionAccess(IdentityStore.text(deletion.scheduledFor()),
                    deletion.requestedBy(), deletion.cancellableBySelf()), null);
        }
        if (AccountRules.ACCESS_PENDING.equals(state)) {
            // EVO-134 : compte ouvert par une invitation, en attente de validation : la page dit qui a invité.
            InvitationReviewStore.Review review = reviews == null ? null : reviews.pendingOf(account.id());
            if (review != null) {
                return new Access(state, new SignupAccess(account.role(), IdentityStore.text(review.createdAt()),
                        review.invitedByView()), null, null);
            }
            OffsetDateTime submittedAt = store.signupSubmittedAt(account.id());
            return new Access(state, new SignupAccess(account.role(), IdentityStore.text(submittedAt), null), null, null);
        }
        if (AccountRules.ACCESS_DEACTIVATED.equals(state)) {
            return new Access(state, null, null, new DeactivationAccess(IdentityStore.text(account.selfDeactivatedAt())));
        }
        return new Access(state, null, null, null);
    }

    private Set<String> open() {
        return AccountRules.openLanguages(openLanguages);
    }

    /**
     * email : adresse vérifiée (copie de Supabase Auth) ; bio : présentation ; photoId et photoUrl : photo associée,
     * ou null ; termsPending : compte ouvert qui n'a pas encore accepté la version courante des conditions et de la
     * confidentialité (acceptation obligatoire avant d'utiliser l'espace) ; tester : espace « Tests » (EVO-058), indépendant du
     * rôle ; testAccount : compte de test, créé par l'invitation d'un testeur ; adminRank : super (supra
     * administrateur), chief (chef administrateur) ou null ; rights : droits effectifs du compte (EVO-069) ;
     * nativeLanguage : langue de l'interface (fr ou en), null tant que la personne ne l'a pas choisie (EVO-070) ;
     * ads : publicités montrées au compte (EVO-085) ; phone : téléphone du compte et sa vérification (EVO-096) ;
     * school : école du compte et son adhésion (EVO-098), ou null ; analyticsConsent : accord à l'analyse d'utilisation
     * et date de la dernière décision (plan des écoles §9).
     */
    public record CurrentProfile(UUID id, String displayName, String role, List<String> permissions,
                                 String languageId, UUID teacherId, TeacherProfile teacherProfile,
                                 String email, String bio, UUID photoId, String photoUrl, Access access,
                                 boolean termsPending, boolean tester, boolean testAccount, String adminRank,
                                 List<String> rights, String nativeLanguage, Ads ads, PhoneStatus phone,
                                 SchoolResource.MySchool school, IdentityStore.AnalyticsConsent analyticsConsent,
                                 // EVO-102 : élève de moins de 15 ans seulement.
                                 @com.fasterxml.jackson.annotation.JsonInclude(
                                         com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
                                 IdentityCheckResource.MinorStatus minor,
                                 // EVO-109 et EVO-110 : professeurs seulement.
                                 @com.fasterxml.jackson.annotation.JsonInclude(
                                         com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
                                 TeachingQualification teaching,
                                 // EVO-120 : classes actives du compte (élève ou professeur), 0 sinon.
                                 int classCount,
                                 // EVO-149 : inscription à accès immédiat encore à examiner ; absente sinon.
                                 @com.fasterxml.jackson.annotation.JsonInclude(
                                         com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
                                 PendingValidation pendingValidation) {}

    /**
     * Inscription encore à examiner d'un compte déjà ouvert (EVO-149) : submittedAt, date de la demande ; source email
     * (formulaire) ou google (première connexion avec Google). Sans délai : la demande attend la décision de l'équipe ;
     * refusée, elle supprime le compte et ses données.
     */
    public record PendingValidation(String submittedAt, String source) {}

    /**
     * Qualification d'un professeur (EVO-109, EVO-110) : level et source (linguaklar ou external) de son meilleur
     * certificat valide ou vérifié (B1 au moins), ou null ; teachableLevels : niveaux qu'il peut enseigner (strictement
     * inférieurs au certificat, jusqu'au B2 ; tous pendant le délai des professeurs déjà inscrits ; aucun sans certificat
     * après le délai) ; status qualified, pending (certificat externe à vérifier), missing ou expired (délai passé) ;
     * deadline : fin du délai de 30 jours des professeurs déjà inscrits à la mise en production, ou null ; exemptUpTo
     * (EVO-142) : niveau maximal de son exemption du certificat en cours (A1 à B2 : il enseigne de A1 à ce niveau
     * inclus), ou null ; avec un certificat, les niveaux enseignables sont les plus étendus des deux.
     */
    public record TeachingQualification(String level, String source, List<String> teachableLevels, String status,
                                        String deadline, String exemptUpTo) {}

    /**
     * Téléphone du compte (EVO-096). number : numéro vérifié (E.164), ou null ; pending : numéro auquel un code a été
     * envoyé et qui attend sa vérification, ou null ; verified : le numéro est vérifié ; available : la vérification
     * par SMS est en service (Twilio configuré) ; required : le compte doit vérifier son numéro (en service, exigée par
     * le réglage, pas encore faite), jamais pour le supra administrateur ni le chef administrateur.
     */
    public record PhoneStatus(String number, String pending, boolean verified, boolean required, boolean available) {}

    /**
     * Publicités du compte (EVO-085). shown : jamais pour le supra et le chef administrateur, sinon selon le réglage
     * posé par eux sur le compte et le réglage général de la plateforme ; child : élève marqué « moins de 15 ans », dont
     * les annonces sont demandées avec le traitement des enfants (aucune publicité ciblée) ; placements : emplacements
     * où le compte voit des annonces (accueil, bibliotheque, module, examens, cartes), vide quand shown est faux.
     */
    public record Ads(boolean shown, boolean child, List<String> placements) {}

    /** Langue maternelle choisie (EVO-070). */
    public record NativeLanguageChoice(String nativeLanguage) {}

    /** Versions des conditions d'utilisation et de la politique de confidentialité acceptées (version courante). */
    public record TermsAcceptance(String termsVersion, String privacyVersion) {}

    /**
     * État d'accès : state vaut open, pending_approval, deletion_scheduled ou deactivated ; signup (inscription en
     * attente), deletion (suppression programmée) et deactivation (compte désactivé par la personne, EVO-071) ne sont
     * présents que dans l'état correspondant.
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Access(String state, SignupAccess signup, DeletionAccess deletion, DeactivationAccess deactivation) {}

    /** since : date de la désactivation. */
    public record DeactivationAccess(String since) {}

    /**
     * Invitation qui a ouvert le compte (EVO-117) : role du compte, inviterName (auteur ; « L'équipe LinguaKlar » pour le
     * supra administrateur), school (invitation d'une école : son image), awaitingApproval (EVO-134).
     */
    public record InvitationOrigin(String role, String inviterName, InvitationSchool school, boolean awaitingApproval) {}

    /**
     * École d'une invitation (EVO-117) : nom, logo (adresse publique, ou null : initiale sur la couleur) et couleur
     * principale (sapin, marine, petrole, violet, bordeaux, framboise, terracotta ou ardoise ; sapin : thème LinguaKlar).
     */
    public record InvitationSchool(UUID id, String name, String logoUrl, String color) {}

    /**
     * role : rôle demandé (learner ou teacher ; follower pour un suiveur invité) ; submittedAt : date de la demande ;
     * invitedBy (EVO-134) : auteur de l'invitation d'un compte invité en attente de validation, null pour une inscription.
     */
    public record SignupAccess(String role, String submittedAt, SignupResource.InvitedBy invitedBy) {}

    /** requestedBy : self ou admin ; cancellable : le titulaire peut encore l'annuler. */
    public record DeletionAccess(String scheduledFor, String requestedBy, boolean cancellable) {}

    /**
     * Profil d'un élève vu par son professeur, l'administration ou lui-même : présentation et photo comprises ;
     * teacherId : son référent ; schoolId : école active dont il est membre actif (EVO-098), ou null.
     */
    public record Profile(UUID id, String displayName, String role, UUID teacherId, String languageId, String bio,
                          String photoUrl, UUID schoolId) {}

    public record LanguageChoice(String languageId) {}

    /**
     * Les deux choix sont fournis ensemble ; leur absence laisse les réponses précédentes inchangées.
     * directoryListed (EVO-105) : présence dans l'annuaire ; absent (null), le réglage enregistré est gardé.
     */
    public record TeacherProfileRequest(List<String> languages, List<String> levels, Integer maxLearners,
                                        Integer gradingDelayHours, String bio, Boolean acceptingNewStudents,
                                        String courseCreationMode, Boolean directoryListed) {}

    /**
     * onboardedAt : première validation du questionnaire (null tant qu'il reste à remplir). directoryListed
     * (EVO-105) : faux, le professeur s'est retiré de la recherche de l'annuaire.
     */
    public record TeacherProfile(List<String> languages, List<String> levels, Integer maxLearners,
                                 Integer gradingDelayHours, String bio, String onboardedAt,
                                 Boolean acceptingNewStudents, String courseCreationMode, boolean directoryListed) {
        static final TeacherProfile EMPTY = new TeacherProfile(List.of(), List.of(), null, null, "", null, null, null,
                true);
    }

    /** certificatePending (EVO-142) : titre de professeur pas encore acquis (ni certificat vérifié ni exemption). */
    public record TeacherCard(UUID id, String displayName, String bio, Integer gradingDelayHours,
                              List<String> languages, String photoUrl, boolean certificatePending) {}
}
