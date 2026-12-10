package org.linguacap.catalogue;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.ws.rs.WebApplicationException;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.linguacap.catalogue.LevelCertificates.Certificate;

/** Équivalences d'un niveau avec les certificats connus (EVO-019) : forme, longueurs, doublons, 12 au plus. */
class LevelCertificatesTest {
    private static final ObjectMapper STRICT = new ObjectMapper()
            .configure(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES, true);

    private static Certificate goethe(String name) {
        return new Certificate(name, "Goethe-Institut", "level", "");
    }

    private static String refusal(List<Certificate> entries) {
        WebApplicationException error = assertThrows(WebApplicationException.class, () -> LevelCertificates.normalize(entries));
        assertEquals(400, error.getResponse().getStatus());
        return String.valueOf(error.getResponse().getEntity());
    }

    @Test
    void unChampAbsentLaisseLaListeInchangeeEtUneListeVideLaVide() {
        assertNull(LevelCertificates.normalize(null), "absent : inchangé (import, déplacement d’un niveau)");
        assertEquals(List.of(), LevelCertificates.normalize(List.of()), "[] : liste vidée");
    }

    @Test
    void lesEntreesSontNettoyeesEtLaPorteeVautLevelParDefaut() {
        List<Certificate> normalized = LevelCertificates.normalize(List.of(
                new Certificate("  Goethe-Zertifikat   B1 ", " Goethe-Institut ", null, null),
                new Certificate("TestDaF", "TestDaF-Institut", "range", "Couvre les niveaux B2 à C1")));
        assertEquals(new Certificate("Goethe-Zertifikat B1", "Goethe-Institut", "level", "", "goethe"), normalized.get(0),
                "famille déduite de l’organisme quand le champ est absent");
        assertEquals("range", normalized.get(1).coverage());
        assertEquals("testdaf", normalized.get(1).format());
        assertEquals(normalized, LevelCertificates.read(LevelCertificates.write(normalized)), "aller-retour jsonb");
    }

    @Test
    void longueursPorteeEtLiensSontControles() {
        assertTrue(refusal(List.of(goethe("A"))).contains("intitulé"));
        assertTrue(refusal(List.of(goethe("x".repeat(81)))).contains("intitulé"));
        assertTrue(refusal(List.of(new Certificate("telc Deutsch B1", "t", "level", ""))).contains("organisme"));
        assertTrue(refusal(List.of(new Certificate("telc Deutsch B1", "telc", "level", "n".repeat(161)))).contains("précision"));
        assertTrue(refusal(List.of(new Certificate("telc Deutsch B1", "telc", "all", ""))).contains("Portée"));
        assertTrue(refusal(List.of(new Certificate("telc Deutsch B1", "telc", "level", "voir https://www.telc.net")))
                .contains("ni lien"));
        assertTrue(refusal(List.of(new Certificate("telc Deutsch B1", "telc.net", "level", ""))).contains("ni lien"));
        assertTrue(refusal(List.of(new Certificate("<b>telc</b>", "telc", "level", ""))).contains("ni lien"));
        assertTrue(refusal(java.util.Arrays.asList(goethe("Goethe-Zertifikat B1"), null)).contains("Complétez"));
    }

    @Test
    void unIntituleNeFigureQuUneFoisCasseIgnoree() {
        assertTrue(refusal(List.of(goethe("Goethe-Zertifikat B1"), goethe("goethe-zertifikat  b1"))).contains("deux fois"));
    }

    @Test
    void douzeEquivalencesAuPlus() {
        List<Certificate> twelve = new ArrayList<>();
        for (int index = 1; index <= 12; index++) twelve.add(goethe("Zertifikat " + index));
        assertEquals(12, LevelCertificates.normalize(twelve).size());
        List<Certificate> thirteen = new ArrayList<>(twelve);
        thirteen.add(goethe("Zertifikat 13"));
        assertTrue(refusal(thirteen).contains("12 équivalences au plus"));
        List<Certificate> long12 = new ArrayList<>();
        for (int index = 1; index <= 12; index++) {
            long12.add(new Certificate("Zertifikat " + index + " " + "x".repeat(60), "y".repeat(80), "level", "z".repeat(160)));
        }
        assertTrue(refusal(long12).contains("trop longue"), "4 Ko au plus, comme la contrainte de la base");
    }

    @Test
    void laListeLueToléreUneEntreeIllisible() {
        assertEquals(List.of(new Certificate("telc Deutsch A1", "telc", "level", "")),
                LevelCertificates.read("[{\"name\":\"telc Deutsch A1\",\"issuer\":\"telc\"},42,{\"issuer\":\"sans nom\"}]"));
        assertEquals(List.of(), LevelCertificates.read(null));
    }

    @Test
    void leReglageDUnNiveauSeLitEnLectureStricteAvecOuSansEquivalences() throws Exception {
        AuthoringResource.LevelChange without = STRICT.readValue("{\"title\":\"Niveau B1\",\"position\":3}",
                AuthoringResource.LevelChange.class);
        assertNull(without.certificates(), "champ absent : null, liste inchangée");
        AuthoringResource.LevelChange with = STRICT.readValue("{\"title\":\"Niveau B1\",\"certificates\":[{\"name\":"
                + "\"telc Deutsch B1\",\"issuer\":\"telc\",\"coverage\":\"level\",\"note\":\"\"}]}",
                AuthoringResource.LevelChange.class);
        assertEquals(1, with.certificates().size());
    }

    @Test
    void laFamilleDExamensBlancsEstFacultativeEtControlee() throws Exception {
        List<Certificate> normalized = LevelCertificates.normalize(List.of(
                new Certificate("ÖSD Zertifikat B1", "ÖSD", "level", "", null),
                new Certificate("telc Deutsch B1", "telc", "level", "", ""),
                new Certificate("Zertifikat Deutsch für den Beruf", "Autre organisme", "level", "", null),
                new Certificate("Goethe-Zertifikat B1", "Goethe-Institut", "level", "", " telc ")));
        assertEquals(java.util.Arrays.asList("osd", null, null, "telc"),
                normalized.stream().map(Certificate::format).toList(), "déduite, vide = aucune, inconnue, choisie");
        assertTrue(refusal(List.of(new Certificate("telc Deutsch B1", "telc", "level", "", "Telc B1"))).contains("Famille"));
        String written = LevelCertificates.write(normalized);
        assertTrue(written.contains("\"format\":\"osd\""));
        assertTrue(!written.contains("\"format\":null"), "champ absent quand aucune famille");
        assertEquals(normalized, LevelCertificates.read(written), "aller-retour jsonb");
        assertEquals(List.of(new Certificate("telc Deutsch A1", "telc", "level", "", null)),
                LevelCertificates.read("[{\"name\":\"telc Deutsch A1\",\"issuer\":\"telc\",\"format\":\"Telc!\"}]"),
                "famille illisible ignorée à la lecture");
        AuthoringResource.LevelChange with = STRICT.readValue("{\"title\":\"Niveau B1\",\"certificates\":[{\"name\":"
                + "\"telc Deutsch B1\",\"issuer\":\"telc\",\"coverage\":\"level\",\"note\":\"\",\"format\":\"telc\"}]}",
                AuthoringResource.LevelChange.class);
        assertEquals("telc", with.certificates().get(0).format(), "l’éditeur peut envoyer la famille (contrat 1.16.0)");
    }
}
