-- EVO-160 · Jeux de lettres et lexique LinguaKlar par niveau (Apprentissage). Additif : aucune table existante ne perd de
-- donnée ; les contraintes du jeu des tables des jeux acceptent en plus les trois jeux de lettres (letters : Moisson de
-- mots, longest : Mot-fleuve, anagrams : Lettres mêlées), toutes les valeurs déjà permises (20270120000100) restent
-- permises.
--
-- Lexique LinguaKlar d'un niveau, construit sans aucune liste extérieure : (1) les mots des cours publiés du niveau et des
-- niveaux d'avant (réservoir des jeux, EVO-157 : lus au Catalogue, rien n'est copié ici), avec les seules formes que les
-- cours donnent (pluriel, formes d'un verbe), (2) les mots ajoutés par l'équipe (source team), (3) les mots signalés
-- « ce mot existe » par un élève et acceptés par l'équipe (source report). Une ligne de source course ne recopie pas le
-- cours : elle masque un mot des cours (state hidden) ou lui donne des thèmes de Stadt, Land, Fluss (liste fermée du
-- code, GridCategories). Un mot masqué ne compte plus dans les jeux de lettres ni, par le lexique, dans Stadt, Land, Fluss.
-- Les éléments d'une manche figent les mots acceptés au tirage (learning.game_rounds.items) : un mot ajouté ensuite compte
-- pour les manches suivantes, jamais pour les scores, records ou classements déjà enregistrés.
create table learning.lexicon_words (
    id uuid primary key default gen_random_uuid(),
    language_id text not null constraint lexicon_words_language_check check (language_id ~ '^[a-z]{2}$'),
    level_code text not null constraint lexicon_words_level_check check (level_code ~ '^[ABC][12]$'),
    word text not null constraint lexicon_words_word_check check (char_length(word) between 1 and 60),
    -- Forme comparable du mot : minuscules NFC (le même mot écrit avec ou sans majuscule n'entre qu'une fois).
    word_key text not null constraint lexicon_words_key_check check (char_length(word_key) between 1 and 60),
    article text constraint lexicon_words_article_check check (article is null or article in ('der', 'die', 'das')),
    plural text constraint lexicon_words_plural_check check (plural is null or char_length(plural) between 1 and 60),
    part_of_speech text not null constraint lexicon_words_part_check
        check (part_of_speech in ('noun', 'verb', 'adjective', 'adverb', 'preposition', 'conjunction', 'pronoun',
                                  'number', 'expression', 'other')),
    translation text not null constraint lexicon_words_translation_check check (char_length(translation) between 1 and 120),
    translation_en text constraint lexicon_words_translation_en_check
        check (translation_en is null or char_length(translation_en) between 1 and 120),
    themes text[] not null default '{}' constraint lexicon_words_themes_check check (cardinality(themes) <= 6),
    source text not null constraint lexicon_words_source_check check (source in ('course', 'team', 'report')),
    state text not null default 'active' constraint lexicon_words_state_check check (state in ('active', 'hidden')),
    created_by uuid,
    updated_by uuid,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
-- Un mot par langue (un nom par article : der Leiter, die Leiter).
create unique index lexicon_words_word_idx on learning.lexicon_words (language_id, word_key, coalesce(article, ''));
create index lexicon_words_level_idx on learning.lexicon_words (language_id, level_code, state);
revoke all on learning.lexicon_words from public, anon, authenticated;

-- Signalement « ce mot existe » d'un mot refusé dans une manche terminée de l'élève (jeux de lettres, Stadt, Land, Fluss),
-- relu par l'équipe (droit « quizzes.linguaklar »). Le mot écrit est vérifié par le serveur dans la manche : jamais montré
-- aux autres élèves avant d'être accepté. game, item_id, theme (colonne), letter (lettre de la colonne ou tirage) :
-- contexte de la manche ; meaning : sens proposé par l'élève (court, facultatif). Données d'élève (conservation courte) :
-- à la décision, learner_id, round_id et meaning sont mis à vide (le signalement devient anonyme) ; un signalement décidé
-- est effacé au bout de 90 jours ; un signalement en attente est effacé avec le compte (E).
create table learning.word_reports (
    id uuid primary key default gen_random_uuid(),
    learner_id uuid,
    language_id text not null constraint word_reports_language_check check (language_id ~ '^[a-z]{2}$'),
    level_code text not null constraint word_reports_level_check check (level_code ~ '^[ABC][12]$'),
    round_id uuid references learning.game_rounds(id) on delete set null,
    game text not null constraint word_reports_game_check check (game in ('categories', 'letters', 'longest', 'anagrams')),
    item_id text constraint word_reports_item_check check (item_id is null or char_length(item_id) <= 20),
    theme text constraint word_reports_theme_check check (theme is null or char_length(theme) <= 30),
    letter text constraint word_reports_letter_check check (letter is null or char_length(letter) <= 20),
    word text not null constraint word_reports_word_check check (char_length(word) between 1 and 40),
    word_key text not null constraint word_reports_key_check check (char_length(word_key) between 1 and 40),
    meaning text constraint word_reports_meaning_check check (meaning is null or char_length(meaning) between 1 and 140),
    status text not null default 'pending' constraint word_reports_status_check
        check (status in ('pending', 'accepted', 'refused')),
    reason text constraint word_reports_reason_check
        check (reason is null or reason in ('not_a_word', 'spelling', 'level', 'column', 'proper_noun', 'inappropriate')),
    lexicon_word_id uuid references learning.lexicon_words(id) on delete set null,
    decided_by uuid,
    decided_at timestamptz,
    created_at timestamptz not null default now(),
    constraint word_reports_decided_check check ((status = 'pending') = (decided_at is null)),
    constraint word_reports_refused_check check (status <> 'refused' or reason is not null),
    constraint word_reports_anonymous_check check (status = 'pending' or (learner_id is null and round_id is null and meaning is null))
);
-- Un même mot une fois par élève tant qu'il attend ; file de l'équipe ; purge des signalements décidés.
create unique index word_reports_pending_idx on learning.word_reports (learner_id, language_id, word_key)
    where status = 'pending';
create index word_reports_queue_idx on learning.word_reports (language_id, word_key, created_at) where status = 'pending';
create index word_reports_decided_idx on learning.word_reports (decided_at) where status <> 'pending';
revoke all on learning.word_reports from public, anon, authenticated;

-- Limite quotidienne des signalements d'un élève (jour de Paris) : un compteur, effacé après deux jours et avec le compte
-- (E) ; la ligne du signalement, elle, devient anonyme à la décision.
create table learning.word_report_days (
    learner_id uuid not null,
    day date not null,
    reports smallint not null default 0 constraint word_report_days_reports_check check (reports between 0 and 100),
    primary key (learner_id, day)
);
revoke all on learning.word_report_days from public, anon, authenticated;

-- Jeux de lettres dans les contraintes du jeu (toutes les valeurs de 20270120000100 gardées).
alter table learning.game_rounds drop constraint if exists game_rounds_game_check;
alter table learning.game_rounds add constraint game_rounds_game_check
    check (game in ('match', 'typing', 'listening', 'speed', 'memory', 'articles', 'sentence', 'mystery', 'quiz',
                    'genders', 'plurals', 'cases', 'verbs', 'categories', 'conjugation', 'declension',
                    'letters', 'longest', 'anagrams'));

alter table learning.game_bests drop constraint if exists game_bests_game_check;
alter table learning.game_bests add constraint game_bests_game_check
    check (game in ('match', 'typing', 'listening', 'speed', 'memory', 'articles', 'sentence', 'mystery',
                    'genders', 'plurals', 'cases', 'verbs', 'categories', 'conjugation', 'declension',
                    'letters', 'longest', 'anagrams'));

alter table learning.challenges drop constraint if exists challenges_game_check;
alter table learning.challenges add constraint challenges_game_check
    check (game in ('match', 'typing', 'listening', 'speed', 'memory', 'articles', 'sentence',
                    'genders', 'plurals', 'cases', 'verbs', 'categories', 'conjugation', 'declension',
                    'letters', 'longest', 'anagrams'));

alter table learning.live_matches drop constraint if exists live_matches_game_check;
alter table learning.live_matches add constraint live_matches_game_check
    check (game in ('match', 'typing', 'listening', 'speed', 'memory', 'articles', 'sentence',
                    'genders', 'plurals', 'cases', 'verbs', 'categories', 'conjugation', 'declension',
                    'letters', 'longest', 'anagrams'));

alter table learning.daily_challenges drop constraint if exists daily_challenges_game_check;
alter table learning.daily_challenges add constraint daily_challenges_game_check
    check (game in ('match', 'typing', 'listening', 'speed', 'memory', 'articles', 'sentence', 'quiz',
                    'genders', 'plurals', 'cases', 'verbs', 'categories', 'conjugation', 'declension',
                    'letters', 'longest', 'anagrams'));

-- Événements du lexique (sujet « lexicon ») : mot ajouté, modifié, masqué, rétabli par l'équipe ; mot signalé par un élève,
-- signalement accepté ou refusé (avis à l'élève). Toutes les valeurs de 20270118000200 gardées.
alter table learning.outbox_events drop constraint if exists outbox_events_subject_kind_check;
alter table learning.outbox_events add constraint outbox_events_subject_kind_check
    check (subject_kind in ('goal', 'plan_revision', 'session', 'path', 'contract', 'adjustment', 'recommendation',
                            'challenge', 'meeting', 'live', 'daily', 'lexicon'));

-- Temps réel (genre games) : les administrateurs à chaque changement du lexique ou de la file des signalements (aucun
-- signal aux élèves : la décision leur arrive par l'avis).
select lingua_realtime.watch('learning.lexicon_words', 'changed', array['games', 'admins', 'select null::uuid[]']);
select lingua_realtime.watch('learning.word_reports', 'changed', array['games', 'admins', 'select null::uuid[]']);

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_learning') then
        grant select, insert, update, delete on learning.lexicon_words, learning.word_reports, learning.word_report_days
            to lingua_learning;
    end if;
end;
$$;
