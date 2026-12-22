-- EVO-156 · Banques de quiz LinguaKlar par niveau, versionnées comme les cours : un brouillon à la fois par niveau, une
-- version publiée (celle que tirent les quiz LinguaKlar du soir et les parties rapides), les précédentes retirées et
-- gardées pour l'historique et le retour à une version. Additif : aucune table existante ne change.
--
-- Les questions sont celles du quiz en direct (choix de 2 à 4 réponses ou vrai-faux) avec un identifiant stable, un thème
-- et une difficulté ; le document complet est contrôlé par le Catalogue (QuizBankDocument) avant l'enregistrement.
-- Format d'import : content/quiz/README.md. Les questions sont du contenu éditorial, pas des données d'élèves : elles
-- restent après l'effacement d'un compte (comme les versions de cours) ; created_by, updated_by et published_by ne
-- servent qu'à l'historique de l'administration.
create table catalogue.quiz_banks (
    id uuid primary key default gen_random_uuid(),
    level_id text not null references catalogue.levels(id),
    number integer not null check (number > 0),
    status text not null default 'draft' check (status in ('draft', 'published', 'retired')),
    title text not null default '' check (length(title) <= 120),
    description text not null default '' check (length(description) <= 2000),
    -- Part des questions d'un quiz tirées des cours publiés du niveau (le reste vient de la banque), en pour cent.
    course_share integer not null default 20 check (course_share between 0 and 50),
    note text not null default '' check (length(note) <= 300),
    questions jsonb not null default '[]'
        check (jsonb_typeof(questions) = 'array' and jsonb_array_length(questions) <= 1000),
    question_count integer generated always as (jsonb_array_length(questions)) stored,
    -- Répartition par thème, type et difficulté, calculée par le Catalogue à chaque enregistrement.
    stats jsonb not null default '{}' check (jsonb_typeof(stats) = 'object'),
    -- Empreinte SHA-256 du contenu (titre, description, part des cours, questions) : import idempotent.
    content_hash text not null default '' check (content_hash = '' or content_hash ~ '^[0-9a-f]{64}$'),
    -- Origine de la version (éditeur, import d'un administrateur, import par clé de contenu, retour à une version) et
    -- dernier canal d'enregistrement du brouillon.
    source text not null default 'editor' check (source in ('editor', 'import', 'content_key', 'restore')),
    saved_via text not null default 'editor' check (saved_via in ('editor', 'import', 'content_key', 'restore')),
    restored_from integer check (restored_from is null or restored_from > 0),
    -- Compteur d'enregistrements du brouillon : refuse un enregistrement fait sur une copie périmée.
    revision integer not null default 1 check (revision > 0),
    created_by uuid,
    updated_by uuid,
    published_by uuid,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    published_at timestamptz,
    retired_at timestamptz,
    unique (level_id, number),
    check (status = 'draft' or published_at is not null),
    check (status <> 'retired' or retired_at is not null)
);
create unique index quiz_banks_one_draft_idx on catalogue.quiz_banks (level_id) where status = 'draft';
create unique index quiz_banks_one_published_idx on catalogue.quiz_banks (level_id) where status = 'published';
revoke all on catalogue.quiz_banks from public, anon, authenticated;

-- Une version publiée ou retirée est figée : seules les transitions brouillon → publiée → retirée restent permises.
create function catalogue.ensure_quiz_bank_editable() returns trigger
    language plpgsql
    set search_path = ''
as $$
begin
    if old.status <> 'draft'
       and (new.questions is distinct from old.questions or new.title is distinct from old.title
            or new.description is distinct from old.description or new.course_share <> old.course_share
            or new.note is distinct from old.note or new.level_id <> old.level_id or new.number <> old.number
            or new.content_hash is distinct from old.content_hash) then
        raise exception 'Cette version de la banque de quiz est publiée : créez un nouveau brouillon pour la modifier.';
    end if;
    if old.status = 'retired' and new.status <> 'retired'
       or old.status = 'published' and new.status = 'draft' then
        raise exception 'Une version retirée le reste, et une version publiée ne redevient pas un brouillon.';
    end if;
    return new;
end;
$$;

create trigger quiz_banks_frozen before update on catalogue.quiz_banks
    for each row execute function catalogue.ensure_quiz_bank_editable();

-- Un brouillon s'abandonne ; une version publiée ou retirée reste dans l'historique.
create function catalogue.ensure_quiz_bank_deletable() returns trigger
    language plpgsql
    set search_path = ''
as $$
begin
    if old.status <> 'draft' then
        raise exception 'Une version publiée ou retirée de la banque de quiz reste dans l’historique.';
    end if;
    return old;
end;
$$;

create trigger quiz_banks_kept before delete on catalogue.quiz_banks
    for each row execute function catalogue.ensure_quiz_bank_deletable();

-- Signal temps réel (aucune donnée) : l'écran des banques se recharge chez les administrateurs.
select lingua_realtime.watch('catalogue.quiz_banks', 'changed', array['catalogue', 'admins', 'select null::uuid[]']);

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_catalogue') then
        grant select, insert, update, delete on catalogue.quiz_banks to lingua_catalogue;
    end if;
end;
$$;
