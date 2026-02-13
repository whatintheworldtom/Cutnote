create extension if not exists "pgcrypto";

create table if not exists teams (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  owner_id uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);

create table if not exists team_members (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references teams(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member',
  created_at timestamptz not null default now(),
  unique(team_id, user_id)
);

create table if not exists team_invites (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references teams(id) on delete cascade,
  email text not null,
  role text not null,
  invited_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  accepted_at timestamptz
);

create table if not exists project_invites (
  id uuid primary key default gen_random_uuid(),
  team_invite_id uuid not null references team_invites(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  role text not null,
  created_at timestamptz not null default now(),
  unique(team_invite_id, project_id)
);

create table if not exists review_links (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  version_id uuid not null references versions(id) on delete cascade,
  token text not null unique,
  created_by uuid not null references auth.users(id) on delete cascade,
  pin_hash text,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists project_members (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null,
  created_at timestamptz not null default now(),
  unique(project_id, user_id)
);

create table if not exists profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null,
  created_at timestamptz not null default now()
);

create unique index if not exists team_invites_team_email_unique
on team_invites(team_id, email);

create table if not exists projects (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references teams(id) on delete cascade,
  name text not null,
  slug text not null,
  milestone text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(team_id, slug)
);

create table if not exists versions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  label text not null,
  title text not null,
  version_number integer not null,
  video_path text,
  video_name text,
  video_size bigint,
  created_at timestamptz not null default now(),
  approved_at timestamptz
);

create unique index if not exists versions_project_version_unique
on versions(project_id, version_number);

create table if not exists comments (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  version_id uuid not null references versions(id) on delete cascade,
  time text not null,
  text text not null,
  state text not null default 'Open',
  source text not null default 'team',
  created_at timestamptz not null default now()
);

create table if not exists activity (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references teams(id) on delete cascade,
  text text not null,
  created_at timestamptz not null default now()
);

create table if not exists sources (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  file_name text not null,
  file_size bigint not null,
  storage_path text not null,
  kind text not null default 'original',
  original_source_id uuid references sources(id) on delete set null,
  optimized_path text,
  optimized_ready boolean not null default false,
  created_at timestamptz not null default now()
);

alter table teams enable row level security;
alter table team_members enable row level security;
alter table projects enable row level security;
alter table versions enable row level security;
alter table comments enable row level security;
alter table activity enable row level security;
alter table sources enable row level security;
alter table team_invites enable row level security;
alter table profiles enable row level security;
alter table project_members enable row level security;
alter table project_invites enable row level security;
alter table review_links enable row level security;

update team_members set role = 'member' where role in ('editor', 'reviewer');
update team_invites set role = 'member' where role in ('editor', 'reviewer');

alter table team_members drop constraint if exists team_members_role_check;
alter table team_members
  add constraint team_members_role_check
  check (role in ('owner', 'member'));

alter table team_invites drop constraint if exists team_invites_role_check;
alter table team_invites
  add constraint team_invites_role_check
  check (role in ('owner', 'member'));

alter table project_invites drop constraint if exists project_invites_role_check;
alter table project_invites
  add constraint project_invites_role_check
  check (role in ('owner', 'editor', 'reviewer'));


alter table versions add column if not exists video_path text;
alter table versions add column if not exists video_name text;
alter table versions add column if not exists video_size bigint;

alter table review_links add column if not exists pin_hash text;
alter table review_links add column if not exists expires_at timestamptz;

alter table comments add column if not exists source text not null default 'team';
alter table comments add column if not exists created_by uuid references auth.users(id);

alter table project_members drop constraint if exists project_members_role_check;
alter table project_members
  add constraint project_members_role_check
  check (role in ('owner', 'editor', 'reviewer'));

create or replace function create_version(
  p_project_id uuid,
  p_title text
)
returns versions
language plpgsql
as $$
declare
  next_number integer;
  inserted versions;
begin
  perform pg_advisory_xact_lock(hashtext(p_project_id::text));
  select coalesce(max(version_number), 0) + 1
    into next_number
    from versions
   where project_id = p_project_id;

  insert into versions (project_id, label, title, version_number)
  values (p_project_id, 'v' || next_number, p_title, next_number)
  returning * into inserted;

  return inserted;
end;
$$;

drop policy if exists "team members can read teams" on teams;
create policy "team members can read teams"
on teams for select
using (owner_id = auth.uid());

drop policy if exists "owners can create teams" on teams;
create policy "owners can create teams"
on teams for insert
with check (owner_id = auth.uid());

drop policy if exists "owners can update teams" on teams;
create policy "owners can update teams"
on teams for update
using (owner_id = auth.uid())
with check (owner_id = auth.uid());

drop policy if exists "members can read team membership" on team_members;
create policy "members can read team membership"
on team_members for select
using (user_id = auth.uid());

drop policy if exists "owners can add members" on team_members;
create policy "owners can add members"
on team_members for insert
with check (
  exists (
    select 1 from teams t
    where t.id = team_members.team_id and t.owner_id = auth.uid()
  )
);

drop policy if exists "invitees can join teams" on team_members;
create policy "invitees can join teams"
on team_members for insert
with check (
  exists (
    select 1
    from team_invites ti
    where ti.team_id = team_members.team_id
      and ti.email = auth.jwt()->>'email'
      and ti.accepted_at is null
      and ti.role = team_members.role
  )
);

drop policy if exists "team members can read projects" on projects;
drop policy if exists "project members can read projects" on projects;
create policy "project members can read projects"
on projects for select
using (
  exists (
    select 1
    from project_members pm
    join team_members tm on tm.user_id = pm.user_id
    where pm.project_id = projects.id
      and tm.team_id = projects.team_id
      and pm.user_id = auth.uid()
  )
);

drop policy if exists "team members can create projects" on projects;
create policy "team members can create projects"
on projects for insert
with check (
  exists (
    select 1 from team_members tm
    where tm.team_id = projects.team_id and tm.user_id = auth.uid()
  )
);

drop policy if exists "team members can update projects" on projects;
create policy "team members can update projects"
on projects for update
using (
  exists (
    select 1
    from project_members pm
    join team_members tm on tm.team_id = projects.team_id
    where pm.project_id = projects.id
      and pm.user_id = auth.uid()
      and tm.user_id = auth.uid()
      and pm.role in ('owner', 'editor')
  )
)
with check (
  exists (
    select 1
    from project_members pm
    join team_members tm on tm.team_id = projects.team_id
    where pm.project_id = projects.id
      and pm.user_id = auth.uid()
      and tm.user_id = auth.uid()
      and pm.role in ('owner', 'editor')
  )
);

drop policy if exists "team members can read versions" on versions;
create policy "team members can read versions"
on versions for select
using (
  exists (
    select 1 from projects p
    join project_members pm on pm.project_id = p.id
    join team_members tm on tm.team_id = p.team_id
    where p.id = versions.project_id
      and pm.user_id = auth.uid()
      and tm.user_id = auth.uid()
  )
);

drop policy if exists "team members can create versions" on versions;
create policy "team members can create versions"
on versions for insert
with check (
  exists (
    select 1 from projects p
    join project_members pm on pm.project_id = p.id
    join team_members tm on tm.team_id = p.team_id
    where p.id = versions.project_id
      and pm.user_id = auth.uid()
      and tm.user_id = auth.uid()
      and pm.role in ('owner', 'editor')
  )
);

drop policy if exists "team members can update versions" on versions;
create policy "team members can update versions"
on versions for update
using (
  exists (
    select 1 from projects p
    join project_members pm on pm.project_id = p.id
    join team_members tm on tm.team_id = p.team_id
    where p.id = versions.project_id
      and pm.user_id = auth.uid()
      and tm.user_id = auth.uid()
      and pm.role in ('owner', 'editor')
  )
)
with check (
  exists (
    select 1 from projects p
    join project_members pm on pm.project_id = p.id
    join team_members tm on tm.team_id = p.team_id
    where p.id = versions.project_id
      and pm.user_id = auth.uid()
      and tm.user_id = auth.uid()
      and pm.role in ('owner', 'editor')
  )
);

drop policy if exists "team members can read comments" on comments;
create policy "team members can read comments"
on comments for select
using (
  exists (
    select 1 from projects p
    join project_members pm on pm.project_id = p.id
    join team_members tm on tm.team_id = p.team_id
    where p.id = comments.project_id
      and pm.user_id = auth.uid()
      and tm.user_id = auth.uid()
  )
);

drop policy if exists "team members can create comments" on comments;
create policy "team members can create comments"
on comments for insert
with check (
  exists (
    select 1 from projects p
    join project_members pm on pm.project_id = p.id
    join team_members tm on tm.team_id = p.team_id
    where p.id = comments.project_id
      and pm.user_id = auth.uid()
      and tm.user_id = auth.uid()
      and pm.role in ('owner', 'editor', 'reviewer')
  )
);

drop policy if exists "team members can update comments" on comments;
create policy "team members can update comments"
on comments for update
using (
  exists (
    select 1 from projects p
    join project_members pm on pm.project_id = p.id
    join team_members tm on tm.team_id = p.team_id
    where p.id = comments.project_id
      and pm.user_id = auth.uid()
      and tm.user_id = auth.uid()
  )
)
with check (
  exists (
    select 1 from projects p
    join project_members pm on pm.project_id = p.id
    join team_members tm on tm.team_id = p.team_id
    where p.id = comments.project_id
      and pm.user_id = auth.uid()
      and tm.user_id = auth.uid()
  )
);

drop policy if exists "commentors can delete own comments" on comments;
create policy "commentors can delete own comments"
on comments for delete
using (
  created_by = auth.uid()
  or (created_by is null and exists (
    select 1 from projects p
    join project_members pm on pm.project_id = p.id
    join team_members tm on tm.team_id = p.team_id
    where p.id = comments.project_id
      and pm.user_id = auth.uid()
      and tm.user_id = auth.uid()
  ))
);

drop policy if exists "team members can read activity" on activity;
create policy "team members can read activity"
on activity for select
using (
  exists (
    select 1 from team_members tm
    where tm.team_id = activity.team_id and tm.user_id = auth.uid()
  )
);

drop policy if exists "team members can create activity" on activity;
create policy "team members can create activity"
on activity for insert
with check (
  exists (
    select 1 from team_members tm
    where tm.team_id = activity.team_id and tm.user_id = auth.uid()
  )
);

drop policy if exists "project members can read project memberships" on project_members;
create policy "project members can read project memberships"
on project_members for select
using (user_id = auth.uid());

drop policy if exists "project owners can manage project members" on project_members;
create policy "project owners can manage project members"
on project_members for insert
with check (
  (
    project_members.user_id = auth.uid()
    and project_members.role = 'owner'
    and exists (
      select 1
      from projects p
      join team_members tm on tm.team_id = p.team_id
      where p.id = project_members.project_id
        and tm.user_id = auth.uid()
    )
    and not exists (
      select 1
      from project_members pm
      where pm.project_id = project_members.project_id
    )
  )
  or exists (
    select 1
    from project_members pm
    where pm.project_id = project_members.project_id
      and pm.user_id = auth.uid()
      and pm.role = 'owner'
  )
);

drop policy if exists "project owners can update project members" on project_members;
create policy "project owners can update project members"
on project_members for update
using (
  exists (
    select 1
    from project_members pm
    where pm.project_id = project_members.project_id
      and pm.user_id = auth.uid()
      and pm.role = 'owner'
  )
)
with check (
  exists (
    select 1
    from project_members pm
    where pm.project_id = project_members.project_id
      and pm.user_id = auth.uid()
      and pm.role = 'owner'
  )
);

drop policy if exists "project owners can delete project members" on project_members;
create policy "project owners can delete project members"
on project_members for delete
using (
  exists (
    select 1
    from project_members pm
    where pm.project_id = project_members.project_id
      and pm.user_id = auth.uid()
      and pm.role = 'owner'
  )
);

drop policy if exists "owners can read invites" on team_invites;
create policy "owners can read invites"
on team_invites for select
using (
  exists (
    select 1 from teams t
    where t.id = team_invites.team_id and t.owner_id = auth.uid()
  )
);

drop policy if exists "owners can create invites" on team_invites;
create policy "owners can create invites"
on team_invites for insert
with check (
  exists (
    select 1 from teams t
    where t.id = team_invites.team_id and t.owner_id = auth.uid()
  )
);

drop policy if exists "invitees can accept" on team_invites;
create policy "invitees can accept"
on team_invites for update
using (team_invites.email = auth.jwt()->>'email')
with check (team_invites.email = auth.jwt()->>'email');

drop policy if exists "owners can read project invites" on project_invites;
create policy "owners can read project invites"
on project_invites for select
using (
  exists (
    select 1
    from team_invites ti
    join teams t on t.id = ti.team_id
    where ti.id = project_invites.team_invite_id
      and t.owner_id = auth.uid()
  )
);

drop policy if exists "owners can create project invites" on project_invites;
create policy "owners can create project invites"
on project_invites for insert
with check (
  exists (
    select 1
    from team_invites ti
    join teams t on t.id = ti.team_id
    where ti.id = project_invites.team_invite_id
      and t.owner_id = auth.uid()
  )
);

drop policy if exists "editors can create project invites" on project_invites;
create policy "editors can create project invites"
on project_invites for insert
with check (
  exists (
    select 1
    from projects p
    join project_members pm on pm.project_id = p.id
    join team_members tm on tm.team_id = p.team_id
    join team_invites ti on ti.team_id = p.team_id
    where p.id = project_invites.project_id
      and ti.id = project_invites.team_invite_id
      and pm.user_id = auth.uid()
      and tm.user_id = auth.uid()
      and pm.role in ('owner', 'editor')
  )
);

drop policy if exists "editors can update project invites" on project_invites;
create policy "editors can update project invites"
on project_invites for update
using (
  exists (
    select 1
    from projects p
    join project_members pm on pm.project_id = p.id
    join team_members tm on tm.team_id = p.team_id
    join team_invites ti on ti.team_id = p.team_id
    where p.id = project_invites.project_id
      and ti.id = project_invites.team_invite_id
      and pm.user_id = auth.uid()
      and tm.user_id = auth.uid()
      and pm.role in ('owner', 'editor')
  )
)
with check (
  exists (
    select 1
    from projects p
    join project_members pm on pm.project_id = p.id
    join team_members tm on tm.team_id = p.team_id
    join team_invites ti on ti.team_id = p.team_id
    where p.id = project_invites.project_id
      and ti.id = project_invites.team_invite_id
      and pm.user_id = auth.uid()
      and tm.user_id = auth.uid()
      and pm.role in ('owner', 'editor')
  )
);

drop policy if exists "invitees can read project invites" on project_invites;
create policy "invitees can read project invites"
on project_invites for select
using (
  exists (
    select 1
    from team_invites ti
    where ti.id = project_invites.team_invite_id
      and ti.email = auth.jwt()->>'email'
  )
);

drop policy if exists "editors can read review links" on review_links;
create policy "editors can read review links"
on review_links for select
using (
  exists (
    select 1
    from project_members pm
    join projects p on p.id = review_links.project_id
    join team_members tm on tm.team_id = p.team_id
    where pm.project_id = review_links.project_id
      and pm.user_id = auth.uid()
      and tm.user_id = auth.uid()
      and pm.role in ('owner', 'editor')
  )
);

drop policy if exists "editors can create review links" on review_links;
create policy "editors can create review links"
on review_links for insert
with check (
  exists (
    select 1
    from project_members pm
    join projects p on p.id = review_links.project_id
    join team_members tm on tm.team_id = p.team_id
    where pm.project_id = review_links.project_id
      and pm.user_id = auth.uid()
      and tm.user_id = auth.uid()
      and pm.role in ('owner', 'editor')
  )
);

drop policy if exists "users can read profiles" on profiles;
create policy "users can read profiles"
on profiles for select
using (true);

drop policy if exists "users can insert their profile" on profiles;
create policy "users can insert their profile"
on profiles for insert
with check (id = auth.uid());

drop policy if exists "users can update their profile" on profiles;
create policy "users can update their profile"
on profiles for update
using (id = auth.uid())
with check (id = auth.uid());

drop policy if exists "team members can read sources" on sources;
create policy "team members can read sources"
on sources for select
using (
  exists (
    select 1
    from projects p
    join project_members pm on pm.project_id = p.id
    join team_members tm on tm.team_id = p.team_id
    where p.id = sources.project_id
      and pm.user_id = auth.uid()
      and tm.user_id = auth.uid()
      and pm.role in ('owner', 'editor')
  )
);

drop policy if exists "team members can create sources" on sources;
create policy "team members can create sources"
on sources for insert
with check (
  exists (
    select 1
    from projects p
    join project_members pm on pm.project_id = p.id
    join team_members tm on tm.team_id = p.team_id
    where p.id = sources.project_id
      and pm.user_id = auth.uid()
      and tm.user_id = auth.uid()
      and pm.role in ('owner', 'editor')
  )
);

drop policy if exists "team members can delete sources" on sources;
create policy "team members can delete sources"
on sources for delete
using (
  exists (
    select 1
    from projects p
    join project_members pm on pm.project_id = p.id
    join team_members tm on tm.team_id = p.team_id
    where p.id = sources.project_id
      and pm.user_id = auth.uid()
      and tm.user_id = auth.uid()
  )
);

drop policy if exists "team members can update sources" on sources;
create policy "team members can update sources"
on sources for update
using (
  exists (
    select 1
    from projects p
    join project_members pm on pm.project_id = p.id
    join team_members tm on tm.team_id = p.team_id
    where p.id = sources.project_id
      and pm.user_id = auth.uid()
      and tm.user_id = auth.uid()
      and pm.role in ('owner', 'editor')
  )
)
with check (
  exists (
    select 1
    from projects p
    join project_members pm on pm.project_id = p.id
    join team_members tm on tm.team_id = p.team_id
    where p.id = sources.project_id
      and pm.user_id = auth.uid()
      and tm.user_id = auth.uid()
      and pm.role in ('owner', 'editor')
  )
);

-- Storage access for sources bucket (authenticated users).
insert into storage.buckets (id, name, public)
values ('versions', 'versions', false)
on conflict (id) do nothing;

drop policy if exists "authenticated can read sources bucket" on storage.objects;
create policy "authenticated can read sources bucket"
on storage.objects for select
using (bucket_id = 'sources' and auth.uid() = owner);

drop policy if exists "authenticated can upload sources bucket" on storage.objects;
create policy "authenticated can upload sources bucket"
on storage.objects for insert
with check (bucket_id = 'sources' and auth.uid() = owner);

drop policy if exists "authenticated can delete sources bucket" on storage.objects;
create policy "authenticated can delete sources bucket"
on storage.objects for delete
using (bucket_id = 'sources' and auth.uid() = owner);

drop policy if exists "authenticated can read versions bucket" on storage.objects;
create policy "authenticated can read versions bucket"
on storage.objects for select
using (bucket_id = 'versions' and auth.uid() is not null);

drop policy if exists "authenticated can upload versions bucket" on storage.objects;
create policy "authenticated can upload versions bucket"
on storage.objects for insert
with check (bucket_id = 'versions' and auth.uid() = owner);

-- Backfill version_number for existing rows (safe to re-run).
do $$
declare
  rec record;
  counter integer;
begin
  for rec in select distinct project_id from versions loop
    counter := 0;
    for rec in
      select id
      from versions
      where project_id = rec.project_id
      order by created_at asc, id asc
    loop
      counter := counter + 1;
      update versions set version_number = counter where id = rec.id;
    end loop;
  end loop;
end;
$$;

-- Backfill project_members for existing projects (owner = team owner).
do $$
declare
  proj record;
begin
  for proj in
    select p.id as project_id, t.owner_id
    from projects p
    join teams t on t.id = p.team_id
  loop
    insert into project_members (project_id, user_id, role)
    values (proj.project_id, proj.owner_id, 'owner')
    on conflict (project_id, user_id) do nothing;
  end loop;
end;
$$;
