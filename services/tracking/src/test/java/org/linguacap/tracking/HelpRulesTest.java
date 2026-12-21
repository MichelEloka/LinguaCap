package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import jakarta.ws.rs.WebApplicationException;
import java.time.OffsetDateTime;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.function.Executable;

/** Aide contextuelle (EVO-119) : identifiant d'une aide, choix, retour d'une aide remise à plus tard, vue servie. */
class HelpRulesTest {
    /** Mardi 22 décembre 2026, 10 h à Paris. */
    private static final OffsetDateTime NOW = OffsetDateTime.parse("2026-12-22T10:00:00+01:00");

    private static int status(Executable action) {
        return assertThrows(WebApplicationException.class, action).getResponse().getStatus();
    }

    @Test
    void identifiantDUneAide() {
        assertEquals("learner-cards", HelpRules.tipId("learner-cards"));
        assertEquals("teacher-corrections2", HelpRules.tipId("teacher-corrections2"));
        for (String invalid : new String[] {null, "", "Learner-cards", "learner--cards", "-cards", "cards-", "1cards",
                "learner.cards", "a".repeat(61)}) {
            assertEquals(400, status(() -> HelpRules.tipId(invalid)), String.valueOf(invalid));
        }
        assertEquals("a".repeat(60), HelpRules.tipId("a".repeat(60)));
    }

    @Test
    void choixPlusTardOuMaitrise() {
        assertEquals("later", HelpRules.choice("later"));
        assertEquals("mastered", HelpRules.choice("mastered"));
        assertEquals(400, status(() -> HelpRules.choice("never")));
        assertEquals(400, status(() -> HelpRules.choice(null)));
        assertEquals(NOW.plusDays(4), HelpRules.until("later", NOW), "Revient dans quatre jours");
        assertNull(HelpRules.until("mastered", NOW));
        assertTrue(HelpRules.enabled(true));
        assertFalse(HelpRules.enabled(false));
        assertEquals(400, status(() -> HelpRules.enabled(null)));
    }

    @Test
    void uneAideRemiseAPlusTardRevientASaDate() {
        assertTrue(HelpRules.due(null, null, NOW), "Aucun choix : à montrer");
        assertFalse(HelpRules.due("mastered", null, NOW), "Je maîtrise déjà : jamais");
        assertFalse(HelpRules.due("later", NOW.plusHours(1), NOW), "Pas encore");
        assertTrue(HelpRules.due("later", NOW, NOW), "À la date prévue");
        assertTrue(HelpRules.due("later", NOW.minusDays(1), NOW));
    }

    @Test
    void vueServie() {
        HelpStore.State state = new HelpStore.State(true, null, List.of(
                new HelpStore.Choice("learner-cards", "later", NOW.plusDays(4), NOW),
                new HelpStore.Choice("learner-messages", "mastered", null, NOW)));
        HelpResource.HelpState view = HelpResource.view(state);
        assertTrue(view.enabled());
        assertNull(view.resetAt());
        assertEquals(List.of("learner-cards", "learner-messages"), view.choices().stream().map(HelpResource.HelpChoice::tipId).toList());
        assertEquals("2026-12-26T09:00:00Z", view.choices().get(0).until());
        assertNull(view.choices().get(1).until());
        assertEquals("2026-12-22T09:00:00Z", view.choices().get(1).updatedAt());
    }
}
