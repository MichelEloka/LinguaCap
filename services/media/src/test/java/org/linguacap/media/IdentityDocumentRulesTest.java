package org.linguacap.media;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import org.junit.jupiter.api.Test;

/**
 * Pièce d'identité d'un suiveur (EVO-102) : JPEG, PNG ou PDF de 5 Mo au plus, contrôlée par ses octets ; un PDF
 * tronqué (sans %%EOF) est refusé, un fichier qui ment sur son type aussi.
 */
class IdentityDocumentRulesTest {
    private static final byte[] JPEG = {(byte) 0xFF, (byte) 0xD8, (byte) 0xFF, (byte) 0xE0, 0, 16, 'J', 'F', 'I', 'F'};
    private static final byte[] PNG = {(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13};

    private static byte[] pdf(boolean complete) {
        String text = "%PDF-1.4\n%recette\n" + " ".repeat(2048) + (complete ? "\n%%EOF\n" : "\n");
        return text.getBytes(StandardCharsets.US_ASCII);
    }

    @Test
    void laReservationAccepteJpegPngEtPdfDeCinqMegaOctetsAuPlus() {
        assertNull(MediaRules.identityReservationRefusal("image/jpeg", 1));
        assertNull(MediaRules.identityReservationRefusal("image/png", MediaRules.IDENTITY_MAX_BYTES));
        assertNull(MediaRules.identityReservationRefusal("application/pdf", 2048));
        assertEquals("Une pièce d’identité pèse 5 Mo au plus.",
                MediaRules.identityReservationRefusal("application/pdf", MediaRules.IDENTITY_MAX_BYTES + 1));
        assertEquals("Une pièce d’identité pèse 5 Mo au plus.", MediaRules.identityReservationRefusal("image/png", 0));
        for (String refused : new String[] {"image/webp", "image/heic", "text/plain", null}) {
            assertEquals("Choisissez une photo JPEG ou PNG, ou un PDF, de votre pièce d’identité.",
                    MediaRules.identityReservationRefusal(refused, 2048), String.valueOf(refused));
        }
        assertEquals("jpg", MediaRules.identityExtension("image/jpeg"));
        assertEquals("png", MediaRules.identityExtension("image/png"));
        assertEquals("pdf", MediaRules.identityExtension("application/pdf"));
        assertNull(MediaRules.identityExtension("audio/mpeg"));
    }

    @Test
    void laPieceRecueEstControleeParSesOctets() {
        assertNull(MediaRules.identityRefusal("image/jpeg", JPEG.length, JPEG));
        assertNull(MediaRules.identityRefusal("image/png", PNG.length, PNG));
        byte[] pdf = pdf(true);
        assertNull(MediaRules.identityRefusal("application/pdf", pdf.length, pdf));

        assertEquals("La pièce reçue est vide.", MediaRules.identityRefusal("image/jpeg", 10, new byte[0]));
        assertEquals("La pièce reçue est vide.", MediaRules.identityRefusal("image/jpeg", 10, null));
        assertEquals("La pièce reçue ne correspond pas à celle annoncée : relancez l’envoi.",
                MediaRules.identityRefusal("image/jpeg", JPEG.length + 1, JPEG));
        assertTrue(MediaRules.identityRefusal("image/png", JPEG.length, JPEG).startsWith(
                "Le contenu du fichier ne correspond pas à son type"), "un JPEG annoncé PNG est refusé");
        assertTrue(MediaRules.identityRefusal("application/pdf", PNG.length, PNG).contains("document PDF"));
        byte[] truncated = pdf(false);
        assertEquals("Le PDF reçu est incomplet : relancez l’envoi.",
                MediaRules.identityRefusal("application/pdf", truncated.length, truncated));
        byte[] huge = Arrays.copyOf(JPEG, (int) MediaRules.IDENTITY_MAX_BYTES + 1);
        assertEquals("La pièce dépasse 5 Mo.", MediaRules.identityRefusal("image/jpeg", huge.length, huge));
        assertEquals("Choisissez une photo JPEG ou PNG, ou un PDF, de votre pièce d’identité.",
                MediaRules.identityRefusal("image/webp", JPEG.length, JPEG));
    }
}
