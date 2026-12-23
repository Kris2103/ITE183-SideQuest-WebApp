# Versioned database schema changes

Members 5 own the work for GitHub issues #14–#17.

Expect ordered SQL migrations for the group PostgreSQL schema, constraints, RLS, and storage policies. Member 5 owns migration design and reviews model requirements with Members 3 and 4.

Use the dedicated group project. Keep secrets and private records out of migrations.

Files are named `<timestamp>_<description>.sql` and applied in order. Never edit an applied migration. Add a new file instead.

The group project was migrated through the Supabase SQL Editor, so it has no CLI migration history. Do not run `npx supabase db push` against it: the CLI would try to apply every file again. Run each new file once in the SQL Editor after its pull request is approved.

- `20261204000100_initial_schema.sql`: tables, constraints, indexes, and the profile trigger.
- `20261204000200_row_level_security.sql`: table privileges and owner-scoped policies.
- `20261204000300_profile_photo_storage.sql`: private `avatars` bucket and storage policies.
- `20261208000100_auth_sessions.sql`: server-side session table in the private schema.
- `20261220000100_plant_collection_awards.sql`: monthly plant awards.
- `20261222000100_profile_and_notification_persistence.sql`: saved profile details, preferences, and reminder identity.

**Implementation status** · Initial schema, RLS, and storage ready (#14)
