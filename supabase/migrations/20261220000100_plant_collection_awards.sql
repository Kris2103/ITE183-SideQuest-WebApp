-- Award one immutable plant when a user's monthly completion target is reached.

create or replace function public.maybe_award_monthly_plant(
  requested_user_id uuid,
  requested_month date
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  owner_timezone text;
  goal_target integer;
  completed_total bigint;
  month_start timestamptz;
  next_month_start timestamptz;
begin
  select timezone
    into owner_timezone
    from public.profiles
    where id = requested_user_id;

  if owner_timezone is null then
    return;
  end if;

  month_start := requested_month::timestamp at time zone owner_timezone;
  next_month_start := (requested_month + interval '1 month')::timestamp
    at time zone owner_timezone;

  select target
    into goal_target
    from public.monthly_goals
    where user_id = requested_user_id
      and month = requested_month;

  goal_target := coalesce(goal_target, 20);

  select count(*)
    into completed_total
    from public.activities
    where user_id = requested_user_id
      and status = 'completed'
      and completed_at >= month_start
      and completed_at < next_month_start;

  if completed_total >= goal_target then
    insert into public.plant_collection (
      user_id,
      month,
      plant_key,
      target,
      completed_count
    )
    values (
      requested_user_id,
      requested_month,
      'monthly_bloom',
      goal_target,
      completed_total::integer
    )
    on conflict (user_id, month) do nothing;
  end if;
end;
$$;

create or replace function public.award_plant_after_activity_completion()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  local_month date;
  owner_timezone text;
begin
  if new.status <> 'completed' or new.completed_at is null then
    return new;
  end if;

  if tg_op = 'UPDATE'
    and old.status = 'completed'
    and old.completed_at is not distinct from new.completed_at then
    return new;
  end if;

  select timezone
    into owner_timezone
    from public.profiles
    where id = new.user_id;

  if owner_timezone is null then
    return new;
  end if;

  local_month := date_trunc(
    'month',
    timezone(owner_timezone, new.completed_at)
  )::date;
  perform public.maybe_award_monthly_plant(new.user_id, local_month);
  return new;
end;
$$;

create or replace function public.award_plant_after_monthly_goal_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform public.maybe_award_monthly_plant(new.user_id, new.month);
  return new;
end;
$$;

create trigger activities_award_monthly_plant
  after insert or update on public.activities
  for each row
  execute function public.award_plant_after_activity_completion();

create trigger monthly_goals_award_plant
  after insert or update on public.monthly_goals
  for each row
  execute function public.award_plant_after_monthly_goal_change();
