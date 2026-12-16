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
 * Ouverture des inscriptions des élèves et des professeurs (EVO-092). Toute l'administration lit le réglage ; le droit
 * « signups.open » permet de le changer, rôle par rôle. La route publique dit aux visiteurs quels profils peuvent
 * demander à s'inscrire (relayée sans session par la passerelle, mise en cache une minute).
 */
@Path("/v1")
@Produces(MediaType.APPLICATION_JSON)
public class SignupSettingsResource {
    @Inject Actor actor;
    @Inject Accounts accounts;
    @Inject IdentityStore store;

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
        Boolean learner = change == null ? null : change.learner();
        Boolean teacher = change == null ? null : change.teacher();
        AccountRules.checkSignupSettingsChange(caller, learner, teacher);
        return view(store.updateSignupSettings(caller.id(), learner, teacher, accounts.requestId()));
    }

    /** Rôles ouverts à l'inscription publique, sans session : vrai quand SIGNUP_OPEN est actif et le rôle ouvert. */
    @GET
    @Path("/public/signup-settings")
    public PublicSignupSettings publicSettings() {
        actor.id();
        SignupSettings settings = store.signupSettings();
        return new PublicSignupSettings(available && settings.learnerOpen(), available && settings.teacherOpen());
    }

    private SignupSettingsView view(SignupSettings settings) {
        return new SignupSettingsView(settings.learnerOpen(), settings.teacherOpen(), available, settings.updatedAt());
    }

    /** learner, teacher ou les deux : état voulu des inscriptions de ce rôle. */
    public record SignupSettingsChange(Boolean learner, Boolean teacher) {}

    /**
     * learner, teacher : réglage de chaque rôle ; available : inscription publique en service (SIGNUP_OPEN), sans quoi
     * personne ne peut s'inscrire quel que soit le réglage ; updatedAt : dernier changement, null s'il n'y en a jamais eu.
     */
    public record SignupSettingsView(boolean learner, boolean teacher, boolean available, OffsetDateTime updatedAt) {}

    /** Profils qui peuvent demander à s'inscrire maintenant. */
    public record PublicSignupSettings(boolean learner, boolean teacher) {}
}
