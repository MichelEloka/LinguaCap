/**
 * « Donner mon avis » (EVO-091), ouvert depuis le menu du compte : avis sur LinguaKlar en général ou sur une fonctionnalité
 * (rubrique de l'espace de l'appelant ou commune), note facultative de la fonctionnalité, écran actuel joint si l'on veut.
 * Lu par l'administration seule, qui répond dans « Mes retours ». Un problème se signale à part (« Signaler un problème »).
 */
import { useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Flag, Send } from 'lucide-react';
import { Drawer, Segmented } from '../../design/kit';
import { Checkbox, SelectField, SubmitButton, TextAreaField } from '../../design/kit-form';
import type { AccountRole } from '../../integration/api';
import {
  feedbackAreasFor, feedbackLimits, feedbackTextProblem, featureTarget, ratingBody, saveRating, sendFeedback,
  type FeedbackItem, type Rating,
} from '../../integration/feedback';
import { screenPattern } from '../../integration/reports';
import { errorText, newClientId } from '../exchanges/common';
import { StarPicker } from './ratings';
import { rememberItem, rememberRating } from './store';
import './feedback.css';

type Scope = 'app' | 'feature';

export function FeedbackDialog({ token, role, screen, onClose, onReportProblem }: {
  token: string; role: AccountRole; screen: string; onClose: () => void; onReportProblem?: () => void;
}) {
  const areas = useMemo(() => feedbackAreasFor(role), [role]);
  const [scope, setScope] = useState<Scope>('app');
  const [area, setArea] = useState('');
  const [stars, setStars] = useState<number | null>(null);
  const [text, setText] = useState('');
  const [joinScreen, setJoinScreen] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<{ item?: FeedbackItem; rating?: Rating } | null>(null);
  const clientId = useRef(newClientId());
  const formId = useId();
  const areaId = useId();
  const textId = useId();
  const pattern = screenPattern(screen);

  async function submit() {
    if (scope === 'feature' && !area) { setError('Choisissez la fonctionnalité concernée.'); return; }
    // Une note de la fonctionnalité rend le texte facultatif (il devient son commentaire).
    const rated = scope === 'feature' && stars !== null;
    const problem = feedbackTextProblem(text, { required: !rated });
    if (problem) { setError(problem); return; }
    setBusy(true);
    setError('');
    try {
      if (rated) {
        const target = featureTarget(area);
        const rating = await saveRating(token, target, ratingBody(target, stars, [], text));
        void rememberRating(token, rating);
        setSent({ rating });
      } else {
        const item = await sendFeedback(token, {
          kind: scope, ...(scope === 'feature' ? { area } : {}), screen: joinScreen ? pattern : null, text: text.trim(), clientId: clientId.current,
        });
        void rememberItem(token, item);
        setSent({ item });
      }
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <Drawer title="Merci pour votre avis" description={sent.item ? `Avis n° ${sent.item.number}` : 'Note enregistrée'} onClose={onClose}
        footer={<>
          <Link className="btn btn-ghost" to="/espace/mes-retours" onClick={onClose}>Mes retours</Link>
          <button type="button" className="btn btn-primary" onClick={onClose} autoFocus>Fermer</button>
        </>}>
        <div className="fb-thanks" role="status">
          <span className="fb-thanks-icon" aria-hidden="true"><CheckCircle2 size={30} /></span>
          <strong>L’équipe LinguaKlar le lira avec attention.</strong>
          <p>Vous serez prévenu dans la cloche quand elle vous répond. Retrouvez vos avis et vos notes à tout moment dans
            « Mes retours ».</p>
        </div>
      </Drawer>
    );
  }

  return (
    <Drawer title="Votre avis sur LinguaKlar" description="Ce qui vous plaît, ce qui vous manque, ce qui pourrait être plus simple." onClose={onClose}
      footer={<>
        <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>Annuler</button>
        <SubmitButton form={formId} busy={busy} busyLabel="Envoi…" icon={<Send size={17} aria-hidden="true" />}>Envoyer mon avis</SubmitButton>
      </>}>
      <form id={formId} className="fb-dialog" onSubmit={(event) => { event.preventDefault(); void submit(); }} noValidate>
        <Segmented<Scope> label="Sujet de l’avis" value={scope} onChange={(value) => { setScope(value); setError(''); }}
          options={[{ value: 'app', label: 'LinguaKlar en général' }, { value: 'feature', label: 'Une fonctionnalité' }]} />

        {scope === 'feature' && (
          <>
            <SelectField id={areaId} label="Fonctionnalité" value={area} onChange={(event) => { setArea(event.target.value); setError(''); }}
              aria-invalid={Boolean(error) && !area || undefined} placeholder="Choisir…"
              options={areas.map((option) => ({ value: option.id, label: option.title }))} />
            <div className="fb-dialog-stars">
              <p className="kit-field-label">Votre note <span className="kit-field-optional">Facultative</span></p>
              <StarPicker value={stars} onChange={setStars} label="Votre note de la fonctionnalité" compact />
              {stars !== null && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setStars(null)}>Retirer la note</button>}
            </div>
          </>
        )}

        <TextAreaField id={textId} label="Votre avis" optional={scope === 'feature' && stars !== null} rows={5} maxRows={12}
          maxLength={feedbackLimits.text} value={text} onChange={(event) => { setText(event.target.value); setError(''); }}
          placeholder={scope === 'app' ? 'Par exemple : j’aimerais pouvoir réviser mes mots hors connexion.' : 'Ce qui marche bien, ce qui vous gêne, ce que vous aimeriez.'}
          aria-invalid={Boolean(error) && !text.trim() || undefined} counter={{ value: [...text].length, max: feedbackLimits.text }} />

        {!(scope === 'feature' && stars !== null) && (
          <Checkbox checked={joinScreen} onChange={setJoinScreen}
            label={<>Joindre l’écran actuel <code className="fb-path">{pattern}</code></>} />
        )}

        {error && <p className="inline-message warning" role="alert">{error}</p>}

        <p className="fb-dialog-note">Votre avis n’est lu que par l’équipe LinguaKlar : ni votre professeur ni les autres utilisateurs ne le voient.</p>
        {onReportProblem && (
          <p className="fb-dialog-note">
            Quelque chose ne marche pas ?{' '}
            <button type="button" className="fb-link" onClick={() => { onClose(); onReportProblem(); }}>
              <Flag size={14} aria-hidden="true" /> Signaler un problème
            </button>
          </p>
        )}
      </form>
    </Drawer>
  );
}
