/*
 * Simulateur · profil d'un camarade (EVO-151), forme `ClassmateProfile` de classmates.ts, branché par mock-api.ts (routes
 * d'extension). Mêmes règles que Suivi (`ClassmateRules`) : réservé aux élèves ; soi toujours, sinon un camarade de la
 * même école (deux élèves actifs) ou d'une même classe active, 404 sinon ; « Prénom I. » ; rangs de la semaine lus dans
 * les classements simulés de l'école (niveau visé du camarade) et des classes communes, sous le compte de l'appelant ; un
 * élève retiré du classement ne montre que son identité, les liens communs et le bilan des défis. Chiffres des jeux :
 * mock-games ; série : mock-streak.
 */
import { forbidden, notFound, UUID, type Context, type Route, type UserRec } from './mock-api';
import { classLevelOf, gameClasses } from './mock-classes';
import { classmateGames } from './mock-games';
import { gameSchoolOf, schoolMateOf } from './mock-schools';
import { streakOf } from './mock-streak';
import type { ClassmateProfile, ClassmateRank } from './classmates';

const LEARNERS_ONLY = 'Le profil d’un camarade est réservé aux élèves.';
const NOT_CLASSMATE = 'Ce profil n’est visible que de vos camarades d’école et de classe.';

function shortName(full: string) {
  const words = full.trim().split(/\s+/).filter(Boolean);
  if (words.length <= 1) return words[0] ?? '';
  return `${words[0]} ${words[words.length - 1].charAt(0).toLocaleUpperCase('fr')}.`;
}

function weekStart() {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  return date.toISOString();
}

interface RankingAnswer { rows: { rank: number; learnerId: string }[] }

async function rankIn(context: Context, path: string): Promise<{ rank: number; total: number } | null> {
  try {
    const ranking = await context.request<RankingAnswer>(path);
    const row = ranking.rows.find((item) => item.learnerId === context.params[0].toLowerCase());
    return row ? { rank: row.rank, total: ranking.rows.length } : null;
  } catch {
    return null;
  }
}

async function profile(context: Context): Promise<ClassmateProfile> {
  const { actor } = context;
  if (actor.role !== 'learner') throw forbidden(LEARNERS_ONLY);
  const otherId = context.params[0].toLowerCase();
  const self = otherId === actor.id;
  const mine = gameSchoolOf(actor.id);
  const theirs = gameSchoolOf(otherId);
  const school = mine && theirs && mine.id === theirs.id && mine.role === 'learner' && theirs.role === 'learner' ? mine : null;
  const classes = gameClasses().filter((clazz) => clazz.learners.some((item) => item.id === actor.id)
    && clazz.learners.some((item) => item.id === otherId));
  if (!self && !school && classes.length === 0) throw notFound(NOT_CLASSMATE);
  const mate = schoolMateOf(actor, otherId);
  const fullName = school?.learners.find((item) => item.id === otherId)?.name
    ?? classes.flatMap((clazz) => clazz.learners).find((item) => item.id === otherId)?.name ?? mate.name;
  const ownSchool = self && mine && mine.role === 'learner' ? mine : null;
  const shared = school ?? ownSchool;
  const base = {
    learnerId: otherId, name: self ? fullName : shortName(fullName), photoUrl: mate.photoUrl, me: self, hidden: mate.hidden,
    school: shared ? { id: shared.id, name: shared.name } : null,
    classes: classes.map((clazz) => ({ id: clazz.id, name: clazz.name, levelCode: clazz.levelCode })),
  };
  const games = classmateGames(actor.id, otherId);
  if (mate.hidden && !self) {
    return {
      ...base, level: null, week: null, ranks: [], streak: null, games: [], challenges: games.challenges,
      canMessage: mate.canMessage, canChallenge: true,
    };
  }
  const levels = classLevelOf(otherId);
  const target = levels?.target ?? mate.targetLevel;
  const ranks: ClassmateRank[] = [];
  if (school && school.rankingEnabled && target) {
    const found = await rankIn(context, `/schools/${school.id}/ranking?period=week&level=${target}`);
    if (found) ranks.push({ scope: 'school', id: school.id, name: school.name, level: target, ...found });
  }
  for (const clazz of classes) {
    const found = await rankIn(context, `/classes/${clazz.id}/ranking?period=week`);
    if (found) ranks.push({ scope: 'class', id: clazz.id, name: clazz.name, level: clazz.levelCode, ...found });
  }
  const streak = streakOf(otherId, false);
  return {
    ...base,
    level: levels || mate.targetLevel ? {
      currentLevel: levels?.current ?? null, targetLevel: target, progressPercent: levels?.progress ?? mate.progress,
      sessionsDone: levels?.done ?? 0, sessionsPlanned: levels?.planned ?? 0,
    } : null,
    week: { points: school ? mate.week : levels?.week ?? mate.week, start: weekStart() },
    ranks, streak: { current: streak.current, best: streak.best }, games: games.games,
    challenges: self ? null : games.challenges, canMessage: !self && mate.canMessage, canChallenge: !self,
  };
}

/**
 * EVO-154 : camarade qu'on peut défier en direct (même école, deux élèves actifs, ou classe commune), avec son « Prénom I. »
 * et son niveau en cours (sinon visé) ; null sinon.
 */
export function classmateOf(actor: UserRec, otherId: string): { name: string; level: string | null } | null {
  const id = otherId.toLowerCase();
  if (actor.role !== 'learner' || id === actor.id) return null;
  const mine = gameSchoolOf(actor.id);
  const theirs = gameSchoolOf(id);
  const school = mine && theirs && mine.id === theirs.id && mine.role === 'learner' && theirs.role === 'learner' ? mine : null;
  const classes = gameClasses().filter((clazz) => clazz.learners.some((item) => item.id === actor.id)
    && clazz.learners.some((item) => item.id === id));
  if (!school && classes.length === 0) return null;
  const mate = schoolMateOf(actor, id);
  const fullName = school?.learners.find((item) => item.id === id)?.name
    ?? classes.flatMap((clazz) => clazz.learners).find((item) => item.id === id)?.name ?? mate.name;
  const levels = classLevelOf(id);
  return { name: shortName(fullName), level: levels?.current ?? levels?.target ?? mate.targetLevel ?? null };
}

export const routes: Route[] = [
  ['GET', new RegExp(`^/classmates/${UUID}$`), profile],
];
