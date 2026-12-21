/**
 * Les deux logos LinguaKarl (anciennement LinguaCap), aux couleurs de la charte « Cahier » (encre et vert sapin) :
 * - le logo complet (Logo) : le L, le livre ouvert et « LinguaKarl », image /brand/linguakarl-wordmark.png (l'ancien
 *   fichier /brand/linguacap-wordmark.png porte le même dessin, pour les courriels déjà envoyés) ;
 * - la miniature (LogoMark) : le L et ses deux vagues dans un carré vert, dessin vectoriel (favicon, icônes, barre
 *   latérale repliée, petits écrans), couleurs prises dans les jetons (.lc-mark).
 */
const WORDMARK = '/brand/linguakarl-wordmark.png';
const WORDMARK_RATIO = 579 / 144;

export function LogoMark({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <svg className={`lc-mark${className ? ` ${className}` : ''}`} width={size} height={size} viewBox="0 0 64 64"
      aria-hidden="true" focusable="false">
      <rect width="64" height="64" rx="16" fill="currentColor" />
      <path d="M19 12v34q11-5 22 0" fill="none" stroke="var(--mark-stem, #f4f2ec)" strokeWidth="8" strokeLinecap="round" />
      <path d="M25 35q10-7 23-2M25 42q10-6 23-1" fill="none" stroke="var(--mark-wave, #a9cdbd)" strokeWidth="4"
        strokeLinecap="round" />
    </svg>
  );
}

/** Logo complet ; size garde l'échelle de la miniature voisine (28 : en-tête, 22 : pied de page). */
export function Logo({ size = 28, className, alt = 'LinguaKarl' }: { size?: number; className?: string; alt?: string }) {
  const width = Math.round(size * 5.8);
  return (
    <img className={`lc-logo${className ? ` ${className}` : ''}`} src={WORDMARK} alt={alt} width={width}
      height={Math.round(width / WORDMARK_RATIO)} decoding="async" />
  );
}
