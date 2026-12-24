package org.linguacap.catalogue;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.ws.rs.WebApplicationException;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.linguacap.catalogue.LanguageResource.Language;
import org.linguacap.catalogue.LanguageResource.LanguageLevel;
import org.linguacap.catalogue.LevelCertificates.Certificate;
import org.linguacap.catalogue.TrackResource.TrackSummary;
import org.linguacap.catalogue.VersionDocument.ExamPart;
import org.linguacap.catalogue.VersionDocument.ExamVariant;

/**
 * Banque d'examens de passage (EVO-017) et équivalences des niveaux (EVO-019) contre une vraie base (toutes les
 * migrations appliquées), dans une transaction annulée à la fin. Garantie contre les fuites : une banque publiée
 * n'apparaît ni dans GET /tracks (quel que soit le genre demandé), ni dans les langues (connectées et publiques), ni
 * dans les niveaux ; elle n'a ni module, ni activité, ni leçon, ni question, ni support d'activité (rien à servir par la
 * bibliothèque, les leçons, les corrigés, les missions ou l'espace exercices) ; les routes internes de parcours la
 * refusent (404) ; seules les deux routes internes des examens servent ses sujets. Lancé seulement si
 * LINGUACAP_TEST_JDBC_URL désigne une base jetable ; jamais la base de la pile locale.
 */
@EnabledIfEnvironmentVariable(named = "LINGUACAP_TEST_JDBC_URL", matches = "jdbc:postgresql://.+")
class ExamBankDatabaseTest {
    /** Cours A1 publié de démonstration (migration 20261122000100_catalogue_tracks.sql). */
    private static final UUID A1_COURSE = UUID.fromString("a1000000-0000-4000-8000-000000000001");
    private static final UUID EDITOR = UUID.fromString("9e8d7c6b-5a49-4382-8716-a5b4c3d2e1f0");
    private static final ObjectMapper JSON = new ObjectMapper();

    private Connection connection;
    private AuthoringStore store;

    @BeforeEach
    void open() throws SQLException {
        connection = DriverManager.getConnection(System.getenv("LINGUACAP_TEST_JDBC_URL"));
        connection.setAutoCommit(false);
        store = new AuthoringStore();
        store.json = JSON;
    }

    @AfterEach
    void close() throws SQLException {
        connection.rollback();
        connection.close();
    }

    /** Tout ce qu'un élève, un professeur ou la vitrine peuvent lister. */
    private record Visible(List<TrackSummary> courses, List<TrackSummary> practice, List<TrackSummary> certification,
                           List<Language> languages, Object publicLanguages, List<CatalogueResource.Level> levels) {}

    private Visible visible() throws SQLException {
        List<Language> languages = LanguageResource.read(connection);
        return new Visible(TrackResource.tracks(connection, "course"), TrackResource.tracks(connection, "practice"),
                TrackResource.tracks(connection, "certification"), languages, PublicCatalogueResource.published(languages),
                CatalogueResource.levels(connection, false));
    }

    private UUID examBank(String levelId, List<ExamVariant> variants) throws SQLException {
        UUID id = store.createDraft(connection, levelId, VersionDocument.EXAM, null, EDITOR);
        store.save(connection, id, null, null, List.of(), List.of(), variants);
        return id;
    }

    private int count(String table, UUID versionId) throws SQLException {
        try (var query = connection.prepareStatement("select count(*) from " + table + " where version_id = ?")) {
            query.setObject(1, versionId);
            try (var rows = query.executeQuery()) {
                rows.next();
                return rows.getInt(1);
            }
        }
    }

    private static int status(Executable action) {
        return assertThrows(WebApplicationException.class, action::run).getResponse().getStatus();
    }

    interface Executable {
        void run() throws Exception;
    }

    private static LanguageLevel level(List<Language> languages, String code) {
        return languages.stream().filter(language -> language.id().equals("de")).findFirst().orElseThrow().levels().stream()
                .filter(level -> level.code().equals(code)).findFirst().orElseThrow();
    }

    @Test
    void uneBanqueDExamensPublieeNeFuitPasHorsDesRoutesDesExamens() throws Exception {
        Visible before = visible();
        UUID exam = examBank("a1", ExamBanks.bank(1, 2, 3));
        VersionDocument draft = store.document(connection, exam);
        assertEquals(VersionDocument.EXAM, draft.kind());
        assertEquals(VersionDocument.EXAM_SETTINGS, draft.settings(), "réglages facultatifs : valeurs par défaut");
        assertEquals(ExamBanks.bank(1, 2, 3), draft.variants(), "sujets relus tels qu’enregistrés");
        assertTrue(draft.modules().isEmpty() && draft.assessments().isEmpty() && draft.diagnostic() == null);
        VersionDocument.Checks checks = VersionDocument.check(draft.kind(), draft.settings(), draft.diagnostic(),
                draft.modules(), draft.assessments(), draft.variants());
        assertTrue(checks.publishable(), checks.issues()::toString);
        assertEquals(List.of(), store.changedVariants(connection, exam));
        assertEquals("published", store.publish(connection, exam, List.of()).version().status());

        assertEquals(before, visible(), "GET /tracks (cours, practice, certification), /languages, /public/languages et"
                + " /levels inchangés");
        assertTrue(TrackResource.tracks(connection, VersionDocument.EXAM).isEmpty(), "jamais listée comme un parcours");
        assertEquals(A1_COURSE, level(visible().languages(), "A1").trackVersionId(), "A1 garde la version de son cours");
        for (String table : List.of("catalogue.modules", "catalogue.activities", "catalogue.lessons",
                "catalogue.media_placements", "catalogue.version_assessments")) {
            assertEquals(0, count(table, exam), table + " : rien à servir pour une banque d’examens");
        }
        assertEquals(3, count("catalogue.exam_variants", exam));
        assertEquals(404, status(() -> TrackResource.track(connection, JSON, exam)),
                "les routes internes de parcours (structure, activité, vocabulaire, diagnostic, évaluation) la refusent");

        AuthoringStore.LevelView a1 = store.levels(connection).stream().filter(level -> level.id().equals("a1")).findFirst()
                .orElseThrow();
        assertEquals(List.of("course", "exam"), a1.versions().stream().map(AuthoringStore.VersionSummary::kind).toList(),
                "l’éditeur voit la banque après le cours");

        TrackResource.ExamBank bank = TrackResource.exams(connection, JSON, "de", "a1");
        assertEquals(exam, bank.versionId());
        assertEquals("A1", bank.levelCode());
        assertEquals(List.of(1, 2, 3), bank.variants().stream().map(TrackResource.ExamVariantSummary::number).toList());
        assertEquals(List.of("a1-1", "a1-2", "a1-3"), bank.variants().stream().map(TrackResource.ExamVariantSummary::key).toList());
        assertEquals("Sujet B", bank.variants().get(1).label());
        assertEquals(65, bank.variants().get(0).writtenMinutes(), "Lesen, Hören et Schreiben");
        assertEquals(15, bank.variants().get(0).oralMinutes(), "Sprechen");
        assertFalse(JSON.valueToTree(bank).toString().contains("correct"), "la structure ne porte aucun contenu");
        assertEquals(bank, TrackResource.exams(connection, JSON, null, "A1"), "niveau par code, langue facultative");
        assertEquals(404, status(() -> TrackResource.exams(connection, JSON, "de", "a2")), "A2 n’a pas de banque : repli");
        assertEquals(404, status(() -> TrackResource.exams(connection, JSON, "en", "a1")));

        TrackResource.ExamVariantDefinition two = TrackResource.examVariant(connection, JSON, exam, 2);
        assertEquals("final", two.kind());
        assertEquals("a1-2", two.key());
        assertEquals("Sujet B", two.label());
        assertEquals(60, two.passPercent());
        assertEquals(List.of("lesen", "hoeren", "schreiben", "sprechen"),
                two.sections().stream().map(VersionDocument.PracticeSection::section).toList());
        List<String> order = new ArrayList<>();
        for (JsonNode part : two.parts()) order.add(part.path("section").asText() + "-" + part.path("teil").asInt());
        assertEquals(List.of("lesen-1", "lesen-2", "hoeren-1", "schreiben-1", "sprechen-1"), order);
        assertTrue(two.parts().get(0).path("questions").get(0).path("options").get(0).path("correct").asBoolean(),
                "le sujet servi à Évaluations porte son corrigé (retiré pour l’élève)");
        assertEquals("hidden", two.parts().get(2).path("placements").get(0).path("transcriptVisibility").asText());
        assertEquals(404, status(() -> TrackResource.examVariant(connection, JSON, exam, 4)));
        assertEquals(404, status(() -> TrackResource.examVariant(connection, JSON, A1_COURSE, 1)), "un cours n’a pas de sujet");
    }

    @Test
    void uneBanqueDExamensAccompagneUnCoursPublie() throws Exception {
        UUID exam = examBank("b2", ExamBanks.bank(1, 2, 3));
        assertEquals(409, status(() -> store.publish(connection, exam, List.of())), "B2 n’a pas de cours publié");
        assertEquals(404, status(() -> TrackResource.exams(connection, JSON, "de", "b2")), "un brouillon n’est jamais servi");
        assertEquals(404, status(() -> TrackResource.examVariant(connection, JSON, exam, 1)));
    }

    @Test
    void unNumeroDeSujetPublieNeChangeJamaisDeContenu() throws Exception {
        UUID first = examBank("a1", ExamBanks.bank(1, 2, 3));
        store.publish(connection, first, List.of());

        var savepoint = connection.setSavepoint();
        SQLException frozen = assertThrows(SQLException.class, () -> {
            try (var update = connection.prepareStatement(
                    "update catalogue.exam_variants set title = 'Autre' where version_id = ? and number = 1")) {
                update.setObject(1, first);
                update.executeUpdate();
            }
        });
        assertEquals("P0001", frozen.getSQLState(), "les sujets d’une version publiée sont figés");
        connection.rollback(savepoint);

        UUID second = store.createDraft(connection, "a1", null, first, EDITOR);
        assertEquals(VersionDocument.EXAM, store.document(connection, second).kind(), "une copie garde le genre");
        assertEquals(ExamBanks.bank(1, 2, 3), store.document(connection, second).variants(), "la copie reprend les sujets");
        ExamVariant changed = ExamBanks.variant(2);
        List<ExamPart> parts = new ArrayList<>(changed.parts());
        ExamPart lesen = parts.get(0);
        parts.set(0, new ExamPart(lesen.id(), lesen.section(), lesen.teil(), lesen.maxPoints(), lesen.competence(),
                lesen.mode(), lesen.title(), "Une autre consigne.", lesen.questions(), lesen.criteria(), lesen.placements()));
        List<ExamVariant> renewed = List.of(ExamBanks.variant(1), new ExamVariant(2, changed.title(), changed.description(),
                changed.sections(), parts), ExamBanks.variant(3));
        store.save(connection, second, null, null, List.of(), List.of(), renewed);
        assertEquals(List.of(2), store.changedVariants(connection, second));
        assertEquals(409, status(() -> store.publish(connection, second, List.of())), "le sujet 2 a déjà été publié autrement");

        // EVO-128 : la consigne allemande ajoutée à une partie ne fait pas un autre sujet.
        ExamVariant one = ExamBanks.variant(1);
        List<ExamPart> bilingual = new ArrayList<>(one.parts());
        ExamPart lead = bilingual.get(0);
        bilingual.set(0, new ExamPart(lead.id(), lead.section(), lead.teil(), lead.maxPoints(), lead.competence(),
                lead.mode(), lead.title(), lead.instructions(), lead.questions(), lead.criteria(), lead.placements(),
                lead.skill(), lead.sharedOptions(), "Lesen Sie die Texte."));
        store.save(connection, second, null, null, List.of(), List.of(), List.of(new ExamVariant(1, one.title(),
                one.description(), one.sections(), bilingual), ExamBanks.variant(2), ExamBanks.variant(3)));
        assertEquals(List.of(), store.changedVariants(connection, second), "consigne allemande ajoutée : même sujet");

        store.save(connection, second, null, null, List.of(), List.of(), List.of(ExamBanks.variant(1),
                new ExamVariant(4, changed.title(), changed.description(), changed.sections(), parts), ExamBanks.variant(3)));
        assertEquals(List.of(), store.changedVariants(connection, second), "un sujet renouvelé prend un nouveau numéro");
        store.publish(connection, second, List.of());
        assertEquals("retired", store.document(connection, first).status());
        assertEquals(List.of(1, 3, 4), TrackResource.exams(connection, JSON, "de", "a1").variants().stream()
                .map(TrackResource.ExamVariantSummary::number).toList());
        assertEquals("Lisez le texte.", TrackResource.examVariant(connection, JSON, first, 2).parts().get(0)
                .path("instructions").asText(), "le sujet d’une tentative en cours reste lisible dans la banque retirée");
    }

    @Test
    void lesEquivalencesInitialesDeLAllemandSontServiesParLesLanguesEtLesNiveaux() throws Exception {
        List<Language> languages = LanguageResource.read(connection);
        for (String code : List.of("A1", "A2", "B1", "B2")) {
            List<Certificate> certificates = level(languages, code).certificates();
            assertEquals(List.of("Goethe-Institut", "telc", "ÖSD"),
                    certificates.stream().limit(3).map(Certificate::issuer).toList(), code);
            assertTrue(certificates.stream().limit(3).allMatch(certificate -> "level".equals(certificate.coverage())), code);
            assertTrue(certificates.stream().allMatch(certificate -> certificate.name().contains(code)
                    || "TestDaF".equals(certificate.name())), code);
        }
        assertEquals("Goethe-Zertifikat A1: Start Deutsch 1", level(languages, "A1").certificates().get(0).name());
        List<Certificate> b2 = level(languages, "B2").certificates();
        assertEquals(4, b2.size());
        assertEquals(new Certificate("TestDaF", "TestDaF-Institut", "range", b2.get(3).note(), "testdaf"), b2.get(3));
        for (String code : List.of("A1", "A2", "B1", "B2")) {
            assertEquals(List.of("goethe", "telc", "osd"), level(languages, code).certificates().stream().limit(3)
                    .map(Certificate::format).toList(), "famille d’examens blancs posée par 20261211000400 (" + code + ")");
        }
        assertTrue(languages.stream().flatMap(language -> language.levels().stream())
                .filter(level -> level.certificates().stream().anyMatch(certificate -> "TestDaF".equals(certificate.name())))
                .map(LanguageLevel::code).toList().equals(List.of("B2")), "TestDaF sur B2 seulement");
        assertEquals(level(languages, "A1").certificates(), PublicCatalogueResource.published(languages).get(0).levels().get(0)
                .certificates(), "GET /public/languages sert les mêmes équivalences");
        AuthoringStore.LevelView a1 = store.levels(connection).stream().filter(level -> level.id().equals("a1")).findFirst()
                .orElseThrow();
        assertEquals(level(languages, "A1").certificates(), a1.certificates(), "GET /catalogue/levels aussi");

        // Champ absent : la liste reste (import d'un niveau, déplacement) ; [] la vide ; une liste la remplace.
        store.updateLevel(connection, "a1", a1.title(), a1.description(), a1.position(), a1.prerequisiteLevelId(), null);
        assertEquals(a1.certificates(), level(LanguageResource.read(connection), "A1").certificates());
        List<Certificate> own = LevelCertificates.normalize(List.of(new Certificate("telc Deutsch A1 für Jugendliche",
                "telc", "level", "")));
        store.updateLevel(connection, "a1", a1.title(), a1.description(), a1.position(), a1.prerequisiteLevelId(), own);
        assertEquals(own, level(LanguageResource.read(connection), "A1").certificates());
        store.updateLevel(connection, "a1", a1.title(), a1.description(), 1, a1.prerequisiteLevelId(), null);
        assertEquals(own, level(LanguageResource.read(connection), "A1").certificates(), "déplacer un niveau ne l’efface pas");
        store.updateLevel(connection, "a1", a1.title(), a1.description(), a1.position(), a1.prerequisiteLevelId(), List.of());
        assertEquals(List.of(), level(LanguageResource.read(connection), "A1").certificates());

        var savepoint = connection.setSavepoint();
        SQLException tooMany = assertThrows(SQLException.class, () -> {
            try (var update = connection.prepareStatement("update catalogue.levels set certificates ="
                    + " (select jsonb_agg(jsonb_build_object('name', 'Zertifikat ' || n)) from generate_series(1, 13) n)"
                    + " where id = 'a1'")) {
                update.executeUpdate();
            }
        });
        assertEquals("23514", tooMany.getSQLState(), "la base refuse plus de 12 équivalences");
        connection.rollback(savepoint);
    }
}
