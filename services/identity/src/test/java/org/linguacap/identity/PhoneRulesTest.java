package org.linguacap.identity;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.ws.rs.WebApplicationException;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.function.Executable;
import org.linguacap.identity.IdentityResource.PhoneStatus;
import org.linguacap.identity.PhoneRules.SendUsage;

/**
 * Règles de la vérification du téléphone par SMS (EVO-096) : numéro ramené à la forme E.164, code de 4 à 10 chiffres,
 * chaque débit (30 secondes entre deux envois, 3 par 10 minutes et 6 par 24 heures pour un compte, 5 par 24 heures pour
 * un numéro, 300 par heure pour la plateforme, 10 essais par heure, 5 comptes par numéro) avec le moment où réessayer,
 * et ce que GET /me dit du téléphone : jamais exigé du supra administrateur ni du chef administrateur.
 */
class PhoneRulesTest {
    private static final OffsetDateTime NOW = OffsetDateTime.parse("2026-12-22T10:00:00Z");
    private static final String NUMBER = "+33612345678";
    private final ObjectMapper json = new ObjectMapper();

    static Account account(String role, String rank, Account.Phone phone) {
        return new Account(UUID.randomUUID(), "Compte " + role, role, null, "active", null, Set.of(),
                "learner".equals(role) ? "de" : null, role + "@example.org", "", null, null, null, Set.of(), false,
                false, rank, Map.of(), null, "fr", true, false, phone);
    }

    @SuppressWarnings("unchecked")
    private static String refusal(int status, Executable action) {
        WebApplicationException error = assertThrows(WebApplicationException.class, action);
        assertEquals(status, error.getResponse().getStatus());
        return String.valueOf(((Map<String, Object>) error.getResponse().getEntity()).get("message"));
    }

    private static List<OffsetDateTime> ago(Duration... delays) {
        List<OffsetDateTime> dates = new ArrayList<>();
        for (Duration delay : delays) dates.add(NOW.minus(delay));
        return dates;
    }

    /** Aucune tentative : tout envoi passe. */
    private static SendUsage usage(OffsetDateTime lastSent, List<OffsetDateTime> account, List<OffsetDateTime> number,
                                   OffsetDateTime platformFull, int otherAccounts) {
        return new SendUsage(NOW, lastSent, account, number, platformFull, otherAccounts);
    }

    @Test
    void lesPlafondsSontCeuxDecides() {
        assertEquals(Duration.ofSeconds(30), PhoneRules.SEND_GAP);
        assertEquals(3, PhoneRules.SENDS_PER_SHORT_WINDOW);
        assertEquals(Duration.ofMinutes(10), PhoneRules.SHORT_WINDOW);
        assertEquals(6, PhoneRules.SENDS_PER_DAY);
        assertEquals(Duration.ofHours(24), PhoneRules.DAY);
        assertEquals(5, PhoneRules.SENDS_PER_NUMBER_PER_DAY);
        assertEquals(300, PhoneRules.PLATFORM_SENDS_PER_HOUR);
        assertEquals(10, PhoneRules.CHECKS_PER_HOUR);
        assertEquals(5, PhoneRules.ACCOUNTS_PER_NUMBER);
        assertEquals(30, PhoneRules.CHECKS_KEPT_DAYS);
    }

    @Test
    void leNumeroEstRameneALaFormeE164() {
        assertEquals(NUMBER, PhoneRules.normalize("+33612345678"));
        assertEquals(NUMBER, PhoneRules.normalize("  +33 6 12 34 56 78 "));
        assertEquals(NUMBER, PhoneRules.normalize("+33.6.12.34.56.78"));
        assertEquals(NUMBER, PhoneRules.normalize("+33-6-12-34-56-78"));
        assertEquals(NUMBER, PhoneRules.normalize("0033 6 12 34 56 78"));
        assertEquals(NUMBER, PhoneRules.normalize("+33 (0)6 12 34 56 78"));
        // Espaces insécables de la typographie française.
        assertEquals(NUMBER, PhoneRules.normalize("+33 6 12 34 56 78"));
        assertEquals("+14155552671", PhoneRules.normalize("+1 (415) 555-2671"));
        assertEquals("+4915112345678", PhoneRules.normalize("0049 151 12345678"));
        // Bornes de la forme E.164 : 8 à 15 chiffres.
        assertEquals("+12345678", PhoneRules.normalize("+12345678"));
        assertEquals("+123456789012345", PhoneRules.normalize("+123456789012345"));
    }

    @Test
    void unNumeroIncompletOuSansIndicatifEstRefuse() {
        String expected = "Indiquez un numéro de téléphone complet, avec l’indicatif du pays (par exemple +33 6 12 34 56 78).";
        for (String refused : new String[] {null, "", "   ", "06 12 34 56 78", "33612345678", "+0612345678", "+33", "+1234567",
                "+1234567890123456", "+33 6 12 34 56 7x", "téléphone", "+33+612345678", "++33612345678",
                "+33 6 12 34 56 78 poste 12", "+33612345678".repeat(4)}) {
            assertEquals(expected, refusal(400, () -> PhoneRules.normalize(refused)), String.valueOf(refused));
        }
    }

    @Test
    void leCodeADeQuatreADixChiffres() {
        assertEquals("123456", PhoneRules.checkCode("123456"));
        assertEquals("123456", PhoneRules.checkCode(" 123 456 "));
        assertEquals("0042", PhoneRules.checkCode("0042"));
        assertEquals("1234567890", PhoneRules.checkCode("1234567890"));
        for (String refused : new String[] {null, "", "123", "12345678901", "12a456", "12.456", "-12345", "１２３４５６"}) {
            assertEquals("Indiquez le code reçu par SMS (4 à 10 chiffres).",
                    refusal(400, () -> PhoneRules.checkCode(refused)), String.valueOf(refused));
        }
    }

    @Test
    void uneDemandeNePorteQueSonChamp() throws Exception {
        assertEquals("+33 6 12 34 56 78", PhoneRules.field(json.readTree("{\"phone\":\"+33 6 12 34 56 78\"}"), "phone"));
        assertEquals("Champ inconnu : code.", refusal(400,
                () -> PhoneRules.field(json.readTree("{\"phone\":\"+33612345678\",\"code\":\"123456\"}"), "phone")));
        assertEquals("Champ inconnu : phone.", refusal(400,
                () -> PhoneRules.field(json.readTree("{\"phone\":\"+33612345678\"}"), "code")));
        for (JsonNode refused : new JsonNode[] {null, json.readTree("[]"), json.readTree("\"+33612345678\""), json.nullNode()}) {
            assertEquals("Un objet JSON est attendu.", refusal(400, () -> PhoneRules.field(refused, "phone")));
        }
        // Champ absent ou d'un autre type : refusé ensuite avec le message du numéro ou du code.
        assertNull(PhoneRules.field(json.readTree("{}"), "phone"));
        assertNull(PhoneRules.field(json.readTree("{\"code\":123456}"), "code"));
        assertNull(PhoneRules.field(json.readTree("{\"code\":null}"), "code"));
    }

    @Test
    void leSmsPartDansLaLangueDeLInterface() {
        assertEquals("en", PhoneRules.locale("en"));
        assertEquals("fr", PhoneRules.locale("fr"));
        assertEquals("fr", PhoneRules.locale(null));
        assertEquals("fr", PhoneRules.locale("de"));
    }

    @Test
    void unNumeroDejaVerifieParLeCompteNEstPasRenvoye() {
        Account.Phone verified = new Account.Phone(NUMBER, null, NOW);
        assertEquals("Ce numéro est déjà vérifié.", refusal(409, () -> PhoneRules.checkNotVerified(verified, NUMBER)));
        // Un autre numéro, un numéro seulement en attente ou sans date de vérification : un code peut être demandé.
        assertDoesNotThrow(() -> PhoneRules.checkNotVerified(verified, "+33698765432"));
        assertDoesNotThrow(() -> PhoneRules.checkNotVerified(new Account.Phone(null, NUMBER, null), NUMBER));
        assertDoesNotThrow(() -> PhoneRules.checkNotVerified(new Account.Phone(NUMBER, null, null), NUMBER));
        assertDoesNotThrow(() -> PhoneRules.checkNotVerified(Account.Phone.NONE, NUMBER));
    }

    @Test
    void trenteSecondesSeparentDeuxEnvoisReussis() {
        assertDoesNotThrow(() -> PhoneRules.checkSend(usage(null, List.of(), List.of(), null, 0)));
        assertEquals("Un code vient de vous être envoyé : patientez encore 20 secondes avant d’en demander un autre.",
                refusal(409, () -> PhoneRules.checkSend(usage(NOW.minusSeconds(10), ago(Duration.ofSeconds(10)),
                        ago(Duration.ofSeconds(10)), null, 0))));
        assertEquals("Un code vient de vous être envoyé : patientez encore 1 seconde avant d’en demander un autre.",
                refusal(409, () -> PhoneRules.checkSend(usage(NOW.minusSeconds(29).minusNanos(500_000_000),
                        ago(Duration.ofSeconds(29)), List.of(), null, 0))));
        assertDoesNotThrow(() -> PhoneRules.checkSend(usage(NOW.minusSeconds(30), ago(Duration.ofSeconds(30)),
                ago(Duration.ofSeconds(30)), null, 0)));
        // Une tentative qui a échoué (numéro refusé par Twilio) n'impose pas l'attente : le numéro se corrige aussitôt.
        assertDoesNotThrow(() -> PhoneRules.checkSend(usage(null, ago(Duration.ofSeconds(5)), List.of(), null, 0)));
    }

    @Test
    void troisEnvoisParDixMinutesPourUnCompte() {
        assertDoesNotThrow(() -> PhoneRules.checkSend(usage(NOW.minusMinutes(1),
                ago(Duration.ofMinutes(1), Duration.ofMinutes(5)), List.of(), null, 0)));
        // La plus ancienne des trois sort de la fenêtre dans 1 minute.
        assertEquals("Vous avez demandé trop de codes : réessayez dans 1 minute.",
                refusal(409, () -> PhoneRules.checkSend(usage(NOW.minusMinutes(1),
                        ago(Duration.ofMinutes(1), Duration.ofMinutes(5), Duration.ofMinutes(9)), List.of(), null, 0))));
        assertEquals("Vous avez demandé trop de codes : réessayez dans 8 minutes.",
                refusal(409, () -> PhoneRules.checkSend(usage(NOW.minusMinutes(1),
                        ago(Duration.ofMinutes(1), Duration.ofMinutes(2), Duration.ofSeconds(150)), List.of(), null, 0))));
        // Trois tentatives dont une de plus de 10 minutes : l'envoi repasse.
        assertDoesNotThrow(() -> PhoneRules.checkSend(usage(NOW.minusMinutes(1),
                ago(Duration.ofMinutes(1), Duration.ofMinutes(5), Duration.ofMinutes(10)), List.of(), null, 0)));
        // Les tentatives qui ont échoué comptent aussi (aucun envoi réussi ici).
        assertEquals(409, assertThrows(WebApplicationException.class, () -> PhoneRules.checkSend(usage(null,
                ago(Duration.ofMinutes(1), Duration.ofMinutes(2), Duration.ofMinutes(3)), List.of(), null, 0)))
                .getResponse().getStatus());
    }

    @Test
    void sixEnvoisParVingtQuatreHeuresPourUnCompte() {
        List<OffsetDateTime> five = ago(Duration.ofHours(1), Duration.ofHours(5), Duration.ofHours(10), Duration.ofHours(15),
                Duration.ofHours(20));
        assertDoesNotThrow(() -> PhoneRules.checkSend(usage(NOW.minusHours(1), five, List.of(), null, 0)));
        List<OffsetDateTime> six = new ArrayList<>(five);
        six.add(NOW.minusHours(23));
        assertEquals("Vous avez demandé trop de codes aujourd’hui : réessayez dans 1 heure.",
                refusal(409, () -> PhoneRules.checkSend(usage(NOW.minusHours(1), six, List.of(), null, 0))));
        List<OffsetDateTime> sixRecent = new ArrayList<>(five);
        sixRecent.add(NOW.minusHours(21).minusMinutes(30));
        assertEquals("Vous avez demandé trop de codes aujourd’hui : réessayez dans 3 heures.",
                refusal(409, () -> PhoneRules.checkSend(usage(NOW.minusHours(1), sixRecent, List.of(), null, 0))));
        // La sixième date de plus de 24 heures : l'envoi repasse.
        List<OffsetDateTime> sixOld = new ArrayList<>(five);
        sixOld.add(NOW.minusHours(24));
        assertDoesNotThrow(() -> PhoneRules.checkSend(usage(NOW.minusHours(1), sixOld, List.of(), null, 0)));
    }

    @Test
    void cinqEnvoisParVingtQuatreHeuresPourUnNumeroTousComptesConfondus() {
        List<OffsetDateTime> four = ago(Duration.ofHours(2), Duration.ofHours(4), Duration.ofHours(6), Duration.ofHours(8));
        assertDoesNotThrow(() -> PhoneRules.checkSend(usage(null, List.of(), four, null, 0)));
        List<OffsetDateTime> five = new ArrayList<>(four);
        five.add(NOW.minusHours(18));
        // Ce compte n'a encore rien demandé : le débit est celui du numéro.
        assertEquals("Trop de codes ont été demandés pour ce numéro : réessayez dans 6 heures.",
                refusal(409, () -> PhoneRules.checkSend(usage(null, List.of(), five, null, 0))));
    }

    @Test
    void troisCentsEnvoisParHeurePourLaPlateforme() {
        assertDoesNotThrow(() -> PhoneRules.checkSend(usage(null, List.of(), List.of(), null, 0)));
        assertEquals("La vérification du téléphone est très demandée en ce moment : réessayez dans 20 minutes.",
                refusal(409, () -> PhoneRules.checkSend(usage(null, List.of(), List.of(), NOW.minusMinutes(40), 0))));
        // La 300e tentative la plus récente a plus d'une heure : le plafond n'est plus atteint.
        assertDoesNotThrow(() -> PhoneRules.checkSend(usage(null, List.of(), List.of(), NOW.minusMinutes(60), 0)));
    }

    @Test
    void unNumeroSertACinqComptesAuPlus() {
        assertDoesNotThrow(() -> PhoneRules.checkSend(usage(null, List.of(), List.of(), null, 4)));
        assertEquals("Ce numéro est déjà utilisé par 5 comptes : indiquez un autre numéro.",
                refusal(409, () -> PhoneRules.checkSend(usage(null, List.of(), List.of(), null, 5))));
        assertDoesNotThrow(() -> PhoneRules.checkAccountsPerNumber(4));
        assertEquals(PhoneRules.TOO_MANY_ACCOUNTS, refusal(409, () -> PhoneRules.checkAccountsPerNumber(6)));
    }

    @Test
    void dixEssaisDeCodeParHeurePourUnCompte() {
        List<OffsetDateTime> nine = new ArrayList<>();
        for (int minute = 1; minute <= 9; minute++) nine.add(NOW.minusMinutes(minute));
        assertDoesNotThrow(() -> PhoneRules.checkAttempt(NOW, nine));
        List<OffsetDateTime> ten = new ArrayList<>(nine);
        ten.add(NOW.minusMinutes(45));
        assertEquals("Trop d’essais : réessayez dans 15 minutes.", refusal(409, () -> PhoneRules.checkAttempt(NOW, ten)));
        List<OffsetDateTime> tenOld = new ArrayList<>(nine);
        tenOld.add(NOW.minusMinutes(60));
        assertDoesNotThrow(() -> PhoneRules.checkAttempt(NOW, tenOld));
        assertDoesNotThrow(() -> PhoneRules.checkAttempt(NOW, List.of()));
    }

    @Test
    void lePlafondSeLitQuelQueSoitLOrdreDesDates() {
        List<OffsetDateTime> unordered = ago(Duration.ofMinutes(9), Duration.ofMinutes(1), Duration.ofMinutes(5));
        assertEquals(NOW.plusMinutes(1), PhoneRules.retryAt(unordered, NOW, PhoneRules.SHORT_WINDOW, 3));
        assertNull(PhoneRules.retryAt(unordered, NOW, PhoneRules.SHORT_WINDOW, 4));
        // Au-delà du plafond (tentatives simultanées) : la plus récente de celles qui doivent sortir fixe l'attente.
        assertEquals(NOW.plusMinutes(5), PhoneRules.retryAt(unordered, NOW, PhoneRules.SHORT_WINDOW, 2));
    }

    @Test
    void lAttenteEstDiteSimplementEtArrondieVersLeHaut() {
        assertEquals("1 seconde", PhoneRules.delay(Duration.ZERO));
        assertEquals("1 seconde", PhoneRules.delay(Duration.ofSeconds(-5)));
        assertEquals("1 seconde", PhoneRules.delay(Duration.ofMillis(200)));
        assertEquals("30 secondes", PhoneRules.delay(Duration.ofSeconds(30)));
        assertEquals("59 secondes", PhoneRules.delay(Duration.ofSeconds(59)));
        assertEquals("1 minute", PhoneRules.delay(Duration.ofSeconds(60)));
        assertEquals("2 minutes", PhoneRules.delay(Duration.ofSeconds(61)));
        assertEquals("59 minutes", PhoneRules.delay(Duration.ofMinutes(59)));
        assertEquals("1 heure", PhoneRules.delay(Duration.ofMinutes(60)));
        assertEquals("2 heures", PhoneRules.delay(Duration.ofMinutes(61)));
        assertEquals("24 heures", PhoneRules.delay(Duration.ofHours(24)));
    }

    @Test
    void laVerificationNEstExigeeQuEnServiceEtParLeReglage() {
        Account learner = account("learner", null, Account.Phone.NONE);
        assertTrue(PhoneRules.required(learner, true, true));
        // En sommeil (Twilio absent) ou réglage non exigé : rien n'est demandé.
        assertFalse(PhoneRules.required(learner, false, true));
        assertFalse(PhoneRules.required(learner, true, false));
        assertFalse(PhoneRules.required(learner, false, false));
        // Numéro vérifié : plus rien à faire ; un numéro seulement en attente reste à vérifier.
        assertFalse(PhoneRules.required(account("learner", null, new Account.Phone(NUMBER, null, NOW)), true, true));
        assertTrue(PhoneRules.required(account("learner", null, new Account.Phone(null, NUMBER, null)), true, true));
        for (String role : new String[] {"teacher", "staff", "follower", "admin"}) {
            assertTrue(PhoneRules.required(account(role, null, Account.Phone.NONE), true, true), role);
        }
    }

    @Test
    void leSupraEtLeChefAdministrateurNeSontJamaisObliges() {
        assertFalse(PhoneRules.required(account("admin", AdminRights.SUPER, Account.Phone.NONE), true, true));
        assertFalse(PhoneRules.required(account("admin", AdminRights.CHIEF, Account.Phone.NONE), true, true));
        assertTrue(PhoneRules.required(account("admin", null, Account.Phone.NONE), true, true));
        // Ils peuvent tout de même vérifier un numéro : la vérification leur reste proposée.
        PhoneStatus status = PhoneRules.view(account("admin", AdminRights.SUPER, new Account.Phone(null, NUMBER, null)), true, true);
        assertEquals(new PhoneStatus(null, NUMBER, false, false, true), status);
    }

    @Test
    void meDitLeNumeroSonEtatEtCeQuiEstDemande() {
        assertEquals(new PhoneStatus(null, null, false, false, false),
                PhoneRules.view(account("learner", null, Account.Phone.NONE), false, false));
        assertEquals(new PhoneStatus(null, null, false, true, true),
                PhoneRules.view(account("learner", null, Account.Phone.NONE), true, true));
        assertEquals(new PhoneStatus(null, NUMBER, false, false, true),
                PhoneRules.view(account("teacher", null, new Account.Phone(null, NUMBER, null)), true, false));
        assertEquals(new PhoneStatus(NUMBER, null, true, false, true),
                PhoneRules.view(account("teacher", null, new Account.Phone(NUMBER, null, NOW)), true, true));
        // Changement de numéro en cours : l'ancien reste vérifié tant que le nouveau ne l'est pas.
        assertEquals(new PhoneStatus(NUMBER, "+33698765432", true, false, true),
                PhoneRules.view(account("teacher", null, new Account.Phone(NUMBER, "+33698765432", NOW)), true, true));
        // Twilio retiré après une vérification : le numéro reste montré, rien n'est exigé.
        assertEquals(new PhoneStatus(NUMBER, null, true, false, false),
                PhoneRules.view(account("learner", null, new Account.Phone(NUMBER, null, NOW)), false, true));
    }
}
