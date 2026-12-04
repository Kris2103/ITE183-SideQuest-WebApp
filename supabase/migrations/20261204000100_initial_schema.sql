-- SideQuest initial schema.
--
-- Tables: profiles, activities, monthly_goals, plant_collection, notifications.
-- Every user-owned row carries user_id, which references the owner's profile and
-- defaults to the authenticated user. Row-level security lives in the next
-- migration. Stored values are lowercase slugs; templates map them to labels.

-- ---------------------------------------------------------------------------
-- Shared helpers
-- ---------------------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- profiles: one row per Supabase Auth user. Passwords stay in auth.users.
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null
    constraint profiles_display_name_length
      check (char_length(btrim(display_name)) between 1 and 50),
  avatar_path text
    constraint profiles_avatar_path_owned
      check (avatar_path is null or avatar_path like id::text || '/%'),
  appearance text not null default 'system'
    constraint profiles_appearance_valid
      check (appearance in ('light', 'dark', 'system')),
  timezone text not null default 'Asia/Manila',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.profiles is
  'Public profile data for each auth user. Email and password remain in auth.users.';
comment on column public.profiles.avatar_path is
  'Object path inside the private avatars bucket, always <user id>/<file name>.';

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- Create the profile when Supabase Auth creates the user, so registration never
-- leaves an account without a profile. display_name comes from sign-up metadata
-- and falls back to the email's local part.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  requested_name text := btrim(coalesce(new.raw_user_meta_data ->> 'display_name', ''));
begin
  if requested_name = '' then
    requested_name := split_part(coalesce(new.email, 'Adventurer'), '@', 1);
  end if;

  insert into public.profiles (id, display_name)
  values (new.id, left(requested_name, 50));

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- activities
-- ---------------------------------------------------------------------------

create table public.activities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid()
    references public.profiles (id) on delete cascade,
  title text not null
    constraint activities_title_length
      check (char_length(btrim(title)) between 1 and 100),
  category text not null
    constraint activities_category_valid
      check (category in ('academics', 'extracurriculars', 'sidequests')),
  description text not null default ''
    constraint activities_description_length
      check (char_length(description) <= 1000),
  scheduled_date date not null,
  scheduled_time time,
  difficulty text not null default 'medium'
    constraint activities_difficulty_valid
      check (difficulty in ('easy', 'medium', 'hard')),
  notes text not null default ''
    constraint activities_notes_length
      check (char_length(notes) <= 2000),
  status text not null default 'scheduled'
    constraint activities_status_valid
      check (status in ('scheduled', 'in_progress', 'completed')),
  previous_status text
    constraint activities_previous_status_valid
      check (previous_status in ('scheduled', 'in_progress')),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  -- A completed activity records when it was completed and which active status
  -- Undo restores. An active activity carries neither value.
  constraint activities_completion_consistent check (
    (status = 'completed' and completed_at is not null and previous_status is not null)
    or (status <> 'completed' and completed_at is null and previous_status is null)
  ),
  -- Target for the owner-matching foreign key on notifications.
  constraint activities_id_user_id_key unique (id, user_id)
);

comment on column public.activities.scheduled_date is
  'Local calendar date in the owner''s timezone (profiles.timezone, default Asia/Manila).';
comment on column public.activities.previous_status is
  'Active status restored by Undo. Set only while status = completed.';

create index activities_user_scheduled_idx
  on public.activities (user_id, scheduled_date, scheduled_time);
create index activities_user_status_idx
  on public.activities (user_id, status);
create index activities_user_completed_idx
  on public.activities (user_id, completed_at)
  where completed_at is not null;

create trigger activities_set_updated_at
  before update on public.activities
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- monthly_goals: one goal per user per month.
-- A month without a row uses the default target of 20.
-- ---------------------------------------------------------------------------

create table public.monthly_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid()
    references public.profiles (id) on delete cascade,
  month date not null
    constraint monthly_goals_month_first_day
      check (month = date_trunc('month', month)::date),
  target integer not null default 20
    constraint monthly_goals_target_positive
      check (target between 1 and 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint monthly_goals_user_month_key unique (user_id, month)
);

create trigger monthly_goals_set_updated_at
  before update on public.monthly_goals
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- plant_collection: one earned plant per user per month.
-- No link to activities, so rewards survive later activity edits or deletes.
-- ---------------------------------------------------------------------------

create table public.plant_collection (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid()
    references public.profiles (id) on delete cascade,
  month date not null
    constraint plant_collection_month_first_day
      check (month = date_trunc('month', month)::date),
  plant_key text not null
    constraint plant_collection_plant_key_format
      check (plant_key ~ '^[a-z0-9_-]{1,50}$'),
  target integer not null
    constraint plant_collection_target_positive check (target > 0),
  completed_count integer not null,
  earned_at timestamptz not null default now(),
  constraint plant_collection_goal_reached check (completed_count >= target),
  constraint plant_collection_user_month_key unique (user_id, month)
);

comment on constraint plant_collection_user_month_key on public.plant_collection is
  'Prevents duplicate awards. Insert with on conflict do nothing when retrying.';

-- ---------------------------------------------------------------------------
-- notifications
-- Deleting an activity deletes its notifications.
-- ---------------------------------------------------------------------------

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid()
    references public.profiles (id) on delete cascade,
  activity_id uuid,
  kind text not null
    constraint notifications_kind_format check (kind ~ '^[a-z_]{1,40}$'),
  message text not null
    constraint notifications_message_length
      check (char_length(btrim(message)) between 1 and 300),
  read_at timestamptz,
  created_at timestamptz not null default now(),
  -- The referenced activity must belong to the same user.
  constraint notifications_activity_owner_fkey
    foreign key (activity_id, user_id)
    references public.activities (id, user_id) on delete cascade
);

create index notifications_user_created_idx
  on public.notifications (user_id, created_at desc);
create index notifications_user_unread_idx
  on public.notifications (user_id)
  where read_at is null;
create index notifications_activity_idx
  on public.notifications (activity_id, user_id)
  where activity_id is not null;
