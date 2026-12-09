/**
 * Réglages des cartes (GET/PUT /learning/cards/settings) dans un panneau latéral : nouvelles cartes par jour (0 à 30),
 * révisions au plus (20 à 200), faces actives (au moins une).
 */
import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { BookOpen, Ear, Languages, Shapes } from 'lucide-react';
import { Callout, Drawer, SkeletonCard, useToast } from '../../design/kit';
import { requestApi } from '../../integration/api';
import {
  cardFacets, cardLimits, facetLabels, normalizeSettings, notifyCardsChanged, type CardFacet, type CardSettings,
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
          <Range label="Nouvelles cartes par jour" value={settings.newPerDay} min={cardLimits.newPerDayMin} max={cardLimits.newPerDayMax} step={1}
            onChange={(newPerDay) => setSettings({ ...settings, newPerDay })}
            hint={settings.newPerDay === 0 ? 'Aucune nouvelle carte : seulement les révisions.' : `Environ ${estimateMinutes(settings.newPerDay * 3)} min de plus par jour les premiers jours.`}>
            <div className="rc-presets" role="group" aria-label="Valeurs courantes">
              {newPresets.map((value) => (
                <button key={value} type="button" className="kit-chip" aria-pressed={settings.newPerDay === value} onClick={() => setSettings({ ...settings, newPerDay: value })}>{value}</button>
              ))}
            </div>
          </Range>
          <Range label="Révisions par jour, au plus" value={settings.maxReviews} min={cardLimits.maxReviewsMin} max={cardLimits.maxReviewsMax} step={10}
            onChange={(maxReviews) => setSettings({ ...settings, maxReviews })}
            hint="Au-delà, les révisions attendent le lendemain : utile les jours chargés." />
          <fieldset className="rc-facet-options">
            <legend>Faces des cartes</legend>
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
          </fieldset>
          {error && <Callout tone="warning"><p role="alert">{error}</p></Callout>}
        </form>
      )}
    </Drawer>
  );
}
