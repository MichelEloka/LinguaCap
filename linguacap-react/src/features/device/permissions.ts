/**
 * Autorisations de l'appareil (EVO-078) : le micro (exercices de prononciation, enregistrements), le son (rien à
 * autoriser : un essai le débloque sur iPhone) ; les notifications sont dans integration/push.ts. Les photos et fichiers
 * se choisissent au moment de l'envoi (sélecteur du système) : rien à autoriser à l'avance.
 * En mode démonstration, le micro est simulé (aucune fenêtre du navigateur).
 */
import { isMockMode } from '../../integration/api';

export type MicrophoneState = 'granted' | 'denied' | 'prompt' | 'unsupported';

const mockMicrophoneKey = 'linguacap.mock-microphone';

function microphoneCapable(): boolean {
  return typeof window !== 'undefined' && window.isSecureContext && Boolean(navigator.mediaDevices?.getUserMedia);
}

/** État de l'autorisation du micro, sans rien demander (« prompt » si le navigateur ne le dit pas). */
export async function microphoneState(): Promise<MicrophoneState> {
  if (isMockMode) {
    const value = window.sessionStorage.getItem(mockMicrophoneKey);
    return value === 'granted' || value === 'denied' ? value : 'prompt';
  }
  if (!microphoneCapable()) return 'unsupported';
  try {
    const status = await navigator.permissions.query({ name: 'microphone' as PermissionName });
    return status.state === 'granted' || status.state === 'denied' ? status.state : 'prompt';
  } catch {
    return 'prompt';
  }
}

/** Demande le micro (fenêtre du système), puis le relâche aussitôt. */
export async function askMicrophone(): Promise<MicrophoneState> {
  if (isMockMode) {
    window.sessionStorage.setItem(mockMicrophoneKey, 'granted');
    return 'granted';
  }
  if (!microphoneCapable()) return 'unsupported';
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    for (const track of stream.getTracks()) track.stop();
    return 'granted';
  } catch (error) {
    const name = error instanceof Error ? error.name : '';
    if (name === 'NotFoundError' || name === 'NotReadableError' || name === 'OverconstrainedError') return 'unsupported';
    return 'denied';
  }
}

/** Deux notes courtes : vérifie le son et le débloque pour les leçons (iPhone exige un geste). */
export async function playTestSound(): Promise<boolean> {
  const Context = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Context) return false;
  try {
    const context = new Context();
    await context.resume();
    const start = context.currentTime + 0.02;
    [523.25, 783.99].forEach((frequency, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.value = frequency;
      const at = start + index * 0.18;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.25, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.16);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(at);
      oscillator.stop(at + 0.17);
    });
    window.setTimeout(() => { void context.close().catch(() => undefined); }, 800);
    return true;
  } catch {
    return false;
  }
}
