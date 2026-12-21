/**
 * Bloc « Examens blancs » de l'accueil d'un niveau (EVO-018, EVO-020), au-dessus de « Préparer une certification » : sujets
 * complets regroupés par format (filtre Tous · Goethe · telc · ÖSD quand plusieurs formats existent), chacun avec la puce de
 * son format, la durée, les épreuves, le dernier résultat ; puis les modèles LinguaKarl passés d'une traite. `?format=telc`
 * (recommandation « objectif certificat ») présélectionne une famille ; sans sujet au format exact, ceux qui y préparent.
 */
import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { ArrowRight, CalendarClock, CircleDashed, CircleDot, ClipboardCheck, History, Layers, PlayCircle, RotateCcw, Timer } from 'lucide-react';
import { ProgressRing, Segmented, Skeleton } from '../../design/kit';
import {
  familyLabel, formatChip, lastFinished, mockSubjectHref, preparedCertificates, ruleShort, type MockAttemptSummary, type MockExamList, type MockSubject,
} from '../../integration/blancs';
import type { LevelCertificate } from '../../integration/languages';
import { minutesText, plural, PracticeError } from './practice-common';
import { blockShort, formatSummary, SectionPills, useMockList } from './mock-common';

const day = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const ALL = 'tous';

/** Anneau du dernier résultat : pourcentage, couleur selon la réussite ; productions en attente signalées. */
function LastResult({ attempt }: { attempt: MockAttemptSummary }) {
  const result = attempt.result;
  if (!result) return null;
  const color = result.passed === false ? 'var(--warning)' : result.passed ? 'var(--brand)' : 'var(--ink-2)';
  const label = result.blocks?.length
    ? result.blocks.map((block) => `${blockShort(block.label)} ${block.pending ? 'en attente' : `${block.percent} %`}`).join(', ')
    : `${result.percent} %`;
  return (
    <span className="mk-card-ring">
      <ProgressRing value={result.percent} size={50} stroke={5} color={color} label={`Dernier résultat : ${label}`}>
        <small className="xs-ring-mini">{result.percent}%</small>
      </ProgressRing>
      <small>{attempt.status === 'submitted' ? 'Productions en attente' : attempt.selfAssessed ? 'Estimation personnelle' : result.passed === null ? 'Résultat partiel' : result.passed ? 'Réussi' : 'À retravailler'}</small>
    </span>
  );
}

function SubjectCard({ level, subject, open, certificates }: {
  level: string; subject: MockSubject; open: MockAttemptSummary | null; certificates: readonly LevelCertificate[];
}) {
  const isOpen = open?.subjectKey === subject.key;
  const last = lastFinished(subject);
  const retry = last?.retryAfter && Date.parse(last.retryAfter) > Date.now() ? last.retryAfter : null;
  const prepared = subject.source === 'mock' ? preparedCertificates(certificates, subject.format) : [];
  const speaking = subject.sections.find((section) => section.section === 'sprechen');
  return (
    <Link className={`mk-card${isOpen ? ' is-open' : ''}`} to={mockSubjectHref(level, subject.key)}
      aria-label={`${subject.source === 'model' ? `${subject.title.split(' · ')[0]} en conditions d’examen` : subject.title}, ${formatChip(subject.format, level)}, ${minutesText(subject.totalMinutes)}${isOpen ? ', en cours' : ''}`}>
      <span className="mk-card-top">
        <span className="mk-chip">{formatChip(subject.format, level)}</span>
        {isOpen ? <span className="mk-state is-open"><CircleDot size={12} aria-hidden="true" /> En cours</span>
          : retry ? <span className="mk-state"><CalendarClock size={12} aria-hidden="true" /> {day.format(new Date(retry))}</span>
            : !subject.attempts.length ? <span className="mk-state is-new"><CircleDashed size={12} aria-hidden="true" /> Jamais passé</span> : null}
      </span>
      <span className="mk-card-main">
        <span className="mk-card-text">
          <strong>{subject.title}</strong>
          <small><Timer size={13} aria-hidden="true" /> {minutesText(subject.totalMinutes)} · {ruleShort(subject.format, subject.sections)}
            {speaking?.preparationMinutes ? ` · préparation orale ${speaking.preparationMinutes} min` : ''}</small>
        </span>
        {last && <LastResult attempt={last} />}
      </span>
      <SectionPills sections={subject.sections} order={subject.format.order} />
      {subject.partsSeen > 0 && (
        <span className="mk-seen"><History size={13} aria-hidden="true" /> Déjà travaillé en partie ({plural(subject.partsSeen, 'partie faite', 'parties faites')}) : le résultat sera moins représentatif</span>
      )}
      <span className="mk-card-foot">
        {prepared.length > 0 ? <small>Prépare : {prepared.map((item) => item.name).join(', ')}</small> : <small>{subject.attempts.length ? plural(subject.attempts.length, 'tentative') : 'Sujet complet, corrigé à la fin'}</small>}
        <span className="mk-card-go">{isOpen ? <><PlayCircle size={15} aria-hidden="true" /> Reprendre</> : <>{subject.attempts.length ? 'Voir' : 'Découvrir'} <ArrowRight size={15} aria-hidden="true" /></>}</span>
      </span>
    </Link>
  );
}

/** Familles du filtre : les formats présents, plus la famille demandée (recommandation) préparée par un autre format. */
function familiesOf(list: MockExamList, wanted: string | null) {
  const mock = list.formats.filter((group) => group.family !== 'linguacap' && group.subjects.length);
  const families = mock.map((group) => group.family);
  const prepared = wanted && !families.includes(wanted) && mock.some((group) => group.subjects.some((subject) => subject.format.prepares.includes(wanted)));
  return prepared && wanted ? [...families, wanted] : families;
}

/** `affiliation` : la mention de non-affiliation est portée par le bloc (sinon par l'entrée certification du même écran). */
export function MockExamsBlock({ token, level, certificates, affiliation = true }: {
  token: string; level: string; certificates: readonly LevelCertificate[]; affiliation?: boolean;
}) {
  const { list, error, reload } = useMockList(token, level);
  const [params] = useSearchParams();
  const { hash } = useLocation();
  const wanted = params.get('format');
  const [family, setFamily] = useState<string>(wanted ?? ALL);
  useEffect(() => { setFamily(wanted ?? ALL); }, [wanted, level]);
  // Arrivée par un lien vers le bloc (#examens-blancs) : défilement une fois les sujets chargés.
  const ready = Boolean(list);
  useEffect(() => {
    if (ready && hash === '#examens-blancs') document.getElementById('examens-blancs')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [ready, hash]);

  const families = useMemo(() => (list ? familiesOf(list, wanted) : []), [list, wanted]);
  const subjects = (list?.formats ?? []).filter((group) => group.family !== 'linguacap').flatMap((group) => group.subjects);
  const models = (list?.formats ?? []).find((group) => group.family === 'linguacap')?.subjects ?? [];
  const selected = family !== ALL && families.includes(family) ? family : ALL;
  const exact = subjects.filter((subject) => subject.format.family === selected);
  const shown = selected === ALL ? subjects : exact.length ? exact : subjects.filter((subject) => subject.format.prepares.includes(selected));
  const head = (
    <header className="xs-section-head">
      <span className="xs-section-icon mk-section-icon" aria-hidden="true"><ClipboardCheck size={18} /></span>
      <div>
        <h2 id="mk-block-title">Examens blancs</h2>
        <p>Des sujets complets en conditions réelles : chronomètre strict, épreuves enchaînées, corrigé à la fin.</p>
      </div>
    </header>
  );

  if (error) return <section className="xs-section mk-block" id="examens-blancs" aria-labelledby="mk-block-title">{head}<PracticeError message={error} onRetry={reload} title="Examens blancs indisponibles" /></section>;
  if (!list) {
    return (
      <section className="xs-section mk-block" id="examens-blancs" aria-labelledby="mk-block-title" aria-busy="true">
        {head}
        <span className="mk-grid" aria-hidden="true">{[0, 1].map((index) => <span key={index} className="kit-skeleton-card"><Skeleton width="30%" height={18} /><Skeleton width="80%" /><Skeleton width="60%" /></span>)}</span>
      </section>
    );
  }
  if (!subjects.length && !models.length) return null;
  const selectedFormat = shown[0]?.format;

  return (
    <section className="xs-section mk-block" id="examens-blancs" aria-labelledby="mk-block-title">
      {head}
      {list.open && (
        <Link className="mk-open lc-enter" to={mockSubjectHref(list.open.levelCode, list.open.subjectKey)}>
          <span className="mk-open-dot" aria-hidden="true" />
          <span><strong>Examen blanc en cours</strong><small>{list.open.title}{list.open.levelCode !== level.toUpperCase() ? ` · niveau ${list.open.levelCode}` : ''} · le chronomètre continue, même page fermée</small></span>
          <span className="mk-card-go"><RotateCcw size={15} aria-hidden="true" /> Reprendre</span>
        </Link>
      )}
      {subjects.length > 0 && (
        <>
          {families.length > 1 && (
            <div className="mk-formats">
              <Segmented label="Format des examens blancs" value={selected} onChange={setFamily}
                options={[{ value: ALL, label: 'Tous' }, ...families.map((value) => ({ value, label: familyLabel(value) }))]} />
            </div>
          )}
          {selected !== ALL && selectedFormat && (
            <p className="mk-format-line">
              {!exact.length && <strong>Examens blancs au format exact {familyLabel(selected)} bientôt disponibles. </strong>}
              {!exact.length ? `Le ${selectedFormat.label.charAt(0).toLowerCase()}${selectedFormat.label.slice(1)} y prépare : ` : `${selectedFormat.label} : `}
              {formatSummary(selectedFormat, shown[0].sections)}
            </p>
          )}
          <div className="mk-grid lc-stagger">
            {shown.map((subject) => <SubjectCard key={subject.key} level={level} subject={subject} open={list.open} certificates={certificates} />)}
          </div>
        </>
      )}
      {models.length > 0 && (
        <div className="mk-models">
          <div className="xs-group-title">
            <h3><Layers size={14} aria-hidden="true" /> Modèles LinguaKarl</h3>
            <small>Les modèles de l’entrée certification, passés d’une traite au chronomètre.</small>
          </div>
          <div className="mk-grid lc-stagger">
            {models.map((subject) => <SubjectCard key={subject.key} level={level} subject={subject} open={list.open} certificates={certificates} />)}
          </div>
        </div>
      )}
      <p className="xs-notice mk-block-notice"><span>Sujets originaux LinguaKarl au format de type Goethe-Zertifikat, telc, ÖSD : aucun sujet officiel n’est repris.{affiliation ? ' LinguaKarl n’est affilié à aucun organisme certificateur.' : ''}</span></p>
    </section>
  );
}
