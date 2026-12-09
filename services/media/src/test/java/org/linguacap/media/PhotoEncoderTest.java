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
import java.util.zip.CRC32;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;

/** Photos de profil : contrôle des octets, métadonnées EXIF et réencodage (EVO-015). */
class PhotoEncoderTest {
    private static final int RED = 0xD01818;
    private static final int BLUE = 0x1830D0;
    private static final String GPS = "GPS 48.8566N 2.3522E Pixel 7";

    /** Image dont la moitié gauche est rouge et la moitié droite bleue. */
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

    /** Bloc EXIF (TIFF gros-boutiste ou petit-boutiste) : orientation, pointeur GPS et texte d'appareil. */
    private static byte[] tiff(int orientation, boolean little) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.writeBytes(little ? new byte[] {'I', 'I', 42, 0, 8, 0, 0, 0} : new byte[] {'M', 'M', 0, 42, 0, 0, 0, 8});
        short16(out, 2, little);
        // Orientation : SHORT, une valeur.
        short16(out, 0x0112, little);
        short16(out, 3, little);
        int32(out, 1, little);
        short16(out, orientation, little);
        short16(out, 0, little);
        // Pointeur vers les données GPS (factices).
        short16(out, 0x8825, little);
        short16(out, 4, little);
        int32(out, 1, little);
        int32(out, 38, little);
        int32(out, 0, little);
        out.writeBytes(GPS.getBytes(StandardCharsets.US_ASCII));
        return out.toByteArray();
    }

    private static void short16(ByteArrayOutputStream out, int value, boolean little) {
        if (little) { out.write(value & 0xFF); out.write(value >> 8 & 0xFF); }
        else { out.write(value >> 8 & 0xFF); out.write(value & 0xFF); }
    }

    private static void int32(ByteArrayOutputStream out, int value, boolean little) {
        for (int index = 0; index < 4; index++) out.write(value >> 8 * (little ? index : 3 - index) & 0xFF);
    }

    /** JPEG d'appareil : JFIF puis segment APP1 « Exif ». */
    private static byte[] jpegWithExif(BufferedImage image, int orientation, boolean little) throws IOException {
        byte[] jpeg = write(image, "jpeg");
        int app0 = 4 + ((jpeg[4] & 0xFF) << 8 | jpeg[5] & 0xFF);
        byte[] payload = tiff(orientation, little);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(jpeg, 0, app0);
        int length = 2 + 6 + payload.length;
        out.writeBytes(new byte[] {(byte) 0xFF, (byte) 0xE1, (byte) (length >> 8), (byte) length, 'E', 'x', 'i', 'f', 0, 0});
        out.writeBytes(payload);
        out.write(jpeg, app0, jpeg.length - app0);
        return out.toByteArray();
    }

    /** PNG avec un bloc eXIf placé après l'en-tête IHDR. */
    private static byte[] pngWithExif(BufferedImage image, int orientation) throws IOException {
        byte[] png = write(image, "png");
        int afterHeader = 8 + 25;
        byte[] payload = tiff(orientation, false);
        ByteArrayOutputStream chunk = new ByteArrayOutputStream();
        chunk.writeBytes(new byte[] {(byte) (payload.length >> 24), (byte) (payload.length >> 16),
                (byte) (payload.length >> 8), (byte) payload.length});
        byte[] typed = new byte[4 + payload.length];
        System.arraycopy("eXIf".getBytes(StandardCharsets.US_ASCII), 0, typed, 0, 4);
        System.arraycopy(payload, 0, typed, 4, payload.length);
        CRC32 crc = new CRC32();
        crc.update(typed);
        chunk.writeBytes(typed);
        long value = crc.getValue();
        chunk.writeBytes(new byte[] {(byte) (value >> 24), (byte) (value >> 16), (byte) (value >> 8), (byte) value});
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(png, 0, afterHeader);
        out.writeBytes(chunk.toByteArray());
        out.write(png, afterHeader, png.length - afterHeader);
        return out.toByteArray();
    }

    private static BufferedImage read(byte[] jpeg) throws IOException {
        return ImageIO.read(new ByteArrayInputStream(jpeg));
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

    /** Vrai si le JPEG porte un segment APPn autre que JFIF (APP0), ou un commentaire. */
    private static boolean hasOtherMetadata(byte[] jpeg) {
        int offset = 2;
        while (offset + 4 <= jpeg.length && (jpeg[offset] & 0xFF) == 0xFF) {
            int marker = jpeg[offset + 1] & 0xFF;
            if (marker == 0xDA) return false;
            if (marker >= 0xE1 && marker <= 0xEF || marker == 0xFE) return true;
            offset += 2 + ((jpeg[offset + 2] & 0xFF) << 8 | jpeg[offset + 3] & 0xFF);
        }
        return false;
    }

    private static int distance(int rgb, int expected) {
        return Math.abs((rgb >> 16 & 0xFF) - (expected >> 16 & 0xFF)) + Math.abs((rgb >> 8 & 0xFF) - (expected >> 8 & 0xFF))
                + Math.abs((rgb & 0xFF) - (expected & 0xFF));
    }

    @Test
    void lesMetadonneesExifSontReconnuesDansUnJpegEtUnPng() throws IOException {
        byte[] plain = write(halves(300, 200, BufferedImage.TYPE_INT_RGB), "jpeg");
        assertFalse(MediaRules.hasExif(plain));
        assertEquals(1, MediaRules.exifOrientation(plain));
        byte[] camera = jpegWithExif(halves(300, 200, BufferedImage.TYPE_INT_RGB), 6, false);
        assertTrue(MediaRules.hasExif(camera));
        assertEquals(6, MediaRules.exifOrientation(camera));
        assertEquals(8, MediaRules.exifOrientation(jpegWithExif(halves(300, 200, BufferedImage.TYPE_INT_RGB), 8, true)));
        byte[] png = pngWithExif(halves(200, 200, BufferedImage.TYPE_INT_ARGB), 3);
        assertTrue(MediaRules.hasExif(png));
        assertEquals(3, MediaRules.exifOrientation(png));
        assertFalse(MediaRules.hasExif(write(halves(200, 200, BufferedImage.TYPE_INT_ARGB), "png")));
        assertFalse(MediaRules.hasExif("<html>".getBytes(StandardCharsets.US_ASCII)));
        assertFalse(MediaRules.hasExif(null));
    }

    @Test
    void uneConfigurationExifCorrompueNeDonneQueLOrientationParDefaut() {
        byte[] truncated = {(byte) 0xFF, (byte) 0xD8, (byte) 0xFF, (byte) 0xE1, 0x00, 0x40, 'E', 'x', 'i', 'f', 0, 0};
        assertFalse(MediaRules.hasExif(truncated));
        assertEquals(1, MediaRules.exifOrientation(truncated));
        byte[] badTiff = {(byte) 0xFF, (byte) 0xD8, (byte) 0xFF, (byte) 0xE1, 0x00, 0x10, 'E', 'x', 'i', 'f', 0, 0,
                'X', 'X', 0, 42, 0, 0, 0, 8, (byte) 0xFF, (byte) 0xD9};
        assertTrue(MediaRules.hasExif(badTiff));
        assertEquals(1, MediaRules.exifOrientation(badTiff));
    }

    @Test
    void lePhotoPublieeNeContientPlusDExifEtSuitLOrientationDeLAppareil() throws Exception {
        // Photo de téléphone 800 × 600, couchée (orientation 6 : à tourner d'un quart de tour à droite), avec position.
        byte[] camera = jpegWithExif(halves(800, 600, BufferedImage.TYPE_INT_RGB), 6, false);
        assertTrue(contains(camera, "Exif") && contains(camera, GPS));
        assertNull(MediaRules.photoRefusal("image/jpeg", camera.length, camera), "l’EXIF n’est pas un motif de refus");

        byte[] published = PhotoEncoder.encode(camera, "image/jpeg");
        assertEquals("image/jpeg", MediaRules.detect(published));
        assertFalse(MediaRules.hasExif(published));
        assertFalse(contains(published, "Exif"));
        assertFalse(contains(published, GPS));
        assertFalse(hasOtherMetadata(published), "seul le segment JFIF accompagne les pixels");
        assertTrue(published.length < MediaRules.PHOTO_MAX_BYTES);

        BufferedImage image = read(published);
        assertEquals(256, image.getWidth());
        assertEquals(256, image.getHeight());
        // La moitié gauche (rouge) de l'image captée devient la moitié haute une fois la photo redressée.
        assertTrue(distance(image.getRGB(128, 40), RED) < 60, Integer.toHexString(image.getRGB(128, 40)));
        assertTrue(distance(image.getRGB(128, 215), BLUE) < 60, Integer.toHexString(image.getRGB(128, 215)));
    }

    @Test
    void unPngTransparentDevientUnJpegCarreSurFondBlanc() throws Exception {
        BufferedImage source = new BufferedImage(400, 300, BufferedImage.TYPE_INT_ARGB);
        for (int y = 0; y < 300; y++) for (int x = 0; x < 400; x++) source.setRGB(x, y, x < 200 ? 0x00000000 : 0xFF000000 | BLUE);
        byte[] png = pngWithExif(source, 1);
        byte[] published = PhotoEncoder.encode(png, "image/png");
        assertFalse(MediaRules.hasExif(published));
        BufferedImage image = read(published);
        assertEquals(256, image.getWidth());
        assertEquals(256, image.getHeight());
        // Carré central (colonnes 50 à 350) : la moitié gauche transparente devient blanche.
        assertTrue(distance(image.getRGB(40, 128), 0xFFFFFF) < 30, Integer.toHexString(image.getRGB(40, 128)));
        assertTrue(distance(image.getRGB(215, 128), BLUE) < 60, Integer.toHexString(image.getRGB(215, 128)));
    }

    @Test
    void unePetitePhotoEstAgrandieEtUneGrandeReduiteSansDefaut() throws Exception {
        byte[] small = write(halves(150, 150, BufferedImage.TYPE_INT_RGB), "png");
        BufferedImage enlarged = read(PhotoEncoder.encode(small, "image/png"));
        assertEquals(256, enlarged.getWidth());
        assertTrue(distance(enlarged.getRGB(20, 128), RED) < 60);

        byte[] large = write(halves(3000, 2000, BufferedImage.TYPE_INT_RGB), "jpeg");
        BufferedImage reduced = read(PhotoEncoder.encode(large, "image/jpeg"));
        assertEquals(256, reduced.getHeight());
        assertTrue(distance(reduced.getRGB(20, 128), RED) < 60);
        assertTrue(distance(reduced.getRGB(236, 128), BLUE) < 60);
    }

    @Test
    void lesPhotosIllisiblesTropPetitesOuDemesureesSontRefusees() throws Exception {
        var tiny = assertThrows(PhotoEncoder.Refused.class,
                () -> PhotoEncoder.encode(write(halves(100, 300, BufferedImage.TYPE_INT_RGB), "png"), "image/png"));
        assertTrue(tiny.getMessage().contains("128"), tiny.getMessage());

        // Bombe de décompression : 7 000 × 7 000 pixels unis tiennent en quelques kilo-octets.
        byte[] bomb = write(new BufferedImage(7000, 7000, BufferedImage.TYPE_BYTE_BINARY), "png");
        assertTrue(bomb.length < MediaRules.PHOTO_MAX_BYTES);
        var huge = assertThrows(PhotoEncoder.Refused.class, () -> PhotoEncoder.encode(bomb, "image/png"));
        assertTrue(huge.getMessage().contains("trop grande"), huge.getMessage());

        byte[] broken = {(byte) 0xFF, (byte) 0xD8, (byte) 0xFF, (byte) 0xE0, 0, 16, 'J', 'F', 'I', 'F', 0, 1, 1, 0, 0, 1};
        var unreadable = assertThrows(PhotoEncoder.Refused.class, () -> PhotoEncoder.encode(broken, "image/jpeg"));
        assertTrue(unreadable.getMessage().contains("illisible"), unreadable.getMessage());
        byte[] png = write(halves(200, 200, BufferedImage.TYPE_INT_RGB), "png");
        assertThrows(PhotoEncoder.Refused.class, () -> PhotoEncoder.encode(png, "image/jpeg"));
    }

    @Test
    void lesHuitOrientationsExifSontAppliquees() {
        // Carré 2 × 2 capté : a b / c d.
        int[] captured = {1, 2, 3, 4};
        assertArrayEquals(new int[] {1, 2, 3, 4}, PhotoEncoder.orient(captured, 2, 1));
        assertArrayEquals(new int[] {2, 1, 4, 3}, PhotoEncoder.orient(captured, 2, 2));
        assertArrayEquals(new int[] {4, 3, 2, 1}, PhotoEncoder.orient(captured, 2, 3));
        assertArrayEquals(new int[] {3, 4, 1, 2}, PhotoEncoder.orient(captured, 2, 4));
        assertArrayEquals(new int[] {1, 3, 2, 4}, PhotoEncoder.orient(captured, 2, 5));
        assertArrayEquals(new int[] {3, 1, 4, 2}, PhotoEncoder.orient(captured, 2, 6));
        assertArrayEquals(new int[] {4, 2, 3, 1}, PhotoEncoder.orient(captured, 2, 7));
        assertArrayEquals(new int[] {2, 4, 1, 3}, PhotoEncoder.orient(captured, 2, 8));
    }

    @Test
    void leRedimensionnementConserveUneCouleurUnieEtLaTransparenceDevientBlanche() {
        int[] uniform = new int[700 * 700];
        java.util.Arrays.fill(uniform, 0x336699);
        for (int pixel : PhotoEncoder.resize(uniform, 700, 256)) assertEquals(0x336699, pixel);
        int[] upscaled = PhotoEncoder.resize(new int[] {0x102030, 0x102030, 0x102030, 0x102030}, 2, 5);
        for (int pixel : upscaled) assertEquals(0x102030, pixel);
        assertEquals(0xFFFFFF, PhotoEncoder.opaque(0x00123456));
        assertEquals(0x123456, PhotoEncoder.opaque(0xFF123456));
        assertEquals(0x7F7FFF, PhotoEncoder.opaque(0x800000FF));
    }
}
