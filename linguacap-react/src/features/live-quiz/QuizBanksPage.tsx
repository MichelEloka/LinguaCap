/**
 * Banques de questions des quiz LinguaKlar (EVO-156), `/espace/quiz-linguaklar/banques` (droit « Quiz LinguaKlar ») : une
 * carte par niveau (version publiée, brouillon, répartition), l'historique des versions avec le retour à une version, et
 * l'import d'un fichier au format 1 (essai à blanc d'abord, puis enregistrement ou publication). L'éditeur d'une version
 * est QuizBankEditor (`/espace/quiz-linguaklar/banques/<id>`). Format et règles : content/quiz/README.md.
 */
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, FileUp, History, Library, PenLine, Plus, RotateCcw } from 'lucide-react';
import { Badge, PageHeading } from '../../components/ui';
import { Callout, Drawer, SkeletonCard, useToast } from '../../design/kit';
import { useLive } from '../../integration/live';
import {
  createQuizBankDraft, quizBankPath, quizBanksOverview, quizSourceLabels, quizStatusLabels, quizStatusTones, restoreQuizBank,
  type QuizBankLevel, type QuizBankSummary,
} from '../../integration/quiz-banks';
import { ConfirmDialog } from '../pilot/editor-parts';
import { errorText, plural } from '../exchanges/common';
import { QuizBankImportDrawer } from './QuizBankImport';
import { BankMeters, LevelTile, versionDate } from './quiz-bank-parts';
import './quiz-banks.css';

export function QuizBanksPage({ token }: { token: string }) {
  const toast = useToast();
  const navigate = useNavigate();
  const live = useLive('quiz-banks', () => quizBanksOverview(token), { kinds: ['catalogue'] });
  const [historyOf, setHistoryOf] = useState<QuizBankLevel | null>(null);
  const [restoring, setRestoring] = useState<QuizBankSummary | null>(null);
  const [importing, setImporting] = useState(false);
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const data = live.data;

  async function openDraft(level: QuizBankLevel, fromBankId?: string) {
    if (level.draft && !fromBankId) { navigate(quizBankPath(level.draft.id)); return; }
    setBusy(level.levelId);
    setProblem('');
    try {
      const created = await createQuizBankDraft(token, level.levelId, fromBankId);
      navigate(quizBankPath(created.bank.id));
    } catch (failure) {
      setProblem(errorText(failure));
    } finally {
      setBusy('');
    }
  }

  async function restore(version: QuizBankSummary) {
    setProblem('');
    try {
      const restored = await restoreQuizBank(token, version.id);
      toast(`Version ${version.number} rétablie : elle est publiée sous le numéro ${restored.bank.number}.`);
      setHistoryOf(null);
      void live.reload();
    } catch (failure) {
      setProblem(errorText(failure));
    }
  }

  return (
    <div className="staff-page qb-page">
      <Link className="study-back qb-back" to="/espace/quiz-linguaklar"><ArrowLeft size={16} aria-hidden="true" /> Quiz LinguaKlar</Link>
      <PageHeading eyebrow="Quiz LinguaKlar" title="Banques de questions"
        description="Les questions des quiz du soir et des parties rapides, une banque par niveau : brouillon, version publiée et historique, comme les cours."
        action={data ? (
          <button type="button" className="btn btn-outline" onClick={() => setImporting(true)}>
            <FileUp size={17} aria-hidden="true" /> Importer un fichier
          </button>
        ) : undefined} />
      {problem && <p className="inline-message warning" role="alert">{problem}</p>}
      {live.loading ? <SkeletonCard lines={5} label="Chargement des banques de questions…" /> : !data ? (
        <div role="alert"><Callout tone="warning" title="Banques de questions indisponibles"><p>{live.error ? errorText(live.error) : 'Réessayez dans un instant.'}</p></Callout></div>
      ) : (
        <>
          <ul className="qb-levels" aria-label="Banques par niveau">
            {data.levels.map((level) => (
              <LevelCard key={level.levelId} level={level} min={data.minQuestions} busy={busy === level.levelId}
                onOpen={(bankId) => navigate(quizBankPath(bankId))} onDraft={() => { void openDraft(level); }} onHistory={() => setHistoryOf(level)} />
            ))}
          </ul>
          <p className="qb-footnote">
            {`Un quiz tire ses questions de la banque publiée du niveau, complétées par des questions construites à partir des cours publiés (part réglable de 0 à ${data.maxCourseShare} %). Une banque se publie à partir de ${data.minQuestions} questions ; les questions posées depuis 28 jours passent après les autres.`}
          </p>
        </>
      )}
      {historyOf && (
        <HistoryDrawer level={historyOf} onClose={() => setHistoryOf(null)} onOpen={(bankId) => navigate(quizBankPath(bankId))}
          onRestore={setRestoring} onCopy={(version) => { setHistoryOf(null); void openDraft(historyOf, version.id); }} />
      )}
      {restoring && (
        <ConfirmDialog title={`Revenir à la version ${restoring.number} ?`} confirm="Revenir à cette version" onConfirm={() => { void restore(restoring); }}
          onClose={() => setRestoring(null)}>
          <p>{`Sa copie exacte (${plural(restoring.questionCount, 'question')}) est publiée aussitôt sous un nouveau numéro ; la version publiée actuelle passe dans l’historique. Les quiz déjà programmés gardent leurs questions.`}</p>
        </ConfirmDialog>
      )}
      {importing && data && (
        <QuizBankImportDrawer token={token} levels={data.levels} onClose={() => setImporting(false)}
          onImported={(message, bankId) => {
            toast(message);
            setImporting(false);
            void live.reload();
            if (bankId) navigate(quizBankPath(bankId));
          }} />
      )}
    </div>
  );
}

function LevelCard({ level, min, busy, onOpen, onDraft, onHistory }: {
  level: QuizBankLevel; min: number; busy: boolean; onOpen: (bankId: string) => void; onDraft: () => void; onHistory: () => void;
}) {
  const published = level.published;
  const draft = level.draft;
  const shown = published ?? draft;
  const titleId = `qb-level-${level.levelId}`;
  return (
    <li className="kit-card qb-level" aria-labelledby={titleId}>
      <header className="qb-level-head">
        <LevelTile code={level.levelCode} />
        <div>
          <h2 id={titleId}>{`Niveau ${level.levelCode}`}</h2>
          <p>{shown ? shown.title : 'Aucune banque pour l’instant'}</p>
        </div>
        {published ? <Badge tone="green">{`Version ${published.number} publiée`}</Badge>
          : draft ? <Badge tone="amber">Brouillon seulement</Badge> : <Badge tone="neutral">Sans banque</Badge>}
      </header>
      {published ? (
        <>
          <dl className="qb-level-facts">
            <div><dt>Questions</dt><dd>{published.questionCount}</dd></div>
            <div><dt>Vrai-faux</dt><dd>{published.counts.kinds.true_false}</dd></div>
            <div><dt>Part des cours</dt><dd>{`${published.courseShare} %`}</dd></div>
          </dl>
          <BankMeters counts={published.counts} compact />
          <p className="qb-level-meta">{`${versionDate(published)} · ${quizSourceLabels[published.source]}`}</p>
        </>
      ) : (
        <p className="qb-level-empty">
          {draft ? `Le brouillon compte ${plural(draft.questionCount, 'question')} ; une banque se publie à partir de ${min} questions.`
            : `Les quiz de ce niveau sont construits à partir des cours publiés. Créez la banque ou importez un fichier : elle se publie à partir de ${min} questions.`}
        </p>
      )}
      {draft && (
        <p className="qb-level-draft">
          <PenLine size={15} aria-hidden="true" />
          <span>{`Brouillon de la version ${draft.number} · ${plural(draft.questionCount, 'question')} · ${versionDate(draft)}`}</span>
        </p>
      )}
      <div className="qb-level-actions">
        <button type="button" className="btn btn-primary btn-sm" onClick={onDraft} disabled={busy}>
          {draft ? <><PenLine size={15} aria-hidden="true" /> Reprendre le brouillon</>
            : published ? <><PenLine size={15} aria-hidden="true" /> Modifier la banque</> : <><Plus size={15} aria-hidden="true" /> Créer la banque</>}
        </button>
        {published && (
          <button type="button" className="btn btn-outline btn-sm" onClick={() => onOpen(published.id)}>
            <Library size={15} aria-hidden="true" /> Voir la version publiée
          </button>
        )}
        {level.versions.length > 0 && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={onHistory}>
            <History size={15} aria-hidden="true" /> {`Historique (${level.versions.length})`}
          </button>
        )}
      </div>
    </li>
  );
}

function HistoryDrawer({ level, onClose, onOpen, onRestore, onCopy }: {
  level: QuizBankLevel; onClose: () => void; onOpen: (bankId: string) => void; onRestore: (version: QuizBankSummary) => void;
  onCopy: (version: QuizBankSummary) => void;
}) {
  return (
    <Drawer title={`Historique · niveau ${level.levelCode}`} onClose={onClose}
      description="Chaque version reste consultable. Revenir à une version retirée la publie à nouveau, sous un nouveau numéro.">
      {level.draft && (
        <Callout tone="info">Un brouillon attend pour ce niveau : publiez-le ou abandonnez-le avant de revenir à une version ou d’en ouvrir un autre.</Callout>
      )}
      <ol className="qb-history">
        {level.versions.map((version) => (
          <li key={version.id} className={`qb-history-item is-${version.status}`}>
            <span className="qb-history-number" aria-hidden="true">{version.number}</span>
            <div className="qb-history-main">
              <p className="qb-history-title">
                <strong>{`Version ${version.number}`}</strong>
                <Badge tone={quizStatusTones[version.status]}>{quizStatusLabels[version.status]}</Badge>
              </p>
              <p className="qb-history-meta">
                {`${versionDate(version)} · ${plural(version.questionCount, 'question')} · ${version.restoredFrom
                  ? `retour à la version ${version.restoredFrom}` : quizSourceLabels[version.source]}`}
              </p>
              {version.note && <p className="qb-history-note">{version.note}</p>}
              <div className="qb-history-actions">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => onOpen(version.id)}>
                  {version.status === 'draft' ? 'Reprendre' : 'Voir'}
                </button>
                {version.status === 'retired' && !level.draft && (
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => onRestore(version)}>
                    <RotateCcw size={15} aria-hidden="true" /> Revenir à cette version
                  </button>
                )}
                {version.status !== 'draft' && !level.draft && (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => onCopy(version)}>
                    <PenLine size={15} aria-hidden="true" /> Partir de cette version
                  </button>
                )}
              </div>
            </div>
          </li>
        ))}
      </ol>
    </Drawer>
  );
}
