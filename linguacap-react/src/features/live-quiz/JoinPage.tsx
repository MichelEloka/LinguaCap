/**
 * « Rejoindre un quiz » (EVO-122), `/espace/quiz/rejoindre[?code=]` : code à 6 chiffres (le lien du QR code le remplit et
 * rejoint aussitôt), et parties en cours des classes et de l'école de l'élève. Bandeau global « Quiz en direct »
 * (`LiveQuizBanner`) et carte « Rejoindre un quiz » de la page des jeux (`JoinQuizCard`, placée à l'intégration du lot B).
 *
 * EVO-140/141 : les quiz LinguaKlar du niveau (salle ouverte 15 minutes avant) et les parties rapides en cours s'y
 * ajoutent, sans code : un quiz du niveau se rejoint d'un geste, une partie rapide se reprend.
 *
 * EVO-147 : code en six cases (le champ reste un seul champ : collage « 482 913 » ou « 482913 » accepté, clavier
 * numérique sur téléphone), parties en cours avec leur genre (classe, école, LinguaKlar, partie rapide), et les autres
 * façons de jouer en direct (quiz LinguaKlar, partie rapide). Bandeau « Partie rapide »
 * (`MatchInviteBanner`) : invitation d'un élève du niveau reçue dans l'application (avis `game_match_invite`), le temps
 * qu'elle reste utile (3 minutes) ; EVO-151/154 : défi en direct d'un camarade (avis `game_duel_invite`, 2 minutes).
 */
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { requestApi } from '../../integration/api';
import type { NotificationItem, NotificationPage } from '../../integration/exchanges';
import { useAttention } from '../exchanges/attention';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, ChevronRight, Radio, School, Swords, UsersRound, X, Zap } from 'lucide-react';
import { PageHeading } from '../../components/ui';
import { Card } from '../../design/kit';
import { isMockMode } from '../../integration/api';
import { useLive } from '../../integration/live';
import { cleanCode, currentLiveGames, joinLiveGame, type LiveCurrentGame } from '../../integration/live-quiz';
import { joinLinguaKlarQuiz, levelQuizPath, livePlayPath, parisHour } from '../../integration/live-linguaklar';
import { LogoMark } from '../../components/Logo';
import { errorText } from '../exchanges/common';
import './live-quiz.css';

const useCurrentGames = (token: string, enabled = true) =>
  useLive(enabled ? 'live-quiz-current' : null, () => currentLiveGames(token), { kinds: ['live', 'notifications'] });

/** « Quiz en direct · Classe B », « Quiz LinguaKlar · Niveau A2 », « Partie rapide ». */
const kindText = (game: LiveCurrentGame) => (game.scopeKind === 'class' ? `Quiz en direct · Classe ${game.scopeName}`
  : game.scopeKind === 'level' ? `Quiz LinguaKlar · ${game.scopeName}` : game.scopeKind === 'match' ? 'Partie rapide'
    : `Quiz en direct · ${game.scopeName}`);

/** Lien d'une partie : écran du joueur (déjà rejointe), code de la classe ou page des quiz LinguaKlar du niveau. */
const gameLink = (game: LiveCurrentGame) => (game.joined || (!game.code && game.scopeKind === 'match') ? `/espace/quiz/jouer/${game.id}`
  : game.code ? `/espace/quiz/rejoindre?code=${game.code}` : levelQuizPath(game.id));

export function JoinPage({ token }: { token: string }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const fieldId = useId();
  const [code, setCode] = useState(cleanCode(params.get('code') ?? ''));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const current = useCurrentGames(token);
  const auto = useRef(false);

  async function join(value: string, levelGame?: string) {
    if (!levelGame && value.length !== 6) { setProblem('Le code d’une partie compte 6 chiffres.'); return; }
    setBusy(true);
    setProblem('');
    try {
      const view = levelGame ? await joinLinguaKlarQuiz(token, levelGame) : await joinLiveGame(token, value);
      navigate(`/espace/quiz/jouer/${view.id}`);
    } catch (failure) {
      setProblem(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  // Lien du QR code : la partie est rejointe sans autre geste.
  useEffect(() => {
    const fromLink = cleanCode(params.get('code') ?? '');
    if (auto.current || fromLink.length !== 6) return;
    auto.current = true;
    void join(fromLink);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function submit(event: FormEvent) {
    event.preventDefault();
    void join(code);
  }

  const games = current.data?.games ?? [];
  const cells = Array.from({ length: 6 }, (_, index) => code[index] ?? '');
  return (
    <div className="lq-page lq-join-page">
      <PageHeading title="Rejoindre un quiz" description="Saisissez le code affiché par votre professeur." />
      <form className="lq-join-form panel" onSubmit={submit}>
        <label htmlFor={fieldId}>Code de la partie</label>
        <div className={`lq-code-field${problem ? ' is-invalid' : ''}`}>
          {cells.slice(0, 3).map((digit, index) => <span key={index} className={`lq-code-cell${index === code.length ? ' is-next' : ''}`} aria-hidden="true">{digit}</span>)}
          <span className="lq-code-gap" aria-hidden="true" />
          {cells.slice(3).map((digit, index) => <span key={index + 3} className={`lq-code-cell${index + 3 === code.length ? ' is-next' : ''}`} aria-hidden="true">{digit}</span>)}
          <input id={fieldId} className="lq-code-input" inputMode="numeric" autoComplete="one-time-code" maxLength={12} pattern="[0-9 ]*"
            value={code} onChange={(event) => setCode(cleanCode(event.target.value))} aria-invalid={problem ? true : undefined}
            aria-describedby={problem ? `${fieldId}-error` : `${fieldId}-hint`}
            onPaste={(event) => { event.preventDefault(); setCode(cleanCode(event.clipboardData.getData('text'))); }} />
        </div>
        <p id={`${fieldId}-hint`} className="muted lq-hint">Six chiffres, affichés en grand par votre professeur (le collage est accepté).</p>
        {problem && <p id={`${fieldId}-error`} className="inline-message warning" role="alert">{problem}</p>}
        <button type="submit" className="btn btn-primary btn-lg" disabled={busy || code.length !== 6}>
          {busy ? 'Connexion…' : 'Rejoindre'}
        </button>
        {isMockMode && <p className="muted lq-hint">Simulateur : une partie d’essai animée par Sophie L. vous attend avec le code 482913.</p>}
      </form>
      {games.length > 0 && (
        <Card title="Parties en cours" icon={<Radio size={18} aria-hidden="true" />}>
          <ul className="lq-current">
            {games.map((game) => (
              <li key={game.id}>
                <span className="lq-current-icon" aria-hidden="true">
                  {game.scopeKind === 'level' ? <LogoMark size={20} /> : game.scopeKind === 'match' ? <UsersRound size={18} />
                    : game.scopeKind === 'school' ? <School size={18} /> : <Zap size={18} />}
                </span>
                <span><strong>{game.title}</strong><small className="muted">{kindText(game)}{game.status === 'lobby'
                  ? (game.startsAt ? ` · début à ${parisHour(game.startsAt)}` : ' · salle d’attente') : ' · commencée'}</small></span>
                {game.joined || (!game.code && game.scopeKind !== 'level')
                  ? <Link className="btn btn-outline btn-sm" to={`/espace/quiz/jouer/${game.id}`}>Reprendre</Link>
                  : <button type="button" className="btn btn-primary btn-sm" disabled={busy}
                    onClick={() => join(game.code ?? '', game.code ? undefined : game.id)}>Rejoindre</button>}
              </li>
            ))}
          </ul>
        </Card>
      )}
      <section className="lq-also-section" aria-labelledby={`${fieldId}-also`}>
        <h2 id={`${fieldId}-also`}>Jouer aussi en direct</h2>
        <div className="lq-also">
          <Link to={levelQuizPath()}>
            <LogoMark size={28} />
            <span><strong>Quiz LinguaKlar</strong><small>Avec tous les élèves de votre niveau, trois soirs par semaine ; rejouable 7 jours.</small></span>
            <ChevronRight size={18} aria-hidden="true" />
          </Link>
          <Link to={livePlayPath()}>
            <UsersRound size={26} aria-hidden="true" />
            <span><strong>Partie rapide</strong><small>Contre un à trois élèves de votre niveau, un camarade ou en solo.</small></span>
            <ChevronRight size={18} aria-hidden="true" />
          </Link>
        </div>
      </section>
    </div>
  );
}

/** Bandeau global de l'élève : une partie en cours dans sa classe ou son école (masqué sur les écrans du quiz). */
export function LiveQuizBanner({ token }: { token: string }) {
  const { pathname } = useLocation();
  const onQuiz = pathname.startsWith('/espace/quiz');
  const current = useCurrentGames(token, !onQuiz);
  // Page des quiz LinguaKlar : la salle du niveau y est déjà en tête (« Maintenant »).
  const game = current.data?.games.find((item) => !(item.scopeKind === 'level' && pathname.startsWith('/espace/jeux/quiz-linguaklar')));
  if (onQuiz || !game) return null;
  return (
    <div className="lq-banner" role="status">
      {game.scopeKind === 'level' ? <LogoMark size={20} /> : <Zap size={18} aria-hidden="true" />}
      {game.scopeKind === 'level'
        ? <span><strong>{`Quiz LinguaKlar du niveau ${game.levelCode}`}</strong> · {game.status === 'lobby' && game.startsAt
          ? `début à ${parisHour(game.startsAt)}` : 'la partie a commencé'}</span>
        : <span>{kindText(game)} : <strong>{game.title}</strong></span>}
      <Link className="btn btn-primary btn-sm" to={gameLink(game)}>
        {game.joined ? 'Reprendre' : 'Rejoindre'} <ArrowRight size={16} aria-hidden="true" />
      </Link>
    </div>
  );
}

/** Carte « Rejoindre un quiz » de la page des jeux (lot B) : deux lignes à ajouter à l'intégration. */
export function JoinQuizCard({ token }: { token: string }) {
  const current = useCurrentGames(token);
  const game = current.data?.games[0];
  return (
    <Card title="Quiz en direct" icon={<Zap size={18} aria-hidden="true" />} className="lq-card">
      <p className="muted">{game ? `Une partie vous attend : ${game.title}.` : 'Votre professeur lance un quiz ? Entrez son code pour jouer avec la classe.'}</p>
      <Link className="btn btn-primary" to={game ? gameLink(game) : '/espace/quiz/rejoindre'}>
        {game ? (game.joined ? 'Reprendre' : 'Rejoindre') : 'Rejoindre un quiz'}
      </Link>
    </Card>
  );
}

/**
 * Invitations gardées à l'écran : partie rapide, 3 minutes après l'avis (au-delà, la salle a avancé ou fermé) ; défi en
 * direct d'un camarade, ses 2 minutes pour accepter.
 */
const INVITE_TTL_MS: Record<string, number> = { game_match_invite: 3 * 60_000, game_duel_invite: 2 * 60_000 };
const inviteLeft = (item: NotificationItem) => Date.parse(item.createdAt) + (INVITE_TTL_MS[item.kind] ?? 0) - Date.now();

/**
 * Bandeau « Partie rapide » (EVO-141) : un élève du niveau attend des joueurs et l'élève, connecté, a reçu l'avis
 * `game_match_invite` (quiz ou autre jeu, EVO-154). Lu quand le nombre d'avis non lus augmente (résumé de la cloche, temps
 * réel) ; masqué sur les écrans du quiz, de la partie rapide et d'une course en direct, après « Plus tard » ou au bout de
 * 3 minutes. Le lien ouvre l'invitation :
 * complète ou terminée, l'écran le dit et propose d'en lancer une. Défi en direct d'un camarade (`game_duel_invite`,
 * EVO-151/154) : même bandeau, « Voir le défi », 2 minutes ; il passe avant une invitation de partie rapide.
 */
export function MatchInviteBanner({ token }: { token: string }) {
  const { pathname } = useLocation();
  const unread = useAttention().summary?.unreadUpdates ?? 0;
  const seen = useRef(0);
  const dismissed = useRef(new Set<string>());
  const [invite, setInvite] = useState<NotificationItem | null>(null);

  useEffect(() => {
    // Nombre retenu seulement après une lecture menée à terme (un effet relancé avant la réponse relit).
    if (unread <= seen.current) { seen.current = unread; return undefined; }
    let alive = true;
    requestApi<NotificationPage>('/notifications?limit=5', token).then((page) => {
      if (!alive) return;
      seen.current = unread;
      const usable = (item: NotificationItem) => item.kind in INVITE_TTL_MS && !item.readAt && Boolean(item.link)
        && !dismissed.current.has(item.id) && inviteLeft(item) > 0;
      const fresh = page.items.find((item) => item.kind === 'game_duel_invite' && usable(item)) ?? page.items.find(usable);
      if (fresh) setInvite(fresh);
    }, () => undefined);
    return () => { alive = false; };
  }, [unread, token]);

  useEffect(() => {
    if (!invite) return undefined;
    const timer = window.setTimeout(() => setInvite(null), Math.max(0, inviteLeft(invite)));
    return () => window.clearTimeout(timer);
  }, [invite]);

  if (!invite || !invite.link || pathname.startsWith('/espace/quiz') || pathname.startsWith('/espace/jeux/partie-rapide')
    || pathname.startsWith('/espace/jeux/direct/')) return null;
  const close = () => { dismissed.current.add(invite.id); setInvite(null); };
  const duel = invite.kind === 'game_duel_invite';
  return (
    <div className={`lq-banner lq-match-banner${duel ? ' is-duel' : ''}`} role="status">
      {duel ? <Swords size={18} aria-hidden="true" /> : <UsersRound size={18} aria-hidden="true" />}
      <span><strong>{invite.title}</strong> {invite.body}</span>
      <Link className="btn btn-primary btn-sm" to={invite.link} onClick={close}>{duel ? 'Voir le défi' : 'Rejoindre'} <ArrowRight size={16} aria-hidden="true" /></Link>
      <button type="button" className="btn btn-ghost btn-sm" onClick={close}><X size={16} aria-hidden="true" /> Plus tard</button>
    </div>
  );
}
