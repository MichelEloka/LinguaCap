/*
 * Simulateur · classes (EVO-120, lot A), aux formes de classes.ts et aux règles d'Identités (`ClassResource`,
 * `ClassRules`) et de Suivi (`ClassPagesResource`). Branché par mock-api.ts ; données dans `extensionState('classes')`,
 * recopiées avec l'état (`?reset=1` les efface). Chaque écriture émet le signal `classes` (mock-api, `signalKinds`).
 *
 * Données d'exemple (École des Tilleuls, mock-schools) :
 * - « A2 · objectif » (par objectif, A2) : responsable Marie Weber (`?as=professeur`), co-professeure Sophie Klein ;
 *   élèves Nora Lefèvre (`?as=eleve-parcours`), Samuel Ngoma et Lina Garcia.
 * - « Niveau B1 » (suit le niveau, B1) : responsable Sophie Klein ; élève Chloé Martin. Marie Weber, principale, la gère.
 * - Lukas Braun (`?as=professeur-nouveau`, sans école) crée des classes personnelles avec les élèves qu'il suit.
 * Niveaux des élèves (en cours, visé), progression et points de la semaine : table `levels` ci-dessous (élèves de
 * l'école) ; un élève inconnu n'a pas de parcours en cours.
 *
 * Écarts assumés : le classement lit le réglage « retiré du classement » de l'appelant seulement (les autres élèves
 * n'y sont jamais retirés) ; le niveau qui suit la majorité est recalculé à chaque ajout ou retrait, pas chaque jour ;
 * les invariants avec les écoles (départ, école supprimée) ne sont pas simulés.
 */
import type { Context, Json, Route, UserRec } from './mock-api';
import { conflict, extensionState, fixedId, forbidden, IDS, invalid, newId, notFound, now, state, userById, UUID } from './mock-api';
import { notify } from './mock-exchanges';
import { mockPhotoOf } from './mock-profile';
import { SCHOOL_ID, SCHOOL_PEOPLE } from './mock-schools';
import { levelCodes, type LevelCode } from './v2';

type Mode = 'target' | 'reached';
type Reason = 'manual' | 'owner_erased' | 'owner_left' | 'school_deleted';
interface MemberRec { id: string; role: 'teacher' | 'learner'; name: string; addedAt: string; addedBy: string }
interface ClassRec {
  id: string; name: string; description: string; schoolId: string | null; ownerId: string; mode: Mode; levelCode: LevelCode;
  levelSince: string; createdAt: string; updatedAt: string; archivedAt: string | null; archiveReason: Reason | null;
  clientId: string | null; createdBy: string; members: MemberRec[];
}
interface LevelRec { current: LevelCode | null; target: LevelCode | null; progress: number | null; done: number; planned: number; week: number }
interface ClassData { classes: ClassRec[]; levels: Record<string, LevelRec> }

const LIMITS = { learners: 60, teachers: 5, learnerClasses: 10, owner: 30, school: 200 } as const;
const SCHOOL_NAME = 'École des Tilleuls';
const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

function seed(): ClassData {
  const { klein, chloe, samuel, lina } = SCHOOL_PEOPLE;
  const member = (id: string, role: MemberRec['role'], name: string, days: number, by: string): MemberRec => ({ id, role, name, addedAt: ago(days), addedBy: by });
  return {
    classes: [{
      id: fixedId(0xc1a1), name: 'A2 · objectif', description: 'Préparation du certificat A2, le mardi soir.', schoolId: SCHOOL_ID,
      ownerId: IDS.weber, mode: 'target', levelCode: 'A2', levelSince: ago(14), createdAt: ago(14), updatedAt: ago(2), archivedAt: null,
      archiveReason: null, clientId: null, createdBy: IDS.weber,
      members: [member(IDS.weber, 'teacher', 'Marie Weber', 14, IDS.weber), member(klein, 'teacher', 'Sophie Klein', 14, IDS.weber),
        member(IDS.parcours, 'learner', 'Nora Lefèvre', 14, IDS.weber), member(samuel, 'learner', 'Samuel Ngoma', 10, IDS.weber),
        member(lina, 'learner', 'Lina Garcia', 6, IDS.weber)],
    }, {
      id: fixedId(0xc1a2), name: 'Niveau B1', description: '', schoolId: SCHOOL_ID, ownerId: klein, mode: 'reached', levelCode: 'B1',
      levelSince: ago(9), createdAt: ago(9), updatedAt: ago(9), archivedAt: null, archiveReason: null, clientId: null, createdBy: klein,
      members: [member(klein, 'teacher', 'Sophie Klein', 9, klein), member(chloe, 'learner', 'Chloé Martin', 9, klein)],
    }],
    levels: {
      [IDS.parcours]: { current: 'A2', target: 'A2', progress: 4, done: 1, planned: 26, week: 12 },
      [chloe]: { current: 'B1', target: 'B1', progress: 62, done: 31, planned: 50, week: 40 },
      [samuel]: { current: 'A1', target: 'A2', progress: 30, done: 9, planned: 30, week: 24 },
      [lina]: { current: 'A2', target: 'A2', progress: 45, done: 14, planned: 31, week: 24 },
      [IDS.suivi]: { current: 'A1', target: 'A2', progress: 18, done: 5, planned: 28, week: 8 },
      [IDS.yanis]: { current: 'A1', target: 'A1', progress: 55, done: 11, planned: 20, week: 16 },
      [IDS.awa]: { current: 'A2', target: 'B1', progress: 20, done: 8, planned: 40, week: 6 },
    },
  };
}

const data = () => extensionState<ClassData>('classes', seed);
const levelOf = (id: string) => data().levels[id] ?? null;
const shortName = (name: string) => {
  const words = name.trim().split(/\s+/);
  if (words.length < 2) return words[0] ?? '';
  const last = words[words.length - 1];
  return `${words[0]} ${last.charAt(0).toLocaleUpperCase('fr')}.`;
};
const teachersOf = (clazz: ClassRec) => clazz.members.filter((member) => member.role === 'teacher');
const learnersOf = (clazz: ClassRec) => clazz.members.filter((member) => member.role === 'learner');
const activeCount = (id: string) => data().classes.filter((clazz) => !clazz.archivedAt && clazz.members.some((member) => member.id === id)).length;
const findClass = (id: string) => {
  const clazz = data().classes.find((item) => item.id === id);
  if (!clazz) throw notFound('Classe introuvable.');
  return clazz;
};

/** École de l'appelant (adhésion active) et son rôle, lue chez mock-schools. */
async function placeOf(context: Context): Promise<{ schoolId: string | null; role: string | null; learners: { id: string; name: string }[]; teachers: { id: string; name: string }[] }> {
  try {
    const school = await context.request<{ id: string; me: { role: string; status: string } | null; learners: { id: string; displayName: string; role: string }[] | null;
      teachers: { id: string; displayName: string }[] | null }>('/schools/mine');
    if (!school?.me || school.me.status !== 'active') return { schoolId: null, role: null, learners: [], teachers: [] };
    return {
      schoolId: school.id, role: school.me.role,
      learners: (school.learners ?? []).filter((item) => item.role === 'learner').map((item) => ({ id: item.id, name: item.displayName })),
      teachers: (school.teachers ?? []).map((item) => ({ id: item.id, name: item.displayName })),
    };
  } catch {
    return { schoolId: null, role: null, learners: [], teachers: [] };
  }
}

interface Access { role: 'teacher' | 'learner' | 'principal' | 'school_teacher' | 'admin'; canManage: boolean }

async function access(context: Context, clazz: ClassRec): Promise<Access> {
  const { actor } = context;
  if (actor.role === 'admin') return { role: 'admin', canManage: true };
  const member = clazz.members.find((item) => item.id === actor.id);
  if (member?.role === 'learner') {
    if (clazz.archivedAt) throw notFound('Classe introuvable.');
    return { role: 'learner', canManage: false };
  }
  if (member?.role === 'teacher') return { role: 'teacher', canManage: true };
  if (clazz.schoolId) {
    const place = await placeOf(context);
    if (place.schoolId === clazz.schoolId && (place.role === 'principal' || place.role === 'teacher')) {
      return place.role === 'principal' ? { role: 'principal', canManage: true } : { role: 'school_teacher', canManage: false };
    }
  }
  throw forbidden('Cette classe est réservée à ses membres.');
}

async function manage(context: Context, clazz: ClassRec) {
  const result = await access(context, clazz);
  if (!result.canManage) throw forbidden('Seuls les professeurs de la classe, le principal de l’école et l’administration la gèrent.');
  return result;
}

/** Élèves que la classe peut accueillir : élèves actifs de l'école, sinon élèves suivis par le professeur seul. */
async function pool(context: Context, schoolId: string | null, ownerId: string): Promise<{ id: string; name: string }[]> {
  if (schoolId) return (await placeOf(context)).learners;
  return state().users.filter((user) => user.role === 'learner' && user.teacherId === ownerId && user.status === 'active')
    .map((user) => ({ id: user.id, name: user.displayName }));
}

const nameOf = (id: string, fallback = '') => userById(id)?.displayName ?? fallback;

function candidate(item: { id: string; name: string }, mode: Mode, level: LevelCode) {
  const levels = levelOf(item.id);
  const target = levels?.target ?? null;
  const current = levels?.current ?? null;
  return {
    id: item.id, displayName: item.name, photoUrl: mockPhotoOf(item.id), targetLevel: target, currentLevel: current,
    matches: mode === 'reached' ? current === level : target === level, classCount: activeCount(item.id),
  };
}
const sortCandidates = <T extends { matches: boolean; displayName: string }>(list: T[]) =>
  [...list].sort((a, b) => Number(b.matches) - Number(a.matches) || a.displayName.localeCompare(b.displayName, 'fr'));

function summary(clazz: ClassRec, me: Access) {
  return {
    id: clazz.id, name: clazz.name, description: clazz.description, mode: clazz.mode, levelCode: clazz.levelCode,
    school: clazz.schoolId ? { id: clazz.schoolId, name: SCHOOL_NAME } : null,
    owner: { id: clazz.ownerId, name: clazz.members.find((member) => member.id === clazz.ownerId)?.name ?? nameOf(clazz.ownerId) },
    learnerCount: learnersOf(clazz).length, teacherCount: teachersOf(clazz).length, me, createdAt: clazz.createdAt,
    archivedAt: clazz.archivedAt, archiveReason: clazz.archiveReason,
  };
}

async function detail(context: Context, clazz: ClassRec) {
  const me = await access(context, clazz);
  const view = (member: MemberRec) => ({
    id: member.id, name: me.role === 'learner' && member.role === 'learner' && member.id !== context.actor.id ? shortName(member.name) : member.name,
    photoUrl: mockPhotoOf(member.id), role: member.role, addedAt: member.addedAt,
  });
  let suggestions = null;
  if (me.canManage && !clazz.archivedAt) {
    const inClass = new Set(clazz.members.map((member) => member.id));
    suggestions = sortCandidates((await pool(context, clazz.schoolId, clazz.ownerId)).filter((item) => !inClass.has(item.id))
      .map((item) => candidate(item, clazz.mode, clazz.levelCode)).filter((item) => item.matches)).slice(0, 20);
  }
  const { learnerCount: _learners, teacherCount: _teachers, ...rest } = summary(clazz, me);
  return {
    ...rest, levelSince: clazz.levelSince, languageId: 'de', teachers: teachersOf(clazz).map(view), learners: learnersOf(clazz).map(view),
    suggestions,
  };
}

/** Niveau d'une classe « par niveau atteint » : majorité stricte des élèves ; avis aux membres s'il change. */
function follow(clazz: ClassRec, by: string | null) {
  if (clazz.mode !== 'reached' || clazz.archivedAt) return;
  const learners = learnersOf(clazz);
  if (!learners.length) return;
  const counts = new Map<LevelCode, number>();
  for (const learner of learners) {
    const current = levelOf(learner.id)?.current;
    if (current) counts.set(current, (counts.get(current) ?? 0) + 1);
  }
  for (const [code, count] of counts) {
    if (count * 2 > learners.length && code !== clazz.levelCode) {
      clazz.levelCode = code;
      clazz.levelSince = now();
      for (const member of clazz.members) {
        if (member.id === by) continue;
        notify(member.id, 'class_level_changed', `La classe « ${clazz.name} » passe au niveau ${code}`,
          'La majorité de ses élèves a atteint ce niveau : la classe le suit.', `/espace/classes/${clazz.id}`, null);
      }
    }
  }
}

function addMember(clazz: ClassRec, id: string, role: MemberRec['role'], name: string, by: UserRec) {
  if (clazz.members.some((member) => member.id === id)) return;
  clazz.members.push({ id, role, name, addedAt: now(), addedBy: by.id });
  if (id !== by.id) {
    notify(id, 'class_added', `Vous faites partie de la classe « ${clazz.name} »`, role === 'learner'
      ? 'Retrouvez vos camarades, leur progression et le classement de la classe.'
      : 'Vous enseignez désormais dans cette classe : élèves, progression et réglages.', `/espace/classes/${clazz.id}`, role === 'learner' ? id : null);
  }
}

const ids = (value: unknown, field: string, max: number, tooMany: string): string[] => {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string' || !/^[0-9a-fA-F-]{36}$/.test(item))) {
    throw invalid(`Le champ ${field} attend une liste d’identifiants.`);
  }
  const unique = [...new Set(value as string[])];
  if (unique.length > max) throw invalid(tooMany);
  return unique;
};
const checkName = (value: unknown) => {
  const name = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  if (name.length < 2 || name.length > 60) throw invalid('Le nom de la classe compte de 2 à 60 caractères.');
  return name;
};
const checkLevel = (value: unknown): LevelCode => {
  if (typeof value !== 'string' || !(levelCodes as readonly string[]).includes(value)) throw invalid('Niveau inconnu : A1 à C2.');
  return value as LevelCode;
};
const checkMode = (value: unknown): Mode => {
  if (value !== 'target' && value !== 'reached') {
    throw invalid('Choisissez le critère de la classe : même objectif (target) ou même niveau atteint (reached).');
  }
  return value;
};
const nameTaken = (scope: string, name: string, except?: string) => data().classes.some((clazz) => !clazz.archivedAt && clazz.id !== except
  && (clazz.schoolId ?? clazz.ownerId) === scope && clazz.name.toLocaleLowerCase('fr') === name.toLocaleLowerCase('fr'));

async function checkLearners(context: Context, clazz: Pick<ClassRec, 'schoolId' | 'ownerId'>, learnerIds: string[]) {
  const eligible = new Map((await pool(context, clazz.schoolId, clazz.ownerId)).map((item) => [item.id, item.name]));
  for (const id of learnerIds) {
    if (!eligible.has(id)) throw conflict('Un élève choisi n’est plus disponible pour cette classe : actualisez la liste.');
    if (activeCount(id) >= LIMITS.learnerClasses) throw conflict(`${eligible.get(id)} fait déjà partie de 10 classes : retirez-le d’une autre classe d’abord.`);
  }
  return eligible;
}

async function createClass(context: Context) {
  const { actor, body } = context;
  if (actor.role !== 'teacher') throw forbidden('Seul un professeur crée une classe.');
  const clientId = typeof body.clientId === 'string' ? body.clientId : '';
  if (!clientId) throw invalid('Indiquez clientId (identifiant de la demande).');
  const replay = data().classes.find((clazz) => clazz.createdBy === actor.id && clazz.clientId === clientId);
  if (replay) return { status: 200, body: await detail(context, replay) };
  const mode = checkMode(body.mode);
  const levelCode = checkLevel(body.levelCode);
  const name = checkName(typeof body.name === 'string' && body.name.trim() ? body.name : mode === 'reached' ? `Niveau ${levelCode}` : `${levelCode} · objectif`);
  const description = typeof body.description === 'string' ? body.description.trim() : '';
  if (description.length > 500) throw invalid('La description tient en 500 caractères au plus.');
  const learnerIds = ids(body.learnerIds, 'learnerIds', LIMITS.learners, 'Une classe accueille 60 élèves au plus.');
  const teacherIds = ids(body.teacherIds, 'teacherIds', LIMITS.teachers - 1, 'Une classe accueille 5 professeurs au plus.').filter((id) => id !== actor.id);
  const place = await placeOf(context);
  const schoolId = place.schoolId && (place.role === 'principal' || place.role === 'teacher') ? place.schoolId : null;
  if (!schoolId && teacherIds.length) throw invalid('Seule une classe d’école accueille d’autres professeurs.');
  if (data().classes.filter((clazz) => clazz.ownerId === actor.id && !clazz.archivedAt).length >= LIMITS.owner) {
    throw conflict('Vous êtes déjà responsable de 30 classes actives : archivez-en une d’abord.');
  }
  if (nameTaken(schoolId ?? actor.id, name)) throw conflict('Une classe porte déjà ce nom : choisissez-en un autre.');
  const eligible = await checkLearners(context, { schoolId, ownerId: actor.id }, learnerIds);
  const colleagues = new Map(place.teachers.map((item) => [item.id, item.name]));
  for (const id of teacherIds) if (!colleagues.has(id)) throw conflict('Un professeur choisi ne fait plus partie de l’école : actualisez la liste.');
  const stamp = now();
  const clazz: ClassRec = {
    id: newId(), name, description, schoolId, ownerId: actor.id, mode, levelCode, levelSince: stamp, createdAt: stamp, updatedAt: stamp,
    archivedAt: null, archiveReason: null, clientId, createdBy: actor.id, members: [],
  };
  data().classes.push(clazz);
  addMember(clazz, actor.id, 'teacher', actor.displayName, actor);
  for (const id of teacherIds) addMember(clazz, id, 'teacher', colleagues.get(id) ?? '', actor);
  for (const id of learnerIds) addMember(clazz, id, 'learner', eligible.get(id) ?? '', actor);
  follow(clazz, actor.id);
  return { status: 201, body: await detail(context, clazz) };
}

async function listClasses(context: Context) {
  const { actor, query } = context;
  const archived = query.get('archived') === 'true' && actor.role !== 'learner';
  const schoolId = query.get('schoolId');
  let classes: ClassRec[];
  if (schoolId) {
    if (actor.role !== 'admin') {
      const place = await placeOf(context);
      if (place.schoolId !== schoolId || (place.role !== 'principal' && place.role !== 'teacher')) {
        throw forbidden('Les classes de l’école sont réservées à ses professeurs.');
      }
    }
    classes = data().classes.filter((clazz) => clazz.schoolId === schoolId);
  } else {
    classes = data().classes.filter((clazz) => clazz.members.some((member) => member.id === actor.id));
  }
  const visible = classes.filter((clazz) => archived || !clazz.archivedAt).sort((a, b) => Number(Boolean(a.archivedAt)) - Number(Boolean(b.archivedAt))
    || b.createdAt.localeCompare(a.createdAt));
  const result = [];
  for (const clazz of visible) {
    try {
      result.push(summary(clazz, await access(context, clazz)));
    } catch {
      // Classe archivée d'un élève : absente.
    }
  }
  return { classes: result };
}

async function candidates(context: Context) {
  const { actor, query } = context;
  const mode = checkMode(query.get('mode'));
  const levelCode = checkLevel(query.get('level'));
  const classId = query.get('classId');
  let schoolId: string | null;
  let ownerId: string;
  const excluded = new Set<string>();
  let teachers: { id: string; name: string }[] = [];
  if (classId) {
    const clazz = findClass(classId);
    await manage(context, clazz);
    schoolId = clazz.schoolId;
    ownerId = clazz.ownerId;
    clazz.members.forEach((member) => excluded.add(member.id));
  } else {
    if (actor.role !== 'teacher') throw forbidden('Seul un professeur crée une classe.');
    excluded.add(actor.id);
    ownerId = actor.id;
    schoolId = null;
  }
  const place = await placeOf(context);
  if (!classId) schoolId = place.schoolId && (place.role === 'principal' || place.role === 'teacher') ? place.schoolId : null;
  if (schoolId) teachers = place.teachers;
  const learners = sortCandidates((await pool(context, schoolId, ownerId)).filter((item) => !excluded.has(item.id))
    .map((item) => candidate(item, mode, levelCode)));
  return {
    scope: { kind: schoolId ? 'school' : 'teacher', schoolId },
    learners,
    teachers: teachers.filter((item) => !excluded.has(item.id) && item.id !== actor.id)
      .map((item) => ({ id: item.id, displayName: item.name, photoUrl: mockPhotoOf(item.id) })),
  };
}

async function updateClass(context: Context, id: string) {
  const { actor, body } = context;
  const clazz = findClass(id);
  await manage(context, clazz);
  if (clazz.archivedAt) throw conflict('Cette classe est archivée : rétablissez-la d’abord.');
  const known = ['name', 'description', 'levelCode', 'ownerId'];
  for (const key of Object.keys(body)) if (!known.includes(key)) throw invalid(`Champ inconnu : ${key}.`);
  if (!Object.keys(body).length) throw invalid('Indiquez le nom, la description, le niveau ou le responsable.');
  if (body.name !== undefined) {
    const name = checkName(body.name);
    if (name !== clazz.name && nameTaken(clazz.schoolId ?? clazz.ownerId, name, clazz.id)) throw conflict('Une classe porte déjà ce nom : choisissez-en un autre.');
    clazz.name = name;
  }
  if (body.description !== undefined) {
    const description = typeof body.description === 'string' ? body.description.trim() : '';
    if (description.length > 500) throw invalid('La description tient en 500 caractères au plus.');
    clazz.description = description;
  }
  if (body.levelCode !== undefined) {
    const level = checkLevel(body.levelCode);
    if (level !== clazz.levelCode) {
      if (clazz.mode === 'reached') throw conflict('Le niveau de cette classe suit celui de ses élèves.');
      clazz.levelCode = level;
      clazz.levelSince = now();
      for (const member of clazz.members) {
        if (member.id !== actor.id) {
          notify(member.id, 'class_level_changed', `La classe « ${clazz.name} » passe au niveau ${level}`, 'Le niveau visé de la classe a changé.',
            `/espace/classes/${clazz.id}`, null);
        }
      }
    }
  }
  if (typeof body.ownerId === 'string' && body.ownerId !== clazz.ownerId) {
    const heir = clazz.members.find((member) => member.id === body.ownerId && member.role === 'teacher');
    if (!heir) throw conflict('Le nouveau responsable doit être un professeur de la classe ou de l’école.');
    clazz.ownerId = heir.id;
  }
  clazz.updatedAt = now();
  return detail(context, clazz);
}

async function addMembers(context: Context, id: string) {
  const { actor, body } = context;
  const clazz = findClass(id);
  await manage(context, clazz);
  const learnerIds = ids(body.learnerIds, 'learnerIds', LIMITS.learners, 'Une classe accueille 60 élèves au plus.')
    .filter((item) => !clazz.members.some((member) => member.id === item));
  const teacherIds = ids(body.teacherIds, 'teacherIds', LIMITS.teachers, 'Une classe accueille 5 professeurs au plus.')
    .filter((item) => !clazz.members.some((member) => member.id === item));
  if (!learnerIds.length && !teacherIds.length) return detail(context, clazz);
  if (clazz.archivedAt) throw conflict('Cette classe est archivée : rétablissez-la d’abord.');
  if (!clazz.schoolId && teacherIds.length) throw invalid('Seule une classe d’école accueille d’autres professeurs.');
  if (learnersOf(clazz).length + learnerIds.length > LIMITS.learners) throw conflict('Une classe accueille 60 élèves au plus.');
  if (teachersOf(clazz).length + teacherIds.length > LIMITS.teachers) throw conflict('Une classe accueille 5 professeurs au plus.');
  const eligible = await checkLearners(context, clazz, learnerIds);
  const colleagues = new Map((await placeOf(context)).teachers.map((item) => [item.id, item.name]));
  for (const teacher of teacherIds) if (!colleagues.has(teacher)) throw conflict('Un professeur choisi ne fait plus partie de l’école : actualisez la liste.');
  for (const teacher of teacherIds) addMember(clazz, teacher, 'teacher', colleagues.get(teacher) ?? '', actor);
  for (const learner of learnerIds) addMember(clazz, learner, 'learner', eligible.get(learner) ?? '', actor);
  follow(clazz, actor.id);
  clazz.updatedAt = now();
  return detail(context, clazz);
}

async function removeMember(context: Context, id: string, memberId: string) {
  const clazz = findClass(id);
  await manage(context, clazz);
  if (memberId === clazz.ownerId) throw conflict('Le professeur responsable reste dans sa classe : confiez-la d’abord à un autre professeur.');
  clazz.members = clazz.members.filter((member) => member.id !== memberId);
  follow(clazz, context.actor.id);
  clazz.updatedAt = now();
  return detail(context, clazz);
}

async function archive(context: Context, id: string, restore: boolean) {
  const { actor } = context;
  const clazz = findClass(id);
  await manage(context, clazz);
  if (restore) {
    if (clazz.archivedAt) {
      if (clazz.archiveReason === 'school_deleted' || clazz.archiveReason === 'owner_erased') throw conflict('Cette classe ne peut plus être rétablie.');
      if (nameTaken(clazz.schoolId ?? clazz.ownerId, clazz.name, clazz.id)) throw conflict('Une classe porte déjà ce nom : choisissez-en un autre.');
      clazz.archivedAt = null;
      clazz.archiveReason = null;
    }
  } else if (!clazz.archivedAt) {
    clazz.archivedAt = now();
    clazz.archiveReason = 'manual';
    for (const learner of learnersOf(clazz)) {
      if (learner.id !== actor.id) {
        notify(learner.id, 'class_archived', `La classe « ${clazz.name} » est archivée`,
          'Elle n’apparaît plus dans « Mes classes ». Votre parcours continue comme avant.', '/espace/classes', learner.id);
      }
    }
  }
  clazz.updatedAt = now();
  return detail(context, clazz);
}

/** Élèves de la classe (Suivi) : niveaux, progression, points ; « Prénom I. » et retirés absents pour un élève. */
async function classmates(context: Context, id: string) {
  const clazz = findClass(id);
  if (clazz.archivedAt && context.actor.role !== 'admin') throw notFound('Classe introuvable.');
  const me = await access(context, clazz);
  // Retrait du classement : seul celui de l'appelant est connu du simulateur (aucun autre élève n'est retiré).
  const learners = learnersOf(clazz).map((member) => {
    const levels = levelOf(member.id);
    const self = member.id === context.actor.id;
    return {
      learnerId: member.id, name: me.role === 'learner' && !self ? shortName(member.name) : member.name, photoUrl: mockPhotoOf(member.id),
      currentLevel: levels?.current ?? null, targetLevel: levels?.target ?? null, progressPercent: levels?.progress ?? null,
      sessionsDone: levels?.done ?? 0, sessionsPlanned: levels?.planned ?? 0, weekPoints: levels?.week ?? 0, me: self, hidden: false,
    };
  }).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  return {
    classId: clazz.id, levelCode: clazz.levelCode, weekStart: weekStart(), classmates: learners,
    teachers: teachersOf(clazz).map((member) => ({ id: member.id, name: member.name, photoUrl: mockPhotoOf(member.id) })),
  };
}

async function selfHidden(context: Context) {
  try {
    return (await context.request<{ hidden?: boolean }>('/me/ranking'))?.hidden === true;
  } catch {
    return false;
  }
}

function weekStart() {
  const date = new Date();
  const day = (date.getDay() + 6) % 7;
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - day);
  return date.toISOString();
}

async function ranking(context: Context, id: string) {
  const clazz = findClass(id);
  if (clazz.archivedAt && context.actor.role !== 'admin') throw notFound('Classe introuvable.');
  const me = await access(context, clazz);
  const period = context.query.get('period') ?? 'progress';
  if (period !== 'progress' && period !== 'week') throw invalid('Période inconnue : progress (progression) ou week (cette semaine).');
  const hidden = me.role === 'learner' ? await selfHidden(context) : false;
  const rows = learnersOf(clazz).map((member) => {
    const levels = levelOf(member.id);
    const value = period === 'week' ? levels?.week ?? 0 : levels?.progress ?? null;
    return { learnerId: member.id, name: shortName(member.name), photoUrl: mockPhotoOf(member.id), value, me: member.id === context.actor.id };
  }).filter((row): row is typeof row & { value: number } => row.value !== null)
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, 'fr'));
  const ranked = rows.map((row, index) => ({ ...row, rank: 0, index }));
  ranked.forEach((row, index) => { row.rank = index > 0 && ranked[index - 1].value === row.value ? ranked[index - 1].rank : index + 1; });
  return {
    classId: clazz.id, level: clazz.levelCode, period, levels: [], weekStart: weekStart(), hidden,
    rows: ranked.map(({ index: _index, ...row }) => row),
  };
}

/**
 * Lot B (EVO-121, jeux) : classes actives, leur école, leurs professeurs et leurs élèves, lues par le simulateur des jeux
 * (classements et défis d'une classe), comme Suivi lit `tracking.classes` et Apprentissage les cercles d'Identités.
 */
export function gameClasses(): {
  id: string; name: string; levelCode: string; schoolId: string | null; teacherIds: string[]; learners: { id: string; name: string }[];
}[] {
  return data().classes.filter((clazz) => !clazz.archivedAt).map((clazz) => ({
    id: clazz.id, name: clazz.name, levelCode: clazz.levelCode, schoolId: clazz.schoolId, teacherIds: teachersOf(clazz).map((member) => member.id),
    learners: learnersOf(clazz).map((member) => ({ id: member.id, name: member.name })),
  }));
}

/** EVO-151 : niveaux et avancement d'un élève tels que Suivi les sert aux pages d'une classe (null s'il n'en a pas). */
export const classLevelOf = (learnerId: string) => levelOf(learnerId);

export const routes: Route[] = [
  // Profil : classes actives (GET /me complété).
  ['GET', /^\/me$/, async (context) => {
    const profile = await context.next() as Json;
    if (!profile || typeof profile !== 'object' || profile.id !== context.actor.id) return profile;
    const counted = context.actor.role === 'learner' || context.actor.role === 'teacher';
    return { ...profile, classCount: counted ? activeCount(context.actor.id) : 0 };
  }],
  ['GET', /^\/classes$/, (context) => listClasses(context)],
  ['GET', /^\/classes\/candidates$/, (context) => candidates(context)],
  ['POST', /^\/classes$/, (context) => createClass(context)],
  ['GET', new RegExp(`^/classes/${UUID}$`), async (context) => detail(context, findClass(context.params[0]))],
  ['PUT', new RegExp(`^/classes/${UUID}$`), (context) => updateClass(context, context.params[0])],
  ['POST', new RegExp(`^/classes/${UUID}/members$`), (context) => addMembers(context, context.params[0])],
  ['POST', new RegExp(`^/classes/${UUID}/members/${UUID}/remove$`), (context) => removeMember(context, context.params[0], context.params[1])],
  ['POST', new RegExp(`^/classes/${UUID}/archive$`), (context) => archive(context, context.params[0], false)],
  ['POST', new RegExp(`^/classes/${UUID}/restore$`), (context) => archive(context, context.params[0], true)],
  ['GET', new RegExp(`^/classes/${UUID}/classmates$`), (context) => classmates(context, context.params[0])],
  ['GET', new RegExp(`^/classes/${UUID}/ranking$`), (context) => ranking(context, context.params[0])],
];
