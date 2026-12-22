import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { check, codeKinds, docKinds, mutedCategories, splitArgs, stripComments } from './check-notifications.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const categories = ['school', 'class', 'reminder'];
const java = (path, source) => ({ path, source });

test('lit le genre de new Avis : littéral, ternaire, variable locale, constante', () => {
  const { kinds, problems } = codeKinds([java('A.java', `
    class A {
      static final String HIDDEN_KIND = "school_post_hidden";
      List<Avis> avis(boolean left) {
        String kind = left ? "school_member_left" : "school_removed";
        // new Avis(x, "school_commentaire", t, b, l, null) : un commentaire ne compte pas.
        return List.of(new Avis(a, "class_added", "Titre", "Texte", "/espace/classes", null),
            new Avis(b, kind, title(", ("), body, link, null),
            new Avis(c, HIDDEN_KIND, "T", "B", A.LINK, null));
      }
    }`)], [], categories);
  assert.deepEqual(problems, []);
  assert.deepEqual([...kinds.keys()].sort(),
    ['class_added', 'school_member_left', 'school_post_hidden', 'school_removed']);
  assert.ok(!kinds.has('school_commentaire'));
});

test('suit un paramètre « kind » jusqu’à ses appels, dans le fichier et ailleurs', () => {
  const { kinds, problems } = codeKinds([
    java('Notices.java', `
      final class Notices {
        static Avis toLearner(UUID learner, String kind, String title) {
          return new Avis(learner, kind, title, "", "/espace", learner);
        }
        void run() { toLearner(l, "reminder_session", "Séance"); }
      }`),
    java('Other.java', 'class Other { void go() { Notices.toLearner(l, "reminder_streak", "Série"); } }'),
  ], [], categories);
  assert.deepEqual(problems, []);
  assert.deepEqual([...kinds.keys()].sort(), ['reminder_session', 'reminder_streak']);
});

test('refuse un genre fabriqué par concaténation ou illisible', () => {
  const { problems } = codeKinds([java('B.java', `
    class B { List<Avis> a(String p, Row row) {
      return List.of(new Avis(x, "school_" + p, "T", "B", "/espace", null), new Avis(y, guess, "T", "B", "/espace", null));
    } }`)], [], categories);
  assert.equal(problems.length, 2);
  assert.match(problems[0], /concaténation/);
  assert.match(problems[1], /illisible \(guess\)/);
});

test('relève les « À traiter » de la cloche, les annonces todo_ et les déclencheurs SQL', () => {
  const { kinds, todo, problems } = codeKinds([
    java('NotificationResource.java', `
      class NotificationResource {
        static void add(List<Todo> todo, String kind, int count, String link, Map<String, Object> detail) {
          if (count > 0) todo.add(new Todo(kind, count, link, detail));
        }
        void summary() { add(todo, "school_requests", 2, "/espace/ecole?onglet=demandes", null); }
      }`),
    java('PushRules.java', 'class PushRules { Todo t() { return new Todo(null, true, "todo_signups", "T", "B", "/espace"); } }'),
  ], [
    { path: 'm.sql', source: `insert into tracking.push_queue (recipient_id, kind, title, body, link)
      select a.recipient_id, 'peer_message', 'Nouveau message', 'Ouvrez la conversation.', '/espace/messages';` },
    { path: 'bad.sql', source: "insert into tracking.notifications (recipient_id, kind) values (null, 'school_post');" },
  ], categories);
  assert.deepEqual([...todo.keys()], ['school_requests']);
  assert.ok(kinds.has('todo_signups'));
  assert.ok(kinds.has('peer_message'));
  assert.equal(problems.length, 1);
  assert.match(problems[0], /avis créé en SQL/);
});

test('lit la colonne « Genre » des tableaux, à part celle des « À traiter »', () => {
  const { kinds, todo } = docKinds([
    '| Événement | Genre | Lien |',
    '|---|---|---|',
    '| Classe | `class_added`, `class_removed` | `/espace/classes` |',
    '',
    '| À traiter | Genre | Lien |',
    '|---|---|---|',
    '| Demandes | `school_requests` | `/espace/ecole` |',
  ].join('\n'));
  assert.deepEqual([...kinds].sort(), ['class_added', 'class_removed']);
  assert.deepEqual([...todo], ['school_requests']);
});

test('outils : commentaires retirés, arguments découpés, catégories masquables lues', () => {
  assert.equal(stripComments('a // b\n"// c" /* d */'), 'a     \n"// c"        ');
  const source = 'f(a, g(b, c), "d, e")';
  assert.deepEqual(splitArgs(source, 1).args.map((arg) => arg.text), ['a', 'g(b, c)', '"d, e"']);
  assert.deepEqual(mutedCategories('static final List<String> AVIS_KINDS = List.of("planning", "path");'), ['planning', 'path']);
});

test('le dépôt : chaque genre du code figure dans docs/NOTIFICATIONS.md, et inversement', () => {
  assert.deepEqual(check(root), []);
});
