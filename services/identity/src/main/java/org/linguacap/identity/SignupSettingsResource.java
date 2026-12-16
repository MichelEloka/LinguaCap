package org.linguacap.identity;

import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import java.time.OffsetDateTime;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.linguacap.common.Actor;

/**
 * Réglages des inscriptions : ouverture par rôle (EVO-092, droit « signups.open »), accès immédiat (EVO-095, droit
 * « signups.immediate ») et téléphone exigé (EVO-096, supra ou chef administrateur). Toute l'administration les lit ;
 * chaque réglage se change avec son droit. La route publique dit aux visiteurs quels profils peuvent demander à
 * s'inscrire et si le compte s'ouvre aussitôt (relayée sans session par la passerelle, mise en cache une minute).
 */
@Path("/v1")
@Produces(MediaType.APPLICATION_JSON)
public class SignupSettingsResource {
    @Inject Actor actor;
    @Inject Accounts accounts;
    @Inject IdentityStore store;

    @Inject PhoneSettings phone;

    @ConfigProperty(name = "lingua.signup.open", defaultValue = "false") boolean available;

    @GET
    @Path("/admin/signup-settings")
    public SignupSettingsView settings() {
        accounts.requireAdmin();
        return view(store.signupSettings());
    }

    @PUT
    @Path("/admin/signup-settings")
    @Consumes(MediaType.APPLICATION_JSON)
    public SignupSettingsView update(SignupSettingsChange change) {
        Account caller = accounts.requireAdmin();
        SignupSettings.Change wanted = change == null ? null
                : new SignupSettings.Change(change.learner(), change.teacher(), change.immediateAccess(), change.phoneRequired());
        AccountRules.checkSignupSettingsChange(caller, wanted, phone.available());
        SignupSettings updated = store.updateSignupSettings(caller.id(), wanted, accounts.requestId());
        phone.forget();
        return view(updated);
    }

    /**
     * Réglages lus sans session par la page d'inscription : rôles ouverts (vrai quand SIGNUP_OPEN est actif et le rôle
     * ouvert) et accès immédiat (le compte s'ouvre dès l'adresse vérifiée, sans attendre l'administration).
     */
    @GET
    @Path("/public/signup-settings")
    public PublicSignupSettings publicSettings() {
        actor.id();
        SignupSettings settings = store.signupSettings();
        return new PublicSignupSettings(available && settings.learnerOpen(), available && settings.teacherOpen(),
                settings.immediateAccess());
    }

    private SignupSettingsView view(SignupSettings settings) {
        return new SignupSettingsView(settings.learnerOpen(), settings.teacherOpen(), settings.immediateAccess(),
                settings.phoneRequired(), phone.available(), available, settings.updatedAt());
    }

    /** Réglages à changer, un ou plusieurs : learner, teacher, immediateAccess, phoneRequired. */
    public record SignupSettingsChange(Boolean learner, Boolean teacher, Boolean immediateAccess, Boolean phoneRequired) {}

    /**
     * learner, teacher : réglage de chaque rôle ; immediateAccess : compte ouvert dès l'adresse vérifiée ;
     * phoneRequired : téléphone exigé de chaque compte ; phoneAvailable : envoi des SMS configuré, sans quoi le
     * téléphone ne peut pas être exigé ; available : inscription publique en service (SIGNUP_OPEN), sans quoi personne
     * ne peut s'inscrire quel que soit le réglage ; updatedAt : dernier changement, null s'il n'y en a jamais eu.
     */
    public record SignupSettingsView(boolean learner, boolean teacher, boolean immediateAccess, boolean phoneRequired,
                                     boolean phoneAvailable, boolean available, OffsetDateTime updatedAt) {}

    /** Profils qui peuvent demander à s'inscrire maintenant, et accès immédiat ou non une fois l'adresse vérifiée. */
    public record PublicSignupSettings(boolean learner, boolean teacher, boolean immediateAccess) {}
}
