-- EVO-157 · Réservoir des jeux de chaque cours publié : les éléments que les jeux d'Apprentissage tirent pour un niveau
-- (mots et leur genre, pluriels, verbes et leurs formes, phrases), construits automatiquement par le Catalogue
-- (GamePoolBuilder) depuis la version publiée du cours : lexique des modules, dans l'ordre du cours, et phrases à remettre
-- en ordre des exercices. Additif : aucune table existante ne change.
--
-- Un réservoir est recalculé à chaque publication d'un cours (dans la transaction de la publication, sans jamais la
-- bloquer) ; un cours publié autrement (import ancien, base restaurée) ou un réservoir d'un format plus ancien (builder)
-- est reconstruit à la première lecture. Une version publiée est figée : son réservoir ne change plus ensuite. Contenu
-- éditorial uniquement (aucune donnée d'élève) : supprimé avec sa version.
create table catalogue.game_pools (
    version_id uuid primary key references catalogue.track_versions(id) on delete cascade,
    level_id text not null references catalogue.levels(id),
    -- Format du réservoir (GamePoolBuilder.FORMAT) : un format plus récent reconstruit le réservoir à la lecture.
    builder integer not null check (builder > 0),
    built_at timestamptz not null default now(),
    -- Comptes affichés à l'administration : words, nouns, plurals, verbs, participles, sentences…
    counts jsonb not null default '{}' check (jsonb_typeof(counts) = 'object'),
    pool jsonb not null check (jsonb_typeof(pool) = 'object' and octet_length(pool::text) <= 4194304)
);
create index game_pools_level_idx on catalogue.game_pools (level_id);
revoke all on catalogue.game_pools from public, anon, authenticated;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_catalogue') then
        grant select, insert, update, delete on catalogue.game_pools to lingua_catalogue;
    end if;
end;
$$;
