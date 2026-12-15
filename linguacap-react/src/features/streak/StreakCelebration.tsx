/**
 * Félicitations d'un palier de série (EVO-066) : à l'ouverture de l'espace de l'élève, si un palier atteint n'a pas
 * encore été fêté, des confettis tombent sur l'écran et un message l'encourage. Le palier est marqué fêté aussitôt
 * affiché : il ne revient ni au prochain lancement, ni sur un autre appareil.
 *
 * - Lu une fois par ouverture de l'espace, sans la mémoire de l'onglet (jamais une fête déjà vue).
 * - Confettis dessinés sur un canevas, sans dépendance ; aucun si l'utilisateur limite les animations.
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { invalidateLive } from '../../integration/live';
import { acknowledgeCelebration, celebrationText, readStreak, type LearningStreak, type StreakCelebration as Celebration } from '../../integration/streak';
import { StreakFlame } from './streak-ui';
import './streak.css';

/** Délai avant la fête : l'espace s'affiche d'abord. */
const SHOW_AFTER_MS = 900;
const CONFETTI_MS = 4_200;
const COLORS = ['#f97316', '#fbbf24', '#ef4444', '#22c55e', '#3b82f6', '#a855f7', '#ec4899', '#14b8a6'];

interface Piece { x: number; y: number; vx: number; vy: number; size: number; rotation: number; spin: number; color: string; shape: 0 | 1; wobble: number }

/** Pluie de confettis plein écran (le canevas ne capte aucun clic). */
export function Confetti({ duration = CONFETTI_MS }: { duration?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext('2d');
    if (!element || !context) return undefined;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      element.width = window.innerWidth * ratio;
      element.height = window.innerHeight * ratio;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);
    const width = () => window.innerWidth;
    const count = Math.round(Math.min(220, Math.max(110, width() / 6)));
    // Deux gerbes depuis les coins bas, puis une pluie depuis le haut.
    const pieces: Piece[] = Array.from({ length: count }, (_, index) => {
      const burst = index < count * 0.55;
      const left = index % 2 === 0;
      return {
        x: burst ? (left ? 0 : width()) : Math.random() * width(),
        y: burst ? window.innerHeight * 0.85 : -20 - Math.random() * window.innerHeight * 0.5,
        vx: burst ? (left ? 1 : -1) * (4 + Math.random() * 7) : (Math.random() - 0.5) * 2,
        vy: burst ? -(9 + Math.random() * 9) : 1 + Math.random() * 2,
        size: 6 + Math.random() * 7,
        rotation: Math.random() * Math.PI,
        spin: (Math.random() - 0.5) * 0.3,
        color: COLORS[index % COLORS.length],
        shape: Math.random() < 0.7 ? 0 : 1,
        wobble: Math.random() * Math.PI * 2,
      };
    });
    const start = performance.now();
    let frame = 0;
    let last = start;
    const draw = (now: number) => {
      const step = Math.min(2.5, (now - last) / 16.7);
      last = now;
      const elapsed = now - start;
      context.clearRect(0, 0, element.width, element.height);
      const fade = elapsed > duration - 900 ? Math.max(0, (duration - elapsed) / 900) : 1;
      context.globalAlpha = fade;
      for (const piece of pieces) {
        piece.vy = Math.min(piece.vy + 0.32 * step, 6.5);
        piece.vx *= 0.985;
        piece.wobble += 0.12 * step;
        piece.x += (piece.vx + Math.sin(piece.wobble) * 0.6) * step;
        piece.y += piece.vy * step;
        piece.rotation += piece.spin * step;
        context.save();
        context.translate(piece.x, piece.y);
        context.rotate(piece.rotation);
        context.fillStyle = piece.color;
        if (piece.shape === 0) context.fillRect(-piece.size / 2, -piece.size / 4, piece.size, piece.size / 2);
        else { context.beginPath(); context.arc(0, 0, piece.size / 3, 0, Math.PI * 2); context.fill(); }
        context.restore();
      }
      if (elapsed < duration) frame = requestAnimationFrame(draw);
      else context.clearRect(0, 0, element.width, element.height);
    };
    frame = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(frame); window.removeEventListener('resize', resize); };
  }, [duration]);
  return <canvas ref={canvas} className="sk-confetti" aria-hidden="true" data-testid="streak-confetti" />;
}

function reducedMotion() {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Fenêtre de félicitations (confettis et message) ; `onClose` à la fermeture. */
export function StreakCelebrationDialog({ celebration, streak, onClose }: { celebration: Celebration; streak: LearningStreak; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [confetti] = useState(() => !reducedMotion());
  const text = celebrationText(celebration.milestone);
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    return () => element?.close();
  }, []);
  return createPortal(
    <>
      <dialog ref={dialog} className="sk-celebration" aria-labelledby="sk-celebration-title" aria-describedby="sk-celebration-text"
        onCancel={(event) => { event.preventDefault(); onClose(); }}
        onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
        <div className="sk-celebration-inner">
          <div className="sk-celebration-flame"><StreakFlame current={Math.max(streak.current, celebration.milestone)} size={96} /></div>
          <p className="sk-celebration-kicker">Bravo !</p>
          <h2 id="sk-celebration-title">{text.title}</h2>
          <p id="sk-celebration-text">{text.body}</p>
          {streak.nextMilestone > celebration.milestone && (
            <p className="sk-celebration-next">Prochain palier : {streak.nextMilestone} jours.</p>
          )}
          <button type="button" className="btn btn-primary" onClick={onClose} autoFocus>Continuer</button>
        </div>
        {/* Dans la fenêtre (couche supérieure), le canevas fixe couvre tout l'écran au-dessus du voile. */}
        {confetti && <Confetti />}
      </dialog>
    </>,
    document.body,
  );
}

/**
 * À monter une fois dans l'espace de l'élève : lit la série à l'ouverture et fête le palier atteint, s'il y en a un.
 * `paused` : rien tant qu'une autre fenêtre occupe l'écran (conditions d'utilisation affichées, à accepter).
 */
export function StreakCelebrationGate({ token, paused = false }: { token: string; paused?: boolean }) {
  const [shown, setShown] = useState<{ celebration: Celebration; streak: LearningStreak } | null>(null);
  const checked = useRef(false);
  useEffect(() => {
    if (paused || checked.current) return undefined;
    let active = true;
    const timer = window.setTimeout(() => {
      checked.current = true;
      readStreak(token).then((streak) => {
        const celebration = streak.celebrate;
        if (!active || !celebration) return;
        setShown({ celebration, streak });
        // Fêté dès l'affichage : la fête ne revient pas, même si l'élève ferme l'application sans cliquer.
        acknowledgeCelebration(token, celebration).then(() => invalidateLive(['streak']), () => undefined);
      }, () => undefined);
    }, SHOW_AFTER_MS);
    return () => { active = false; window.clearTimeout(timer); };
  }, [token, paused]);
  if (!shown) return null;
  return <StreakCelebrationDialog celebration={shown.celebration} streak={shown.streak} onClose={() => setShown(null)} />;
}
