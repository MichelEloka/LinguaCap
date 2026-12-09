/**
 * Éditeur du catalogue, versions d'entraînement et de certification (EVO-045) : champs propres aux banques.
 * - module d'une banque d'entraînement : type d'exercices (`practice.skill`) ;
 * - module d'une banque de certification : numéro du modèle, seuil indicatif, et pour chaque épreuve durée, seuil et conseils ;
 * - activité : étiquettes (thèmes, notions), difficulté ; pour une partie d'épreuve, épreuve, numéro (Teil) et points.
 * Les formulaires reçoivent l'état de verrouillage en propriété : ce fichier ne dépend pas du contexte de l'éditeur.
 */
import { useState } from 'react';
import { Award, Dumbbell, Lightbulb } from 'lucide-react';
import { Badge } from '../../components/ui';
import { Segmented } from '../../design/kit';
import {
  certificationSections, difficultyLabels, practiceEditorLimits, practiceSkillHints, practiceSkillLabels, practiceSkills, sectionLabels, tagLabel,
  trackKindLabels, type CertificationSection, type PracticeActivityMeta, type PracticeModuleMeta, type PracticeSectionMeta, type PracticeSkill,
  type TrackKind,
} from '../../integration/practice';
import { Collapsible } from '../pilot/editor-parts';
import './practice.css';

const limits = practiceEditorLimits;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(value || 0)));

/** Pastille du genre d'une version (cours, entraînement, certification). */
export function TrackKindBadge({ kind }: { kind: TrackKind | undefined }) {
  const value = kind ?? 'course';
  if (value === 'course') return <Badge tone="neutral">{trackKindLabels.course}</Badge>;
  return <Badge tone={value === 'practice' ? 'violet' : 'amber'}>{value === 'practice' ? <Dumbbell size={12} aria-hidden="true" /> : <Award size={12} aria-hidden="true" />} {trackKindLabels[value]}</Badge>;
}

/** Épreuves par défaut d'un nouveau modèle (durées indicatives B1, à ajuster par niveau). */
export function defaultSections(): PracticeSectionMeta[] {
  const minutes: Record<CertificationSection, number> = { lesen: 65, hoeren: 40, schreiben: 60, sprechen: 15 };
  return certificationSections.map((section) => ({ section, minutes: minutes[section], passPercent: 60, strategies: '' }));
}
export function defaultModulePractice(kind: TrackKind, taken: number): PracticeModuleMeta | null {
  if (kind === 'practice') return { skill: 'vocabulaire' };
  if (kind === 'certification') return { skill: 'certification', model: taken + 1, passPercent: 60, sections: defaultSections() };
  return null;
}
export const defaultActivityPractice = (kind: TrackKind): PracticeActivityMeta | null =>
  (kind === 'course' ? null : { tags: [], difficulty: 1, ...(kind === 'certification' ? { section: 'lesen' as const, teil: 1, maxPoints: 6 } : {}) });

/** Complément de la ligne d'une activité dans la liste du module : « Lesen · Teil 1 · 6 points » ou « Consolidation ». */
export function practiceRowLabel(kind: TrackKind, practice: PracticeActivityMeta | null | undefined) {
  if (kind === 'course' || !practice) return null;
  if (kind === 'certification' && practice.section) {
    return `${sectionLabels[practice.section].de} · Teil ${practice.teil ?? 1}${practice.maxPoints ? ` · ${practice.maxPoints} point${practice.maxPoints > 1 ? 's' : ''}` : ''}`;
  }
  return difficultyLabels[clamp(practice.difficulty, 1, 3)];
}

// ---------------------------------------------------------------------------------------------------------------------
// Module
// ---------------------------------------------------------------------------------------------------------------------

export function ModulePracticeEditor({ kind, practice, path, locked, warning, onChange }: {
  kind: TrackKind; practice: PracticeModuleMeta | null | undefined; path: string; locked: boolean; warning: boolean;
  onChange: (practice: PracticeModuleMeta) => void;
}) {
  if (kind === 'course') return null;
  const value = practice ?? defaultModulePractice(kind, 0) as PracticeModuleMeta;
  if (kind === 'practice') {
    const skill = (value.skill === 'certification' ? 'vocabulaire' : value.skill) as PracticeSkill;
    return (
      <Collapsible title="Type d’exercices" icon={<Dumbbell size={17} />} defaultOpen path={`${path}.practice`} tone={warning ? 'warning' : undefined}
        meta={<Badge tone="violet">{practiceSkillLabels[skill]}</Badge>}>
        <fieldset className="ed-fields" disabled={locked}>
          <label>Type<select value={skill} onChange={(event) => onChange({ skill: event.target.value as PracticeSkill })}>
            {practiceSkills.map((item) => <option key={item} value={item}>{practiceSkillLabels[item]}</option>)}
          </select>
            <small className="ed-help">{practiceSkillHints[skill]}. Le module devient une page de l’espace exercices ; chaque activité est une série.</small></label>
        </fieldset>
      </Collapsible>
    );
  }
  const sections = value.sections?.length ? value.sections : defaultSections();
  const setSection = (index: number, next: Partial<PracticeSectionMeta>) =>
    onChange({ ...value, skill: 'certification', sections: sections.map((item, position) => (position === index ? { ...item, ...next } : item)) });
  return (
    <Collapsible title="Modèle d’épreuves" icon={<Award size={17} />} defaultOpen path={`${path}.practice`} tone={warning ? 'warning' : undefined}
      meta={<Badge tone="amber">Modèle {value.model ?? 1}</Badge>}>
      <fieldset className="ed-fields" disabled={locked}>
        <div className="ed-grid-2">
          <label>Numéro du modèle<input type="number" min={1} max={9} value={value.model ?? 1}
            onChange={(event) => onChange({ ...value, skill: 'certification', model: clamp(Number(event.target.value), 1, 9) })} /></label>
          <label>Seuil indicatif du modèle (%)<input type="number" min={limits.modelPassMin} max={limits.modelPassMax} value={value.passPercent ?? 60}
            onChange={(event) => onChange({ ...value, skill: 'certification', passPercent: Number(event.target.value) })} />
            <small className="ed-help">Entre {limits.modelPassMin} et {limits.modelPassMax} %. Affiché comme indicatif, jamais comme une réussite officielle.</small></label>
        </div>
      </fieldset>
      <ol className="xs-ed-sections">
        {sections.map((item, index) => (
          <li key={item.section} className="xs-ed-section" data-path={`${path}.practice.sections[${index}]`}>
            <p className="xs-ed-section-title"><strong>{sectionLabels[item.section].de}</strong> <span>{sectionLabels[item.section].fr}</span></p>
            <fieldset className="ed-fields" disabled={locked}>
              <div className="ed-grid-2">
                <label>Durée (minutes)<input type="number" min={limits.sectionMinutesMin} max={limits.sectionMinutesMax} value={item.minutes}
                  onChange={(event) => setSection(index, { minutes: Number(event.target.value) })} /></label>
                <label>Seuil de l’épreuve (%)<input type="number" min={limits.modelPassMin} max={limits.modelPassMax} value={item.passPercent ?? value.passPercent ?? 60}
                  onChange={(event) => setSection(index, { passPercent: Number(event.target.value) })} /></label>
              </div>
              <label><span className="xs-ed-label"><Lightbulb size={14} aria-hidden="true" /> Conseils pour l’épreuve</span>
                <textarea rows={3} maxLength={limits.strategiesChars} value={item.strategies ?? ''} placeholder="Lisez d’abord les questions, puis le texte…"
                  onChange={(event) => setSection(index, { strategies: event.target.value })} /></label>
            </fieldset>
          </li>
        ))}
      </ol>
      <p className="ed-help">Le barème de chaque épreuve est la somme des points de ses parties (réglés dans chaque activité).</p>
    </Collapsible>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Activité
// ---------------------------------------------------------------------------------------------------------------------

/** « thema:wohnen, gram:perfekt » ↔ liste ; une étiquette sans préfixe reste telle quelle. */
const tagsText = (tags: string[]) => tags.join(', ');
const parseTags = (text: string) => [...new Set(text.split(',').map((tag) => tag.trim().toLocaleLowerCase('de')).filter(Boolean))]
  .slice(0, limits.tags).map((tag) => tag.slice(0, limits.tagChars));

export function ActivityPracticeEditor({ kind, practice, path, locked, warning, onChange }: {
  kind: TrackKind; practice: PracticeActivityMeta | null | undefined; path: string; locked: boolean; warning: boolean;
  onChange: (practice: PracticeActivityMeta) => void;
}) {
  const value = practice ?? defaultActivityPractice(kind);
  const [draft, setDraft] = useState(() => tagsText(value?.tags ?? []));
  if (kind === 'course' || !value) return null;
  const difficulty = String(clamp(value.difficulty, 1, 3)) as '1' | '2' | '3';
  const certification = kind === 'certification';
  return (
    <Collapsible title={certification ? 'Partie d’épreuve' : 'Série d’entraînement'} icon={certification ? <Award size={17} /> : <Dumbbell size={17} />}
      defaultOpen path={`${path}.practice`} tone={warning ? 'warning' : undefined}
      meta={certification && value.section ? <Badge tone="amber">{sectionLabels[value.section].de} · Teil {value.teil ?? 1}</Badge> : <Badge tone="violet">{difficultyLabels[Number(difficulty)]}</Badge>}>
      <fieldset className="ed-fields" disabled={locked}>
        {certification && (
          <div className="xs-ed-grid-3">
            <label>Épreuve<select value={value.section ?? 'lesen'} onChange={(event) => onChange({ ...value, section: event.target.value as CertificationSection })}>
              {certificationSections.map((item) => <option key={item} value={item}>{sectionLabels[item].de} · {sectionLabels[item].fr}</option>)}
            </select></label>
            <label>Partie (Teil)<input type="number" min={1} max={6} value={value.teil ?? 1}
              onChange={(event) => onChange({ ...value, teil: clamp(Number(event.target.value), 1, 6) })} /></label>
            <label>Points<input type="number" min={1} max={100} value={value.maxPoints ?? 1}
              onChange={(event) => onChange({ ...value, maxPoints: clamp(Number(event.target.value), 1, 100) })} /></label>
          </div>
        )}
        <div className="xs-ed-difficulty">
          <span className="xs-ed-label">Difficulté</span>
          <Segmented label="Difficulté" value={difficulty} onChange={(next) => onChange({ ...value, difficulty: Number(next) })}
            options={(['1', '2', '3'] as const).map((item) => ({ value: item, label: difficultyLabels[Number(item)] }))} />
        </div>
        <label>Étiquettes<input value={draft} maxLength={limits.tags * (limits.tagChars + 2)} placeholder="thema:wohnen, gram:perfekt"
          onChange={(event) => setDraft(event.target.value)} onBlur={() => { const tags = parseTags(draft); setDraft(tagsText(tags)); onChange({ ...value, tags }); }} />
          <small className="ed-help">Séparées par des virgules, {limits.tags} au plus : « thema: » pour un thème, « gram: » pour une notion. Elles servent de filtres dans l’espace exercices.</small></label>
        {value.tags.length > 0 && (
          <p className="xs-ed-tags" aria-label="Aperçu des filtres">
            {value.tags.map((tag) => <span key={tag} className={`xs-tag is-${tag.startsWith('thema:') ? 'thema' : tag.startsWith('gram:') ? 'gram' : 'other'}`}>{tagLabel(tag)}</span>)}
          </p>
        )}
      </fieldset>
    </Collapsible>
  );
}
