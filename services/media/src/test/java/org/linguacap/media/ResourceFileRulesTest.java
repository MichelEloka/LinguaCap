package org.linguacap.media;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Random;
import java.util.zip.CRC32;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;

/**
 * Fichiers des ressources du professeur (EVO-014) : formats et tailles, type réel lu dans les octets, fin d'un PDF,
 * quotas du professeur, réencodage des images (2 000 pixels, orientation, transparence, sans métadonnées) et
 * nettoyage du conteneur WebP.
 */
class ResourceFileRulesTest {
    private static final long MB = 1024 * 1024;
    private static final int RED = 0xD01818;
    private static final int BLUE = 0x1830D0;
    private static final String GPS = "GPS 48.8566N 2.3522E Pixel 7";

    private static byte[] head(int... values) {
        byte[] head = new byte[16];
        for (int index = 0; index < values.length; index++) head[index] = (byte) values[index];
        return head;
    }

    private static byte[] ascii(String text) {
        byte[] head = new byte[Math.max(16, text.length())];
        System.arraycopy(text.getBytes(StandardCharsets.ISO_8859_1), 0, head, 0, text.length());
        return head;
    }

    /** En-tête MP4 : taille de la boîte, « ftyp », marque. */
    private static byte[] mp4(String brand) {
        return ascii("\0\0\0 ftyp" + brand + "\0\0\0\0");
    }

    private static byte[] riff(String format) {
        return ascii("RIFF$\0\0\0" + format + "fmt ");
    }

    @Test
    void lesFormatsAcceptesSontLePdfLesImagesEtLesSonsAvecLeursAlias() {
        assertEquals("application/pdf", MediaRules.resourceMime("application/pdf"));
        assertEquals("application/pdf", MediaRules.resourceMime("Application/PDF; charset=binary"));
        assertEquals("image/jpeg", MediaRules.resourceMime("image/jpg"));
        assertEquals("audio/mp4", MediaRules.resourceMime("audio/x-m4a"));
        assertEquals("audio/mp4", MediaRules.resourceMime("audio/m4a"));
        assertEquals("audio/wav", MediaRules.resourceMime("audio/x-wav"));
        assertEquals("audio/mpeg", MediaRules.resourceMime("audio/mp3"));
        assertNull(MediaRules.resourceMime("application/msword"));
        assertNull(MediaRules.resourceMime("video/mp4"));
        assertNull(MediaRules.resourceMime("image/svg+xml"));
        assertNull(MediaRules.resourceMime("text/html"));
        assertNull(MediaRules.resourceMime(null));

        assertEquals("document", MediaRules.resourceKind("application/pdf"));
        assertEquals("image", MediaRules.resourceKind("image/webp"));
        assertEquals("audio", MediaRules.resourceKind("audio/mp4"));
        assertEquals("m4a", MediaRules.resourceExtension("audio/mp4"));
        assertEquals("pdf", MediaRules.resourceExtension("application/pdf"));
        assertEquals("jpg", MediaRules.resourceExtension("image/jpeg"));
    }

    @Test
    void laReservationBorneLaTailleSelonLeGenre() {
        assertNull(MediaRules.resourceReservationRefusal("application/pdf", 10 * MB));
        assertTrue(MediaRules.resourceReservationRefusal("application/pdf", 10 * MB + 1).contains("10 Mo"));
        assertNull(MediaRules.resourceReservationRefusal("image/png", 5 * MB));
        assertTrue(MediaRules.resourceReservationRefusal("image/webp", 5 * MB + 1).contains("5 Mo"));
        assertNull(MediaRules.resourceReservationRefusal("audio/x-m4a", 15 * MB));
        assertTrue(MediaRules.resourceReservationRefusal("audio/wav", 15 * MB + 1).contains("15 Mo"));
        assertTrue(MediaRules.resourceReservationRefusal("audio/mpeg", 0).contains("vide"));
        String word = MediaRules.resourceReservationRefusal(
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document", 4000);
        assertTrue(word.contains("PDF") && word.contains("M4A"), word);
    }

    @Test
    void leTypeReelDUnFichierDeRessourceEstLuDansSesOctets() {
        assertEquals("application/pdf", MediaRules.resourceDetect(ascii("%PDF-1.7\n%âãÏÓ")));
        assertEquals("audio/mp4", MediaRules.resourceDetect(mp4("M4A ")));
        assertEquals("audio/mp4", MediaRules.resourceDetect(mp4("mp42")));
        assertEquals("audio/mp4", MediaRules.resourceDetect(mp4("isom")));
        // Une photo HEIC d'un téléphone ou une vidéo 3GP partagent l'en-tête « ftyp » : ce ne sont pas des sons.
        assertNull(MediaRules.resourceDetect(mp4("heic")));
        assertNull(MediaRules.resourceDetect(mp4("3gp4")));
        assertNull(MediaRules.resourceDetect(mp4("qt  ")));
        assertEquals("audio/mpeg", MediaRules.resourceDetect(head('I', 'D', '3', 4)));
        assertEquals("audio/wav", MediaRules.resourceDetect(riff("WAVE")));
        assertEquals("image/webp", MediaRules.resourceDetect(riff("WEBP")));
        assertNull(MediaRules.resourceDetect(ascii("<!DOCTYPE html><script>")));
        assertNull(MediaRules.resourceDetect(ascii("PK\u0003\u0004word/")));
    }

    @Test
    void unDocumentOuUnSonDeguiseEstRefuseAvecSaRaison() {
        byte[] pdf = ascii("%PDF-1.4\n");
        assertNull(MediaRules.resourceRefusal("application/pdf", 9000, 9000, pdf, "application/pdf"));
        assertNull(MediaRules.resourceRefusal("audio/mp4", 9000, 9000, mp4("M4A "), "audio/x-m4a"));
        assertNull(MediaRules.resourceRefusal("audio/mpeg", 9000, 9000, head('I', 'D', '3'), ""));

        String html = MediaRules.resourceRefusal("application/pdf", 9000, 9000, ascii("<html><body>"), "application/pdf");
        assertTrue(html.contains("document PDF attendu"), html);
        String renamed = MediaRules.resourceRefusal("audio/mpeg", 9000, 9000, pdf, "audio/mpeg");
        assertTrue(renamed.contains("son MP3 attendu"), renamed);
        String heic = MediaRules.resourceRefusal("audio/mp4", 9000, 9000, mp4("heic"), "audio/mp4");
        assertTrue(heic.contains("son M4A attendu"), heic);
        // Bon contenu envoyé avec un autre type : le navigateur du lecteur recevrait ce type.
        assertTrue(MediaRules.resourceRefusal("application/pdf", 9000, 9000, pdf, "image/png").contains("autre type"));
        assertTrue(MediaRules.resourceRefusal("application/pdf", 9000, 8000, pdf, "application/pdf").contains("annoncé"));
        assertTrue(MediaRules.resourceRefusal("application/pdf", 11 * MB, 11 * MB, pdf, "").contains("10 Mo"));
        assertTrue(MediaRules.resourceRefusal("application/pdf", 9000, 0, pdf, "").contains("vide"));
    }

    @Test
    void unPdfDoitSeTerminerParSonMarqueurDeFin() {
        assertTrue(MediaRules.pdfComplete("trailer\n<< /Root 1 0 R >>\nstartxref\n4321\n%%EOF\n".getBytes(StandardCharsets.US_ASCII)));
        assertTrue(MediaRules.pdfComplete("%%EOF".getBytes(StandardCharsets.US_ASCII)));
        assertFalse(MediaRules.pdfComplete("<script>alert(1)</script>".getBytes(StandardCharsets.US_ASCII)));
        assertFalse(MediaRules.pdfComplete("%%EO".getBytes(StandardCharsets.US_ASCII)));
        assertFalse(MediaRules.pdfComplete(new byte[0]));
        assertFalse(MediaRules.pdfComplete(null));
    }

    @Test
    void lOriginalDUneImageEstControleParSesOctets() {
        byte[] jpeg = head(0xFF, 0xD8, 0xFF, 0xE0);
        assertNull(MediaRules.resourceImageRefusal("image/jpeg", 16, jpeg));
        assertTrue(MediaRules.resourceImageRefusal("image/png", 16, jpeg).contains("image PNG"));
        byte[] svg = "<svg onload=alert(1)>".getBytes(StandardCharsets.US_ASCII);
        assertTrue(MediaRules.resourceImageRefusal("image/webp", svg.length, svg).contains("image WebP"));
        assertTrue(MediaRules.resourceImageRefusal("image/jpeg", 20, jpeg).contains("annoncée"));
        assertTrue(MediaRules.resourceImageRefusal("image/jpeg", 0, new byte[0]).contains("vide"));
        assertTrue(MediaRules.resourceImageRefusal("application/pdf", 16, jpeg).contains("JPEG, PNG ou WebP"));
    }

    @Test
    void lEspaceDuProfesseurEstBorne() {
        var empty = new MediaRules.ResourceUsage(0, 0, 0, 0, 0);
        assertNull(MediaRules.resourceQuotaRefusal(empty, 15 * MB));
        assertTrue(MediaRules.resourceQuotaRefusal(new MediaRules.ResourceUsage(3, 0, 20, 0, 23), 10)
                .contains("en attente"));
        assertTrue(MediaRules.resourceQuotaRefusal(new MediaRules.ResourceUsage(3, 0, 0, 0, 100), 10)
                .contains("24 heures"));
        assertTrue(MediaRules.resourceQuotaRefusal(new MediaRules.ResourceUsage(295, 0, 5, 0, 5), 10)
                .contains("300 fichiers"));
        assertNull(MediaRules.resourceQuotaRefusal(new MediaRules.ResourceUsage(299, 0, 0, 0, 5), 10));
        assertTrue(MediaRules.resourceQuotaRefusal(new MediaRules.ResourceUsage(40, 490 * MB, 1, 5 * MB, 2), 5 * MB + 1)
                .contains("500 Mo"));
        assertNull(MediaRules.resourceQuotaRefusal(new MediaRules.ResourceUsage(40, 490 * MB, 1, 5 * MB, 2), 5 * MB));
    }

    @Test
    void leNomPublieGardeSonTirageAleatoireEtPrendLExtensionDuType() {
        String name = ResourceFileStore.randomName("png");
        assertTrue(name.matches("[a-f0-9]{32}\\.png"), name);
        assertEquals(name.replace(".png", ".jpg"), ResourceFileStore.withExtension(name, "image/jpeg"));
        assertFalse(ResourceFileStore.randomName("pdf").equals(ResourceFileStore.randomName("pdf")));
    }

    // ----- Réencodage des images -----

    private static BufferedImage halves(int width, int height, int type) {
        BufferedImage image = new BufferedImage(width, height, type);
        for (int y = 0; y < height; y++) {
            for (int x = 0; x < width; x++) image.setRGB(x, y, 0xFF000000 | (x < width / 2 ? RED : BLUE));
        }
        return image;
    }

    private static byte[] write(BufferedImage image, String format) throws IOException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        assertTrue(ImageIO.write(image, format, bytes));
        return bytes.toByteArray();
    }

    /** Bloc EXIF (TIFF gros-boutiste) : orientation, pointeur GPS et texte d'appareil. */
    private static byte[] tiff(int orientation) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.writeBytes(new byte[] {'M', 'M', 0, 42, 0, 0, 0, 8, 0, 2});
        out.writeBytes(new byte[] {0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, (byte) orientation, 0, 0});
        out.writeBytes(new byte[] {(byte) 0x88, 0x25, 0, 4, 0, 0, 0, 1, 0, 0, 0, 38});
        out.writeBytes(new byte[] {0, 0, 0, 0});
        out.writeBytes(GPS.getBytes(StandardCharsets.US_ASCII));
        return out.toByteArray();
    }

    private static byte[] jpegWithExif(BufferedImage image, int orientation) throws IOException {
        byte[] jpeg = write(image, "jpeg");
        int app0 = 4 + ((jpeg[4] & 0xFF) << 8 | jpeg[5] & 0xFF);
        byte[] payload = tiff(orientation);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(jpeg, 0, app0);
        int length = 2 + 6 + payload.length;
        out.writeBytes(new byte[] {(byte) 0xFF, (byte) 0xE1, (byte) (length >> 8), (byte) length, 'E', 'x', 'i', 'f', 0, 0});
        out.writeBytes(payload);
        out.write(jpeg, app0, jpeg.length - app0);
        return out.toByteArray();
    }

    /** PNG avec des blocs ajoutés après IHDR (eXIf, tEXt d'auteur). */
    private static byte[] pngWith(byte[] png, String type, byte[] payload) {
        int afterHeader = 8 + 25;
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(png, 0, afterHeader);
        int length = payload.length;
        out.writeBytes(new byte[] {(byte) (length >> 24), (byte) (length >> 16), (byte) (length >> 8), (byte) length});
        byte[] typed = new byte[4 + length];
        System.arraycopy(type.getBytes(StandardCharsets.US_ASCII), 0, typed, 0, 4);
        System.arraycopy(payload, 0, typed, 4, length);
        CRC32 crc = new CRC32();
        crc.update(typed);
        out.writeBytes(typed);
        long value = crc.getValue();
        out.writeBytes(new byte[] {(byte) (value >> 24), (byte) (value >> 16), (byte) (value >> 8), (byte) value});
        out.write(png, afterHeader, png.length - afterHeader);
        return out.toByteArray();
    }

    private static List<String> pngChunks(byte[] png) {
        List<String> types = new ArrayList<>();
        int offset = 8;
        while (offset + 8 <= png.length) {
            int length = (png[offset] & 0xFF) << 24 | (png[offset + 1] & 0xFF) << 16 | (png[offset + 2] & 0xFF) << 8
                    | png[offset + 3] & 0xFF;
            types.add(new String(png, offset + 4, 4, StandardCharsets.US_ASCII));
            offset += 12 + length;
        }
        return types;
    }

    private static boolean contains(byte[] data, String text) {
        byte[] needle = text.getBytes(StandardCharsets.US_ASCII);
        outer:
        for (int index = 0; index + needle.length <= data.length; index++) {
            for (int k = 0; k < needle.length; k++) if (data[index + k] != needle[k]) continue outer;
            return true;
        }
        return false;
    }

    private static BufferedImage read(byte[] image) throws IOException {
        return ImageIO.read(new ByteArrayInputStream(image));
    }

    private static int distance(int rgb, int expected) {
        return Math.abs((rgb >> 16 & 0xFF) - (expected >> 16 & 0xFF)) + Math.abs((rgb >> 8 & 0xFF) - (expected >> 8 & 0xFF))
                + Math.abs((rgb & 0xFF) - (expected & 0xFF));
    }

    @Test
    void unePhotoDAppareilEstRedresseeReduiteA2000PixelsEtSansMetadonnees() throws Exception {
        // Photo 2 400 × 1 800 couchée (orientation 6 : un quart de tour à droite), avec position GPS.
        byte[] camera = jpegWithExif(halves(2400, 1800, BufferedImage.TYPE_INT_RGB), 6);
        assertTrue(contains(camera, GPS));
        PhotoEncoder.Encoded encoded = PhotoEncoder.encodeResource(camera, "image/jpeg");
        assertEquals("image/jpeg", encoded.mimeType());
        assertEquals("image/jpeg", MediaRules.detect(encoded.bytes()));
        assertFalse(MediaRules.hasExif(encoded.bytes()));
        assertFalse(contains(encoded.bytes(), GPS));
        assertFalse(contains(encoded.bytes(), "Exif"));
        // Redressée : la largeur et la hauteur s'échangent, le grand côté passe à 2 000 pixels.
        assertEquals(1500, encoded.width());
        assertEquals(2000, encoded.height());
        BufferedImage image = read(encoded.bytes());
        assertEquals(1500, image.getWidth());
        assertEquals(2000, image.getHeight());
        // La moitié gauche (rouge) de l'image captée devient la moitié haute.
        assertTrue(distance(image.getRGB(750, 300), RED) < 60, Integer.toHexString(image.getRGB(750, 300)));
        assertTrue(distance(image.getRGB(750, 1700), BLUE) < 60, Integer.toHexString(image.getRGB(750, 1700)));
    }

    @Test
    void unePetiteImageGardeSesDimensions() throws Exception {
        byte[] small = write(halves(320, 90, BufferedImage.TYPE_INT_RGB), "jpeg");
        PhotoEncoder.Encoded encoded = PhotoEncoder.encodeResource(small, "image/jpeg");
        assertEquals(320, encoded.width());
        assertEquals(90, encoded.height());
        BufferedImage image = read(encoded.bytes());
        assertTrue(distance(image.getRGB(40, 45), RED) < 60);
        assertTrue(distance(image.getRGB(280, 45), BLUE) < 60);
    }

    @Test
    void unPngTransparentResteUnPngTransparentSansBlocDeTexteNiExif() throws Exception {
        BufferedImage source = new BufferedImage(2600, 1300, BufferedImage.TYPE_INT_ARGB);
        for (int y = 0; y < 1300; y++) for (int x = 0; x < 2600; x++) source.setRGB(x, y, x < 1300 ? 0x00000000 : 0xFF000000 | BLUE);
        byte[] png = write(source, "png");
        png = pngWith(png, "eXIf", tiff(1));
        png = pngWith(png, "tEXt", "Author\0Jeanne Dupont, Lyon".getBytes(StandardCharsets.ISO_8859_1));
        assertTrue(contains(png, "Jeanne Dupont") && MediaRules.hasExif(png));

        PhotoEncoder.Encoded encoded = PhotoEncoder.encodeResource(png, "image/png");
        assertEquals("image/png", encoded.mimeType());
        assertEquals(2000, encoded.width());
        assertEquals(1000, encoded.height());
        assertFalse(contains(encoded.bytes(), "Jeanne Dupont"));
        assertFalse(MediaRules.hasExif(encoded.bytes()));
        List<String> chunks = pngChunks(encoded.bytes());
        for (String chunk : chunks) {
            assertFalse(List.of("tEXt", "zTXt", "iTXt", "eXIf", "tIME", "iCCP").contains(chunk), chunks.toString());
        }
        BufferedImage image = read(encoded.bytes());
        assertEquals(0, image.getRGB(300, 500) >>> 24, "la moitié transparente le reste");
        assertEquals(0xFF, image.getRGB(1700, 500) >>> 24);
        assertTrue(distance(image.getRGB(1700, 500), BLUE) < 10);
    }

    @Test
    void unPngPhotographiqueTropLourdEstPublieEnJpeg() throws Exception {
        Random random = new Random(7);
        BufferedImage noise = new BufferedImage(1400, 1400, BufferedImage.TYPE_INT_RGB);
        for (int y = 0; y < 1400; y++) for (int x = 0; x < 1400; x++) noise.setRGB(x, y, random.nextInt(0x1000000));
        byte[] png = write(noise, "png");
        assertTrue(png.length > MediaRules.IMAGE_MAX_BYTES, "le réencodage en PNG dépasserait 5 Mo");
        PhotoEncoder.Encoded encoded = PhotoEncoder.encodeResource(png, "image/png");
        assertEquals("image/jpeg", encoded.mimeType());
        assertEquals("image/jpeg", MediaRules.detect(encoded.bytes()));
        assertTrue(encoded.bytes().length <= MediaRules.IMAGE_MAX_BYTES);
        assertEquals(1400, encoded.width());
    }

    @Test
    void lesImagesIllisiblesOuDemesureesSontRefusees() throws Exception {
        // Bombe de décompression : 13 000 × 13 000 pixels unis tiennent en quelques kilo-octets.
        byte[] bomb = write(new BufferedImage(13_000, 1_000, BufferedImage.TYPE_BYTE_BINARY), "png");
        var huge = assertThrows(PhotoEncoder.Refused.class, () -> PhotoEncoder.encodeResource(bomb, "image/png"));
        assertTrue(huge.getMessage().contains("trop grande"), huge.getMessage());
        byte[] broken = {(byte) 0xFF, (byte) 0xD8, (byte) 0xFF, (byte) 0xE0, 0, 16, 'J', 'F', 'I', 'F', 0, 1, 1, 0, 0, 1};
        var unreadable = assertThrows(PhotoEncoder.Refused.class, () -> PhotoEncoder.encodeResource(broken, "image/jpeg"));
        assertTrue(unreadable.getMessage().contains("illisible") && unreadable.getMessage().contains("WebP"));
        byte[] png = write(halves(200, 200, BufferedImage.TYPE_INT_RGB), "png");
        assertThrows(PhotoEncoder.Refused.class, () -> PhotoEncoder.encodeResource(png, "image/jpeg"));
        assertThrows(PhotoEncoder.Refused.class, () -> PhotoEncoder.encodeResource(png, "application/pdf"));
    }

    @Test
    void lesHuitOrientationsSAppliquentAUneImageRectangulaire() {
        // Image 3 × 2 captée : a b c / d e f.
        int[] captured = {1, 2, 3, 4, 5, 6};
        assertOriented(PhotoEncoder.orient(captured, 3, 2, 1), 3, 2, 1, 2, 3, 4, 5, 6);
        assertOriented(PhotoEncoder.orient(captured, 3, 2, 2), 3, 2, 3, 2, 1, 6, 5, 4);
        assertOriented(PhotoEncoder.orient(captured, 3, 2, 3), 3, 2, 6, 5, 4, 3, 2, 1);
        assertOriented(PhotoEncoder.orient(captured, 3, 2, 4), 3, 2, 4, 5, 6, 1, 2, 3);
        assertOriented(PhotoEncoder.orient(captured, 3, 2, 5), 2, 3, 1, 4, 2, 5, 3, 6);
        assertOriented(PhotoEncoder.orient(captured, 3, 2, 6), 2, 3, 4, 1, 5, 2, 6, 3);
        assertOriented(PhotoEncoder.orient(captured, 3, 2, 7), 2, 3, 6, 3, 5, 2, 4, 1);
        assertOriented(PhotoEncoder.orient(captured, 3, 2, 8), 2, 3, 3, 6, 2, 5, 1, 4);
    }

    private static void assertOriented(PhotoEncoder.Oriented oriented, int width, int height, int... pixels) {
        assertEquals(width, oriented.width());
        assertEquals(height, oriented.height());
        assertArrayEquals(pixels, oriented.pixels());
    }

    @Test
    void laReductionPondereLesCouleursParLOpacite() {
        // Un pixel transparent (noir invisible) et un pixel blanc opaque donnent un blanc à demi transparent, pas un gris.
        BufferedImage pair = new BufferedImage(2, 1, BufferedImage.TYPE_INT_ARGB);
        pair.setRGB(0, 0, 0x00000000);
        pair.setRGB(1, 0, 0xFFFFFFFF);
        int merged = PhotoEncoder.resample(pair, 1, 1)[0];
        assertTrue(Math.abs((merged >>> 24) - 128) <= 1, Integer.toHexString(merged));
        assertEquals(0xFFFFFF, merged & 0xFFFFFF);

        BufferedImage uniform = new BufferedImage(700, 300, BufferedImage.TYPE_INT_RGB);
        for (int y = 0; y < 300; y++) for (int x = 0; x < 700; x++) uniform.setRGB(x, y, 0x336699);
        for (int pixel : PhotoEncoder.resample(uniform, 350, 150)) assertEquals(0xFF336699, pixel);
    }

    // ----- WebP -----

    private static void chunk(ByteArrayOutputStream out, String type, byte[] payload) {
        out.writeBytes(type.getBytes(StandardCharsets.US_ASCII));
        int size = payload.length;
        out.writeBytes(new byte[] {(byte) size, (byte) (size >> 8), (byte) (size >> 16), (byte) (size >> 24)});
        out.writeBytes(payload);
        if ((size & 1) == 1) out.write(0);
    }

    private static byte[] riffOf(ByteArrayOutputStream chunks) {
        byte[] body = chunks.toByteArray();
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        int size = body.length + 4;
        out.writeBytes(new byte[] {'R', 'I', 'F', 'F', (byte) size, (byte) (size >> 8), (byte) (size >> 16),
                (byte) (size >> 24), 'W', 'E', 'B', 'P'});
        out.writeBytes(body);
        return out.toByteArray();
    }

    /** En-tête VP8L (sans perte) : signature, largeur et hauteur moins un sur 14 bits, transparence, version 0. */
    private static byte[] vp8l(int width, int height, boolean alpha) {
        long bits = (width - 1) | (long) (height - 1) << 14 | (alpha ? 1L : 0L) << 28;
        return new byte[] {0x2F, (byte) bits, (byte) (bits >> 8), (byte) (bits >> 16), (byte) (bits >> 24), 0x11, 0x22, 0x33};
    }

    /** En-tête VP8 (avec perte) d'une image clé, suivi d'octets de données. */
    private static byte[] vp8(int width, int height) {
        return new byte[] {0x50, 0x02, 0x00, (byte) 0x9D, 0x01, 0x2A, (byte) width, (byte) (width >> 8), (byte) height,
                (byte) (height >> 8), 0x44, 0x55, 0x66};
    }

    private static byte[] vp8x(int flags, int width, int height) {
        int w = width - 1;
        int h = height - 1;
        return new byte[] {(byte) flags, 0, 0, 0, (byte) w, (byte) (w >> 8), (byte) (w >> 16), (byte) h, (byte) (h >> 8),
                (byte) (h >> 16)};
    }

    @Test
    void unWebPEtenduPerdSesMetadonneesEtGardeSonImage() throws Exception {
        ByteArrayOutputStream chunks = new ByteArrayOutputStream();
        chunk(chunks, "VP8X", vp8x(0x20 | 0x10 | 0x08 | 0x04, 640, 480));
        chunk(chunks, "ICCP", "profil-icc-appareil".getBytes(StandardCharsets.US_ASCII));
        chunk(chunks, "ALPH", new byte[] {0x00, 0x01, 0x02});
        chunk(chunks, "VP8 ", vp8(640, 480));
        chunk(chunks, "EXIF", ("Exif\0\0" + GPS).getBytes(StandardCharsets.US_ASCII));
        chunk(chunks, "XMP ", "<x:xmpmeta>Jeanne Dupont</x:xmpmeta>".getBytes(StandardCharsets.US_ASCII));
        byte[] original = riffOf(chunks);
        byte[] padded = new byte[original.length + 7];
        System.arraycopy(original, 0, padded, 0, original.length);
        padded[original.length] = 'Z';

        PhotoEncoder.Encoded cleaned = PhotoEncoder.encodeResource(padded, "image/webp");
        byte[] bytes = cleaned.bytes();
        assertEquals("image/webp", cleaned.mimeType());
        assertEquals(640, cleaned.width());
        assertEquals(480, cleaned.height());
        assertEquals("image/webp", MediaRules.detect(bytes));
        assertFalse(contains(bytes, GPS));
        assertFalse(contains(bytes, "Jeanne Dupont"));
        assertFalse(contains(bytes, "profil-icc"));
        assertFalse(contains(bytes, "EXIF") || contains(bytes, "XMP ") || contains(bytes, "ICCP"));
        assertTrue(contains(bytes, "VP8X") && contains(bytes, "ALPH") && contains(bytes, "VP8 "));
        // Taille RIFF exacte, drapeaux réduits à la transparence, octets après le conteneur retirés.
        long riff = (bytes[4] & 0xFFL) | (bytes[5] & 0xFFL) << 8 | (bytes[6] & 0xFFL) << 16 | (bytes[7] & 0xFFL) << 24;
        assertEquals(bytes.length - 8, riff);
        assertEquals(0x10, bytes[20] & 0xFF);
        // RIFF et WEBP (12), VP8X (8 + 10), ALPH (8 + 3 + 1 de remplissage), VP8 (8 + 13 + 1) : rien d'autre.
        assertEquals(64, bytes.length);
    }

    @Test
    void unWebPSimpleResteInchangeEnDehorsDeSesOctetsEnTrop() throws Exception {
        ByteArrayOutputStream chunks = new ByteArrayOutputStream();
        chunk(chunks, "VP8L", vp8l(1200, 800, true));
        byte[] original = riffOf(chunks);
        PhotoEncoder.Encoded cleaned = PhotoEncoder.cleanWebp(original);
        assertArrayEquals(original, cleaned.bytes());
        assertEquals(1200, cleaned.width());
        assertEquals(800, cleaned.height());
    }

    @Test
    void unWebPAnimeDemesureOuMalFormeEstRefuse() {
        ByteArrayOutputStream animated = new ByteArrayOutputStream();
        chunk(animated, "VP8X", vp8x(0x02, 100, 100));
        chunk(animated, "ANIM", new byte[6]);
        var refusal = assertThrows(PhotoEncoder.Refused.class, () -> PhotoEncoder.cleanWebp(riffOf(animated)));
        assertTrue(refusal.getMessage().contains("animées"), refusal.getMessage());

        ByteArrayOutputStream large = new ByteArrayOutputStream();
        chunk(large, "VP8L", vp8l(2400, 900, false));
        var tooLarge = assertThrows(PhotoEncoder.Refused.class, () -> PhotoEncoder.cleanWebp(riffOf(large)));
        assertTrue(tooLarge.getMessage().contains("2 000 pixels"), tooLarge.getMessage());

        // Dimensions du canevas différentes de celles de l'image.
        ByteArrayOutputStream mismatch = new ByteArrayOutputStream();
        chunk(mismatch, "VP8X", vp8x(0, 300, 300));
        chunk(mismatch, "VP8L", vp8l(200, 200, false));
        assertThrows(PhotoEncoder.Refused.class, () -> PhotoEncoder.cleanWebp(riffOf(mismatch)));

        // Bloc annoncé plus long que le fichier.
        ByteArrayOutputStream truncated = new ByteArrayOutputStream();
        chunk(truncated, "VP8L", vp8l(20, 20, false));
        byte[] broken = riffOf(truncated);
        broken[16] = (byte) 0x7F;
        assertThrows(PhotoEncoder.Refused.class, () -> PhotoEncoder.cleanWebp(broken));

        // Conteneur sans image, ou bitstream VP8 sans code de départ.
        ByteArrayOutputStream empty = new ByteArrayOutputStream();
        chunk(empty, "EXIF", GPS.getBytes(StandardCharsets.US_ASCII));
        assertThrows(PhotoEncoder.Refused.class, () -> PhotoEncoder.cleanWebp(riffOf(empty)));
        ByteArrayOutputStream fake = new ByteArrayOutputStream();
        byte[] frame = vp8(100, 100);
        frame[3] = 0;
        chunk(fake, "VP8 ", frame);
        assertThrows(PhotoEncoder.Refused.class, () -> PhotoEncoder.cleanWebp(riffOf(fake)));
        assertThrows(PhotoEncoder.Refused.class, () -> PhotoEncoder.cleanWebp("RIFF".getBytes(StandardCharsets.US_ASCII)));
    }
}
