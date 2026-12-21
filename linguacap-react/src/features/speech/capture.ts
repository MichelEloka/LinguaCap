/**
 * Capture du micro par l'application, pour que la voix de l'élève soit entendue sans qu'il ait à parler fort.
 *
 * Laissée à elle-même, la reconnaissance vocale du navigateur ouvre le micro sans aucun réglage : ni gain automatique,
 * ni réduction du bruit. Une voix normale à cinquante centimètres d'un ordinateur portable, ou un micro réglé bas, lui
 * arrive trop faible : rien n'est reconnu, ou le début de la phrase manque. Ici, l'application ouvre elle-même le micro
 * avec le gain automatique, la réduction du bruit et l'annulation d'écho du navigateur, amplifie encore la voix faible
 * (jusqu'à seize fois, d'après le niveau réellement capté) et limite la voix forte, puis donne ce son à la
 * reconnaissance (`SpeechRecognition.start(piste)`). Mesures du 21/12/2026 sur Chrome 158, voix enregistrée rejouée
 * par un micro simulé : phrase reconnue en entier avec une voix mille fois plus faible que la normale (−60 dB), là où
 * le micro sans réglage perd la moitié de la phrase.
 *
 * La capture mesure aussi la voix (niveau pour le vumètre, secondes de voix, temps écoulé depuis la dernière voix) :
 * l'écoute s'en sert pour ne pas couper un élève qui parle encore et pour distinguer « rien entendu » de « entendu mais
 * pas compris ». Le son reste dans le navigateur : rien n'est enregistré ni envoyé à LinguaKarl.
 *
 * Où la piste est donnée à la reconnaissance : navigateurs Chromium d'ordinateur à partir de la version 135 (Chrome,
 * Edge…). Jamais sur Android ni sur iPhone et iPad, où la reconnaissance est celle du système : elle ouvre elle-même le
 * micro et deux captures simultanées se gênent. Ni dans Safari et Firefox, qui n'acceptent pas de piste.
 */

const CONSTRAINTS: MediaTrackConstraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 };

/** Période de mesure (ms). */
const TICK_MS = 40;
/** Niveau visé de la voix après amplification (moyenne quadratique) : celui d'une voix normale près du micro. */
const TARGET_LEVEL = 0.1;
/** Amplification avant toute mesure de voix, puis bornes de l'amplification adaptée. */
const START_GAIN = 4;
const MIN_GAIN = 1;
const MAX_GAIN = 16;
/** Voix : niveau au-dessus du bruit ambiant (rapport) et d'un plancher absolu (micro parfaitement silencieux). */
const VOICE_RATIO = 2.2;
const VOICE_FLOOR = 0.0012;
/** Bruit ambiant supposé au plus à la première mesure. */
const START_FLOOR = 0.004;
/** Mesures gardées pour estimer le bruit ambiant : une seconde et demie. */
const FLOOR_TICKS = 38;
/** Moyenne quadratique qui remplit le vumètre. */
const FULL_SCALE = 0.25;

export interface VoiceCapture {
  /** Piste à donner à la reconnaissance : la voix traitée, ou la piste du micro si le traitement n'a pas pu démarrer. */
  readonly track: MediaStreamTrack;
  /** Vrai si la voix est mesurée (niveau, secondes de voix) ; faux quand le traitement audio n'a pas pu démarrer. */
  readonly measured: boolean;
  /** Niveau instantané de 0 à 1, pour un vumètre. */
  level(): number;
  /** Secondes de voix captées depuis l'ouverture. */
  voicedSeconds(): number;
  /** Millisecondes écoulées depuis la dernière voix captée ; `Infinity` si aucune voix n'a été captée. */
  sinceVoice(): number;
  /** Libère le micro (pistes arrêtées, traitement fermé). Sans effet la seconde fois. */
  close(): void;
}

type ContextConstructor = new (options?: AudioContextOptions) => AudioContext;

function audioContext(): ContextConstructor | null {
  if (typeof window === 'undefined') return null;
  const scope = window as unknown as { AudioContext?: ContextConstructor; webkitAudioContext?: ContextConstructor };
  return scope.AudioContext ?? scope.webkitAudioContext ?? null;
}

/** Vrai si l'application peut ouvrir le micro et mesurer la voix (contexte sûr, micro et traitement audio présents). */
export function canCaptureVoice(): boolean {
  return typeof window !== 'undefined' && window.isSecureContext !== false && Boolean(navigator.mediaDevices?.getUserMedia) && audioContext() !== null;
}

const wait = (ms: number) => new Promise<void>((resolve) => { window.setTimeout(resolve, ms); });

/**
 * État de la voix d'après les niveaux mesurés (moyennes quadratiques successives, une toutes les 40 ms). Module pur,
 * testé seul : bruit ambiant suivi dans les creux, voix au-dessus du bruit, amplification visant `TARGET_LEVEL`.
 */
export class VoiceMeter {
  /** Bruit ambiant estimé (null avant la première mesure). */
  floor: number | null = null;
  /** Niveau moyen de la voix captée (0 tant qu'aucune voix). */
  speech = 0;
  /** Secondes de voix cumulées. */
  voiced = 0;
  /** Instant (ms) de la dernière voix, ou null. */
  lastVoice: number | null = null;
  /** Dernière mesure. */
  last = 0;
  private readonly recent: number[] = [];

  /** Enregistre une mesure prise à `now` (ms), `step` secondes après la précédente ; rend vrai si c'est de la voix. */
  push(rms: number, now: number, step: number): boolean {
    this.last = rms;
    // Bruit ambiant : le niveau le plus bas de la dernière seconde et demie. Entre deux syllabes, la voix retombe au
    // bruit ; un bruit constant (ventilateur) est reconnu en une seconde et demie. Première mesure bornée : un élève
    // qui parle déjà à l'ouverture n'est pas pris pour du bruit.
    this.recent.push(this.floor === null ? Math.min(rms, START_FLOOR) : rms);
    if (this.recent.length > FLOOR_TICKS) this.recent.shift();
    this.floor = Math.min(...this.recent);
    const voice = rms > Math.max(this.floor * VOICE_RATIO, VOICE_FLOOR);
    if (voice) {
      this.voiced += step;
      this.lastVoice = now;
      this.speech = this.speech === 0 ? rms : rms > this.speech ? this.speech * 0.6 + rms * 0.4 : this.speech * 0.95 + rms * 0.05;
    }
    return voice;
  }

  /** Amplification à appliquer : celle du départ tant qu'aucune voix n'est mesurée, puis celle qui amène la voix au niveau visé. */
  gain(): number {
    if (this.speech === 0) return START_GAIN;
    return Math.min(MAX_GAIN, Math.max(MIN_GAIN, TARGET_LEVEL / this.speech));
  }
}

/**
 * Ouvre le micro (gain automatique, réduction du bruit, annulation d'écho) et prépare la piste amplifiée. Rejette avec
 * l'erreur du navigateur si le micro est refusé ou absent (`NotAllowedError`, `NotFoundError`…). Toujours appeler
 * `close()`.
 */
export async function openVoiceCapture(): Promise<VoiceCapture> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: CONSTRAINTS });
  const microphone = stream.getAudioTracks()[0];
  let closed = false;
  const release = () => stream.getTracks().forEach((track) => track.stop());
  const raw = (): VoiceCapture => ({
    track: microphone, measured: false, level: () => 0, voicedSeconds: () => 0, sinceVoice: () => Infinity,
    close: () => { if (!closed) { closed = true; release(); } },
  });

  const Context = audioContext();
  if (!Context || !microphone) return raw();
  let context: AudioContext;
  try {
    context = new Context({ latencyHint: 'interactive' });
    // Hors d'un geste de l'élève, le traitement audio peut rester suspendu : la piste traitée serait muette.
    if (context.state !== 'running') await Promise.race([context.resume().catch(() => undefined), wait(500)]);
  } catch {
    return raw();
  }
  if (context.state !== 'running') {
    context.close().catch(() => undefined);
    return raw();
  }

  try {
    const source = context.createMediaStreamSource(stream);
    // Sous 85 Hz : ronflement du ventilateur, chocs sur la table. La voix commence plus haut.
    const highpass = context.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = 85;
    const analyser = context.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0;
    const gain = context.createGain();
    gain.gain.value = START_GAIN;
    // Limiteur : la voix forte, une fois amplifiée, ne sature pas.
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -12;
    limiter.knee.value = 8;
    limiter.ratio.value = 14;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.12;
    const output = context.createMediaStreamDestination();
    source.connect(highpass);
    highpass.connect(analyser);
    analyser.connect(gain);
    gain.connect(limiter);
    limiter.connect(output);
    const processed = output.stream.getAudioTracks()[0];
    if (!processed) return raw();

    const meter = new VoiceMeter();
    const samples = new Float32Array(analyser.fftSize);
    let last = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const step = Math.min(0.25, (now - last) / 1000);
      last = now;
      analyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (const sample of samples) sum += sample * sample;
      meter.push(Math.sqrt(sum / samples.length), now, step);
      gain.gain.setTargetAtTime(meter.gain(), context.currentTime, 0.08);
    }, TICK_MS);

    return {
      track: processed,
      measured: true,
      level: () => Math.round(Math.min(1, Math.sqrt((meter.last * meter.gain()) / FULL_SCALE)) * 20) / 20,
      voicedSeconds: () => meter.voiced,
      sinceVoice: () => (meter.lastVoice === null ? Infinity : performance.now() - meter.lastVoice),
      close: () => {
        if (closed) return;
        closed = true;
        window.clearInterval(timer);
        release();
        context.close().catch(() => undefined);
      },
    };
  } catch {
    context.close().catch(() => undefined);
    return raw();
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Piste donnée à la reconnaissance vocale : où, et ce qu'on en sait sur cet appareil
// ---------------------------------------------------------------------------------------------------------------------

/** Premier Chromium dont la reconnaissance accepte une piste (`SpeechRecognition.start(piste)`). */
const TRACK_CHROMIUM = 135;
const STORE = 'linguacap-speech-capture';

/**
 * Ce qu'on sait de la piste sur cet appareil : `ok` (elle marche), `off` (elle ne donnait aucun texte alors que le micro
 * du navigateur, lui, en donnait), `unknown` (à découvrir : l'écoute la surveille).
 */
export type TrackKnowledge = 'ok' | 'off' | 'unknown';

const agent = () => (typeof navigator === 'undefined' ? '' : navigator.userAgent);
const chromiumMajor = (userAgent = agent()) => Number(/(?:Chrome|Chromium)\/(\d+)/.exec(userAgent)?.[1] ?? 0);

/**
 * Google Chrome d'ordinateur (Windows, macOS, Linux) : la piste y est vérifiée (mesures de l'en-tête). Les navigateurs
 * dérivés (Edge, Opera, Brave…) ont leur propre service de reconnaissance et ChromeOS a reçu la piste plus tard : la
 * piste y est essayée sous surveillance.
 */
function verifiedBrowser(): boolean {
  if (typeof navigator === 'undefined' || /CrOS/.test(navigator.userAgent)) return false;
  const brands = (navigator as Navigator & { userAgentData?: { brands?: { brand: string }[] } }).userAgentData?.brands ?? [];
  return brands.some((entry) => entry.brand === 'Google Chrome');
}

function stored(): string {
  try { return window.localStorage.getItem(STORE) ?? ''; } catch { return ''; }
}
function store(value: string) {
  try { window.localStorage.setItem(STORE, value); } catch { /* stockage refusé : on redécouvrira */ }
}

/** Le constat vaut pour une version du navigateur : une mise à jour le remet en jeu. */
export function trackKnowledge(): TrackKnowledge {
  const major = chromiumMajor();
  const value = stored();
  if (value === `off:${major}`) return 'off';
  return value === `ok:${major}` || verifiedBrowser() ? 'ok' : 'unknown';
}
/** Un texte a été reconnu par la piste : elle marche sur cet appareil. */
export const rememberTrackWorks = () => { const value = `ok:${chromiumMajor()}`; if (stored() !== value) store(value); };
/** La piste ne donnait rien et le micro du navigateur a reconnu la suite : il sert seul jusqu'à la prochaine version. */
export const rememberTrackFails = () => store(`off:${chromiumMajor()}`);

/**
 * Vrai si la reconnaissance vocale de ce navigateur accepte la piste de l'application : Chromium d'ordinateur à partir
 * de la version 135. Jamais sur Android ni iOS (reconnaissance du système), ni dans Safari et Firefox.
 */
export function recognitionAcceptsTrack(userAgent = agent(),
  touchPoints = typeof navigator === 'undefined' ? 0 : navigator.maxTouchPoints ?? 0): boolean {
  if (/Android|iPhone|iPad|iPod/i.test(userAgent)) return false;
  // iPad qui se présente comme un Mac.
  if (/Macintosh/.test(userAgent) && touchPoints > 1) return false;
  return chromiumMajor(userAgent) >= TRACK_CHROMIUM;
}

/** Vrai si l'écoute doit ouvrir sa propre capture et la donner à la reconnaissance. */
export function shouldCaptureForRecognition(): boolean {
  return canCaptureVoice() && recognitionAcceptsTrack() && trackKnowledge() !== 'off';
}
