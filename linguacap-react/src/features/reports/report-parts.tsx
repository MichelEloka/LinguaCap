/** Briques communes des listes et du détail des signalements : titre de l'élément, tuile de catégorie, extrait, état. */
import { useEffect, useState } from 'react';
import { FlaskConical, MonitorSmartphone } from 'lucide-react';
import { Badge, type BadgeTone } from '../../components/ui';
import { anchorKindLabels } from '../../integration/exchanges';
import {
  featureTitleOf, reportContextLabels, reportResolutionLabels, reportStatusLabels, type Report, type ReportEvent,
} from '../../integration/reports';
import { BilingualText } from '../pilot/bilingual';
import { categoryIcons } from './ReportDialog';

/** Titre de l'élément signalé : activité (partie d'examen, séquence du Ciné-club), message, réponse, écran, fonctionnalité. */
export function targetTitle(report: Report) {
  const { target } = report;
  if (target.kind === 'feature') return featureTitleOf(target.featureId);
  if (target.kind === 'activity') {
    return target.activityTitle ?? (target.context === 'exam' ? 'Examen de passage' : target.context === 'cine' ? 'Séquence du Ciné-club' : 'Activité');
  }
  if (target.kind === 'screen') return report.screen ?? 'Écran';
  if (target.kind === 'peer_message') return 'Message entre élèves';
  if (target.kind === 'wall_post') return 'Publication du fil de l’école';
  if (target.kind === 'group_message') return 'Message d’un groupe';
  return target.kind === 'message' ? 'Message d’un fil' : 'Réponse à une question';
}

/** Ligne de contexte : « Bibliothèque · A2 · Passage de la leçon », « Écran », « Fil de messages ». */
export function targetMeta(report: Report) {
  const { target } = report;
  if (target.kind === 'activity') {
    return [target.context ? reportContextLabels[target.context] : null, target.levelCode,
      target.anchor ? target.anchor.kind === 'activity' ? 'Toute l’activité' : anchorKindLabels[target.anchor.kind] : null].filter(Boolean).join(' · ');
  }
  if (target.kind === 'screen') return target.context === 'exam' ? 'Écran d’examen' : 'Écran de l’application';
  if (target.kind === 'feature') return 'Retour de testeur';
  if (target.kind === 'message') return 'Fil de messages';
  if (target.kind === 'peer_message') return 'Messages entre élèves';
  if (target.kind === 'wall_post') return 'Fil de l’école';
  if (target.kind === 'group_message') return 'Groupe de discussion';
  return ['Question sur le cours', target.levelCode, target.activityTitle].filter(Boolean).join(' · ');
}

export function CategoryTile({ report, size = 40 }: { report: Pick<Report, 'category'>; size?: number }) {
  const Icon = categoryIcons[report.category];
  return <span className={`rp-tile is-${report.category}`} style={{ width: size, height: size }} aria-hidden="true"><Icon size={Math.round(size * .48)} /></span>;
}

/**
 * Pastille d'état sobre (charte « Cahier ») : nouveau et en cours en pastille neutre, résolu en accent, clos ou refusé en
 * contour. Les teintes des contrats (`reportStatusLabels`, `feedbackState`) sont ramenées à ce jeu réduit.
 */
export function calmTone(tone: BadgeTone): BadgeTone {
  if (tone === 'green') return 'green';
  if (tone === 'neutral' || tone === 'red' || tone === 'violet') return 'violet';
  return 'neutral';
}

export function StatusBadge({ report, side }: { report: Pick<Report, 'status' | 'resolution'> & { target?: Pick<Report['target'], 'kind'> }; side: 'reporter' | 'staff' }) {
  const status = reportStatusLabels[report.status];
  // Retour de testeur (EVO-058) : « Pris en compte », et « Corrigé, à retester » pour une correction.
  const feature = report.target?.kind === 'feature';
  const resolution = report.resolution ? feature && report.resolution === 'fixed' ? 'Corrigé, à retester' : reportResolutionLabels[report.resolution] : '';
  const label = side === 'staff' && report.status === 'resolved' && resolution ? `Résolu · ${resolution}`
    : feature && report.status === 'in_progress' ? 'Pris en compte' : status[side];
  return <Badge tone={calmTone(status.tone)}>{label}</Badge>;
}

/** Un extrait à citer sur les cartes du signaleur (ni vide, ni simple titre de l'activité entière). */
export const hasQuote = (report: Report) => Boolean(report.target.excerpt)
  && !(report.target.anchor?.kind === 'activity' && report.target.excerpt === report.target.activityTitle);

/** Élément cité : extrait, titre de l'activité entière, ou chemin de l'écran. */
export function ReportQuote({ report, compact = false }: { report: Report; compact?: boolean }) {
  const { target } = report;
  const className = `ex-quote rp-quote${compact ? ' is-compact' : ''}${target.messageHidden ? ' is-hidden' : ''}`;
  if (target.kind === 'feature') {
    return (
      <figure className={className}>
        <figcaption>Fonctionnalité testée</figcaption>
        <p className="rp-screen"><FlaskConical size={15} aria-hidden="true" /> <strong>{featureTitleOf(target.featureId)}</strong></p>
        {target.featureId && <p><code className="rp-path">{target.featureId}</code></p>}
      </figure>
    );
  }
  if (target.kind === 'screen') {
    return (
      <figure className={className}>
        <figcaption>Écran</figcaption>
        <p className="rp-screen"><MonitorSmartphone size={15} aria-hidden="true" /> <code className="rp-path">{report.screen}</code></p>
        {target.excerpt && <blockquote><BilingualText text={target.excerpt} /></blockquote>}
      </figure>
    );
  }
  const caption = target.kind === 'activity'
    ? target.anchor && target.anchor.kind !== 'activity' ? anchorKindLabels[target.anchor.kind] : 'Toute l’activité'
    : target.kind === 'message' || target.kind === 'peer_message' || target.kind === 'group_message' ? 'Message cité' : target.kind === 'wall_post' ? 'Publication citée' : 'Réponse citée';
  return (
    <figure className={className}>
      <figcaption>{caption}{target.messageHidden && <span className="rp-hidden-chip"> · masqué</span>}</figcaption>
      {target.excerpt ? <blockquote><BilingualText text={target.excerpt} /></blockquote>
        : target.messageHidden ? <p className="rp-hidden-text">Message masqué par la modération</p> : <p>{targetTitle(report)}</p>}
    </figure>
  );
}

/** Dernière parole de l'équipe visible du signaleur (réponse, ou message joint à la clôture). */
export const lastAnswer = (events: ReportEvent[]) => [...events].reverse().find((event) => event.visibleToReporter && event.text
  && (event.kind === 'reply' || event.kind === 'status'));

const compactQuery = '(max-width: 980px)';
export function useCompact() {
  const [compact, setCompact] = useState(() => window.matchMedia(compactQuery).matches);
  useEffect(() => {
    const media = window.matchMedia(compactQuery);
    const change = () => setCompact(media.matches);
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);
  return compact;
}
