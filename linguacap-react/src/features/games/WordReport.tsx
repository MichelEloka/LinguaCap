/**
 * « Ce mot existe » (EVO-160) : dans la correction de fin de partie, un mot écrit et refusé parce qu'il n'est pas (encore)
 * dans le lexique LinguaKlar du niveau (jeux de lettres, Stadt, Land, Fluss ; mot mystère du jour, EVO-147) peut se
 * signaler, avec une courte phrase de sens facultative. L'équipe LinguaKlar le relit ; accepté, il compte pour tout le
 * monde dès la partie suivante (jamais pour les scores déjà enregistrés), et l'élève reçoit un avis de la décision.
 *
 * Le serveur vérifie tout : mot vraiment écrit et refusé dans cette partie terminée de l'élève (7 jours au plus), pas déjà
 * signalé, 10 signalements par jour au plus. `WordReports` lit une fois les mots déjà signalés de la partie et les
 * signalements encore possibles ; `WordReportButton` se place à côté de chaque mot refusé signalable.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Check, Flag } from 'lucide-react';
import { Drawer, useToast } from '../../design/kit';
import { FormActions, SubmitButton, TextAreaField } from '../../design/kit-form';
import { fetchRoundWordReports, reportWord, type WordReport } from '../../integration/games';
import { errorText } from '../exchanges/common';
import './letters.css';

/** Mot comparable : sans article, minuscules, ä ö ü ß ramenés à ae oe ue ss (comme Lexicon.key). */
export function wordKey(text: string): string {
  const lower = text.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('de');
  const space = lower.indexOf(' ');
  const word = space > 0 && ['der', 'die', 'das'].includes(lower.slice(0, space)) ? lower.slice(space + 1) : lower;
  return word.replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^\p{L}]/gu, '');
}

const MAX_MEANING = 140;

interface ReportsState {
  token: string; roundId: string; left: number | null; reports: WordReport[];
  add: (report: WordReport) => void;
}
const ReportsContext = createContext<ReportsState | null>(null);

/** Signalements d'une partie terminée : lus une fois (seulement quand la correction a un mot signalable). */
export function WordReports({ token, roundId, enabled, children }: { token?: string; roundId: string; enabled: boolean; children: ReactNode }) {
  const [reports, setReports] = useState<WordReport[]>([]);
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (!token || !enabled) return undefined;
    let alive = true;
    fetchRoundWordReports(token, roundId).then((value) => {
      if (!alive) return;
      setReports(value.reports);
      setLeft(value.left);
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [enabled, roundId, token]);
  const add = useCallback((report: WordReport) => {
    setReports((list) => [...list, report]);
    setLeft((value) => (value === null ? null : Math.max(0, value - 1)));
  }, []);
  const value = useMemo(() => (token ? { token, roundId, left, reports, add } : null), [add, left, reports, roundId, token]);
  return <ReportsContext.Provider value={value}>{children}</ReportsContext.Provider>;
}

/**
 * Bouton discret « Ce mot existe ? » à côté d'un mot refusé ; « Signalé » une fois envoyé. Rien hors d'une partie de
 * l'élève (pas de jeton) ni quand la limite du jour est atteinte.
 */
export function WordReportButton({ itemId, word }: { itemId: string; word: string }) {
  const context = useContext(ReportsContext);
  const [open, setOpen] = useState(false);
  if (!context || !word.trim()) return null;
  const key = wordKey(word);
  const sent = context.reports.some((report) => report.itemId === itemId && wordKey(report.word) === key);
  if (sent) {
    return <span className="gm-report-sent"><Check size={14} aria-hidden="true" /> Signalé à l’équipe</span>;
  }
  if (context.left !== null && context.left <= 0) return null;
  return (
    <>
      <button type="button" className="gm-report-button" onClick={() => setOpen(true)} aria-label={`Ce mot existe ? Signaler « ${word} » à l’équipe`}>
        <Flag size={13} aria-hidden="true" /> Ce mot existe ?
      </button>
      {open && <WordReportDrawer state={context} itemId={itemId} word={word} onClose={() => setOpen(false)} />}
    </>
  );
}

function WordReportDrawer({ state, itemId, word, onClose }: { state: ReportsState; itemId: string; word: string; onClose: () => void }) {
  const toast = useToast();
  const [meaning, setMeaning] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const formId = `gm-report-${itemId}`;

  async function send() {
    setBusy(true);
    setProblem('');
    try {
      const report = await reportWord(state.token, state.roundId, { itemId, word, meaning: meaning.trim() || null });
      state.add(report);
      toast('Mot signalé : l’équipe LinguaKlar le relit et vous dira sa décision.');
      onClose();
    } catch (error) {
      setProblem(errorText(error));
      setBusy(false);
    }
  }

  return (
    <Drawer title="Ce mot existe ?" onClose={onClose}
      description="L’équipe LinguaKlar relit chaque mot signalé. S’il est accepté, il compte pour tout le monde dès la partie suivante ; les scores déjà enregistrés ne changent pas."
      footer={(
        <FormActions>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
          <SubmitButton form={formId} busy={busy} busyLabel="Envoi…" icon={<Flag size={16} aria-hidden="true" />}>Signaler le mot</SubmitButton>
        </FormActions>
      )}>
      <form id={formId} className="gm-report-form" onSubmit={(event) => { event.preventDefault(); void send(); }}>
        <p className="gm-report-word"><span>Mot signalé</span> <strong lang="de" translate="no">{word}</strong></p>
        <TextAreaField label="Ce que veut dire ce mot" optional value={meaning} maxLength={MAX_MEANING} rows={2} maxRows={4} showCount
          onChange={(event) => setMeaning(event.target.value)}
          hint="Une courte phrase aide l’équipe : sa traduction, ou une phrase où vous l’avez rencontré." />
        {state.left !== null && (
          <p className="gm-muted">{state.left > 1 ? `Encore ${state.left} signalements possibles aujourd’hui.` : 'Dernier signalement possible aujourd’hui.'}</p>
        )}
        {problem && <p className="inline-message warning" role="alert">{problem}</p>}
      </form>
    </Drawer>
  );
}
