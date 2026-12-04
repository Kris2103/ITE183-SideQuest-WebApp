-- Owner-scoped row-level security and table privileges.
--
-- Anonymous visitors get no table access. Authenticated users reach only rows
-- whose owner column equals auth.uid(). auth.uid() is wrapped in a subselect so
-- Postgres evaluates it once per statement instead of once per row.

-- ---------------------------------------------------------------------------
-- Table privileges
-- ---------------------------------------------------------------------------

revoke all on table
  public.profiles,
  public.activities,
  public.monthly_goals,
  public.plant_collection,
  public.notifications
from anon, authenticated;

-- Profiles are created by the auth trigger and removed with the auth user, so
-- users may only read their profile and change its editable fields.
grant select on public.profiles to authenticated;
grant update (display_name, avatar_path, appearance, timezone)
  on public.profiles to authenticated;

grant select, insert, update, delete on public.activities to authenticated;
grant select, insert, update, delete on public.monthly_goals to authenticated;

-- Earned plants are permanent: they can be awarded but not edited or removed.
grant select, insert on public.plant_collection to authenticated;

-- Notifications may be created, marked read or unread, and dismissed.
grant select, insert, delete on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;

revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.activities enable row level security;
alter table public.monthly_goals enable row level security;
alter table public.plant_collection enable row level security;
alter table public.notifications enable row level security;

-- profiles
create policy "Users can view their own profile"
  on public.profiles for select to authenticated
  using ((select auth.uid()) = id);

create policy "Users can update their own profile"
  on public.profiles for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- activities
create policy "Users can view their own activities"
  on public.activities for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can create their own activities"
  on public.activities for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users can update their own activities"
  on public.activities for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users can delete their own activities"
  on public.activities for delete to authenticated
  using ((select auth.uid()) = user_id);

-- monthly_goals
create policy "Users can view their own monthly goals"
  on public.monthly_goals for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can create their own monthly goals"
  on public.monthly_goals for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users can update their own monthly goals"
  on public.monthly_goals for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users can delete their own monthly goals"
  on public.monthly_goals for delete to authenticated
  using ((select auth.uid()) = user_id);

-- plant_collection
create policy "Users can view their own plants"
  on public.plant_collection for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can earn their own plants"
  on public.plant_collection for insert to authenticated
  with check ((select auth.uid()) = user_id);

-- notifications
create policy "Users can view their own notifications"
  on public.notifications for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can create their own notifications"
  on public.notifications for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users can update their own notifications"
  on public.notifications for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users can delete their own notifications"
  on public.notifications for delete to authenticated
  using ((select auth.uid()) = user_id);
