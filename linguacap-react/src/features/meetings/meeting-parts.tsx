/**
 * Rencontres en ligne (EVO-137) : pièces communes et fenêtres (proposer, déplacer, annuler, lien, présence et compte rendu,
 * suspendre ou arrêter). Aucun logo de marque : le pictogramme « Video » de l'application, aux couleurs du thème, et le nom
 * du service écrit en texte (« Google Meet », « Zoom », « Microsoft Teams »… ou « Autre lien »), reconnu d'après le domaine.
 */
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { CalendarClock, ExternalLink, LoaderCircle, Video } from 'lucide-react';
import { Dialog } from '../../components/ui';
import { Segmented } from '../../design/kit';
import { useLive } from '../../integration/live';
import {
  addParisDays, attendanceLabels, checkMeetingLink, DURATIONS, frequencyLabels, GOOGLE_MEET_NEW, meetingClock, meetingDay, meetingMoment,
  meetingsApi, meetingServiceOf, parisParts, parisToday, serviceName, weekdayNames,
  type LearnerMeetings, type Meeting, type MeetingAttendance, type MeetingFrequency, type MeetingServiceId, type MeetingTerms,
} from '../../integration/meetings';
import { errorText } from '../onboarding/onboarding-kit';
import './meetings.css';

/** Rencontres d'un élève (la sienne sans `learnerId`), lues en direct et partagées entre les écrans. */
export function useLearnerMeetings(token: string, learnerId?: string, enabled = true) {
  return useLive<LearnerMeetings>(enabled ? `meetings:${learnerId ?? 'me'}` : null, () => meetingsApi.learner(token, learnerId), {
    kinds: ['meetings'], learner: learnerId ?? null, minGapMs: 1500,
  });
}

/** Pictogramme de visio et nom du service, en texte. */
export function ServiceLabel({ service, link }: { service?: MeetingServiceId | null; link?: string | null }) {
  const id = service ?? meetingServiceOf(link);
  return (
    <span className="mt-service">
      <span className="mt-service-icon" aria-hidden="true"><Video size={14} /></span>
      <span>{serviceName(id)}</span>
    </span>
  );
}

/** « Rejoindre la rencontre » : ouvre la visio dans un nouvel onglet (ou l'appli de visio), jamais intégrée à la page. */
export function JoinLink({ meeting, prominent = false, compact = false }: { meeting: Meeting; prominent?: boolean; compact?: boolean }) {
  if (!meeting.link) return null;
  return (
    <a className={`btn ${prominent ? 'btn-primary' : 'btn-outline'}${compact ? ' btn-sm' : ''} mt-join`} href={meeting.link} target="_blank"
      rel="noopener noreferrer" aria-label={`Rejoindre la rencontre du ${meetingMoment(meeting.startsAt)} sur ${serviceName(meeting.service)} (nouvel onglet)`}>
      <Video size={compact ? 15 : 17} aria-hidden="true" /> Rejoindre la rencontre <ExternalLink size={14} aria-hidden="true" />
    </a>
  );
}

/** Pavé de date (jour de la semaine, quantième, mois), à l'heure de Paris. */
export function DateTile({ iso }: { iso: string }) {
  const parts = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', weekday: 'short', day: 'numeric', month: 'short' }).formatToParts(new Date(iso));
  const get = (type: string) => parts.find((part) => part.type === type)?.value.replace('.', '') ?? '';
  return (
    <span className="mt-tile" aria-hidden="true">
      <small>{get('weekday')}</small><strong>{get('day')}</strong><small>{get('month')}</small>
    </span>
  );
}

/** Heure de début et de fin (« 18 h – 18 h 45 »), à l'heure de Paris. */
export const slotText = (meeting: Meeting) => `${meetingClock(meeting.startsAt)} – ${meetingClock(meeting.endsAt)}`;

/** Heures proposées : de 6 h à 23 h, par quart d'heure (rappel 15 minutes avant au passage du traitement). */
export const QUARTERS = Array.from({ length: 69 }, (_, index) => {
  const minutes = 6 * 60 + index * 15;
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
});
const clockLabel = (time: string) => `${Number(time.slice(0, 2))} h${time.slice(3) === '00' ? '' : ` ${time.slice(3)}`}`;

function TimeSelect({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const options = QUARTERS.includes(value) ? QUARTERS : [...QUARTERS, value].sort();
  return (
    <label>{label}
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map((time) => <option key={time} value={time}>{clockLabel(time)}</option>)}
      </select>
    </label>
  );
}

function DurationChoice({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  return (
    <div className="mt-field">
      <span className="mt-field-label" aria-hidden="true">Durée</span>
      <Segmented label="Durée de la rencontre" value={String(value) as '30' | '45' | '60'} onChange={(next) => onChange(Number(next))}
        options={DURATIONS.map((minutes) => ({ value: String(minutes) as '30' | '45' | '60', label: `${minutes} min` }))} />
    </div>
  );
}

/** Champ du lien de visio (professeur) avec « Créer une réunion Google Meet » (nouvel onglet) et le service reconnu. */
export function LinkField({ value, onChange, error, label = 'Lien de la visio (facultatif)' }: {
  value: string; onChange: (value: string) => void; error?: string | null; label?: string;
}) {
  const hint = useId();
  const checked = checkMeetingLink(value);
  return (
    <div className="mt-link-field">
      <label>{label}
        <input type="url" inputMode="url" autoComplete="off" spellCheck={false} placeholder="https://meet.google.com/…" value={value}
          aria-describedby={hint} aria-invalid={Boolean(error)} onChange={(event) => onChange(event.target.value)} />
      </label>
      <p className="mt-hint" id={hint}>Créez la réunion, puis collez son lien ici. Les liens Google Meet, Zoom, Microsoft Teams, Whereby, Jitsi et Webex sont acceptés ; « Rejoindre la rencontre » les ouvre dans un nouvel onglet.</p>
      <div className="mt-link-tools">
        <a className="btn btn-outline btn-sm" href={GOOGLE_MEET_NEW} target="_blank" rel="noopener noreferrer">
          <Video size={15} aria-hidden="true" /> Créer une réunion Google Meet <ExternalLink size={13} aria-hidden="true" /><span className="sr-only"> (nouvel onglet)</span>
        </a>
        {checked.link && <span className="mt-link-ok" role="status">Lien reconnu : <ServiceLabel link={checked.link} /></span>}
      </div>
      {error && <p className="inline-message warning" role="alert">{error}</p>}
    </div>
  );
}

function Actions({ children }: { children: ReactNode }) {
  return <div className="mt-dialog-actions">{children}</div>;
}

function Busy({ busy, icon, children }: { busy: boolean; icon?: ReactNode; children: ReactNode }) {
  return <>{busy ? <LoaderCircle size={16} className="ld-spin" aria-hidden="true" /> : icon}{children}</>;
}

// --- Proposer ----------------------------------------------------------------------------------------------------------------

export interface PlannerProps {
  token: string; party: 'learner' | 'teacher'; learnerId?: string; otherName: string; title: string;
  /** Termes de départ (proposition à contre-proposer, série à changer) ; sinon demain à 18 h, chaque semaine, 45 min. */
  initial?: MeetingTerms | null; onClose: () => void; onDone: (view: LearnerMeetings) => void;
}

/** Première rencontre (facultative), puis la fréquence (chaque semaine recommandé), le jour, l'heure de Paris et la durée. */
export function MeetingPlanner({ token, party, learnerId, otherName, title, initial, onClose, onDone }: PlannerProps) {
  const today = parisToday();
  const start = useMemo(() => {
    if (initial?.firstAt && new Date(initial.firstAt).getTime() > Date.now()) return parisParts(initial.firstAt);
    const day = addParisDays(today, 1);
    return { day, time: initial?.time ?? '18:00', weekday: parisParts(`${day}T12:00:00Z`).weekday };
  }, [initial, today]);
  const [withFirst, setWithFirst] = useState(initial ? Boolean(initial.firstAt) || initial.frequency === 'once' : true);
  const [firstDate, setFirstDate] = useState(start.day);
  const [firstTime, setFirstTime] = useState(start.time);
  const [frequency, setFrequency] = useState<MeetingFrequency>(initial?.frequency ?? 'weekly');
  const [weekday, setWeekday] = useState(initial?.weekday ?? start.weekday);
  const [time, setTime] = useState(initial?.time ?? start.time);
  const [synced, setSynced] = useState(!initial?.weekday);
  const [duration, setDuration] = useState(initial?.durationMinutes ?? 45);
  const [link, setLink] = useState(initial?.link ?? '');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const recurring = frequency !== 'once';
  const first = withFirst || !recurring;

  // Tant que le jour et l'heure réguliers n'ont pas été choisis, ils suivent la première rencontre.
  useEffect(() => {
    if (!synced || !first) return;
    setWeekday(parisParts(`${firstDate}T12:00:00Z`).weekday);
    setTime(firstTime);
  }, [synced, first, firstDate, firstTime]);

  async function submit() {
    setError('');
    const checked = party === 'teacher' ? checkMeetingLink(link) : { link: null, error: null };
    setLinkError(checked.error);
    if (checked.error) return;
    if (first && !firstDate) { setError('Indiquez le jour de la première rencontre.'); return; }
    setBusy(true);
    try {
      const view = await meetingsApi.propose(token, {
        ...(learnerId ? { learnerId } : {}), firstDate: first ? firstDate : null, firstTime: first ? firstTime : null, frequency,
        weekday: recurring ? weekday : null, time: recurring ? time : null, durationMinutes: duration,
        ...(party === 'teacher' ? { link: checked.link } : {}), note: note.trim() || null,
      });
      onDone(view);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  const frequencies: MeetingFrequency[] = ['weekly', 'biweekly', 'monthly', 'once'];
  return (
    <Dialog title={title} onClose={onClose}>
      <form className="mt-dialog" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        <p className="mt-text">Une visio courte et régulière avec {otherName} pour faire le point. Recommandé : au moins une rencontre par semaine ; jamais obligatoire. Heures de Paris.</p>
        <fieldset className="mt-fieldset">
          <legend>Première rencontre</legend>
          {recurring && (
            <label className="mt-check"><input type="checkbox" checked={withFirst} onChange={(event) => setWithFirst(event.target.checked)} />
              Fixer une première rencontre</label>
          )}
          {first && (
            <div className="mt-row">
              <label>Jour<input type="date" required min={today} max={addParisDays(today, 365)} value={firstDate}
                onChange={(event) => setFirstDate(event.target.value)} /></label>
              <TimeSelect label="Heure (Paris)" value={firstTime} onChange={setFirstTime} />
            </div>
          )}
          <DurationChoice value={duration} onChange={setDuration} />
        </fieldset>
        <fieldset className="mt-fieldset">
          <legend>Et ensuite ?</legend>
          <div className="mt-frequencies" role="radiogroup" aria-label="Fréquence des rencontres">
            {frequencies.map((option) => (
              <label key={option} className={`mt-frequency${frequency === option ? ' is-selected' : ''}`}>
                <input type="radio" name="mt-frequency" value={option} checked={frequency === option} onChange={() => setFrequency(option)} />
                <span>{frequencyLabels[option]}</span>
                {option === 'weekly' && <span className="badge badge-green">Recommandé</span>}
              </label>
            ))}
          </div>
          {recurring && (
            <div className="mt-row">
              <label>Jour
                <select value={weekday} onChange={(event) => { setSynced(false); setWeekday(Number(event.target.value)); }}>
                  {weekdayNames.map((name, index) => <option key={name} value={index + 1}>{name.charAt(0).toUpperCase() + name.slice(1)}</option>)}
                </select>
              </label>
              <TimeSelect label="Heure (Paris)" value={time} onChange={(value) => { setSynced(false); setTime(value); }} />
            </div>
          )}
          {recurring && frequency === 'monthly' && <p className="mt-hint">Chaque mois : toutes les quatre semaines, le même jour.</p>}
        </fieldset>
        {party === 'teacher' && <LinkField value={link} onChange={(value) => { setLink(value); setLinkError(null); }} error={linkError} />}
        <label>Message (facultatif)<textarea rows={2} maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} /></label>
        {error && <p className="inline-message warning" role="alert">{error}</p>}
        <Actions>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
          <button type="submit" className="btn btn-primary" disabled={busy}><Busy busy={busy} icon={<CalendarClock size={16} aria-hidden="true" />}>Envoyer la proposition</Busy></button>
        </Actions>
      </form>
    </Dialog>
  );
}

// --- Une rencontre -------------------------------------------------------------------------------------------------------------

/** Déplacer une rencontre : nouveau jour, heure de Paris, durée ; motif facultatif. */
export function MoveDialog({ token, meeting, onClose, onDone }: { token: string; meeting: Meeting; onClose: () => void; onDone: (view: LearnerMeetings) => void }) {
  const current = parisParts(meeting.startsAt);
  const today = parisToday();
  const [date, setDate] = useState(current.day < today ? today : current.day);
  const [time, setTime] = useState(current.time);
  const [duration, setDuration] = useState(meeting.durationMinutes);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit() {
    setBusy(true);
    setError('');
    try {
      onDone(await meetingsApi.move(token, meeting.id, { date, time, durationMinutes: duration, reason: reason.trim() || null }));
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title="Déplacer la rencontre" onClose={onClose}>
      <form className="mt-dialog" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        <p className="mt-text">Prévue le {meetingMoment(meeting.startsAt)}. L’autre personne sera prévenue.</p>
        <div className="mt-row">
          <label>Nouveau jour<input type="date" required min={today} max={addParisDays(today, 365)} value={date} onChange={(event) => setDate(event.target.value)} /></label>
          <TimeSelect label="Heure (Paris)" value={time} onChange={setTime} />
        </div>
        <DurationChoice value={duration} onChange={setDuration} />
        <label>Motif (facultatif)<textarea rows={2} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
        {error && <p className="inline-message warning" role="alert">{error}</p>}
        <Actions>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
          <button type="submit" className="btn btn-primary" disabled={busy}><Busy busy={busy}>Déplacer</Busy></button>
        </Actions>
      </form>
    </Dialog>
  );
}

/** Motif facultatif d'une action (annuler une rencontre, suspendre ou arrêter la série, décliner une proposition). */
export function ReasonDialog({ title, text, confirm, danger = false, onClose, onConfirm }: {
  title: string; text: string; confirm: string; danger?: boolean; onClose: () => void; onConfirm: (reason: string | null) => Promise<void>;
}) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit() {
    setBusy(true);
    setError('');
    try {
      await onConfirm(reason.trim() || null);
    } catch (failure) {
      setError(errorText(failure));
      setBusy(false);
    }
  }
  return (
    <Dialog title={title} onClose={onClose}>
      <form className="mt-dialog" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        <p className="mt-text">{text}</p>
        <label>Motif (facultatif)<textarea rows={2} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
        {error && <p className="inline-message warning" role="alert">{error}</p>}
        <Actions>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Retour</button>
          <button type="submit" className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} disabled={busy}><Busy busy={busy}>{confirm}</Busy></button>
        </Actions>
      </form>
    </Dialog>
  );
}

/** Lien de visio de la série ou d'une rencontre (professeur). */
export function LinkDialog({ title, text, initial, onClose, onSave }: {
  title: string; text: string; initial: string | null; onClose: () => void; onSave: (link: string | null) => Promise<void>;
}) {
  const [link, setLink] = useState(initial ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit() {
    const checked = checkMeetingLink(link);
    setError(checked.error);
    if (checked.error) return;
    setBusy(true);
    try {
      await onSave(checked.link);
    } catch (failure) {
      setError(errorText(failure));
      setBusy(false);
    }
  }
  return (
    <Dialog title={title} onClose={onClose}>
      <form className="mt-dialog" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        <p className="mt-text">{text}</p>
        <LinkField value={link} onChange={(value) => { setLink(value); setError(null); }} error={error} label="Lien de la visio" />
        <Actions>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
          <button type="submit" className="btn btn-primary" disabled={busy}><Busy busy={busy}>Enregistrer le lien</Busy></button>
        </Actions>
      </form>
    </Dialog>
  );
}

/** Présence (« A eu lieu », « Annulée », « Élève absent ») et court compte rendu (1 000 caractères), par le professeur. */
export function ReportDialog({ token, meeting, learnerName, onClose, onDone }: {
  token: string; meeting: Meeting; learnerName: string; onClose: () => void; onDone: (view: LearnerMeetings) => void;
}) {
  const [attendance, setAttendance] = useState<MeetingAttendance>(meeting.status === 'planned' ? 'held' : meeting.status as MeetingAttendance);
  const [report, setReport] = useState(meeting.report ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const counter = useId();
  async function submit() {
    setBusy(true);
    setError('');
    try {
      onDone(await meetingsApi.report(token, meeting.id, { attendance, report: report.trim() || null }));
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title="Noter la rencontre" onClose={onClose}>
      <form className="mt-dialog" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        <p className="mt-text">Rencontre avec {learnerName}, {meetingDay(meeting.startsAt)} de {slotText(meeting)}.</p>
        <fieldset className="mt-fieldset">
          <legend>Présence</legend>
          <div className="mt-frequencies" role="radiogroup" aria-label="Présence">
            {(['held', 'cancelled', 'absent'] as MeetingAttendance[]).map((option) => (
              <label key={option} className={`mt-frequency${attendance === option ? ' is-selected' : ''}`}>
                <input type="radio" name="mt-attendance" value={option} checked={attendance === option} onChange={() => setAttendance(option)} />
                <span>{attendanceLabels[option]}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <label>Compte rendu (facultatif)
          <textarea rows={5} maxLength={1000} value={report} aria-describedby={counter} placeholder="Points travaillés, points à revoir…"
            onChange={(event) => setReport(event.target.value)} />
        </label>
        <p className="mt-hint" id={counter}>{report.length} / 1 000 caractères · visible de l’élève (et du suiveur d’un élève de moins de 15 ans).</p>
        {error && <p className="inline-message warning" role="alert">{error}</p>}
        <Actions>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
          <button type="submit" className="btn btn-primary" disabled={busy}><Busy busy={busy}>Enregistrer</Busy></button>
        </Actions>
      </form>
    </Dialog>
  );
}
