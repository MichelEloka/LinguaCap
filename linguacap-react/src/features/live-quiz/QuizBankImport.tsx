/**
 * Import d'une banque de quiz LinguaKlar depuis un fichier (EVO-156) : document au format 1 (content/quiz/README.md),
 * contrôlé ici puis essayé à blanc par le catalogue (issue, écart avec la version publiée, points à compléter, conseils)
 * avant l'enregistrement en brouillon ou la publication. Un brouillon modifié dans l'éditeur n'est remplacé que si on le
 * demande. Même route que l'outil d'import et l'API (`POST /catalogue/quiz-banks/import`).
 */
import { useState } from 'react';
import { CheckCircle2, FileJson, Upload } from 'lucide-react';
import { Callout, Drawer } from '../../design/kit';
import { Checkbox, FileDrop, FormActions, SubmitButton, Switch } from '../../design/kit-form';
import {
  importQuizBank, isEditorDraftConflict, structureErrors, type QuizBankImportDocument, type QuizBankImportResult, type QuizBankLevel,
} from '../../integration/quiz-banks';
import { errorText, plural } from '../exchanges/common';
import { Findings } from './quiz-bank-parts';

const MAX_BYTES = 2 * 1024 * 1024;
const NOTHING_TO_DO = new Set(['unchanged', 'draft_unchanged']);

export function QuizBankImportDrawer({ token, levels, onClose, onImported }: {
  token: string; levels: QuizBankLevel[]; onClose: () => void; onImported: (message: string, bankId: string | null) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [document, setDocument] = useState<QuizBankImportDocument | null>(null);
  const [fileError, setFileError] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [publish, setPublish] = useState(false);
  const [replaceDraft, setReplaceDraft] = useState(false);
  const [trial, setTrial] = useState<QuizBankImportResult | null>(null);
  const [conflict, setConflict] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState<'check' | 'import' | null>(null);

  // Le brouillon de l'éditeur reste signalé tant qu'on a choisi de le remplacer (case visible, décochable).
  function reset(keepConflict = false) {
    setTrial(null);
    if (!keepConflict) setConflict('');
    setProblem('');
  }

  async function choose(chosen: File | null) {
    setFile(chosen);
    setDocument(null);
    setErrors([]);
    setFileError('');
    setReplaceDraft(false);
    reset();
    if (!chosen) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(await chosen.text());
    } catch {
      setFileError('Fichier illisible : un document JSON au format 1 est attendu.');
      return;
    }
    const found = structureErrors(parsed);
    if (found.length) { setErrors(found); return; }
    setDocument(parsed as QuizBankImportDocument);
  }

  const level = document ? levels.find((item) => item.levelId === document.levelId) : undefined;

  async function check(options = { publish, replaceDraft }) {
    if (!document) return;
    setBusy('check');
    reset(options.replaceDraft);
    try {
      setTrial(await importQuizBank(token, { bank: document, dryRun: true, ...options }));
    } catch (failure) {
      const message = errorText(failure);
      if (isEditorDraftConflict(message)) setConflict(message);
      else setProblem(message);
    } finally {
      setBusy(null);
    }
  }

  async function run() {
    if (!document) return;
    setBusy('import');
    setProblem('');
    try {
      const done = await importQuizBank(token, { bank: document, publish, replaceDraft });
      onImported(done.message, done.bank?.id ?? null);
    } catch (failure) {
      setProblem(errorText(failure));
    } finally {
      setBusy(null);
    }
  }

  const ready = Boolean(trial) && !NOTHING_TO_DO.has(trial!.outcome) && (!publish || trial!.checks.publishable);
  const footer = (
    <FormActions>
      <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
      {!trial ? (
        <SubmitButton type="button" variant="outline" busy={busy === 'check'} busyLabel="Vérification…" disabled={!document || Boolean(conflict) && !replaceDraft}
          icon={<CheckCircle2 size={17} aria-hidden="true" />} onClick={() => { void check(); }}>Vérifier l’import</SubmitButton>
      ) : (
        <SubmitButton type="button" busy={busy === 'import'} busyLabel="Import…" disabled={!ready} icon={<Upload size={17} aria-hidden="true" />}
          onClick={() => { void run(); }}>{publish ? 'Importer et publier' : 'Importer en brouillon'}</SubmitButton>
      )}
    </FormActions>
  );

  return (
    <Drawer title="Importer une banque de questions" wide onClose={onClose} footer={footer}
      description="Un fichier JSON au format 1, celui de l’outil d’import des cours : le niveau, le titre et les questions. Rien n’est enregistré avant votre confirmation.">
      <div className="qb-import">
        <FileDrop label="Fichier de la banque" accept=".json,application/json" maxBytes={MAX_BYTES} file={file} icon={<FileJson size={22} />}
          onFile={(chosen) => { void choose(chosen); }} onReject={setFileError} error={fileError || undefined}
          hint="2 Mo au plus. Le guide du format est dans le dépôt : content/quiz/README.md." />
        {errors.length > 0 && (
          <div role="alert">
            <Callout tone="warning" title={`Fichier mal formé : ${plural(errors.length, 'erreur')} à corriger`}>
              <ul className="qb-plain-list">{errors.slice(0, 8).map((error) => <li key={error}>{error}</li>)}</ul>
              {errors.length > 8 && <p>{`Et ${errors.length - 8} autres.`}</p>}
            </Callout>
          </div>
        )}
        {document && (
          <>
            <dl className="qb-import-facts">
              <div><dt>Niveau</dt><dd>{level ? level.levelCode : document.levelId.toUpperCase()}</dd></div>
              <div><dt>Titre</dt><dd>{document.title?.trim() || 'Sans titre'}</dd></div>
              <div><dt>Questions</dt><dd>{document.questions.length}</dd></div>
              <div><dt>Part des cours</dt><dd>{`${document.courseShare ?? 20} %`}</dd></div>
            </dl>
            <Switch label="Publier si la banque est complète" checked={publish}
              description="Sinon, la banque est enregistrée en brouillon : vous la relisez dans l’éditeur avant de la publier."
              onChange={(checked) => { setPublish(checked); reset(replaceDraft); }} />
            {conflict && (
              <div className="qb-import-conflict">
                <Callout tone="warning" title="Brouillon en cours dans l’éditeur"><p>{conflict}</p></Callout>
                <Checkbox label="Remplacer ce brouillon par le fichier" checked={replaceDraft}
                  description="Les modifications faites dans l’éditeur sur ce brouillon seront perdues."
                  onChange={(checked) => {
                    setReplaceDraft(checked);
                    if (checked) void check({ publish, replaceDraft: true });
                    else setTrial(null);
                  }} />
              </div>
            )}
            {trial && <TrialResult trial={trial} publish={publish} />}
          </>
        )}
        {problem && <p className="inline-message warning" role="alert">{problem}</p>}
      </div>
    </Drawer>
  );
}

function TrialResult({ trial, publish }: { trial: QuizBankImportResult; publish: boolean }) {
  const nothing = NOTHING_TO_DO.has(trial.outcome);
  const changes = trial.changes;
  return (
    <section className="qb-trial" aria-label="Résultat de la vérification">
      <Callout tone={nothing ? 'info' : publish && !trial.checks.publishable ? 'warning' : 'success'}
        title={nothing ? 'Rien à importer' : 'Vérification réussie'}>
        <p>{trial.message}</p>
        {changes && !nothing && (
          <p>{`Par rapport à la version ${changes.against} : ${plural(changes.added, 'question ajoutée', 'questions ajoutées')}, ${plural(changes.changed, 'modifiée')}, ${plural(changes.removed, 'retirée')}.`}</p>
        )}
      </Callout>
      <Findings checks={trial.checks} />
    </section>
  );
}
