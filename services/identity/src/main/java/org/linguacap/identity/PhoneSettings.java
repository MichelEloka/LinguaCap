package org.linguacap.identity;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.time.Duration;
import org.linguacap.identity.IdentityResource.PhoneStatus;

/**
 * État de la vérification du téléphone (EVO-096) : en service quand Twilio est configuré, exigée de chaque compte
 * quand le supra ou le chef administrateur l'a rendue obligatoire (réglage « phoneRequired » des inscriptions,
 * identity.signup_settings). Le réglage est relu au plus toutes les 30 secondes par instance, et aussitôt sur celle
 * qui vient de le changer.
 */
@ApplicationScoped
class PhoneSettings {
    private static final long CACHE_NANOS = Duration.ofSeconds(30).toNanos();

    @Inject TwilioVerify twilio;
    @Inject IdentityStore store;

    private volatile boolean required;
    private volatile long readAt;

    /** Twilio est configuré : sans cela rien n'est exigé et les routes du téléphone répondent 503. */
    boolean available() {
        return twilio.configured();
    }

    /** Réglage « chaque compte vérifie son téléphone » ; sans effet tant que la vérification n'est pas en service. */
    boolean requiredSetting() {
        long now = System.nanoTime();
        if (readAt == 0 || now - readAt > CACHE_NANOS) {
            required = store.signupSettings().phoneRequired();
            readAt = now == 0 ? 1 : now;
        }
        return required;
    }

    /** Réglage changé sur cette instance : relu à la prochaine lecture. */
    void forget() {
        readAt = 0;
    }

    /** Téléphone du compte tel que {@code GET /me} le sert. */
    PhoneStatus view(Account account) {
        // En sommeil, le réglage n'est même pas lu.
        boolean available = available();
        return PhoneRules.view(account, available, available && requiredSetting());
    }
}
