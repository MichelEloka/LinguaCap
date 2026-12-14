/**
 * Logo LinguaCap : la marque (un L dont le pied devient une flèche, « garder le cap ») et le nom, composé en texte avec
 * la police des titres. Aucune image : net à toutes les tailles, couleur de la marque prise dans les jetons (.lc-mark).
 */
export function LogoMark({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <svg className={`lc-mark${className ? ` ${className}` : ''}`} width={size} height={size} viewBox="0 0 64 64"
      aria-hidden="true" focusable="false">
      <rect width="64" height="64" rx="14" fill="currentColor" />
      <path d="M17 13h10v27h10v-6l13 11-13 11v-6H17z" fill="var(--paper, #f4f2ec)" />
    </svg>
  );
}

export function Logo({ size = 28, name = true, className }: { size?: number; name?: boolean; className?: string }) {
  return (
    <span className={`lc-logo${className ? ` ${className}` : ''}`}>
      <LogoMark size={size} />
      {name && <span className="lc-logo-name">LinguaCap</span>}
    </span>
  );
}
