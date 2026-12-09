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
 */
final class PhotoEncoder {
    private static final float QUALITY = 0.85f;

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
        if (orientation <= 1 || orientation > 8) return pixels;
        int last = side - 1;
        int[] result = new int[pixels.length];
        for (int y = 0; y < side; y++) {
            for (int x = 0; x < side; x++) {
                int sx;
                int sy;
                switch (orientation) {
                    case 2 -> { sx = last - x; sy = y; }
                    case 3 -> { sx = last - x; sy = last - y; }
                    case 4 -> { sx = x; sy = last - y; }
                    case 5 -> { sx = y; sy = x; }
                    case 6 -> { sx = y; sy = last - x; }
                    case 7 -> { sx = last - y; sy = last - x; }
                    default -> { sx = last - y; sy = x; }
                }
                result[y * side + x] = pixels[sy * side + sx];
            }
        }
        return result;
    }

    /** JPEG de base : seul le segment JFIF par défaut accompagne les pixels. */
    private static byte[] jpeg(BufferedImage image) throws Refused {
        Iterator<ImageWriter> writers = ImageIO.getImageWritersByFormatName("jpeg");
        if (!writers.hasNext()) throw unreadable();
        ImageWriter writer = writers.next();
        ByteArrayOutputStream bytes = new ByteArrayOutputStream(32 * 1024);
        try (ImageOutputStream output = ImageIO.createImageOutputStream(bytes)) {
            ImageWriteParam param = writer.getDefaultWriteParam();
            param.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
            param.setCompressionQuality(QUALITY);
            writer.setOutput(output);
            writer.write(null, new IIOImage(image, null, null), param);
        } catch (IOException | RuntimeException error) {
            throw unreadable();
        } finally {
            writer.dispose();
        }
        byte[] result = bytes.toByteArray();
        if (!"image/jpeg".equals(MediaRules.detect(result)) || MediaRules.hasExif(result)) throw unreadable();
        return result;
    }

    private static Refused unreadable() {
        return new Refused("La photo est illisible : choisissez une autre image JPEG ou PNG.");
    }
}
