import { LogoMark } from '../../components/Logo';

/**
 * Marque du logo LinguaKarl (le L dont le pied devient une flèche), sans tuile ni lueur. Purement décorative (`aria-hidden`).
 * `glow` est gardé pour compatibilité et n'a plus d'effet.
 */
export function JourneyMark({ size = 44, className = '' }: { size?: number; glow?: boolean; className?: string }) {
  return (
    <span className={`jm${className ? ` ${className}` : ''}`} aria-hidden="true">
      <LogoMark size={size} />
    </span>
  );
}
