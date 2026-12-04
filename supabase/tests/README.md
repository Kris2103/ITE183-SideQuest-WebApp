# Database regression tests

Members 3, 4, and 5 own the work for GitHub issues #8–#10, #11–#13, #14–#17.

Expect SQL tests for activity persistence and status changes (Member 3), goal and reward data integrity (Member 4), and schema, RLS, and isolation (Member 5).

Coordinate fixtures and schema assumptions before shared changes. Use synthetic records in an isolated test database.

Put pgTAP files in `database/` with the `.test.sql` suffix and run them with `npx supabase test db` against a local stack (`npx supabase start`, which requires Docker Desktop). Wrap each file in `begin` and `rollback`.

**Implementation status** · Owner isolation tests ready (#14)
