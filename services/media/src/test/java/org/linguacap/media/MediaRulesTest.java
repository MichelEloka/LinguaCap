package org.linguacap.media;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.Test;

class MediaRulesTest {
    private static byte[] bytes(int... values) {
        byte[] head = new byte[16];
        for (int index = 0; index < values.length; index++) head[index] = (byte) values[index];
        return head;
    }

    private static byte[] riff(String format) {
        byte[] head = new byte[16];
        System.arraycopy("RIFF".getBytes(StandardCharsets.US_ASCII), 0, head, 0, 4);
        System.arraycopy(format.getBytes(StandardCharsets.US_ASCII), 0, head, 8, 4);
        return head;
    }

    @Test
    void leTypeReelEstLuDansLesPremiersOctets() {
        assertEquals("image/jpeg", MediaRules.detect(bytes(0xFF, 0xD8, 0xFF, 0xE0)));
        assertEquals("image/png", MediaRules.detect(bytes(0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A)));
        assertEquals("image/webp", MediaRules.detect(riff("WEBP")));
        assertEquals("audio/wav", MediaRules.detect(riff("WAVE")));
        assertEquals("audio/mpeg", MediaRules.detect(bytes('I', 'D', '3', 4)));
        assertEquals("audio/mpeg", MediaRules.detect(bytes(0xFF, 0xFB, 0x90, 0x64)));
        assertNull(MediaRules.detect("<html><body>".getBytes(StandardCharsets.US_ASCII)));
        assertNull(MediaRules.detect(riff("AVI ")));
        assertNull(MediaRules.detect(new byte[2]));
    }

    @Test
    void unFichierConformeEstAccepte() {
        assertNull(MediaRules.refusal("image/png", 2048, 2048, bytes(0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A)));
        assertNull(MediaRules.refusal("audio/wav", 15L * 1024 * 1024, 15L * 1024 * 1024, riff("WAVE")));
    }

    @Test
    void unFichierNonConformeEstRefuseAvecSaRaison() {
        String disguised = MediaRules.refusal("image/jpeg", 120, 120, "<script>alert</script>".getBytes(StandardCharsets.US_ASCII));
        assertTrue(disguised.contains("image JPEG"), disguised);
        assertTrue(MediaRules.refusal("image/png", 6L * 1024 * 1024, 6L * 1024 * 1024,
                bytes(0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A)).contains("5 Mo"));
        assertTrue(MediaRules.refusal("audio/mpeg", 100, 40, bytes('I', 'D', '3')).contains("annoncé"));
        assertTrue(MediaRules.refusal("audio/mpeg", 100, 0, bytes()).contains("vide"));
        assertTrue(MediaRules.refusal("video/mp4", 100, 100, bytes()).contains("pas accepté"));
    }

    @Test
    void lesEnregistrementsDuNavigateurSontReconnus() {
        assertEquals("audio/webm", MediaRules.detect(bytes(0x1A, 0x45, 0xDF, 0xA3)));
        assertEquals("audio/ogg", MediaRules.detect(bytes('O', 'g', 'g', 'S')));
        assertEquals("audio/mp4", MediaRules.detect(bytes(0, 0, 0, 0x20, 'f', 't', 'y', 'p')));
        assertNull(MediaRules.productionRefusal("audio/webm", 4000, 4000, bytes(0x1A, 0x45, 0xDF, 0xA3)));
        assertTrue(MediaRules.productionRefusal("audio/webm", 4000, 4000, bytes(0xFF, 0xD8, 0xFF)).contains("audio"));
        assertTrue(MediaRules.productionRefusal("video/webm", 4000, 4000, bytes()).contains("pas accepté"));
        assertTrue(MediaRules.productionRefusal("audio/ogg", 26L * 1024 * 1024, 26L * 1024 * 1024, bytes('O', 'g', 'g', 'S')).contains("25 Mo"));
    }

    @Test
    void unPdfEstReconnuSansEtreAccepteDansLaMediathequeNiCommeEnregistrement() {
        byte[] pdf = "%PDF-1.7\n%âãÏÓ\n".getBytes(StandardCharsets.ISO_8859_1);
        assertEquals("application/pdf", MediaRules.detect(pdf));
        assertNull(MediaRules.detect("%PDF".getBytes(StandardCharsets.US_ASCII)));
        assertTrue(MediaRules.refusal("application/pdf", 100, 100, pdf).contains("pas accepté"));
        assertTrue(MediaRules.refusal("image/png", 100, 100, pdf).contains("image PNG"));
        assertTrue(MediaRules.productionRefusal("audio/mpeg", 100, 100, pdf).contains("audio"));
        assertEquals("document PDF", MediaRules.resourceLabel("application/pdf"));
        assertEquals("son M4A", MediaRules.resourceLabel("audio/mp4"));
        assertEquals("image WebP", MediaRules.resourceLabel("image/webp"));
    }

    @Test
    void lIdentifiantEstTireDuTitre() {
        assertEquals("tasse-de-cafe-a-berlin", MediaRules.slug("Tasse de café à Berlin !"));
        assertEquals("media", MediaRules.slug("  ¿¿  "));
        assertEquals("media-uploads", MediaRules.slug("Uploads"));
        assertEquals("media-profile-photo", MediaRules.slug("Profile photo"));
        assertEquals("media-resource-files", MediaRules.slug("Resource files"));
        assertTrue(MediaRules.slug("x".repeat(80)).length() <= 48);
    }

    @Test
    void unePhotoDeProfilEstUnJpegOuUnPngDe512KoAuPlus() {
        assertNull(MediaRules.photoReservationRefusal("image/jpeg", 40_000));
        assertNull(MediaRules.photoReservationRefusal("image/png", 512 * 1024));
        assertEquals("jpg", MediaRules.photoExtension("image/jpeg"));
        assertEquals("png", MediaRules.photoExtension("image/png"));
        assertNull(MediaRules.photoExtension("image/webp"));
        assertTrue(MediaRules.photoReservationRefusal("image/webp", 40_000).contains("JPEG ou PNG"));
        assertTrue(MediaRules.photoReservationRefusal("image/svg+xml", 400).contains("JPEG ou PNG"));
        assertTrue(MediaRules.photoReservationRefusal(null, 400).contains("JPEG ou PNG"));
        assertTrue(MediaRules.photoReservationRefusal("image/png", 512 * 1024 + 1).contains("512 Ko"));
        assertTrue(MediaRules.photoReservationRefusal("image/png", 0).contains("512 Ko"));
    }

    @Test
    void laPhotoRecueEstControleeParSesOctets() {
        byte[] jpeg = bytes(0xFF, 0xD8, 0xFF, 0xE0);
        assertNull(MediaRules.photoRefusal("image/jpeg", 16, jpeg));
        assertTrue(MediaRules.photoRefusal("image/png", 16, jpeg).contains("image PNG"));
        byte[] svg = "<svg onload=alert(1)>".getBytes(StandardCharsets.US_ASCII);
        assertTrue(MediaRules.photoRefusal("image/jpeg", svg.length, svg).contains("image JPEG"));
        assertTrue(MediaRules.photoRefusal("image/jpeg", 20, jpeg).contains("annoncée"));
        assertTrue(MediaRules.photoRefusal("image/jpeg", 0, new byte[0]).contains("vide"));
        assertTrue(MediaRules.photoRefusal("image/jpeg", 0, null).contains("vide"));
        byte[] large = new byte[512 * 1024 + 1];
        large[0] = (byte) 0xFF;
        large[1] = (byte) 0xD8;
        large[2] = (byte) 0xFF;
        assertTrue(MediaRules.photoRefusal("image/jpeg", large.length, large).contains("512 Ko"));
        assertTrue(MediaRules.photoRefusal("image/gif", 16, jpeg).contains("JPEG ou PNG"));
    }
}
