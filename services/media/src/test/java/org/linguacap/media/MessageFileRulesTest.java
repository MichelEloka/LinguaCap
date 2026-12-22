package org.linguacap.media;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import org.junit.jupiter.api.Test;

/**
 * Pièces jointes de la messagerie (EVO-129) : types acceptés (alias des navigateurs), 10 Mo au plus, nom affiché sans
 * chemin ni caractère de contrôle, type réel reconnu dans les octets (images, PDF complet, sons, Office ouvert,
 * OpenDocument, anciens Office, texte), jamais le seul type annoncé.
 */
class MessageFileRulesTest {
    private static final byte[] PNG = {(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13};
    private static final byte[] PDF = "%PDF-1.7\n1 0 obj".getBytes(StandardCharsets.US_ASCII);
    private static final byte[] PDF_END = "trailer\n%%EOF\n".getBytes(StandardCharsets.US_ASCII);

    private static byte[] zip(String firstEntry, String content) {
        byte[] head = new byte[200];
        head[0] = 'P';
        head[1] = 'K';
        head[2] = 3;
        head[3] = 4;
        byte[] name = firstEntry.getBytes(StandardCharsets.ISO_8859_1);
        System.arraycopy(name, 0, head, 30, name.length);
        byte[] body = content.getBytes(StandardCharsets.ISO_8859_1);
        System.arraycopy(body, 0, head, 30 + name.length, body.length);
        return head;
    }

    @Test
    void typesAcceptésEtTaille() {
        assertEquals("image/jpeg", MessageFileRules.mime("image/jpg"));
        assertEquals("audio/mp4", MessageFileRules.mime("audio/x-m4a"));
        assertEquals("text/plain", MessageFileRules.mime("text/csv; charset=utf-8"));
        assertNull(MessageFileRules.mime("application/x-msdownload"));
        assertNull(MessageFileRules.mime("text/html"));
        assertEquals("document", MessageFileRules.kind(MessageFileRules.mime("application/vnd.oasis.opendocument.text")));
        assertNull(MessageFileRules.reservationRefusal("image/png", 1024));
        assertEquals("Un fichier joint pèse 10 Mo au plus.", MessageFileRules.reservationRefusal("application/pdf", MessageFileRules.MAX_BYTES + 1));
        assertNotNull(MessageFileRules.reservationRefusal("video/mp4", 1024));
    }

    @Test
    void nomAffiché() {
        assertEquals("tableau.png", MessageFileRules.fileName("C:\\Users\\nora\\tableau.png", "image/png"));
        assertEquals("cours de mardi.pdf", MessageFileRules.fileName("cours\u0000 de \u202Emardi.pdf", "application/pdf"));
        assertEquals("Fichier joint.pdf", MessageFileRules.fileName("  ", "application/pdf"));
        String longName = MessageFileRules.fileName("a".repeat(300) + ".pdf", "application/pdf");
        assertEquals(120, longName.length());
        assertEquals(true, longName.endsWith(".pdf"));
    }

    @Test
    void typeRéelLuDansLesOctets() {
        assertEquals("image/png", MessageFileRules.detect(PNG));
        assertEquals("image/gif", MessageFileRules.detect("GIF89a....".getBytes(StandardCharsets.US_ASCII)));
        assertEquals("application/pdf", MessageFileRules.detect(PDF));
        assertEquals("ooxml", MessageFileRules.detect(zip("[Content_Types].xml", "<?xml")));
        assertEquals("application/vnd.oasis.opendocument.text",
                MessageFileRules.detect(zip("mimetype", "application/vnd.oasis.opendocument.textPK")));
        assertNull(MessageFileRules.detect(zip("script.js", "alert(1)")), "Archive quelconque refusée");
        byte[] ole = Arrays.copyOf(new byte[] {(byte) 0xD0, (byte) 0xCF, 0x11, (byte) 0xE0, (byte) 0xA1, (byte) 0xB1, 0x1A, (byte) 0xE1}, 16);
        assertEquals("ole", MessageFileRules.detect(ole));
        assertEquals("text/plain", MessageFileRules.detect("Liste de vocabulaire\nder Hund\n".getBytes(StandardCharsets.UTF_8)));
        assertNull(MessageFileRules.detect(new byte[] {'M', 'Z', 0, 0, 3, 0}), "Exécutable refusé");
    }

    @Test
    void refusDUnFichierQuiNeCorrespondPasÀSonType() {
        assertNull(MessageFileRules.refusal("image/png", PNG.length, PNG.length, PNG, null));
        assertEquals("Le contenu du fichier ne correspond pas à son type : choisissez un autre fichier.",
                MessageFileRules.refusal("image/png", 20, 20, "pas une image".getBytes(StandardCharsets.UTF_8), null));
        assertNull(MessageFileRules.refusal("application/pdf", 100, 100, PDF, PDF_END));
        assertEquals("Ce PDF est incomplet ou endommagé : choisissez un autre fichier.",
                MessageFileRules.refusal("application/pdf", 100, 100, PDF, "sans fin".getBytes(StandardCharsets.US_ASCII)));
        assertNull(MessageFileRules.refusal("application/vnd.openxmlformats-officedocument.wordprocessingml.document", 200, 200,
                zip("[Content_Types].xml", "<?xml"), null));
        assertEquals("Le fichier reçu ne correspond pas au fichier annoncé : relancez l’envoi.",
                MessageFileRules.refusal("image/png", 10, 12, PNG, null));
        assertEquals("Un fichier joint pèse 10 Mo au plus.",
                MessageFileRules.refusal("image/png", MessageFileRules.MAX_BYTES + 1, MessageFileRules.MAX_BYTES + 1, PNG, null));
    }
}
