-- Verify plant awards are snapshotted once and survive activity deletion.
--
-- Run with: npx supabase test db

begin;

create extension if not exists pgtap with schema extensions;

select plan(8);

insert into auth.users (id, aud, role, email, raw_user_meta_data)
values (
  '33333333-3333-4333-8333-333333333333',
  'authenticated',
  'authenticated',
  'casey@example.test',
  '{"display_name": "Casey"}'
);

insert into public.monthly_goals (user_id, month, target)
values ('33333333-3333-4333-8333-333333333333', '2026-11-01', 2);

insert into public.activities (
  id, user_id, title, category, scheduled_date, status, previous_status, completed_at
)
values (
  'cccccccc-0000-4000-8000-000000000001',
  '33333333-3333-4333-8333-333333333333',
  'First November activity',
  'academics',
  '2026-11-02',
  'completed',
  'scheduled',
  '2026-11-02 12:00:00+08'
);

select is(
  (select count(*)::int from public.plant_collection
   where user_id = '33333333-3333-4333-8333-333333333333'
     and month = '2026-11-01'),
  0,
  'A plant is not awarded before the monthly target is met'
);

insert into public.activities (
  id, user_id, title, category, scheduled_date, status, previous_status, completed_at
)
values (
  'cccccccc-0000-4000-8000-000000000002',
  '33333333-3333-4333-8333-333333333333',
  'Second November activity',
  'academics',
  '2026-11-03',
  'completed',
  'scheduled',
  '2026-11-03 12:00:00+08'
);

select is(
  (select count(*)::int from public.plant_collection
   where user_id = '33333333-3333-4333-8333-333333333333'
     and month = '2026-11-01'),
  1,
  'Reaching the monthly target awards one plant'
);

select is(
  (select plant_key || '|' || target || '|' || completed_count
   from public.plant_collection
   where user_id = '33333333-3333-4333-8333-333333333333'
     and month = '2026-11-01'),
  'monthly_bloom|2|2',
  'The plant stores its identifier and achievement-time counts'
);

select ok(
  (select earned_at is not null
   from public.plant_collection
   where user_id = '33333333-3333-4333-8333-333333333333'
     and month = '2026-11-01'),
  'The plant stores when it was earned'
);

insert into public.activities (
  id, user_id, title, category, scheduled_date, status, previous_status, completed_at
)
values (
  'cccccccc-0000-4000-8000-000000000003',
  '33333333-3333-4333-8333-333333333333',
  'Third November activity',
  'academics',
  '2026-11-04',
  'completed',
  'scheduled',
  '2026-11-04 12:00:00+08'
);

select is(
  (select completed_count from public.plant_collection
   where user_id = '33333333-3333-4333-8333-333333333333'
     and month = '2026-11-01'),
  2,
  'Later completions do not change the original achievement snapshot'
);

delete from public.activities
where user_id = '33333333-3333-4333-8333-333333333333'
  and scheduled_date between '2026-11-01' and '2026-11-30';

select is(
  (select count(*)::int from public.plant_collection
   where user_id = '33333333-3333-4333-8333-333333333333'
     and month = '2026-11-01'),
  1,
  'Earned plants remain after their activities are deleted'
);

insert into public.activities (
  id, user_id, title, category, scheduled_date, status, previous_status, completed_at
)
values (
  'cccccccc-0000-4000-8000-000000000004',
  '33333333-3333-4333-8333-333333333333',
  'December activity',
  'academics',
  '2026-12-02',
  'completed',
  'scheduled',
  '2026-12-02 12:00:00+08'
);

insert into public.monthly_goals (user_id, month, target)
values ('33333333-3333-4333-8333-333333333333', '2026-12-01', 1);

select is(
  (select target || '|' || completed_count
   from public.plant_collection
   where user_id = '33333333-3333-4333-8333-333333333333'
     and month = '2026-12-01'),
  '1|1',
  'Lowering a goal awards a plant when existing completions meet it'
);

select is(
  (select count(*)::int from public.plant_collection
   where user_id = '33333333-3333-4333-8333-333333333333'),
  2,
  'Each achieved month has only one collection record'
);

select * from finish();

rollback;
