import { useEffect, useId, useRef, useState, type DragEvent, type KeyboardEvent, type PointerEvent } from 'react';
import { Crosshair, Eye, ImagePlus, Move, RefreshCcw, ShieldCheck, Sun, Upload, ZoomIn, ZoomOut } from 'lucide-react';
import { Drawer, useToast } from '../../design/kit';
import type { AccountRole, ProfileV2 } from '../../integration/api';
import {
  acceptedImages, centeredCrop, cropStyle, exportCrop, maxZoom, moveCrop, openImage, zoomCrop, type Crop, type Size,
} from './photo-crop';
import { sendProfilePhoto, visibilityText, type PhotoStep } from './profile-model';

interface Source { image: HTMLImageElement; size: Size; url: string; name: string }

const stepLabels: Record<PhotoStep | 'prepare', string> = {
  prepare: 'Préparation de la photo…', reserve: 'Préparation de l’envoi…', upload: 'Envoi de la photo…',
  finalize: 'Vérification de la photo…', attach: 'Enregistrement sur votre profil…',
};

/**
 * Choix, recadrage carré (glisser, pincer, molette, clavier, curseur de zoom) et envoi d'une photo de profil, dans un
 * panneau latéral. L'image est réencodée par le navigateur avant l'envoi (aucune métadonnée).
 */
export function PhotoEditor({ token, role, onClose, onSaved }: {
  token: string; role: AccountRole; onClose: () => void; onSaved: (profile: ProfileV2) => void;
}) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const hintId = useId();
  const [source, setSource] = useState<Source | null>(null);
  const [crop, setCrop] = useState<Crop>({ x: 0, y: 0, zoom: 1 });
  const [error, setError] = useState('');
  const [opening, setOpening] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [step, setStep] = useState<{ step: PhotoStep | 'prepare'; progress?: number } | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ crop: Crop; distance: number } | null>(null);
  const controller = useRef<AbortController | null>(null);
  const busy = step !== null;

  useEffect(() => () => { if (source) URL.revokeObjectURL(source.url); }, [source]);
  useEffect(() => () => controller.current?.abort(), []);

  // Molette : zoom autour du pointeur (écouteur non passif pour ne pas faire défiler le panneau).
  useEffect(() => {
    const element = frame.current;
    if (!element || !source) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      const focus = { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height };
      setCrop((current) => zoomCrop(current, source.size, current.zoom * Math.exp(-event.deltaY * .0015), focus));
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, [source]);

  async function choose(file: File | undefined) {
    if (!file || busy) return;
    setError('');
    setOpening(true);
    try {
      const opened = await openImage(file);
      setSource({ ...opened, name: file.name });
      setCrop(centeredCrop(opened.size));
      window.requestAnimationFrame(() => frame.current?.focus({ preventScroll: true }));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Cette image ne peut pas être lue.');
    } finally {
      setOpening(false);
      if (input.current) input.current.value = '';
    }
  }

  function drop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragOver(false);
    void choose(event.dataTransfer.files[0]);
  }

  const relative = (x: number, y: number) => {
    const rect = frame.current?.getBoundingClientRect();
    return rect ? { x: (x - rect.left) / rect.width, y: (y - rect.top) / rect.height, width: rect.width } : null;
  };
  const distance = () => {
    const [a, b] = [...pointers.current.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };

  function pointerDown(event: PointerEvent<HTMLDivElement>) {
    if (!source || busy) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    pinch.current = pointers.current.size === 2 ? { crop, distance: distance() } : null;
  }
  function pointerMove(event: PointerEvent<HTMLDivElement>) {
    const previous = pointers.current.get(event.pointerId);
    if (!source || !previous) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const point = relative(event.clientX, event.clientY);
    if (!point) return;
    if (pointers.current.size === 1) {
      const dx = (event.clientX - previous.x) / point.width;
      const dy = (event.clientY - previous.y) / point.width;
      setCrop((current) => moveCrop(current, source.size, dx, dy));
    } else if (pinch.current && pinch.current.distance > 0) {
      const [a, b] = [...pointers.current.values()];
      const middle = relative((a.x + b.x) / 2, (a.y + b.y) / 2) ?? { x: .5, y: .5 };
      setCrop(zoomCrop(pinch.current.crop, source.size, pinch.current.crop.zoom * distance() / pinch.current.distance, middle));
    }
  }
  function pointerUp(event: PointerEvent<HTMLDivElement>) {
    pointers.current.delete(event.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
  }

  function keyboard(event: KeyboardEvent<HTMLDivElement>) {
    if (!source) return;
    const amount = event.shiftKey ? .1 : .02;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-amount, 0], ArrowRight: [amount, 0], ArrowUp: [0, -amount], ArrowDown: [0, amount] };
    if (moves[event.key]) {
      event.preventDefault();
      setCrop((current) => moveCrop(current, source.size, ...moves[event.key]));
    } else if (event.key === '+' || event.key === '=') {
      event.preventDefault();
      setCrop((current) => zoomCrop(current, source.size, current.zoom * 1.1));
    } else if (event.key === '-' || event.key === '_') {
      event.preventDefault();
      setCrop((current) => zoomCrop(current, source.size, current.zoom / 1.1));
    } else if (event.key === '0') {
      event.preventDefault();
      setCrop(centeredCrop(source.size));
    }
  }

  async function save() {
    if (!source || busy) return;
    setError('');
    controller.current = new AbortController();
    try {
      setStep({ step: 'prepare' });
      const photo = await exportCrop(source.image, crop, source.size);
      const profile = await sendProfilePhoto(token, photo, (current, progress) => setStep({ step: current, progress }), controller.current.signal);
      toast('Votre photo est enregistrée.');
      onSaved(profile);
      onClose();
    } catch (failure) {
      if (failure instanceof DOMException && failure.name === 'AbortError') return;
      setError(failure instanceof Error ? failure.message : 'L’enregistrement de la photo est momentanément impossible.');
    } finally {
      setStep(null);
    }
  }

  function close() {
    controller.current?.abort();
    onClose();
  }

  const zoomLimit = source ? maxZoom(source.size) : 1;
  const style = source ? cropStyle(crop, source.size) : undefined;
  const label = step ? `${stepLabels[step.step]}${step.step === 'upload' && step.progress !== undefined ? ` ${step.progress} %` : ''}` : '';

  return (
    <Drawer title={source ? 'Cadrer votre photo' : 'Choisir une photo'} onClose={close}
      description={source ? 'Faites glisser l’image et ajustez le zoom : seul le cercle sera visible.'
        : role === 'learner' ? 'Une photo aide votre professeur et l’équipe à vous reconnaître.'
        : role === 'teacher' ? 'Une photo aide vos élèves à vous reconnaître.' : 'Une photo aide les élèves et l’équipe à vous reconnaître.'}
      footer={<>
        <button type="button" className="btn btn-ghost" onClick={close}>Annuler</button>
        <button type="button" className="btn btn-primary" onClick={() => void save()} disabled={!source || busy}>
          {busy ? 'Enregistrement…' : 'Enregistrer la photo'}
        </button>
      </>}>
      <input ref={input} type="file" accept={acceptedImages} hidden aria-label="Fichier de la photo"
        onChange={(event) => void choose(event.target.files?.[0])} />
      {error && <p className="inline-message warning" role="alert">{error}</p>}
      {!source ? (
        <>
          <div className={`pf-drop${dragOver ? ' is-over' : ''}`} onDragOver={(event) => { event.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)} onDrop={drop}>
            <span className="pf-drop-icon" aria-hidden="true"><ImagePlus size={26} /></span>
            <strong>Glissez une photo ici</strong>
            <span className="pf-drop-or">ou</span>
            <button type="button" className="btn btn-primary" onClick={() => input.current?.click()} disabled={opening}>
              <Upload size={17} aria-hidden="true" /> {opening ? 'Ouverture…' : 'Choisir une image'}
            </button>
            <small>JPEG, PNG ou WebP · 128 pixels de côté au minimum</small>
          </div>
          <ul className="pf-tips lc-stagger">
            <li><span aria-hidden="true"><ShieldCheck size={17} /></span>Votre navigateur recadre et réenregistre l’image : la position GPS, l’appareil et la date de prise de vue ne sont pas envoyés.</li>
            <li><span aria-hidden="true"><Eye size={17} /></span>{visibilityText(role, 'photo')}</li>
            <li><span aria-hidden="true"><Sun size={17} /></span>Un visage de face, bien éclairé, se reconnaît mieux dans les petites vignettes.</li>
          </ul>
        </>
      ) : (
        <div className="pf-cropper">
          <div ref={frame} className="pf-crop" tabIndex={0} role="group" aria-roledescription="zone de recadrage" aria-label="Cadrage de la photo"
            aria-describedby={hintId} onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={pointerUp}
            onKeyDown={keyboard}>
            <img src={source.url} alt="" draggable={false} style={style} />
            <span className="pf-crop-mask" aria-hidden="true" />
          </div>
          <p id={hintId} className="pf-crop-hint"><Move size={15} aria-hidden="true" />
            <span className="pf-hint-desk">Faites glisser pour cadrer, molette pour zoomer · au clavier : flèches, + et −</span>
            <span className="pf-hint-touch">Faites glisser pour cadrer, pincez pour zoomer</span>
          </p>
          <div className="pf-zoom">
            <button type="button" className="icon-button" aria-label="Dézoomer" disabled={crop.zoom <= 1}
              onClick={() => setCrop((current) => zoomCrop(current, source.size, current.zoom / 1.15))}><ZoomOut size={19} aria-hidden="true" /></button>
            <input type="range" min={1} max={zoomLimit} step={.01} value={crop.zoom} aria-label="Zoom" disabled={zoomLimit <= 1}
              aria-valuetext={`${Math.round(crop.zoom * 100)} %`} style={{ ['--p' as string]: `${zoomLimit > 1 ? (crop.zoom - 1) / (zoomLimit - 1) * 100 : 0}%` }}
              onChange={(event) => setCrop((current) => zoomCrop(current, source.size, Number(event.target.value)))} />
            <button type="button" className="icon-button" aria-label="Zoomer" disabled={crop.zoom >= zoomLimit}
              onClick={() => setCrop((current) => zoomCrop(current, source.size, current.zoom * 1.15))}><ZoomIn size={19} aria-hidden="true" /></button>
          </div>
          <div className="pf-previews" role="group" aria-label="Aperçus de la photo">
            {([['is-lg', 'Profil'], ['is-md', 'Messages'], ['is-sm', 'Listes']] as const).map(([size, caption]) => (
              <figure key={size}>
                <span className={`pf-preview ${size}`} aria-hidden="true"><img src={source.url} alt="" draggable={false} style={style} /></span>
                <figcaption>{caption}</figcaption>
              </figure>
            ))}
          </div>
          <div className="pf-crop-tools">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => input.current?.click()} disabled={busy}>
              <RefreshCcw size={16} aria-hidden="true" /> Choisir une autre image
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setCrop(centeredCrop(source.size))} disabled={busy}>
              <Crosshair size={16} aria-hidden="true" /> Recentrer
            </button>
          </div>
          {step && (
            <div className="pf-progress" role="status">
              <span className="pf-progress-track" aria-hidden="true">
                <i style={{ width: `${step.step === 'prepare' ? 8 : step.step === 'reserve' ? 16 : step.step === 'upload' ? 16 + (step.progress ?? 0) * .6
                  : step.step === 'finalize' ? 84 : 94}%` }} />
              </span>
              <small>{label}</small>
            </div>
          )}
          <p className="pf-crop-note"><ShieldCheck size={15} aria-hidden="true" />Image réenregistrée par votre navigateur, sans métadonnées. Vous pourrez la changer ou la retirer à tout moment.</p>
        </div>
      )}
    </Drawer>
  );
}
