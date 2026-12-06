# NeuroForge Nexus

Role-based sign-in (Admin, Project Manager, Developer, Tester, DevOps Engineer) on Supabase Auth + PostgreSQL.

## Run (no build step, no native binaries)
1. Settings live in `.env` (SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY). Use only the publishable key. Never put the service_role key or an SMTP password here.
2. `npm start` (or `npm run dev`). It writes `src/config.js` from `.env`, then serves http://localhost:5173
3. Alternative: run `npm run config` once, then use VS Code Live Server on index.html, or `python -m http.server 5173`.

Needs internet (Supabase library and icons load from a CDN). SMTP for the emailed codes is configured in the Supabase dashboard, not in this project.

## Supabase dashboard (one time)
- Authentication > Providers: Email enabled, Confirm email ON.
- Authentication > Emails: in the Confirm signup, Magic Link and Reset Password templates, show the code with `{{ .Token }}` instead of a link.
- Authentication > SMTP: set your own SMTP server (the built-in sender is heavily rate limited).
- Sign up once in the app, then run in the SQL editor to make yourself the first admin:
  `update public.profiles set role='admin', account_status='active' where email='YOUR_EMAIL';`

## How access works
- Sign up creates a pending profile; a requested role is only a request. Admins approve users on the Admin dashboard.
- Sign in checks password, verifies the account is active and matches the chosen role, then emails a 6-digit code.
- Roles live in `public.profiles`; row-level security blocks users from changing their own role. Dashboard routes are also checked in the browser, but the database is the real enforcement.

## OTP length
`OTP_LENGTH` in `.env` must equal Supabase > Authentication > Sign In / Providers > Email > Email OTP Length (currently 8). Change both together, then run `npm start`.

## Milestone 2 - Stage 1 (core fixes)
Run `supabase/migrations/20261205120000_neuroforge_m2_stage1_core_fixes.sql` once in the Supabase SQL editor (safe to re-run). Then `npm start` as usual; `.env` and `src/config.js` are unchanged.

What changed:
- Completing a sprint now stores its committed scope (points and tasks, completed, carried over), so progress, velocity and burndown stay correct after unfinished tasks return to the backlog.
- Tasks in a completed sprint are locked (status, story points, sprint) in the database and in the UI; editing one no longer silently moves it to the backlog.
- The board no longer keeps a stale sprint filter when you open another project.
- Board: task-count tiles (total, pending, to do, in progress, completed, progress), a My tasks / assignee filter, and a multi-line task description.
- Analytics: completed sprints, last and average velocity, to do / in progress / completed task counts.
- Role dashboards: active and completed sprints, to do / in progress / completed tasks, average velocity and active sprint progress, all counted from the database.

Without the migration the app still runs; completed sprints fall back to live task data and the locks apply in the UI only.

## Milestone 2 - Kafka event layer
See `KAFKA_README.md` (Docker Kafka, relay + consumer in `kafka-service/`, migration `20261205130000_neuroforge_m2_kafka_events.sql`, new **Kafka** tab in each project).

## Milestone 3 - CI/CD
See `CICD_README.md` (Stage 1: pipeline tables, CI/CD tab, dashboard metrics; migration `20261206100000_neuroforge_m3_cicd_foundation.sql`).
