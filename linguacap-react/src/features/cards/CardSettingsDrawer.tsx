/**
 * Réglages des cartes (GET/PUT /learning/cards/settings) dans un panneau latéral, par sections (EVO-124) : Séance (durée),
 * Nouvelles cartes (nombre, place, ordre), Révisions (plafond, ordre), Faces, Mémorisation (exigence de FSRS), Rappels
 * (activer, heure de Paris) et Affichage (son automatique, exemples). Les champs ajoutés sont facultatifs au PUT : un
 * service d'avant EVO-124 garde ses trois réglages.
 */
import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { BookOpen, Ear, Languages, Shapes } from 'lucide-react';
import { Callout, Drawer, SkeletonCard, useToast } from '../../design/kit';
import { requestApi } from '../../integration/api';
import {
  cardFacets, cardLimits, facetLabels, memoryNotice, newOrderLabels, newPositionLabels, normalizeSettings, notifyCardsChanged,
  retentionLabels, reviewOrderLabels, sessionMinuteChoices, type CardFacet, type CardSettings, type NewOrder, type NewPosition,
  type ReviewOrder,
} from '../../integration/cards';
import { errorText, estimateMinutes } from './cards-data';
import './cards.css';

const facetIcons: Record<CardFacet, ReactNode> = {
  meaning: <BookOpen size={18} aria-hidden="true" />,
  recall: <Languages size={18} aria-hidden="true" />,
  gender: <Shapes size={18} aria-hidden="true" />,
  pronunciation: <Ear size={18} aria-hidden="true" />,
};
const newPresets = [5, 10, 15, 20];
const hours = Array.from({ length: 15 }, (_, index) => index + 7);

function Range({ label, value, min, max, step, onChange, hint, children }: {
  label: string; value: number; min: number; max: number; step: number; onChange: (value: number) => void; hint: string; children?: ReactNode;
}) {
  const id = useId();
  const percent = ((value - min) / (max - min)) * 100;
  return (
    <div className="rc-setting">
      <div className="rc-setting-head">
        <label htmlFor={id}>{label}</label>
        <output htmlFor={id} className="rc-setting-value">{value}</output>
      </div>
      <input id={id} className="rc-range" type="range" min={min} max={max} step={step} value={value}
        style={{ ['--p' as string]: `${percent}%` }} onChange={(event) => onChange(Number(event.target.value))} aria-describedby={`${id}-hint`} />
      <p id={`${id}-hint`} className="rc-setting-hint">{hint}</p>
      {children}
    </div>
  );
}

function Choice<T extends string | number>({ label, value, options, onChange, hint }: {
  label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void; hint?: string;
}) {
  const id = useId();
  return (
    <div className="rc-setting">
      <div className="rc-setting-head"><label htmlFor={id}>{label}</label></div>
      <select id={id} className="rc-select" value={String(value)} aria-describedby={hint ? `${id}-hint` : undefined}
        onChange={(event) => onChange(options.find((option) => String(option.value) === event.target.value)?.value as T)}>
        {options.map((option) => <option key={String(option.value)} value={String(option.value)}>{option.label}</option>)}
      </select>
      {hint && <p id={`${id}-hint`} className="rc-setting-hint">{hint}</p>}
    </div>
  );
}

function Toggle({ label, hint, checked, onChange }: { label: string; hint: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className={`rc-facet-option${checked ? ' is-checked' : ''}`}>
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span className="rc-facet-text"><strong>{label}</strong><small>{hint}</small></span>
    </label>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <fieldset className="rc-facet-options"><legend>{title}</legend>{children}</fieldset>;
}

const pairs = <T extends string>(labels: Record<T, string>) => (Object.keys(labels) as T[]).map((value) => ({ value, label: labels[value] }));

export function CardSettingsDrawer({ token, onClose, onSaved }: { token: string; onClose: () => void; onSaved?: (settings: CardSettings) => void }) {
  const toast = useToast();
  const formId = useId();
  const [settings, setSettings] = useState<CardSettings | null>(null);
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    requestApi<CardSettings>('/learning/cards/settings', token).then(
      (value) => { if (active) setSettings(normalizeSettings(value)); },
      (failed: unknown) => { if (active) setFailure(errorText(failed)); },
    );
    return () => { active = false; };
  }, [token]);

  function toggle(facet: CardFacet) {
    setSettings((value) => {
      if (!value) return value;
      const facets = value.facets.includes(facet) ? value.facets.filter((item) => item !== facet) : cardFacets.filter((item) => item === facet || value.facets.includes(item));
      return { ...value, facets };
    });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settings) return;
    if (!settings.facets.length) { setError('Gardez au moins une face active.'); return; }
    setBusy(true);
    setError('');
    try {
      const saved = normalizeSettings(await requestApi<CardSettings>('/learning/cards/settings', token, { method: 'PUT', body: settings }));
      toast('Réglages des cartes enregistrés.');
      notifyCardsChanged();
      onSaved?.(saved);
      onClose();
    } catch (failed) {
      setError(errorText(failed));
      setBusy(false);
    }
  }

  const set = (patch: Partial<CardSettings>) => setSettings((value) => (value ? { ...value, ...patch } : value));
  const retention = retentionLabels.find((item) => item.value === settings?.retention) ?? retentionLabels[0];

  return (
    <Drawer title="Réglages des cartes" description="Ils valent pour « Mes cartes » et pour l’étape des cartes de chaque révision de module." onClose={onClose}
      footer={<div className="rc-drawer-actions">
        <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
        <button type="submit" form={formId} className="btn btn-primary" disabled={!settings || busy}>{busy ? 'Enregistrement…' : 'Enregistrer'}</button>
      </div>}>
      {failure ? (
        <div role="alert"><Callout tone="warning" title="Réglages indisponibles"><p>{failure}</p></Callout></div>
      ) : !settings ? (
        <SkeletonCard lines={5} label="Chargement des réglages…" />
      ) : (
        <form id={formId} className="rc-settings" onSubmit={submit}>
          <Section title="Séance">
            <Choice<number> label="Durée d’une séance de « Mes cartes »" value={settings.sessionMinutes ?? 0}
              options={[{ value: 0, label: 'Sans limite' }, ...sessionMinuteChoices.map((value) => ({ value, label: `${value} minutes` }))]}
              onChange={(value) => set({ sessionMinutes: value === 0 ? null : value })}
              hint={settings.sessionMinutes ? 'Le nombre de cartes suit votre rythme habituel ; à la fin du temps, vous pouvez continuer.' : 'Toutes les cartes du jour, à votre rythme.'} />
          </Section>
          <Section title="Nouvelles cartes">
            <Range label="Nouvelles cartes par jour" value={settings.newPerDay} min={cardLimits.newPerDayMin} max={cardLimits.newPerDayMax} step={1}
              onChange={(newPerDay) => set({ newPerDay })}
              hint={settings.newPerDay === 0 ? 'Aucune nouvelle carte : seulement les révisions.' : `Environ ${estimateMinutes(settings.newPerDay * 3)} min de plus par jour les premiers jours.`}>
              <div className="rc-presets" role="group" aria-label="Valeurs courantes">
                {newPresets.map((value) => (
                  <button key={value} type="button" className="kit-chip" aria-pressed={settings.newPerDay === value} onClick={() => set({ newPerDay: value })}>{value}</button>
                ))}
              </div>
            </Range>
            <Choice<NewPosition> label="Place des nouvelles cartes" value={settings.newPosition} options={pairs(newPositionLabels)} onChange={(newPosition) => set({ newPosition })} />
            <Choice<NewOrder> label="Ordre des nouvelles cartes" value={settings.newOrder} options={pairs(newOrderLabels)} onChange={(newOrder) => set({ newOrder })} />
          </Section>
          <Section title="Révisions">
            <Range label="Révisions par jour, au plus" value={settings.maxReviews} min={cardLimits.maxReviewsMin} max={cardLimits.maxReviewsMax} step={10}
              onChange={(maxReviews) => set({ maxReviews })} hint="Au-delà, les révisions attendent le lendemain : utile les jours chargés." />
            <Choice<ReviewOrder> label="Ordre des révisions" value={settings.reviewOrder} options={pairs(reviewOrderLabels)} onChange={(reviewOrder) => set({ reviewOrder })} />
          </Section>
          <Section title="Faces des cartes">
            {cardFacets.map((facet) => {
              const checked = settings.facets.includes(facet);
              return (
                <label key={facet} className={`rc-facet-option${checked ? ' is-checked' : ''}`}>
                  <input type="checkbox" checked={checked} onChange={() => toggle(facet)} />
                  <span className="rc-facet-icon">{facetIcons[facet]}</span>
                  <span className="rc-facet-text"><strong>{facetLabels[facet].label}</strong><small>{facetLabels[facet].description}</small></span>
                </label>
              );
            })}
          </Section>
          <Section title="Mémorisation">
            <p className="rc-setting-hint">{memoryNotice.text}</p>
            <Choice<number> label="Exigence" value={settings.retention} options={retentionLabels.map(({ value, label }) => ({ value, label }))}
              onChange={(value) => set({ retention: value })} hint={retention.hint} />
          </Section>
          <Section title="Rappels">
            <Toggle label="Me rappeler de réviser" hint="Un avis si des cartes vous attendent et que vous n’avez pas encore révisé ce jour-là."
              checked={settings.reminderEnabled} onChange={(reminderEnabled) => set({ reminderEnabled })} />
            {settings.reminderEnabled && (
              <Choice<number> label="Heure du rappel" value={settings.reminderHour} options={hours.map((value) => ({ value, label: `${value} h` }))}
                onChange={(reminderHour) => set({ reminderHour })} hint="Heure de Paris ; l’avis part dans les trois heures qui suivent." />
            )}
          </Section>
          <Section title="Affichage">
            <Toggle label="Son automatique" hint="Le mot est prononcé dès que la carte s’affiche, quand il a un son." checked={settings.autoplayAudio}
              onChange={(autoplayAudio) => set({ autoplayAudio })} />
            <Toggle label="Exemples" hint="Une phrase d’exemple au dos de la carte, quand le cours en donne une." checked={settings.showExamples}
              onChange={(showExamples) => set({ showExamples })} />
          </Section>
          {error && <Callout tone="warning"><p role="alert">{error}</p></Callout>}
        </form>
      )}
    </Drawer>
  );
}
