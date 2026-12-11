package org.linguacap.gateway;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.Duration;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** Mémoire courte de la garde des comptes restreints : quelques secondes, effacée par une écriture chez Identités. */
class OpenProfilesTest {
    static final UUID ACCOUNT = UUID.fromString("7d4c0a52-3f0e-4c35-9a59-2a0a1c7e6b10");

    private static OpenProfiles profiles(int seconds, SupabaseAuthTest.MutableClock clock) {
        OpenProfiles profiles = new OpenProfiles();
        profiles.seconds = seconds;
        profiles.clock = clock;
        return profiles;
    }

    @Test
    void unAccesOuvertEstRetenuQuelquesSecondes() {
        var clock = new SupabaseAuthTest.MutableClock();
        OpenProfiles profiles = profiles(15, clock);
        assertFalse(profiles.recentlyOpen(ACCOUNT));
        profiles.remember(ACCOUNT);
        clock.advance(Duration.ofSeconds(14));
        assertTrue(profiles.recentlyOpen(ACCOUNT));
        clock.advance(Duration.ofSeconds(2));
        assertFalse(profiles.recentlyOpen(ACCOUNT), "relu après le délai");
    }

    @Test
    void uneEcritureChezIdentitesEffaceLaMemoire() {
        OpenProfiles profiles = profiles(15, new SupabaseAuthTest.MutableClock());
        profiles.remember(ACCOUNT);
        profiles.forgetAll();
        assertFalse(profiles.recentlyOpen(ACCOUNT));
    }

    @Test
    void sansDureeRienNEstRetenu() {
        OpenProfiles profiles = profiles(0, new SupabaseAuthTest.MutableClock());
        profiles.remember(ACCOUNT);
        assertFalse(profiles.recentlyOpen(ACCOUNT));
    }
}
