/**
 * Recadrage carré d'une photo, en unités du cadre (le cadre mesure 1 × 1, quelle que soit sa taille à l'écran) :
 * `x`, `y` placent le coin haut gauche de l'image (≤ 0), `zoom` vaut 1 quand l'image couvre juste le cadre.
 * L'export redessine la zone choisie dans un canevas et la réencode en JPEG : aucune métadonnée (position GPS, appareil,
 * date de prise de vue) ne sort du navigateur.
 */
import { PHOTO_MAX_BYTES, PHOTO_MIN_SIDE, PHOTO_SIDE } from './profile-model';

export interface Crop { x: number; y: number; zoom: number }
export interface Size { width: number; height: number }

const MAX_ZOOM = 4;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
/** Unités du cadre par pixel de l'image au zoom 1 (le petit côté remplit le cadre). */
const baseScale = (size: Size) => 1 / Math.min(size.width, size.height);

/** Zoom maximal : 4, et jamais moins de 128 pixels de l'image dans le cadre. */
export const maxZoom = (size: Size) => Math.max(1, Math.min(MAX_ZOOM, Math.min(size.width, size.height) / PHOTO_MIN_SIDE));

export function clampCrop(crop: Crop, size: Size): Crop {
  const zoom = clamp(crop.zoom, 1, maxZoom(size));
  const scale = baseScale(size) * zoom;
  return { zoom, x: clamp(crop.x, 1 - size.width * scale, 0), y: clamp(crop.y, 1 - size.height * scale, 0) };
}

export function centeredCrop(size: Size, zoom = 1): Crop {
  const scale = baseScale(size) * zoom;
  return clampCrop({ zoom, x: (1 - size.width * scale) / 2, y: (1 - size.height * scale) / 2 }, size);
}

export const moveCrop = (crop: Crop, size: Size, dx: number, dy: number) => clampCrop({ ...crop, x: crop.x + dx, y: crop.y + dy }, size);

/** Zoom autour d'un point du cadre (centre par défaut) : ce point reste sous le doigt ou la souris. */
export function zoomCrop(crop: Crop, size: Size, nextZoom: number, focus = { x: .5, y: .5 }): Crop {
  const zoom = clamp(nextZoom, 1, maxZoom(size));
  const before = baseScale(size) * crop.zoom;
  const after = baseScale(size) * zoom;
  const imageX = (focus.x - crop.x) / before;
  const imageY = (focus.y - crop.y) / before;
  return clampCrop({ zoom, x: focus.x - imageX * after, y: focus.y - imageY * after }, size);
}

/** Position et taille de l'image dans le cadre, en pourcentages (même rendu pour le cadre et les aperçus). */
export function cropStyle(crop: Crop, size: Size) {
  const scale = baseScale(size) * crop.zoom;
  return { left: `${crop.x * 100}%`, top: `${crop.y * 100}%`, width: `${size.width * scale * 100}%`, height: `${size.height * scale * 100}%` };
}

/** Zone de l'image retenue, en pixels de l'image. */
export function sourceRect(crop: Crop, size: Size) {
  const scale = baseScale(size) * crop.zoom;
  return { x: -crop.x / scale, y: -crop.y / scale, side: 1 / scale };
}

const toBlob = (canvas: HTMLCanvasElement, quality: number) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));

/**
 * Exporte la zone choisie en JPEG carré : environ 512 px de côté (moins si l'image source est plus petite, jamais moins de
 * 128), qualité 0,9 ; fond blanc sous une image transparente ; qualité puis taille réduites si le fichier dépasse 512 Kio.
 */
export async function exportCrop(image: CanvasImageSource, crop: Crop, size: Size): Promise<Blob> {
  const area = sourceRect(crop, size);
  let side = Math.round(clamp(area.side, PHOTO_MIN_SIDE, PHOTO_SIDE));
  for (const quality of [.9, .82, .74, .66]) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = side;
    const context = canvas.getContext('2d');
    if (!context) break;
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, side, side);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, area.x, area.y, area.side, area.side, 0, 0, side, side);
    const blob = await toBlob(canvas, quality);
    if (blob && blob.size <= PHOTO_MAX_BYTES) return blob;
    side = Math.max(PHOTO_MIN_SIDE, Math.round(side * .8));
  }
  throw new Error('La photo n’a pas pu être préparée dans ce navigateur. Essayez une autre image.');
}

/** Formats lus par les navigateurs ; la photo envoyée est toujours un JPEG réencodé. */
export const acceptedImages = 'image/jpeg,image/png,image/webp';
const SOURCE_MAX_BYTES = 20 * 1024 * 1024;

/** Ouvre l'image choisie (orientation de l'appareil respectée par le navigateur) ou explique pourquoi elle est refusée. */
export async function openImage(file: File): Promise<{ image: HTMLImageElement; size: Size; url: string }> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('Choisissez une photo au format JPEG, PNG ou WebP.');
  if (file.size > SOURCE_MAX_BYTES) throw new Error('Cette image est trop lourde : choisissez une photo de moins de 20 Mo.');
  const url = URL.createObjectURL(file);
  const image = new Image();
  image.decoding = 'async';
  image.src = url;
  try {
    await image.decode();
  } catch {
    URL.revokeObjectURL(url);
    throw new Error('Cette image ne peut pas être lue. Choisissez une autre photo.');
  }
  const size = { width: image.naturalWidth, height: image.naturalHeight };
  if (Math.min(size.width, size.height) < PHOTO_MIN_SIDE) {
    URL.revokeObjectURL(url);
    throw new Error(`Cette image est trop petite : ${PHOTO_MIN_SIDE} pixels de côté au minimum.`);
  }
  return { image, size, url };
}
