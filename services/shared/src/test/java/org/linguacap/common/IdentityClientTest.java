package org.linguacap.common;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

/** Drapeaux testeur et compte de test du profil courant (EVO-058). */
class IdentityClientTest {
    private static JsonNode profile(String json) throws Exception {
        return new ObjectMapper().readTree(json);
    }

    @Test
    void lesDrapeauxSontLusDansLeProfilCourant() throws Exception {
        JsonNode tester = profile("{\"role\":\"admin\",\"tester\":true,\"testAccount\":false}");
        assertTrue(IdentityClient.tester(tester), "Testeur indépendant du rôle");
        assertFalse(IdentityClient.testAccount(tester));
        JsonNode invited = profile("{\"role\":\"learner\",\"tester\":true,\"testAccount\":true}");
        assertTrue(IdentityClient.tester(invited));
        assertTrue(IdentityClient.testAccount(invited));
    }

    @Test
    void absentsOuMalFormésIlsValentFaux() throws Exception {
        assertFalse(IdentityClient.tester(profile("{\"role\":\"learner\"}")), "Identités antérieur à 1.17.0");
        assertFalse(IdentityClient.testAccount(profile("{\"role\":\"learner\"}")));
        assertFalse(IdentityClient.tester(profile("{\"tester\":\"true\",\"testAccount\":1}")));
        assertFalse(IdentityClient.testAccount(profile("{\"tester\":\"true\",\"testAccount\":1}")));
        assertFalse(IdentityClient.tester(null));
    }
}
