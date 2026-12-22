-- Owner isolation, constraint, and storage policy tests.
--
-- Run with: npx supabase test db
-- Uses two synthetic users inside a transaction that is rolled back.

begin;

create extension if not exists pgtap with schema extensions;

select plan(42);

-- ---------------------------------------------------------------------------
-- Fixtures (as the database owner)
-- ---------------------------------------------------------------------------

insert into auth.users (id, aud, role, email, raw_user_meta_data)
values
  ('11111111-1111-4111-8111-111111111111', 'authenticated', 'authenticated',
   'ada@example.test', '{"display_name": "Ada"}'),
  ('22222222-2222-4222-8222-222222222222', 'authenticated', 'authenticated',
   'ben@example.test', '{}');

select is(
  (select display_name from public.profiles
   where id = '11111111-1111-4111-8111-111111111111'),
  'Ada',
  'Sign-up creates a profile with the requested display name'
);

select is(
  (select display_name from public.profiles
   where id = '22222222-2222-4222-8222-222222222222'),
  'ben',
  'Display name falls back to the email local part'
);

select is(
  (select appearance || ' ' || timezone from public.profiles
   where id = '22222222-2222-4222-8222-222222222222'),
  'system Asia/Manila',
  'Profiles default to system appearance and Asia/Manila'
);

insert into public.activities (id, user_id, title, category, scheduled_date)
values ('bbbbbbbb-0000-4000-8000-000000000001',
        '22222222-2222-4222-8222-222222222222',
        'Ben''s private activity', 'academics', '2026-12-04');

insert into public.notifications (id, user_id, activity_id, kind, message)
values ('bbbbbbbb-0000-4000-8000-000000000002',
        '22222222-2222-4222-8222-222222222222',
        'bbbbbbbb-0000-4000-8000-000000000001',
        'due_today', 'Ben''s private activity is due today.');

insert into public.monthly_goals (user_id, month, target)
values ('22222222-2222-4222-8222-222222222222', '2026-12-01', 15);

insert into public.plant_collection (user_id, month, plant_key, target, completed_count)
values ('22222222-2222-4222-8222-222222222222', '2026-11-01', 'sunflower', 20, 21);

-- ---------------------------------------------------------------------------
-- Anonymous visitors
-- ---------------------------------------------------------------------------

set local role anon;

select throws_ok(
  'select * from public.activities',
  '42501',
  null,
  'Anonymous visitors cannot read activities'
);

select throws_ok(
  'select * from public.profiles',
  '42501',
  null,
  'Anonymous visitors cannot read profiles'
);

reset role;

-- ---------------------------------------------------------------------------
-- Ada, signed in
-- ---------------------------------------------------------------------------

set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}',
  true
);

select is(
  (select count(*)::int from public.profiles),
  1,
  'Ada sees only her own profile'
);

select is(
  (select count(*)::int from public.activities),
  0,
  'Ada cannot see Ben''s activities'
);

select is(
  (select count(*)::int from public.notifications),
  0,
  'Ada cannot see Ben''s notifications'
);

select is(
  (select count(*)::int from public.monthly_goals),
  0,
  'Ada cannot see Ben''s monthly goals'
);

select is(
  (select count(*)::int from public.plant_collection),
  0,
  'Ada cannot see Ben''s plants'
);

select lives_ok(
  $$insert into public.activities (id, title, category, scheduled_date)
    values ('aaaaaaaa-0000-4000-8000-000000000001', 'Read chapter 4',
            'academics', '2026-12-04')$$,
  'Ada can create an activity, owned by default'
);

select is(
  (select user_id::text from public.activities
   where id = 'aaaaaaaa-0000-4000-8000-000000000001'),
  '11111111-1111-4111-8111-111111111111',
  'user_id defaults to the signed-in user'
);

select throws_ok(
  $$insert into public.activities (user_id, title, category, scheduled_date)
    values ('22222222-2222-4222-8222-222222222222', 'Forged',
            'academics', '2026-12-04')$$,
  '42501',
  null,
  'Ada cannot create an activity for Ben'
);

select lives_ok(
  $$update public.activities set title = 'Changed by Ada'
    where id = 'bbbbbbbb-0000-4000-8000-000000000001'$$,
  'Updating Ben''s activity silently matches no rows'
);

select lives_ok(
  $$delete from public.activities
    where id = 'bbbbbbbb-0000-4000-8000-000000000001'$$,
  'Deleting Ben''s activity silently matches no rows'
);

select throws_ok(
  $$update public.activities
    set user_id = '22222222-2222-4222-8222-222222222222'
    where id = 'aaaaaaaa-0000-4000-8000-000000000001'$$,
  '42501',
  null,
  'Ada cannot hand her activity to Ben'
);

select throws_ok(
  $$insert into public.activities (title, category, scheduled_date)
    values ('Bad category', 'chores', '2026-12-04')$$,
  '23514',
  null,
  'Unknown categories are rejected'
);

select throws_ok(
  $$insert into public.activities (title, category, scheduled_date, status)
    values ('Done without timestamp', 'academics', '2026-12-04', 'completed')$$,
  '23514',
  null,
  'Completed activities need completed_at and previous_status'
);

select lives_ok(
  $$update public.activities
    set status = 'completed', previous_status = 'scheduled', completed_at = now()
    where id = 'aaaaaaaa-0000-4000-8000-000000000001'$$,
  'Ada can complete her activity'
);

select throws_ok(
  $$insert into public.notifications (activity_id, kind, message)
    values ('bbbbbbbb-0000-4000-8000-000000000001', 'due_today', 'Not mine')$$,
  '23503',
  null,
  'Notifications cannot reference another user''s activity'
);

select lives_ok(
  $$insert into public.notifications (id, activity_id, kind, message)
    values ('aaaaaaaa-0000-4000-8000-000000000002',
            'aaaaaaaa-0000-4000-8000-000000000001', 'due_today',
            'Read chapter 4 is due today.')$$,
  'Ada can create a notification for her activity'
);

select lives_ok(
  $$update public.notifications set read_at = now()
    where id = 'aaaaaaaa-0000-4000-8000-000000000002'$$,
  'Ada can mark her notification as read'
);

select throws_ok(
  $$update public.notifications set message = 'Rewritten'
    where id = 'aaaaaaaa-0000-4000-8000-000000000002'$$,
  '42501',
  null,
  'Notification text is read-only'
);

select throws_ok(
  $$insert into public.monthly_goals (month, target) values ('2026-12-15', 20)$$,
  '23514',
  null,
  'Monthly goals must use the first day of the month'
);

select lives_ok(
  $$insert into public.plant_collection (month, plant_key, target, completed_count)
    values ('2026-11-01', 'fern', 20, 20)$$,
  'Ada can earn a plant for a month she achieved'
);

select throws_ok(
  $$insert into public.plant_collection (month, plant_key, target, completed_count)
    values ('2026-11-01', 'rose', 20, 25)$$,
  '23505',
  null,
  'A month can be rewarded only once'
);

select throws_ok(
  $$delete from public.plant_collection where month = '2026-11-01'$$,
  '42501',
  null,
  'Earned plants cannot be deleted'
);

select lives_ok(
  $$insert into storage.objects (bucket_id, name)
    values ('avatars', '11111111-1111-4111-8111-111111111111/photo.png')$$,
  'Ada can upload into her own avatar folder'
);

select throws_ok(
  $$insert into storage.objects (bucket_id, name)
    values ('avatars', '22222222-2222-4222-8222-222222222222/photo.png')$$,
  '42501',
  null,
  'Ada cannot upload into Ben''s avatar folder'
);

-- Saved profile details and reminders (#16)

select lives_ok(
  $$update public.profiles
    set bio = 'Curious', avatar_preset = 'moon', avatar_color = 'lavender',
        appearance = 'cozy', deadline_reminders = false, reduce_motion = true
    where id = '11111111-1111-4111-8111-111111111111'$$,
  'Ada can save her profile details and preferences'
);

select throws_ok(
  $$update public.profiles set avatar_preset = 'dragon'
    where id = '11111111-1111-4111-8111-111111111111'$$,
  '23514',
  null,
  'Unknown avatar presets are rejected'
);

select throws_ok(
  $$update public.profiles
    set avatar_path = '22222222-2222-4222-8222-222222222222/photo.png'
    where id = '11111111-1111-4111-8111-111111111111'$$,
  '23514',
  null,
  'Ada cannot point her profile at Ben''s photo'
);

select lives_ok(
  $$update public.profiles set display_name = 'Changed by Ada'
    where id = '22222222-2222-4222-8222-222222222222'$$,
  'Updating Ben''s profile silently matches no rows'
);

select lives_ok(
  $$update public.notifications set read_at = now()
    where id = 'bbbbbbbb-0000-4000-8000-000000000002'$$,
  'Marking Ben''s notification read silently matches no rows'
);

select lives_ok(
  $$insert into public.notifications (activity_id, kind, due_date, message)
    values ('aaaaaaaa-0000-4000-8000-000000000001', 'overdue', '2026-12-04', 'Overdue')$$,
  'Ada can save a reminder for a due date'
);

select lives_ok(
  $$insert into public.notifications (activity_id, kind, due_date, message)
    values ('aaaaaaaa-0000-4000-8000-000000000001', 'overdue', '2026-12-04', 'Again')
    on conflict (activity_id, kind, due_date) do nothing$$,
  'Saving the same reminder again is ignored'
);

select is(
  (select count(*)::int from public.notifications
   where activity_id = 'aaaaaaaa-0000-4000-8000-000000000001' and kind = 'overdue'),
  1,
  'A reminder is stored once per due date'
);

reset role;

select is(
  (select display_name from public.profiles
   where id = '22222222-2222-4222-8222-222222222222'),
  'ben',
  'Ben''s profile survived Ada''s update attempt'
);

select ok(
  (select read_at is null from public.notifications
   where id = 'bbbbbbbb-0000-4000-8000-000000000002'),
  'Ben''s notification is still unread'
);

-- ---------------------------------------------------------------------------
-- Ben's data is unchanged; deletes cascade
-- ---------------------------------------------------------------------------

select is(
  (select title from public.activities
   where id = 'bbbbbbbb-0000-4000-8000-000000000001'),
  'Ben''s private activity',
  'Ben''s activity survived Ada''s update and delete attempts'
);

select is(
  (select public from storage.buckets where id = 'avatars'),
  false,
  'The avatars bucket is private'
);

delete from public.activities where id = 'bbbbbbbb-0000-4000-8000-000000000001';

select is(
  (select count(*)::int from public.notifications
   where id = 'bbbbbbbb-0000-4000-8000-000000000002'),
  0,
  'Deleting an activity deletes its notifications'
);

select * from finish();

rollback;
