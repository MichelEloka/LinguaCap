/**
 * Réglage de l'aide contextuelle (EVO-119), dans Mon profil › Préférences : montrer l'aide de temps en temps ou la couper,
 * et « Revoir toutes les aides » (les choix « plus tard » et « je maîtrise déjà » sont effacés). Valable sur tous les
 * appareils du compte ; l'espace ouvert relit le nouvel état (`helpChangedEvent`).
 */
import { useEffect, useState } from 'react';
import { Lightbulb, LightbulbOff, RotateCcw } from 'lucide-react';
import { Card, useToast } from '../../design/kit';
import { fetchHelpState, resetHelpTips, saveHelpSettings, type HelpState } from '../../integration/help';
import { errorText } from '../exchanges/common';
import { helpChangedEvent } from './ContextualHelp';
import './help.css';

export function HelpPreferences({ token }: { token: string }) {
  const toast = useToast();
  const [state, setState] = useState<HelpState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    fetchHelpState(token).then((value) => { if (active) setState(value); }, (failure: unknown) => { if (active) setError(errorText(failure)); });
    return () => { active = false; };
  }, [token]);

  async function apply(action: () => Promise<HelpState>, message: (value: HelpState) => string) {
    setBusy(true);
    setError('');
    try {
      const value = await action();
      setState(value);
      window.dispatchEvent(new CustomEvent(helpChangedEvent, { detail: value }));
      toast(message(value));
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  const enabled = state?.enabled === true;
  const settled = state?.choices.length ?? 0;
  return (
    <Card title="Aide contextuelle" icon={<Lightbulb size={18} />}
      description="De temps en temps, une bulle montre où se trouve une fonctionnalité et à quoi elle sert. Une par jour au plus, jamais pendant une séance ou un exercice ; vos choix valent sur tous vos appareils.">
      <label className={`pf-toggle${enabled ? ' is-on' : ''}`}>
        <span className="pf-toggle-icon" aria-hidden="true">{enabled ? <Lightbulb size={18} /> : <LightbulbOff size={18} />}</span>
        <span className="pf-toggle-text">
          <strong>Montrer l’aide de temps en temps</strong>
          <small>{enabled ? 'Les bulles d’aide apparaissent de temps en temps.' : 'Aide coupée : aucune bulle d’aide ne s’affiche.'}</small>
        </span>
        <input type="checkbox" role="switch" className="pf-switch" checked={enabled} disabled={busy || state === null}
          onChange={(event) => {
            const next = event.target.checked;
            void apply(() => saveHelpSettings(token, next), (value) => (value.enabled ? 'L’aide contextuelle est activée.' : 'L’aide contextuelle est coupée.'));
          }} />
      </label>
      <div className="hp-pref-actions">
        <button type="button" className="btn btn-outline btn-sm" disabled={busy || state === null}
          onClick={() => void apply(() => resetHelpTips(token), () => 'Toutes les aides reviendront, une à la fois.')}>
          <RotateCcw size={15} aria-hidden="true" /> Revoir toutes les aides
        </button>
        {settled > 0 && <p className="hp-pref-note">{settled === 1 ? '1 aide déjà vue' : `${settled} aides déjà vues`} (plus tard ou maîtrisées).</p>}
      </div>
      {error && <p className="inline-message warning" role="alert">{error}</p>}
    </Card>
  );
}
