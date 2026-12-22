-- Saved profile details, preferences, and activity reminder identity (#16).

-- ---------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------

-- The appearance picker also offers Cozy.
alter table public.profiles
  drop constraint profiles_appearance_valid,
  add constraint profiles_appearance_valid
    check (appearance in ('light', 'dark', 'cozy', 'system'));

alter table public.profiles
  add column bio text not null default ''
    constraint profiles_bio_length check (char_length(bio) <= 140),
  add column avatar_preset text
    constraint profiles_avatar_preset_valid
      check (avatar_preset in ('sprout', 'flower', 'moon', 'star', 'leaf', 'sun')),
  add column avatar_color text not null default 'forest'
    constraint profiles_avatar_color_valid
      check (avatar_color in ('forest', 'blush', 'lavender', 'amber', 'peach')),
  add column deadline_reminders boolean not null default true,
  add column goal_reminders boolean not null default true,
  add column reduce_motion boolean not null default false;

comment on column public.profiles.avatar_preset is
  'Built-in avatar shown when avatar_path is null.';

grant update (
  bio, avatar_preset, avatar_color, deadline_reminders, goal_reminders, reduce_motion
) on public.profiles to authenticated;

-- ---------------------------------------------------------------------------
-- notifications
-- ---------------------------------------------------------------------------

-- A reminder is identified by its activity, its kind, and the due date it was
-- raised for. Rescheduling an activity therefore raises a new unread reminder,
-- while reloading a page or undoing a completion keeps the saved read state.
alter table public.notifications
  add column due_date date,
  add constraint notifications_reminder_key unique (activity_id, kind, due_date);

comment on column public.notifications.due_date is
  'The activity''s scheduled_date when the reminder was raised.';
