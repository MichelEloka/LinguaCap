package org.linguacap.identity;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import jakarta.ws.rs.WebApplicationException;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.function.Executable;
import org.linguacap.common.Cefr;
import org.linguacap.identity.TeacherRequestRules.TeacherFacts;

/**
 * Certificats LinguaKlar et professeurs certifiés (EVO-108 à EVO-111) : codes et leur normalisation, délivrance,
 * contrôles des certificats externes, niveaux enseignables strictement inférieurs, qualification et délai des
 * professeurs déjà inscrits, rappels, « Devenir professeur », annuaire, droits et courriel.
 */
class CertificateRulesTest {
    private static final OffsetDateTime NOW = OffsetDateTime.parse("2026-12-21T10:00:00Z");
    private static final LocalDate TODAY = LocalDate.parse("2026-12-21");
    private static final String APP = "https://linguaklar.emichfer.org";

    private static int status(Executable action) {
        return assertThrows(WebApplicationException.class, action).getResponse().getStatus();
    }

    private static String message(Executable action) {
        WebApplicationException error = assertThrows(WebApplicationException.class, action);
        return ((Map<?, ?>) error.getResponse().getEntity()).get("message").toString();
    }

    private static Account learner(boolean under15) {
        return new Account(UUID.randomUUID(), "Nora Lefèvre", "learner", null, "active", null, Set.of(), "de",
                "nora@example.org", "", null, null, null, Set.of(), false, false, null, Map.of(), null, "fr", true,
                under15);
    }

    private static Account account(String role, String rank) {
        return new Account(UUID.randomUUID(), "Compte " + role, role, null, "active", null, Set.of(), null,
                role + "@example.org", "", null, null, null, Set.of(), false, false, rank, Map.of());
    }

    // ---- Codes ----

    @Test
    void unCodeSuitLaFormeEtLAlphabetDuCertificat() {
        Random random = new Random(42);
        for (String level : CertificateRules.ISSUED_LEVELS) {
            for (int index = 0; index < 50; index++) {
                String code = CertificateRules.newCode(level, random);
                assertTrue(CertificateRules.CODE.matcher(code).matches(), code);
                assertTrue(code.startsWith("LK-" + level + "-"));
                for (char forbidden : "01ILO".toCharArray()) {
                    assertFalse(code.substring(6).indexOf(forbidden) >= 0, code);
                }
            }
        }
        assertEquals("23456789ABCDEFGHJKMNPQRSTUVWXYZ", CertificateRules.ALPHABET);
    }

    @Test
    void leCodeSaisiEstNormaliseCommeDansLInterface() {
        assertEquals("LK-B1-7KQ4-M2XA", CertificateRules.normalizeCode("LK-B1-7KQ4-M2XA"));
        assertEquals("LK-B1-7KQ4-M2XA", CertificateRules.normalizeCode("lk b1 7kq4m2xa"));
        assertEquals("LK-B1-7KQ4-M2XA", CertificateRules.normalizeCode(" lk-b1-7kq4-m2xa "));
        assertEquals("LK-B1-7KQ4-M2XA", CertificateRules.normalizeCode("LKB17KQ4M2XA"));
        assertEquals("LK-A2-9RTW-4HNC", CertificateRules.normalizeCode(APP + "/certificat/LK-A2-9RTW-4HNC"));
        // Caractère ambigu (O, 0, I, 1, L après le préfixe), longueur fausse, niveau sans certificat : aucun code.
        assertNull(CertificateRules.normalizeCode("LK-B1-7KQ4-M2XO"));
        assertNull(CertificateRules.normalizeCode("LK-B1-7KQ4-M2X0"));
        assertNull(CertificateRules.normalizeCode("LK-B1-7KQ4-M2X"));
        assertNull(CertificateRules.normalizeCode("LK-C1-7KQ4-M2XA"));
        assertNull(CertificateRules.normalizeCode("XX-B1-7KQ4-M2XA"));
        assertNull(CertificateRules.normalizeCode(""));
        assertNull(CertificateRules.normalizeCode(null));
    }

    // ---- Délivrance ----

    @Test
    void unCertificatLinguaKlarPorteUnNiveauDeA1AB2() {
        assertEquals("B1", CertificateRules.issuedLevel(" b1 "));
        assertEquals(400, status(() -> CertificateRules.issuedLevel("C1")));
        assertEquals(400, status(() -> CertificateRules.issuedLevel(null)));
        assertEquals("Examen de passage B2", CertificateRules.examTitle("  ", "B2"));
        assertEquals("Examen de passage B1 · version 3", CertificateRules.examTitle(" Examen de passage  B1 · version 3 ",
                "B1"));
        assertEquals(CertificateRules.EXAM_TITLE_MAX, CertificateRules.examTitle("x".repeat(300), "A1").length());
    }

    @Test
    void lesResultatsSontRangesBornesEtUniques() {
        List<CertificateRules.Skill> skills = CertificateRules.skills(List.of(
                new CertificateRules.SkillInput("oral", 71.6), new CertificateRules.SkillInput("lecture", 104.0),
                new CertificateRules.SkillInput("ecoute", -3.0)));
        assertEquals(List.of(new CertificateRules.Skill("lecture", 100), new CertificateRules.Skill("ecoute", 0),
                new CertificateRules.Skill("oral", 72)), skills);
        assertEquals(List.of(), CertificateRules.skills(null));
        assertEquals(400, status(() -> CertificateRules.skills(List.of(new CertificateRules.SkillInput("lesen", 50.0)))));
        assertEquals(400, status(() -> CertificateRules.skills(List.of(new CertificateRules.SkillInput("oral", null)))));
        assertEquals(400, status(() -> CertificateRules.skills(List.of(new CertificateRules.SkillInput("oral", 50.0),
                new CertificateRules.SkillInput("oral", 60.0)))));
        List<CertificateRules.SkillInput> withNull = new ArrayList<>();
        withNull.add(null);
        assertEquals(400, status(() -> CertificateRules.skills(withNull)));
        assertEquals(List.of(new CertificateRules.Skill("lecture", 80), new CertificateRules.Skill("oral", 65)),
                CertificateStore.skills("[{\"skill\":\"oral\",\"score\":65},{\"skill\":\"lecture\",\"score\":80},"
                        + "{\"skill\":\"inconnu\",\"score\":3}]"));
        assertEquals(List.of(), CertificateStore.skills("pas du json"));
    }

    // ---- Certificats externes ----

    @Test
    void lesControlesAutomatiquesRefusentUnEnvoiInvalide() {
        CertificateRules.External external = CertificateRules.checkExternal(" Goethe ", "c1", "  GZ-2019/  4471 ",
                "2019-06-14", TODAY);
        assertEquals(new CertificateRules.External("goethe", "C1", "GZ-2019/ 4471", LocalDate.parse("2019-06-14")),
                external);
        assertEquals(400, status(() -> CertificateRules.checkExternal("cambridge", "B2", "12345", "2020-01-01", TODAY)));
        assertTrue(message(() -> CertificateRules.checkExternal("telc", "A2", "12345", "2020-01-01", TODAY))
                .contains("B1 au moins"));
        assertEquals(400, status(() -> CertificateRules.checkExternal("telc", "D1", "12345", "2020-01-01", TODAY)));
        assertEquals(400, status(() -> CertificateRules.checkExternal("osd", "B2", "ABCDEF", "2020-01-01", TODAY)),
                "un numéro sans chiffre");
        assertEquals(400, status(() -> CertificateRules.checkExternal("osd", "B2", "12", "2020-01-01", TODAY)));
        assertEquals(400, status(() -> CertificateRules.checkExternal("osd", "B2", "12;DROP", "2020-01-01", TODAY)));
        assertEquals(400, status(() -> CertificateRules.checkExternal("osd", "B2", "1".repeat(41), "2020-01-01", TODAY)));
        assertEquals(400, status(() -> CertificateRules.checkExternal("dsh", "C2", "12345", "2026-12-22", TODAY)),
                "une date future");
        assertEquals(400, status(() -> CertificateRules.checkExternal("dsh", "C2", "12345", "21/12/2020", TODAY)));
        assertEquals(400, status(() -> CertificateRules.checkExternal("dsh", "C2", "12345", null, TODAY)));
        assertEquals(400, status(() -> CertificateRules.checkExternal("dsh", "C2", "12345", "1949-12-31", TODAY)));
        assertEquals("C2", CertificateRules.checkExternal("other", "C2", "N. 12345", "2026-12-21", TODAY).levelCode());
    }

    @Test
    void lesAlertesSontMontreesALAdministrationSansRefuser() {
        assertEquals(List.of(), CertificateRules.checks("goethe", LocalDate.parse("2020-01-01"), false, TODAY));
        assertEquals(List.of("duplicate", "organization_other", "issued_long_ago"),
                CertificateRules.checks("other", LocalDate.parse("2001-01-01"), true, TODAY));
        assertEquals("GZ20194471", CertificateRules.numberKey("gz-2019/ 4471"));
        assertEquals("Goethe-Institut", CertificateRules.organizationLabel("goethe"));
        assertEquals("ÖSD", CertificateRules.organizationLabel("osd"));
        assertEquals("Autre organisme", CertificateRules.organizationLabel("other"));
        assertEquals("https://goethe.de/verify", CertificateRules.verifyUrl("goethe"));
        assertEquals("https://www.telc.net/", CertificateRules.verifyUrl("telc"));
        assertNull(CertificateRules.verifyUrl("osd"));
        assertEquals("pending", CertificateRules.statusFilter(null));
        assertEquals("all", CertificateRules.statusFilter("all"));
        assertEquals(400, status(() -> CertificateRules.statusFilter("uploading")));
        assertEquals("Trop flou.", CertificateRules.reason("  Trop flou. ", "Motif ?"));
        assertEquals(400, status(() -> CertificateRules.reason(" ", "Motif ?")));
        assertEquals(400, status(() -> CertificateRules.reason("x".repeat(501), "Motif ?")));
    }

    // ---- Niveaux enseignables ----

    @Test
    void unProfesseurNEnseigneQueLesNiveauxStrictementInferieurs() {
        assertEquals(List.of("A1", "A2"), CertificateRules.teachableBelow("B1"));
        assertEquals(List.of("A1", "A2", "B1"), CertificateRules.teachableBelow("B2"));
        assertEquals(List.of("A1", "A2", "B1", "B2"), CertificateRules.teachableBelow("C1"));
        assertEquals(List.of("A1", "A2", "B1", "B2"), CertificateRules.teachableBelow("C2"));
        assertEquals(List.of(), CertificateRules.teachableBelow("A2"));
        assertEquals(List.of(), CertificateRules.teachableBelow(null));
        assertEquals("Votre certificat B1 vous permet d’enseigner jusqu’au niveau A2.", CertificateRules.levelMessage("B1"));
        assertEquals("Votre certificat C2 vous permet d’enseigner jusqu’au niveau B2.", CertificateRules.levelMessage("C2"));
        assertEquals("Le certificat B2 de ce professeur lui permet d’enseigner jusqu’au niveau B1.",
                CertificateRules.levelMessageForOthers("B2"));
        assertNull(CertificateRules.levelMessage("A1"));
    }

    @Test
    void laQualificationRetientLeMeilleurCertificat() {
        CertificateRules.Qualification linguaklar = CertificateRules.qualification("teacher", "B1", null, false, null, NOW);
        assertEquals("qualified", linguaklar.status());
        assertEquals("B1", linguaklar.level());
        assertEquals("linguaklar", linguaklar.source());
        assertEquals(List.of("A1", "A2"), linguaklar.teachableLevels());
        assertTrue(linguaklar.restricted());
        assertTrue(linguaklar.acceptsNewLearners());
        assertTrue(linguaklar.teaches("A2"));
        assertFalse(linguaklar.teaches("B1"));
        assertTrue(linguaklar.teaches(null), "un niveau inconnu ne limite rien");
        assertEquals("Votre certificat B1 vous permet d’enseigner jusqu’au niveau A2.", linguaklar.levelMessage());
        assertNull(linguaklar.newLearnerMessage());

        CertificateRules.Qualification external = CertificateRules.qualification("teacher", "B2", "C1", true, NOW, NOW);
        assertEquals(List.of("C1", "external", "qualified"), List.of(external.level(), external.source(),
                external.status()));
        assertEquals(List.of("A1", "A2", "B1", "B2"), external.teachableLevels());
        // À niveau égal, le certificat LinguaKlar est montré.
        assertEquals("linguaklar", CertificateRules.qualification("teacher", "B2", "B2", false, null, NOW).source());
        // Un certificat LinguaKlar A2 ne permet pas d'enseigner.
        assertEquals("missing", CertificateRules.qualification("teacher", "A2", null, false, null, NOW).status());

        var view = linguaklar.view();
        assertEquals(new IdentityResource.TeachingQualification("B1", "linguaklar", List.of("A1", "A2"), "qualified",
                null, null), view);
    }

    @Test
    void leDelaiDesProfesseursDejaInscritsLaisseEnseignerCommeAvant() {
        OffsetDateTime deadline = NOW.plusDays(12);
        CertificateRules.Qualification grace = CertificateRules.qualification("teacher", null, null, false, deadline, NOW);
        assertEquals("missing", grace.status());
        assertEquals(Cefr.LEVELS, grace.teachableLevels());
        assertFalse(grace.restricted(), "ses élèves restent suivis sans limite de niveau");
        assertTrue(grace.acceptsNewLearners());
        assertEquals(deadline.toString(), grace.view().deadline());

        CertificateRules.Qualification pending = CertificateRules.qualification("teacher", null, null, true, deadline, NOW);
        assertEquals("pending", pending.status());
        assertTrue(pending.acceptsNewLearners(), "pendant le délai");

        CertificateRules.Qualification expired = CertificateRules.qualification("teacher", null, null, false,
                NOW.minusMinutes(1), NOW);
        assertEquals("expired", expired.status());
        assertEquals(List.of(), expired.teachableLevels());
        assertFalse(expired.restricted(), "il garde ses élèves actuels");
        assertFalse(expired.acceptsNewLearners());
        assertEquals(CertificateRules.EXPIRED_MESSAGE, expired.newLearnerMessage());

        CertificateRules.Qualification waiting = CertificateRules.qualification("teacher", null, null, true,
                NOW.minusDays(1), NOW);
        assertEquals("pending", waiting.status());
        assertFalse(waiting.acceptsNewLearners());
        assertEquals(CertificateRules.PENDING_MESSAGE, waiting.newLearnerMessage());

        CertificateRules.Qualification newcomer = CertificateRules.qualification("teacher", null, null, false, null, NOW);
        assertEquals("missing", newcomer.status());
        assertFalse(newcomer.acceptsNewLearners(), "un professeur arrivé après la mise en production n'a pas de délai");
        assertEquals(CertificateRules.MISSING_MESSAGE, newcomer.newLearnerMessage());
        assertNull(newcomer.view().deadline());
    }

    @Test
    void unAutreRoleNEstJamaisLimite() {
        for (String role : List.of("learner", "admin", "staff", "follower")) {
            CertificateRules.Qualification qualification = CertificateRules.qualification(role, "B1", "C1", true, null,
                    NOW);
            assertFalse(qualification.restricted());
            assertTrue(qualification.acceptsNewLearners());
            assertNull(qualification.status());
            assertNull(qualification.view());
            assertTrue(qualification.teaches("C2"));
        }
    }

    @Test
    void lesNiveauxDuProfilEnseignantSontLimitesParLeCertificat() {
        CertificateRules.Qualification b1 = CertificateRules.qualification("teacher", "B1", null, false, null, NOW);
        CertificateRules.checkProfileLevels(b1, List.of("A1", "A2"));
        assertEquals("Votre certificat B1 vous permet d’enseigner jusqu’au niveau A2.",
                message(() -> CertificateRules.checkProfileLevels(b1, List.of("A2", "B1"))));
        assertEquals(400, status(() -> CertificateRules.checkProfileLevels(b1, List.of("A2", "B1"))));
        CertificateRules.checkProfileLevels(CertificateRules.qualification("teacher", null, null, false, NOW.plusDays(3),
                NOW), List.of("C2"));
        CertificateRules.checkProfileLevels(null, List.of("C2"));
    }

    // ---- Rappels ----

    @Test
    void lesRappelsSuiventLesJoursDuDelai() {
        // Délai de 30 jours à partir du 21 décembre (10 h UTC) : fin le 20 janvier.
        OffsetDateTime deadline = NOW.plusDays(30);
        assertEquals(0, CertificateRules.dueReminder(null, NOW), "professeur sans délai : rappel d'arrivée");
        assertEquals(0, CertificateRules.dueReminder(deadline, NOW));
        assertEquals(0, CertificateRules.dueReminder(deadline, NOW.plusDays(6)));
        assertEquals(7, CertificateRules.dueReminder(deadline, NOW.plusDays(7)));
        assertEquals(7, CertificateRules.dueReminder(deadline, NOW.plusDays(13)));
        assertEquals(14, CertificateRules.dueReminder(deadline, NOW.plusDays(14)));
        assertEquals(21, CertificateRules.dueReminder(deadline, NOW.plusDays(26)));
        assertEquals(27, CertificateRules.dueReminder(deadline, NOW.plusDays(27)));
        assertEquals(29, CertificateRules.dueReminder(deadline, NOW.plusDays(29)));
        assertEquals(30, CertificateRules.dueReminder(deadline, deadline));
        assertEquals(30, CertificateRules.dueReminder(deadline, deadline.plusDays(10)));
        assertEquals(1, CertificateRules.daysLeft(deadline, NOW.plusDays(29)));
        assertEquals("2027-01-20", CertificateRules.deadlineDay(deadline));
        assertEquals(List.of(7, 14, 21, 27, 29), CertificateRules.REMINDER_DAYS);
    }

    // ---- Devenir professeur ----

    @Test
    void devenirProfesseurDemandeUnCertificatLinguaKlarB1EtLaMajorite() {
        Set<String> open = Set.of("de");
        Account learner = learner(false);
        CertificateRules.Application application = CertificateRules.checkApplication(learner,
                "  J’enseigne déjà l’allemand à des collégiens.  ", List.of("de", "de"), true, "B1", false, open);
        assertEquals("J’enseigne déjà l’allemand à des collégiens.", application.motivation());
        assertEquals(List.of("de"), application.languages());

        assertEquals(403, status(() -> CertificateRules.checkApplication(account("teacher", null), "Motif", List.of("de"),
                true, "B1", false, open)));
        assertEquals(403, status(() -> CertificateRules.checkApplication(learner(true), "Motif", List.of("de"), true,
                "B2", false, open)), "moins de 15 ans");
        assertEquals(409, status(() -> CertificateRules.checkApplication(learner, "Motif", List.of("de"), true, "A2",
                false, open)), "certificat A2");
        assertEquals(409, status(() -> CertificateRules.checkApplication(learner, "Motif", List.of("de"), true, null,
                false, open)), "sans certificat");
        assertEquals(409, status(() -> CertificateRules.checkApplication(learner, "Motif", List.of("de"), true, "B1",
                true, open)), "demande déjà à l'étude");
        assertEquals(400, status(() -> CertificateRules.checkApplication(learner, "Motif", List.of("de"), null, "B1",
                false, open)), "majorité non déclarée");
        assertEquals(400, status(() -> CertificateRules.checkApplication(learner, "Motif", List.of("de"), false, "B1",
                false, open)));
        assertEquals(400, status(() -> CertificateRules.checkApplication(learner, " ", List.of("de"), true, "B1",
                false, open)));
        assertEquals(400, status(() -> CertificateRules.checkApplication(learner, "x".repeat(2001), List.of("de"), true,
                "B1", false, open)));
        assertEquals(400, status(() -> CertificateRules.checkApplication(learner, "Motif", List.of(), true, "B1", false,
                open)));
        assertEquals(409, status(() -> CertificateRules.checkApplication(learner, "Motif", List.of("es"), true, "B1",
                false, open)), "langue pas encore ouverte");
        assertEquals(400, status(() -> CertificateRules.checkApplication(learner, "Motif", List.of("xx"), true, "B1",
                false, open)), "langue inconnue");
    }

    // ---- Annuaire ----

    private static TeacherFacts teacher(CertificateRules.Qualification qualification, List<String> levels) {
        return new TeacherFacts(UUID.randomUUID(), "Anna", null, "x".repeat(120), "active", false, NOW.minusDays(30),
                true, "self", List.of("de"), levels, 10, 48, 2, 0, null, null, NOW.minusDays(60), false, 0, 0, null,
                true, qualification);
    }

    @Test
    void lAnnuaireMontreLeCertificatEtLimiteLesNiveaux() {
        TeacherFacts certified = teacher(CertificateRules.qualification("teacher", "B1", null, false, null, NOW),
                List.of("A1", "A2", "B1", "B2"));
        assertEquals(List.of(), TeacherRequestRules.reasons(certified));
        var card = TeacherRequestRules.card(certified);
        assertEquals(List.of("A1", "A2"), card.levels());
        assertEquals(new DirectoryResource.DirectoryCertification("B1", "linguaklar"), card.certification());
        assertTrue(TeacherRequestRules.listedFor(certified, "de", "A2"));
        assertFalse(TeacherRequestRules.listedFor(certified, "de", "B1"), "niveau hors certificat");

        TeacherFacts grace = teacher(CertificateRules.qualification("teacher", null, null, false, NOW.plusDays(5), NOW),
                List.of("B2"));
        assertEquals(List.of(), TeacherRequestRules.reasons(grace));
        assertNull(TeacherRequestRules.card(grace).certification());
        assertEquals(List.of("B2"), TeacherRequestRules.card(grace).levels());

        TeacherFacts expired = teacher(CertificateRules.qualification("teacher", null, null, false, NOW.minusDays(1), NOW),
                List.of("A1"));
        assertEquals(List.of("not_certified"), TeacherRequestRules.reasons(expired));
        assertFalse(TeacherRequestRules.listedFor(expired, "de", null));
        TeacherFacts newcomer = teacher(CertificateRules.qualification("teacher", null, null, true, null, NOW),
                List.of("A1"));
        assertEquals(List.of("not_certified"), TeacherRequestRules.reasons(newcomer), "certificat encore à vérifier");
        assertEquals("not_certified", TeacherRequestRules.REASONS.get(TeacherRequestRules.REASONS.size() - 1));
    }

    // ---- Droits et courriel ----

    @Test
    void lesDroitsDesCertificatsSontAuSupraEtAuChefEtDelegables() {
        assertTrue(AdminRights.ALL.containsAll(List.of("certificates.verify", "certificates.grade")));
        Account admin = account("admin", null);
        assertFalse(AdminRights.can(admin, AdminRights.CERTIFICATES_VERIFY));
        assertFalse(AdminRights.can(admin, AdminRights.CERTIFICATES_GRADE));
        assertTrue(AdminRights.can(account("admin", AdminRights.CHIEF), AdminRights.CERTIFICATES_VERIFY));
        assertTrue(AdminRights.can(account("admin", AdminRights.SUPER), AdminRights.CERTIFICATES_GRADE));
        Account delegated = new Account(UUID.randomUUID(), "Délégué", "admin", null, "active", null, Set.of(), null,
                "admin@example.org", "", null, null, null, Set.of(), false, false, null,
                Map.of("certificates.grade", true));
        assertTrue(AdminRights.can(delegated, AdminRights.CERTIFICATES_GRADE));
        assertEquals("Vous n’avez pas le droit de vérifier les certificats de langue.",
                message(() -> AdminRights.require(admin, AdminRights.CERTIFICATES_VERIFY)));
        assertTrue(AdminRights.adjustable("teacher").stream().noneMatch(right -> right.startsWith("certificates")));
    }

    @Test
    void leCourrielDuCertificatMeneASaPagePublique() {
        Mailer.Message message = Mailer.compose(Mailer.Kind.CERTIFICATE_ISSUED,
                Map.of("level", "B1", "code", "LK-B1-7KQ4-M2XA"), APP);
        assertEquals("Votre certificat LinguaKlar B1 est délivré", message.subject());
        assertTrue(message.text().contains("LK-B1-7KQ4-M2XA"));
        assertTrue(message.html().contains(APP + "/certificat/LK-B1-7KQ4-M2XA"));
        assertTrue(Arrays.stream(Mailer.Kind.values()).anyMatch(kind -> kind.code.equals("certificate_issued")));
        assertTrue(Mailer.Kind.CERTIFICATE_ISSUED.code.matches("^[a-z_]{3,40}$"));
    }
}
