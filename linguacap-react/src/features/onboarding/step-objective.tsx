/**
 * Étape 4 : objectif et durée. Niveau visé parmi les niveaux publiés de la langue au-dessus du départ (GET /languages, ordre
 * du catalogue ; les cibles que le serveur n'autorise pas depuis ce départ sont grisées), durée prédéfinie ou dates, et jauge
 * de difficulté en six bandes calculée par POST /learning/paths/estimate : minutes par semaine et par jour. Un rythme
 * « Irréaliste » bloque la suite. Enregistre par POST /learning/paths, ou PUT …/objective si un brouillon existe.
 *
 * EVO-021 (décision Q7 = B) : « Viser un niveau » ou « Viser un certificat ». Un certificat (équivalence des niveaux publiés
 * au-dessus du départ) fixe le niveau visé ; la date de la session est facultative et la date visée doit la précéder ;
 * l'estimation compte les deux examens blancs au format prévus dans le dernier niveau.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { ArrowRight, Award, CalendarRange, ChevronDown, Clock, Flag, Gauge, LoaderCircle, Target, TriangleAlert } from 'lucide-react';
import {
  CertificateEquivalences, CertificateGoalLine, CertificateNotice, certificateKey, examDateText, ExamDateField, nextDay, rangeLabel,
} from '../../components/CertificateEquivalences';
import { Callout, Segmented } from '../../design/kit';
import { requestApi } from '../../integration/api';
import { familyLabel } from '../../integration/blancs';
import {
  catalogueOrder, certificateChoices, levelsAbove, nextPublishedLevel, publishedLevels, sameCertificate, type CertificateChoice,
} from '../../integration/languages';
import { notBefore } from '../../integration/pilot-day';
import {
  difficultyLabels, formatMinutes, levelCodes, levelRank, type Estimate, type Language, type LanguageLevel, type LevelCode, type PathView,
  type PlacementView, type StartLevel, type TargetCertificate,
} from '../../integration/v2';
import { ChoiceGrid, JourneyActions, JourneyQuestion, JourneyStage, type ChoiceOption } from '../journey';
import {
  addMonthsIso, daysBetween, difficultyOf, DifficultyBadge, DifficultyGauge, durationText, errorText, isoDay, LevelMark, levelName,
  longDate, shortDate,
} from './onboarding-kit';
import { useScene } from './onboarding-scene';

const presets = [1, 2, 3, 4, 6, 9, 12];
type GoalKind = 'level' | 'certificate';
/** Marge conseillée entre la date visée et la session (correction rapide). */
const SESSION_MARGIN_DAYS = 14;

function shiftDay(iso: string, days: number) {
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(y, m - 1, d + days);
  return isoDay(date);
}

/**
 * `reached` (EVO-118) : niveau atteint par le parcours terminé de l'élève, qui choisit son nouveau contrat ; s'il dépasse
 * le résultat du test, il devient le point de départ proposé (le serveur l'accepte comme le test).
 */
export function StepObjective({ token, attempt, language, path, reached = null, onBack, onSaved }: {
  token: string; attempt: PlacementView; language: Language | null; path: PathView | null; reached?: LevelCode | null; onBack: () => void;
  onSaved: (path: PathView) => Promise<void>;
}) {
  const { direction } = useScene();
  const tested = attempt.result?.placedLevel ?? 'A0';
  const renewing = Boolean(reached && levelRank(reached) > levelRank(tested));
  const placed: StartLevel = renewing && reached ? reached : tested;
  const levels = language?.levels ?? [];
  const startOptions = (['A0', ...levelCodes] as StartLevel[]).filter((code) => levelRank(code) <= levelRank(placed));
  const [startLevel, setStartLevel] = useState<StartLevel>(path?.startLevel ?? placed);
  // Première cible : le premier niveau publié au-dessus du départ (aucune cible tant que le catalogue n'en publie pas).
  const [targetLevel, setTargetLevel] = useState<LevelCode | null>(path?.targetLevel ?? nextPublishedLevel(language, path?.startLevel ?? placed)?.code ?? null);
  // Un brouillon repris des jours plus tard ne peut pas commencer dans le passé : son début est ramené à aujourd'hui.
  const [startDate, setStartDate] = useState(() => notBefore(path?.startDate ?? isoDay(), isoDay()));
  const [targetDate, setTargetDate] = useState(() => path?.targetDate ?? addMonthsIso(isoDay(), 3));
  // Objectif « certificat » repris d'un brouillon : intitulé et organisme, niveau fixé par le certificat.
  const [goal, setGoal] = useState<GoalKind>(path?.targetCertificate ? 'certificate' : 'level');
  const [certificate, setCertificate] = useState<TargetCertificate | null>(path?.targetCertificate ?? null);
  const [examDate, setExamDate] = useState(path?.targetCertificate ? path.examDate ?? '' : '');
  const [estimate, setEstimate] = useState<Estimate | null>(null);
  const [estimating, setEstimating] = useState(false);
  const [estimateError, setEstimateError] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const sequence = useRef(0);

  const today = isoDay();
  const aimed = goal === 'certificate' ? certificate : null;
  const sessionPast = Boolean(aimed && examDate && examDate <= today);
  const beyondSession = Boolean(aimed && examDate && !sessionPast && targetDate > examDate);
  // Date de session envoyée seulement si elle est cohérente : sinon le serveur refuse l'estimation (409) et le rythme disparaît.
  const sentExamDate = aimed && examDate && !sessionPast && !beyondSession ? examDate : null;

  useEffect(() => {
    if (!targetLevel) return;
    const ticket = ++sequence.current;
    setEstimating(true);
    const timer = window.setTimeout(() => {
      const goalFields = aimed ? { targetCertificate: { name: aimed.name, issuer: aimed.issuer }, ...(sentExamDate ? { examDate: sentExamDate } : {}) } : {};
      requestApi<Estimate>('/learning/paths/estimate', token, {
        method: 'POST', body: { startLevel, targetLevel, startDate: notBefore(startDate, isoDay()), targetDate, ...(path ? { pathId: path.id } : {}), ...goalFields },
      }).then((next) => {
        if (ticket !== sequence.current) return;
        setEstimate(next);
        setEstimateError('');
        // Cible devenue impossible (point de départ changé) : la première cible autorisée la remplace (objectif de niveau).
        if (!aimed && next.allowedTargets.length && !next.allowedTargets.includes(targetLevel)) setTargetLevel(next.allowedTargets[0]);
      }).catch((failure: unknown) => { if (ticket === sequence.current) setEstimateError(errorText(failure)); })
        .finally(() => { if (ticket === sequence.current) setEstimating(false); });
    }, 220);
    return () => window.clearTimeout(timer);
  }, [token, startLevel, targetLevel, startDate, targetDate, path, aimed, sentExamDate]);

  const months = presets.find((count) => addMonthsIso(startDate, count) === targetDate) ?? null;
  const [customDates, setCustomDates] = useState(months === null);
  const required = estimate?.requiredMinutes ?? 0;
  const presetTone = (count: number) => {
    if (!estimate) return null;
    const weeks = daysBetween(startDate, addMonthsIso(startDate, count)) / 7;
    return difficultyOf(Math.ceil(required / weeks), weeks);
  };
  const difficulty = estimate?.difficulty.code ?? null;
  const unrealistic = difficulty === 'unrealistic';
  const fastest = estimate?.bands.find((band) => band.code === 'very_intensive')?.earliestTargetDate ?? null;
  const tooLate = Boolean(estimate && targetDate > estimate.maxTargetDate);
  const tooSoon = Boolean(estimate && targetDate < estimate.minTargetDate);
  const certificateMissing = goal === 'certificate' && !certificate;
  const ready = Boolean(estimate) && Boolean(targetLevel) && !estimating && !unrealistic && !tooLate && !tooSoon && !estimateError
    && !certificateMissing && !beyondSession && !sessionPast;
  // Cibles : niveaux publiés au-dessus du départ, plus la cible d'un brouillon repris si elle n'est plus publiée (grisée).
  const targets = useMemo(() => {
    const kept = levelsAbove(levels, startLevel).filter((level) => level.published || level.code === targetLevel);
    const known = kept.some((level) => level.code === targetLevel);
    const orphan: LanguageLevel[] = targetLevel && !known && levelRank(targetLevel) > levelRank(startLevel)
      ? [{ code: targetLevel, title: targetLevel, published: false, trackVersionId: null, plannedMinutes: null, moduleCount: 0, position: null, prerequisiteCode: null, certificates: [] }]
      : [];
    return catalogueOrder([...kept, ...orphan]).map((level) => ({ code: level.code, level }));
  }, [levels, startLevel, targetLevel]);
  const openLevels = publishedLevels(language);
  // Équivalences du niveau visé (EVO-019) : examens connus de même niveau, à titre indicatif.
  const targetCertificates = targets.find((item) => item.code === targetLevel)?.level.certificates ?? [];
  // Certificats proposés : ceux des niveaux publiés au-dessus du départ, groupés par niveau (ordre du catalogue).
  const choices = useMemo(() => certificateChoices(language, startLevel), [language, startLevel]);
  const groups = useMemo(() => [...new Set(choices.map((choice) => choice.levelCode))], [choices]);
  const chosen = certificate ? choices.find((choice) => sameCertificate(choice.certificate, certificate) && choice.levelCode === certificate.levelCode) ?? null : null;
  // Certificat d'un brouillon devenu indisponible depuis ce départ : il faut en choisir un autre.
  const certificateGone = goal === 'certificate' && Boolean(certificate) && !chosen && choices.length > 0;

  function chooseCertificate(choice: CertificateChoice) {
    setCertificate({ name: choice.certificate.name, issuer: choice.certificate.issuer, format: choice.certificate.format ?? null, levelCode: choice.levelCode });
    setTargetLevel(choice.levelCode);
  }
  function chooseGoal(kind: GoalKind) {
    setGoal(kind);
    if (kind === 'certificate' && certificate) setTargetLevel(certificate.levelCode);
  }
  // Correction rapide d'une date visée au-delà de la session : deux semaines avant, sinon la veille, si le rythme le permet.
  const sessionFix = (() => {
    if (!beyondSession || !examDate) return null;
    const floor = estimate?.minTargetDate ?? shiftDay(startDate, 7);
    const margin = shiftDay(examDate, -SESSION_MARGIN_DAYS);
    if (margin >= floor) return margin;
    const eve = shiftDay(examDate, -1);
    return eve >= floor ? eve : null;
  })();
  const mockItems = aimed ? estimate?.mockItems : undefined;
  const mockMinutes = mockItems?.reduce((max, item) => Math.max(max, item.minutes), 0) ?? 0;

  const targetOptions: ChoiceOption<LevelCode>[] = targets.map(({ code, level }) => {
    const published = level.published;
    const allowed = estimate ? estimate.allowedTargets.includes(code) : published;
    const span = estimate?.levels.filter((item) => levelRank(item.levelCode) <= levelRank(code)).reduce((sum, item) => sum + item.plannedMinutes, 0);
    return {
      value: code, icon: <LevelMark code={code} size="md" />, title: levelName(code), disabled: !allowed,
      tag: !published ? 'Bientôt' : undefined, tagTone: 'neutral',
      description: !published ? 'Parcours en préparation' : !allowed ? 'Indisponible depuis ce départ'
        : targetLevel === code && span ? `${formatMinutes(span)} de programme` : levelCount(openLevels, startLevel, code),
    };
  });

  async function save() {
    if (!ready || busy || !targetLevel) return;
    setBusy(true);
    setError('');
    // Page restée ouverte après minuit : le début d'hier devient aujourd'hui, la durée choisie est conservée.
    const start = notBefore(startDate, isoDay());
    const body = {
      targetLevel, startDate: start, targetDate: months !== null ? addMonthsIso(start, months) : targetDate, startLevel,
      // Termes complets, toujours envoyés : `targetCertificate: null`, l'objectif est un niveau (un certificat d'un brouillon est retiré).
      targetCertificate: aimed ? { name: aimed.name, issuer: aimed.issuer } : null, examDate: aimed ? sentExamDate : null,
    };
    try {
      const view = path
        ? await requestApi<PathView>(`/learning/paths/${encodeURIComponent(path.id)}/objective`, token, { method: 'PUT', body })
        : await requestApi<PathView>('/learning/paths', token, { method: 'POST', body: { placementAttemptId: attempt.id, ...body } });
      await onSaved(view);
    } catch (failure) {
      setError(errorText(failure));
      setBusy(false);
    }
  }

  return (
    <JourneyStage className="lo-objective">
      <JourneyQuestion stepKey="objective" direction={direction} icon={goal === 'certificate' ? <Award /> : <Target />}
        eyebrow={reached ? 'Nouveau contrat · objectif et durée' : 'Objectif et durée'}
        title={goal === 'certificate' ? 'Quel certificat visez-vous, et pour quand ?' : 'Quel niveau visez-vous, et pour quand ?'}
        description={goal === 'certificate'
          ? 'Choisissez l’examen que vous préparez : il fixe le niveau à atteindre, et deux examens blancs à son format s’ajoutent au dernier niveau.'
          : 'Choisissez le niveau à atteindre et le temps que vous vous donnez : votre rythme se calcule en direct.'}>
        {startOptions.length > 1 && (
          <div className="lo-field">
            <span className="lo-label">Point de départ</span>
            <Segmented label="Point de départ" value={startLevel} onChange={(value) => setStartLevel(value)}
              options={startOptions.map((code) => ({ value: code, label: code === 'A0' ? 'Débutant' : code }))} />
            <small className="lo-help">{renewing
              ? <>Votre parcours terminé vous a mené au niveau {levelName(placed)}. Vous pouvez repartir plus bas pour consolider les bases.</>
              : <>Votre test indique {levelName(placed)}. Vous pouvez repartir plus bas pour consolider les bases.</>}</small>
          </div>
        )}

        {choices.length > 0 && (
          <div className="lo-field cg-kind">
            <span className="lo-label" id="lo-goal-kind">Votre objectif</span>
            <Segmented<GoalKind> label="Type d’objectif" value={goal} onChange={chooseGoal}
              options={[{ value: 'level', label: 'Viser un niveau' }, { value: 'certificate', label: 'Viser un certificat' }]} />
          </div>
        )}

        {goal === 'level' || choices.length === 0 ? (
          <div className="lo-field">
            {targetOptions.length > 0
              ? <ChoiceGrid legend="Niveau visé" options={targetOptions} value={targetLevel} onChange={setTargetLevel} columns={3} layout="tile" />
              : <Callout tone="info" title="Aucun parcours publié au-dessus de ce point de départ">Choisissez un point de départ plus bas, ou revenez dès la publication du niveau suivant.</Callout>}
            {targetLevel && <CertificateEquivalences key={targetLevel} certificates={targetCertificates} levelCode={targetLevel} variant="inline" className="lo-certificates" />}
          </div>
        ) : (
          <div className="lo-field">
            <div className="cg-picker">
              {groups.map((code) => {
                const allowed = estimate ? estimate.allowedTargets.includes(code) : true;
                const options: ChoiceOption<string>[] = choices.filter((choice) => choice.levelCode === code).map((choice) => ({
                  value: certificateKey({ ...choice.certificate, levelCode: code }), icon: <Award size={20} />, title: choice.certificate.name,
                  description: `${choice.certificate.issuer}${choice.certificate.coverage === 'range' ? ` · ${rangeLabel}` : ''}`,
                  tag: choice.certificate.coverage === 'range' ? 'Plusieurs niveaux' : undefined, tagTone: 'neutral', disabled: !allowed,
                }));
                return (
                  <div key={code} className="cg-picker-group">
                    <ChoiceGrid legend={`Certificats de niveau ${code}`} options={options} columns={3} layout="row" shortcuts={false}
                      value={chosen?.levelCode === code ? certificateKey({ ...chosen.certificate, levelCode: code }) : null}
                      onChange={(key) => {
                        const picked = choices.find((choice) => certificateKey({ ...choice.certificate, levelCode: choice.levelCode }) === key);
                        if (picked) chooseCertificate(picked);
                      }} />
                    {/* Détails du choix (équivalence, avertissement, date de session) juste sous le niveau du certificat choisi. */}
                    {chosen && certificate && chosen.levelCode === code && (
                      <div className="cg-choice">
                        <CertificateGoalLine certificate={certificate} examDate={sentExamDate} disclaimer="full">
                          <p className="cg-line-extra">Votre parcours vous mène au niveau <strong>{levelName(chosen.levelCode)}</strong>, validé par l’examen de passage LinguaKarl.</p>
                        </CertificateGoalLine>
                        <CertificateNotice certificate={chosen.certificate} />
                        <ExamDateField value={examDate} onChange={setExamDate} min={nextDay(today)}
                          error={sessionPast ? 'La date de session doit être à venir.'
                            : beyondSession && examDate ? <>Votre objectif doit tomber avant la session du {examDateText(examDate)}.</> : undefined} />
                        {beyondSession && (
                          <div className="cg-fix">
                            {sessionFix
                              ? <button type="button" className="btn btn-soft btn-sm" onClick={() => { setTargetDate(sessionFix); setCustomDates(true); }}>
                                  <CalendarRange size={15} aria-hidden="true" /> Viser le {longDate(sessionFix)}
                                </button>
                              : <small className="lo-help">La session est trop proche pour ce niveau : choisissez une session plus tardive.</small>}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            {!(chosen && certificate) && (
              <p className="lo-pending"><Award size={18} aria-hidden="true" /> Choisissez le certificat que vous préparez.</p>
            )}
            {certificateGone && (
              <p className="lo-warning"><TriangleAlert size={15} aria-hidden="true" /> « {certificate?.name} » n’est plus proposé depuis ce point de départ : choisissez un autre certificat.</p>
            )}
          </div>
        )}

        <fieldset className="lo-field">
          <legend className="lo-label">En combien de temps ?</legend>
          <div className="lo-durations">
            {presets.map((count) => {
              const tone = presetTone(count);
              const date = addMonthsIso(startDate, count);
              const outside = estimate ? date > estimate.maxTargetDate || date < estimate.minTargetDate : false;
              return (
                <button key={count} type="button" className={`lo-duration${tone ? ` dg-${tone}` : ''}`} aria-pressed={months === count} disabled={outside}
                  onClick={() => setTargetDate(date)} aria-label={`${count} mois, jusqu’au ${longDate(date)}${tone ? ` : rythme ${difficultyLabels[tone].toLowerCase()}` : ''}`}>
                  <strong>{count}</strong><small>mois</small>
                  <span className="lo-duration-tone" aria-hidden="true" />
                </button>
              );
            })}
          </div>
          <button type="button" className="lo-disclosure" aria-expanded={customDates} onClick={() => setCustomDates((open) => !open)}>
            <CalendarRange size={15} aria-hidden="true" /> {months === null ? 'Dates précises' : 'Choisir des dates précises'}
            <ChevronDown size={15} aria-hidden="true" />
          </button>
          {customDates && (
            <div className="lo-dates">
              <label>Je commence le<input type="date" value={startDate} min={isoDay()} onChange={(event) => event.target.value && setStartDate(event.target.value)} /></label>
              <label>J’atteins mon objectif le<input type="date" value={targetDate} min={estimate?.minTargetDate} max={estimate?.maxTargetDate}
                onChange={(event) => event.target.value && setTargetDate(event.target.value)} /></label>
            </div>
          )}
          {(tooLate || tooSoon) && estimate && (
            <p className="lo-warning"><TriangleAlert size={15} aria-hidden="true" /> Choisissez une date entre le {longDate(estimate.minTargetDate)} et le {longDate(estimate.maxTargetDate)}.</p>
          )}
        </fieldset>

        <section className={`lo-pace${estimating ? ' is-busy' : ''}${difficulty ? ` dg-${difficulty}` : ''}`} aria-labelledby="lo-pace-title" aria-busy={estimating}>
          <header className="lo-pace-head">
            <span className="lo-pace-icon" aria-hidden="true"><Gauge size={19} /></span>
            <h2 id="lo-pace-title">Votre rythme</h2>
            {difficulty && <DifficultyBadge code={difficulty} label={estimate?.difficulty.label} />}
          </header>
          {estimate ? (
            <>
              <div className="lo-pace-figures" aria-live="polite">
                <p className="lo-pace-main">
                  <strong key={estimate.requiredWeeklyMinutes}>{formatMinutes(estimate.requiredWeeklyMinutes)}</strong><span>par semaine</span>
                </p>
                <ul className="lo-pace-daily">
                  <li><b>{formatMinutes(estimate.requiredDailyMinutes.fiveDays)}</b><small>par jour, 5 jours sur 7</small></li>
                  <li><b>{formatMinutes(estimate.requiredDailyMinutes.sevenDays)}</b><small>par jour, 7 jours sur 7</small></li>
                </ul>
              </div>
              <DifficultyGauge bands={estimate.bands} current={estimate.difficulty.code} busy={estimating}
                onPick={(band) => band.earliestTargetDate && setTargetDate(band.earliestTargetDate)} />
              <ul className="lo-pace-facts">
                <li><CalendarRange size={16} aria-hidden="true" /><span>Du {shortDate(estimate.startDate)} au {longDate(estimate.targetDate)}</span><b>{durationText(estimate.startDate, estimate.targetDate)}</b></li>
                <li><Clock size={16} aria-hidden="true" /><span>Programme à suivre</span><b>{formatMinutes(estimate.requiredMinutes)}</b></li>
                {estimate.levels.map((level, index) => (
                  <li key={level.levelCode} className={`lvl-${level.levelCode}`} style={{ '--i': index } as CSSProperties}>
                    <LevelMark code={level.levelCode} size="sm" /><span>{levelName(level.levelCode)}</span><b>{formatMinutes(level.plannedMinutes)}</b>
                  </li>
                ))}
              </ul>
              {aimed && mockItems && (mockItems.length > 0 ? (
                <p className="cg-mocks">
                  <span className="cg-mocks-icon" aria-hidden="true"><Award size={17} /></span>
                  <span>
                    <strong>{mockItems.length > 1 ? `${mockItems.length} examens blancs` : 'Un examen blanc'} au format {familyLabel(mockItems[0].family)} {aimed.levelCode}</strong>
                    {' '}({formatMinutes(mockMinutes)} chacun) dans le dernier niveau : après le bilan intermédiaire, puis juste avant l’examen de passage.
                  </span>
                </p>
              ) : aimed.format ? (
                <p className="cg-mocks is-soon">
                  <span className="cg-mocks-icon" aria-hidden="true"><Award size={17} /></span>
                  <span><strong>Examens blancs au format {familyLabel(aimed.format)} bientôt</strong> : votre parcours garde son examen de passage LinguaKarl.</span>
                </p>
              ) : null)}
              {aimed && estimate.examDateWarning && (
                <p className="lo-warning"><TriangleAlert size={15} aria-hidden="true" /> {estimate.examDateWarning}</p>
              )}
              {unrealistic && (
                <div role="alert">
                  <Callout tone="warning" title="Rythme irréaliste">
                    Plus de 14 heures par semaine : ce délai ne laisse pas le temps d’apprendre.
                    {fastest ? ` Visez au plus tôt le ${longDate(fastest)} (rythme très intensif), ou choisissez une durée plus longue.` : ' Choisissez une durée plus longue.'}
                  </Callout>
                </div>
              )}
            </>
          ) : estimateError ? (
            <div role="alert"><Callout tone="warning" title="Estimation indisponible">{estimateError}</Callout></div>
          ) : !targetLevel || certificateMissing ? (
            <p className="lo-pending"><Target size={18} aria-hidden="true" /> Le rythme se calcule dès qu’un {certificateMissing ? 'certificat' : 'niveau visé'} est choisi.</p>
          ) : (
            <p className="lo-pending"><LoaderCircle size={18} className="ob-spin" aria-hidden="true" /> Calcul de votre rythme…</p>
          )}
        </section>
        {error && <div role="alert"><Callout tone="warning" title="Objectif non enregistré">{error}</Callout></div>}
      </JourneyQuestion>
      <JourneyActions onBack={onBack} primaryType="button" onPrimary={() => void save()} disabled={!ready} busy={busy}
        hint={unrealistic ? false : undefined}>
        {busy ? <LoaderCircle size={18} className="ob-spin" aria-hidden="true" /> : <Flag size={18} aria-hidden="true" />}
        {unrealistic ? 'Choisissez une date plus lointaine' : beyondSession ? 'Avancez la date visée' : 'Valider mon objectif'}
        {!unrealistic && <ArrowRight size={18} aria-hidden="true" />}
      </JourneyActions>
    </JourneyStage>
  );
}

/** Nombre de niveaux publiés du départ à la cible (rang de l'échelle si le catalogue n'est pas connu). */
function levelCount(published: readonly LanguageLevel[], start: StartLevel, target: LevelCode) {
  const between = levelsAbove(published, start).filter((level) => levelRank(level.code) <= levelRank(target)).length;
  const count = between || levelRank(target) - levelRank(start);
  return count > 1 ? `${count} niveaux à parcourir` : 'Le niveau suivant';
}
