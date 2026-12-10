package org.linguacap.media;

import java.awt.Rectangle;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Iterator;
import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageReadParam;
import javax.imageio.ImageReader;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.stream.ImageInputStream;
import javax.imageio.stream.ImageOutputStream;

/**
 * Réencodage des photos de profil (EVO-015) : carré central, orientation EXIF appliquée, fond blanc sous la
 * transparence, JPEG 256 × 256 de qualité 0,85 sans aucune métadonnée (ni EXIF, ni position, ni profil, ni
 * commentaire). Seuls les pixels de l'original sont repris : un fichier piégé ne traverse pas le réencodage.
 * Lecture bornée (dimensions, sous-échantillonnage à la lecture) pour rester sobre en mémoire.
 *
 * <p>Images des ressources du professeur (EVO-014, encodeResource) : même principe, 2 000 pixels de côté au plus,
 * proportions et transparence conservées. Le JDK ne sait pas décoder le WebP : son conteneur est réécrit avec ses
 * seuls blocs d'image (cleanWebp), sans EXIF, XMP, profil ICC ni bloc inconnu.
 */
final class PhotoEncoder {
    private static final float QUALITY = 0.85f;
    /** Qualité des images de ressource : du texte (consigne, schéma) doit rester net. */
    private static final float RESOURCE_QUALITY = 0.88f;
    private static final float RESOURCE_FALLBACK_QUALITY = 0.75f;

    static {
        if (System.getProperty("java.awt.headless") == null) System.setProperty("java.awt.headless", "true");
        ImageIO.setUseCache(false);
    }

    private PhotoEncoder() {}

    /** Photo refusée : illisible, trop petite ou démesurée. */
    static final class Refused extends Exception {
        Refused(String message) {
            super(message, null, false, false);
        }
    }

    /** JPEG 256 × 256 sans métadonnées tiré de l'original (JPEG ou PNG, type déjà vérifié par ses octets). */
    static byte[] encode(byte[] original, String mimeType) throws Refused {
        int[] pixels = square(original, mimeType);
        int side = (int) Math.round(Math.sqrt(pixels.length));
        int[] resized = resize(pixels, side, MediaRules.PHOTO_SIZE);
        int[] oriented = orient(resized, MediaRules.PHOTO_SIZE, MediaRules.exifOrientation(original));
        BufferedImage image = new BufferedImage(MediaRules.PHOTO_SIZE, MediaRules.PHOTO_SIZE, BufferedImage.TYPE_INT_RGB);
        image.setRGB(0, 0, MediaRules.PHOTO_SIZE, MediaRules.PHOTO_SIZE, oriented, 0, MediaRules.PHOTO_SIZE);
        return jpeg(image);
    }

    /** Carré central de l'original, lu au plus près de 512 à 1 023 pixels de côté, en sRGB opaque (fond blanc). */
    private static int[] square(byte[] original, String mimeType) throws Refused {
        try (ImageInputStream input = ImageIO.createImageInputStream(new ByteArrayInputStream(original))) {
            Iterator<ImageReader> readers = ImageIO.getImageReadersByMIMEType(mimeType);
            if (input == null || !readers.hasNext()) throw unreadable();
            ImageReader reader = readers.next();
            try {
                reader.setInput(input, true, true);
                int width = reader.getWidth(0);
                int height = reader.getHeight(0);
                if (width > MediaRules.PHOTO_MAX_SIDE || height > MediaRules.PHOTO_MAX_SIDE
                        || (long) width * height > MediaRules.PHOTO_MAX_PIXELS) {
                    throw new Refused("La photo est trop grande : " + MediaRules.PHOTO_MAX_SIDE
                            + " pixels de côté au plus.");
                }
                int side = Math.min(width, height);
                if (side < MediaRules.PHOTO_MIN_SIDE) {
                    throw new Refused("La photo doit mesurer au moins " + MediaRules.PHOTO_MIN_SIDE + " pixels de côté.");
                }
                int step = Math.max(1, side / (2 * MediaRules.PHOTO_SIZE));
                ImageReadParam param = reader.getDefaultReadParam();
                param.setSourceRegion(new Rectangle((width - side) / 2, (height - side) / 2, side, side));
                param.setSourceSubsampling(step, step, 0, 0);
                BufferedImage image = reader.read(0, param);
                int decoded = Math.min(image.getWidth(), image.getHeight());
                int[] argb = image.getRGB(0, 0, decoded, decoded, null, 0, decoded);
                for (int index = 0; index < argb.length; index++) argb[index] = opaque(argb[index]);
                return argb;
            } finally {
                reader.dispose();
            }
        } catch (IOException | RuntimeException error) {
            throw unreadable();
        }
    }

    /** Pixel ARGB posé sur un fond blanc. */
    static int opaque(int argb) {
        int alpha = argb >>> 24;
        if (alpha == 255) return argb & 0xFFFFFF;
        int red = blend(argb >> 16 & 0xFF, alpha);
        int green = blend(argb >> 8 & 0xFF, alpha);
        int blue = blend(argb & 0xFF, alpha);
        return red << 16 | green << 8 | blue;
    }

    private static int blend(int channel, int alpha) {
        return (channel * alpha + 255 * (255 - alpha) + 127) / 255;
    }

    /**
     * Redimensionne un carré RVB : moyenne des surfaces couvertes pour une réduction (sans crénelage), interpolation
     * bilinéaire pour un agrandissement. Deux passes séparables, horizontale puis verticale.
     */
    static int[] resize(int[] pixels, int source, int target) {
        if (source == target) return pixels.clone();
        Kernel kernel = kernel(source, target);
        float[] rows = new float[source * target * 3];
        for (int y = 0; y < source; y++) {
            for (int x = 0; x < target; x++) {
                float red = 0, green = 0, blue = 0;
                float[] weights = kernel.weights()[x];
                for (int k = 0; k < weights.length; k++) {
                    int pixel = pixels[y * source + kernel.start()[x] + k];
                    red += weights[k] * (pixel >> 16 & 0xFF);
                    green += weights[k] * (pixel >> 8 & 0xFF);
                    blue += weights[k] * (pixel & 0xFF);
                }
                int at = (y * target + x) * 3;
                rows[at] = red;
                rows[at + 1] = green;
                rows[at + 2] = blue;
            }
        }
        int[] result = new int[target * target];
        for (int y = 0; y < target; y++) {
            float[] weights = kernel.weights()[y];
            for (int x = 0; x < target; x++) {
                float red = 0, green = 0, blue = 0;
                for (int k = 0; k < weights.length; k++) {
                    int at = ((kernel.start()[y] + k) * target + x) * 3;
                    red += weights[k] * rows[at];
                    green += weights[k] * rows[at + 1];
                    blue += weights[k] * rows[at + 2];
                }
                result[y * target + x] = channel(red) << 16 | channel(green) << 8 | channel(blue);
            }
        }
        return result;
    }

    private record Kernel(int[] start, float[][] weights) {}

    private static Kernel kernel(int source, int target) {
        double scale = (double) source / target;
        int[] start = new int[target];
        float[][] weights = new float[target][];
        for (int index = 0; index < target; index++) {
            if (scale >= 1) {
                double from = index * scale;
                double to = from + scale;
                int first = (int) Math.floor(from);
                int last = Math.min(source - 1, (int) Math.ceil(to) - 1);
                float[] row = new float[last - first + 1];
                float total = 0;
                for (int pixel = first; pixel <= last; pixel++) {
                    row[pixel - first] = (float) (Math.min(to, pixel + 1) - Math.max(from, pixel));
                    total += row[pixel - first];
                }
                for (int k = 0; k < row.length; k++) row[k] /= total;
                start[index] = first;
                weights[index] = row;
            } else {
                double center = (index + 0.5) * scale - 0.5;
                int left = (int) Math.floor(center);
                float fraction = (float) (center - left);
                int a = Math.max(0, Math.min(source - 1, left));
                int b = Math.max(0, Math.min(source - 1, left + 1));
                start[index] = a;
                weights[index] = a == b ? new float[] {1f} : new float[] {1f - fraction, fraction};
            }
        }
        return new Kernel(start, weights);
    }

    private static int channel(float value) {
        return Math.max(0, Math.min(255, Math.round(value)));
    }

    /** Applique l'orientation EXIF (1 à 8) à un carré : pixel affiché (x, y) lu à sa place dans l'image captée. */
    static int[] orient(int[] pixels, int side, int orientation) {
        return orient(pixels, side, side, orientation).pixels();
    }

    /** Pixels ARGB d'une image et ses dimensions. */
    record Oriented(int[] pixels, int width, int height) {}

    /**
     * Applique l'orientation EXIF (1 à 8) à une image rectangulaire : de 5 à 8, largeur et hauteur s'échangent.
     * Le pixel affiché (x, y) est lu à sa place dans l'image captée.
     */
    static Oriented orient(int[] pixels, int width, int height, int orientation) {
        if (orientation <= 1 || orientation > 8) return new Oriented(pixels, width, height);
        boolean swap = orientation >= 5;
        int outWidth = swap ? height : width;
        int outHeight = swap ? width : height;
        int[] result = new int[pixels.length];
        for (int y = 0; y < outHeight; y++) {
            for (int x = 0; x < outWidth; x++) {
                int sx;
                int sy;
                switch (orientation) {
                    case 2 -> { sx = width - 1 - x; sy = y; }
                    case 3 -> { sx = width - 1 - x; sy = height - 1 - y; }
                    case 4 -> { sx = x; sy = height - 1 - y; }
                    case 5 -> { sx = y; sy = x; }
                    case 6 -> { sx = y; sy = height - 1 - x; }
                    case 7 -> { sx = width - 1 - y; sy = height - 1 - x; }
                    default -> { sx = width - 1 - y; sy = x; }
                }
                result[y * outWidth + x] = pixels[sy * width + sx];
            }
        }
        return new Oriented(result, outWidth, outHeight);
    }

    /** JPEG de base : seul le segment JFIF par défaut accompagne les pixels. */
    private static byte[] jpeg(BufferedImage image) throws Refused {
        try {
            byte[] result = write(image, "jpeg", QUALITY);
            if (!"image/jpeg".equals(MediaRules.detect(result)) || MediaRules.hasExif(result)) throw unreadable();
            return result;
        } catch (IOException | RuntimeException error) {
            throw unreadable();
        }
    }

    /**
     * Écrit les pixels seuls (aucune métadonnée transmise à l'encodeur) : JPEG de la qualité donnée, ou PNG
     * (quality ignorée).
     */
    private static byte[] write(BufferedImage image, String format, float quality) throws IOException {
        Iterator<ImageWriter> writers = ImageIO.getImageWritersByFormatName(format);
        if (!writers.hasNext()) throw new IOException("no " + format + " writer");
        ImageWriter writer = writers.next();
        ByteArrayOutputStream bytes = new ByteArrayOutputStream(64 * 1024);
        try (ImageOutputStream output = ImageIO.createImageOutputStream(bytes)) {
            ImageWriteParam param = writer.getDefaultWriteParam();
            if ("jpeg".equals(format)) {
                param.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
                param.setCompressionQuality(quality);
            }
            writer.setOutput(output);
            writer.write(null, new IIOImage(image, null, null), param);
        } finally {
            writer.dispose();
        }
        return bytes.toByteArray();
    }

    private static Refused unreadable() {
        return new Refused("La photo est illisible : choisissez une autre image JPEG ou PNG.");
    }

    // ----- Images des ressources du professeur (EVO-014) -----

    /** Image de ressource publiée : octets, type (celui de l'original, ou JPEG pour un PNG trop lourd), dimensions. */
    record Encoded(byte[] bytes, String mimeType, int width, int height) {}

    /**
     * Image d'une ressource du professeur, dont le type a été vérifié par ses octets. JPEG et PNG : lecture bornée,
     * réduction à 2 000 pixels de côté au plus (moyenne des surfaces, transparence prémultipliée), orientation EXIF
     * appliquée, pixels seuls réécrits : JPEG de qualité 0,88, ou PNG avec sa transparence (JPEG sur fond blanc s'il
     * dépasse 5 Mo). WebP : conteneur nettoyé (cleanWebp).
     */
    static Encoded encodeResource(byte[] original, String mimeType) throws Refused {
        if ("image/webp".equals(mimeType)) return cleanWebp(original);
        if (!"image/jpeg".equals(mimeType) && !"image/png".equals(mimeType)) throw resourceUnreadable();
        BufferedImage source = readResource(original, mimeType);
        double scale = Math.min(1.0, (double) MediaRules.RESOURCE_IMAGE_SIDE
                / Math.max(source.getWidth(), source.getHeight()));
        int width = Math.max(1, (int) Math.round(source.getWidth() * scale));
        int height = Math.max(1, (int) Math.round(source.getHeight() * scale));
        boolean alpha = "image/png".equals(mimeType) && source.getColorModel().hasAlpha();
        int[] resized = resample(source, width, height);
        source = null;
        Oriented oriented = orient(resized, width, height, MediaRules.exifOrientation(original));
        try {
            if ("image/png".equals(mimeType)) {
                byte[] png = write(image(oriented, alpha), "png", 0f);
                if (png.length <= MediaRules.IMAGE_MAX_BYTES) return verified(png, "image/png", oriented);
            }
            // JPEG d'origine, ou PNG trop lourd (photographie) : JPEG sur fond blanc.
            BufferedImage opaque = image(oriented, false);
            byte[] jpeg = write(opaque, "jpeg", RESOURCE_QUALITY);
            if (jpeg.length > MediaRules.IMAGE_MAX_BYTES) jpeg = write(opaque, "jpeg", RESOURCE_FALLBACK_QUALITY);
            if (jpeg.length > MediaRules.IMAGE_MAX_BYTES) {
                throw new Refused("L’image est trop détaillée pour être publiée : réduisez-la ou compressez-la.");
            }
            return verified(jpeg, "image/jpeg", oriented);
        } catch (IOException | RuntimeException error) {
            throw resourceUnreadable();
        }
    }

    private static Encoded verified(byte[] bytes, String mimeType, Oriented image) throws Refused {
        if (!mimeType.equals(MediaRules.detect(bytes)) || MediaRules.hasExif(bytes)) throw resourceUnreadable();
        return new Encoded(bytes, mimeType, image.width(), image.height());
    }

    /** Image Java des pixels : ARGB si la transparence est gardée, sinon RVB posé sur fond blanc. */
    private static BufferedImage image(Oriented pixels, boolean alpha) {
        int[] data = pixels.pixels();
        if (!alpha) {
            data = data.clone();
            for (int index = 0; index < data.length; index++) data[index] = opaque(data[index]);
        }
        BufferedImage image = new BufferedImage(pixels.width(), pixels.height(),
                alpha ? BufferedImage.TYPE_INT_ARGB : BufferedImage.TYPE_INT_RGB);
        image.setRGB(0, 0, pixels.width(), pixels.height(), data, 0, pixels.width());
        return image;
    }

    /**
     * Original lu avec un sous-échantillonnage entier qui garde au moins 2 000 pixels sur le grand côté (2 000 à
     * 3 999) : la réduction finale reste une moyenne des surfaces. Dimensions bornées contre les bombes de
     * décompression ; métadonnées ignorées à la lecture.
     */
    private static BufferedImage readResource(byte[] original, String mimeType) throws Refused {
        try (ImageInputStream input = ImageIO.createImageInputStream(new ByteArrayInputStream(original))) {
            Iterator<ImageReader> readers = ImageIO.getImageReadersByMIMEType(mimeType);
            if (input == null || !readers.hasNext()) throw resourceUnreadable();
            ImageReader reader = readers.next();
            try {
                reader.setInput(input, true, true);
                int width = reader.getWidth(0);
                int height = reader.getHeight(0);
                if (width < 1 || height < 1) throw resourceUnreadable();
                if (width > MediaRules.RESOURCE_IMAGE_MAX_SIDE || height > MediaRules.RESOURCE_IMAGE_MAX_SIDE
                        || (long) width * height > MediaRules.RESOURCE_IMAGE_MAX_PIXELS) {
                    throw new Refused("L’image est trop grande : 12 000 pixels de côté et 64 millions de pixels au plus.");
                }
                int step = Math.max(1, Math.max(width, height) / MediaRules.RESOURCE_IMAGE_SIDE);
                ImageReadParam param = reader.getDefaultReadParam();
                param.setSourceSubsampling(step, step, 0, 0);
                return reader.read(0, param);
            } finally {
                reader.dispose();
            }
        } catch (IOException | RuntimeException error) {
            throw resourceUnreadable();
        }
    }

    /**
     * Réduit (moyenne des surfaces) ou agrandit (bilinéaire) une image rectangulaire, ligne par ligne sans copier
     * l'original en entier. Les couleurs sont prémultipliées par l'opacité pendant le calcul (pas de liseré sombre
     * autour des zones transparentes) ; la passe horizontale est gardée sur 8 bits par canal pour rester sobre.
     */
    static int[] resample(BufferedImage source, int targetWidth, int targetHeight) {
        int width = source.getWidth();
        int height = source.getHeight();
        Kernel columns = kernel(width, targetWidth);
        Kernel rows = kernel(height, targetHeight);
        int[] line = new int[width];
        int[] narrow = new int[height * targetWidth];
        for (int y = 0; y < height; y++) {
            source.getRGB(0, y, width, 1, line, 0, width);
            for (int x = 0; x < targetWidth; x++) {
                float alpha = 0, red = 0, green = 0, blue = 0;
                float[] weights = columns.weights()[x];
                int start = columns.start()[x];
                for (int k = 0; k < weights.length; k++) {
                    int pixel = line[start + k];
                    int opacity = pixel >>> 24;
                    float weight = weights[k];
                    float covered = weight * opacity / 255f;
                    alpha += weight * opacity;
                    red += covered * (pixel >> 16 & 0xFF);
                    green += covered * (pixel >> 8 & 0xFF);
                    blue += covered * (pixel & 0xFF);
                }
                narrow[y * targetWidth + x] = channel(alpha) << 24 | channel(red) << 16 | channel(green) << 8
                        | channel(blue);
            }
        }
        int[] result = new int[targetWidth * targetHeight];
        for (int y = 0; y < targetHeight; y++) {
            float[] weights = rows.weights()[y];
            int start = rows.start()[y];
            for (int x = 0; x < targetWidth; x++) {
                float alpha = 0, red = 0, green = 0, blue = 0;
                for (int k = 0; k < weights.length; k++) {
                    int pixel = narrow[(start + k) * targetWidth + x];
                    float weight = weights[k];
                    alpha += weight * (pixel >>> 24);
                    red += weight * (pixel >> 16 & 0xFF);
                    green += weight * (pixel >> 8 & 0xFF);
                    blue += weight * (pixel & 0xFF);
                }
                result[y * targetWidth + x] = unpremultiply(alpha, red, green, blue);
            }
        }
        return result;
    }

    private static int unpremultiply(float alpha, float red, float green, float blue) {
        int opacity = channel(alpha);
        if (opacity == 0) return 0;
        if (opacity == 255) return 0xFF000000 | channel(red) << 16 | channel(green) << 8 | channel(blue);
        float factor = 255f / alpha;
        return opacity << 24 | channel(red * factor) << 16 | channel(green * factor) << 8 | channel(blue * factor);
    }

    private static Refused resourceUnreadable() {
        return new Refused("L’image est illisible : choisissez une autre image JPEG, PNG ou WebP.");
    }

    // ----- WebP -----

    /** Drapeaux du bloc VP8X gardés ou contrôlés (ICC 0x20, EXIF 0x08 et XMP 0x04 sont toujours effacés). */
    private static final int VP8X_ALPHA = 0x10;
    private static final int VP8X_ANIMATION = 0x02;

    /**
     * Réécrit un WebP fixe avec ses seuls blocs d'image (VP8X aux drapeaux de métadonnées effacés, ALPH, VP8 ou
     * VP8L) : EXIF, XMP, profil ICC et blocs inconnus disparaissent, de même que tout octet après le conteneur.
     * Structure contrôlée (tailles des blocs, en-têtes VP8 et VP8L, dimensions concordantes) ; animations refusées ;
     * 2 000 pixels de côté au plus, faute de décodeur pour réduire l'image.
     */
    static Encoded cleanWebp(byte[] file) throws Refused {
        if (file == null || file.length < 20 || !"image/webp".equals(MediaRules.detect(file))) throw webpUnreadable();
        long declared = le32(file, 4);
        if (declared < 4 || declared > file.length - 8L) throw webpUnreadable();
        int end = (int) declared + 8;
        int offset = 12;
        int[] canvas = null;
        int flags = 0;
        byte[] alph = null;
        String imageType = null;
        byte[] image = null;
        boolean first = true;
        while (offset + 8 <= end) {
            String type = new String(file, offset, 4, java.nio.charset.StandardCharsets.US_ASCII);
            long size = le32(file, offset + 4);
            int data = offset + 8;
            if (size > end - data) throw webpUnreadable();
            switch (type) {
                case "VP8X" -> {
                    if (!first || size < 10) throw webpUnreadable();
                    flags = file[data] & 0xFF;
                    if ((flags & VP8X_ANIMATION) != 0) throw webpAnimated();
                    canvas = new int[] {le24(file, data + 4) + 1, le24(file, data + 7) + 1};
                }
                case "ANIM", "ANMF" -> throw webpAnimated();
                case "ALPH" -> {
                    if (canvas == null || alph != null || image != null) throw webpUnreadable();
                    alph = java.util.Arrays.copyOfRange(file, data, data + (int) size);
                }
                case "VP8 ", "VP8L" -> {
                    if (image != null) throw webpUnreadable();
                    imageType = type;
                    image = java.util.Arrays.copyOfRange(file, data, data + (int) size);
                }
                default -> {
                    // ICCP, EXIF, XMP et blocs inconnus : retirés.
                }
            }
            first = false;
            offset = data + (int) size + (int) (size & 1);
        }
        if (image == null || alph != null && !"VP8 ".equals(imageType)) throw webpUnreadable();
        int[] dimensions = "VP8L".equals(imageType) ? vp8lSize(image) : vp8Size(image);
        if (canvas != null && (canvas[0] != dimensions[0] || canvas[1] != dimensions[1])) throw webpUnreadable();
        if (dimensions[0] > MediaRules.RESOURCE_IMAGE_SIDE || dimensions[1] > MediaRules.RESOURCE_IMAGE_SIDE) {
            throw new Refused("Une image WebP mesure 2 000 pixels de côté au plus : réduisez-la, ou envoyez-la en JPEG"
                    + " ou PNG.");
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream(file.length);
        out.writeBytes(new byte[] {'R', 'I', 'F', 'F', 0, 0, 0, 0, 'W', 'E', 'B', 'P'});
        if (canvas != null) {
            boolean transparent = (flags & VP8X_ALPHA) != 0 && (alph != null || "VP8L".equals(imageType));
            byte[] header = new byte[10];
            header[0] = (byte) (transparent ? VP8X_ALPHA : 0);
            put24(header, 4, canvas[0] - 1);
            put24(header, 7, canvas[1] - 1);
            chunk(out, "VP8X", header);
        }
        if (alph != null) chunk(out, "ALPH", alph);
        chunk(out, imageType, image);
        byte[] result = out.toByteArray();
        int riff = result.length - 8;
        result[4] = (byte) riff;
        result[5] = (byte) (riff >> 8);
        result[6] = (byte) (riff >> 16);
        result[7] = (byte) (riff >> 24);
        if (!"image/webp".equals(MediaRules.detect(result))) throw webpUnreadable();
        return new Encoded(result, "image/webp", dimensions[0], dimensions[1]);
    }

    /** Dimensions d'une image VP8 (avec perte) : image clé, code de départ 9D 01 2A, 14 bits par côté. */
    private static int[] vp8Size(byte[] frame) throws Refused {
        if (frame.length < 10 || (frame[0] & 0x01) != 0 || (frame[3] & 0xFF) != 0x9D || (frame[4] & 0xFF) != 0x01
                || (frame[5] & 0xFF) != 0x2A) {
            throw webpUnreadable();
        }
        int width = (frame[6] & 0xFF | (frame[7] & 0xFF) << 8) & 0x3FFF;
        int height = (frame[8] & 0xFF | (frame[9] & 0xFF) << 8) & 0x3FFF;
        if (width == 0 || height == 0) throw webpUnreadable();
        return new int[] {width, height};
    }

    /** Dimensions d'une image VP8L (sans perte) : signature 0x2F, 14 bits par côté (moins un), version 0. */
    private static int[] vp8lSize(byte[] frame) throws Refused {
        if (frame.length < 5 || (frame[0] & 0xFF) != 0x2F) throw webpUnreadable();
        long bits = le32(frame, 1);
        if (bits >>> 29 != 0) throw webpUnreadable();
        return new int[] {(int) (bits & 0x3FFF) + 1, (int) (bits >> 14 & 0x3FFF) + 1};
    }

    private static void chunk(ByteArrayOutputStream out, String type, byte[] payload) {
        out.writeBytes(type.getBytes(java.nio.charset.StandardCharsets.US_ASCII));
        int size = payload.length;
        out.writeBytes(new byte[] {(byte) size, (byte) (size >> 8), (byte) (size >> 16), (byte) (size >> 24)});
        out.writeBytes(payload);
        if ((size & 1) == 1) out.write(0);
    }

    private static long le32(byte[] data, int offset) {
        return (data[offset] & 0xFFL) | (data[offset + 1] & 0xFFL) << 8 | (data[offset + 2] & 0xFFL) << 16
                | (data[offset + 3] & 0xFFL) << 24;
    }

    private static int le24(byte[] data, int offset) {
        return data[offset] & 0xFF | (data[offset + 1] & 0xFF) << 8 | (data[offset + 2] & 0xFF) << 16;
    }

    private static void put24(byte[] data, int offset, int value) {
        data[offset] = (byte) value;
        data[offset + 1] = (byte) (value >> 8);
        data[offset + 2] = (byte) (value >> 16);
    }

    private static Refused webpUnreadable() {
        return new Refused("L’image WebP est illisible : enregistrez-la de nouveau, ou envoyez-la en JPEG ou PNG.");
    }

    private static Refused webpAnimated() {
        return new Refused("Les images WebP animées ne sont pas acceptées : choisissez une image fixe.");
    }
}
