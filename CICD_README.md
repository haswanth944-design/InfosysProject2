# CI/CD (Milestone 3) - Stage 1: data model and screens

## What exists now
- `supabase/migrations/20261206100000_neuroforge_m3_cicd_foundation.sql`: tables `pipelines`, `pipeline_runs`, `pipeline_stage_runs`, `deployments`, `releases` with row-level security.
  The browser can only read runs, stages, deployments and releases; admin, the project's manager and DevOps members can create, edit and delete pipeline definitions.
  Real runs will be written by a server-side service (later stages), never by the browser.
- New **CI/CD** tab in every project: Overview (builds today, success rate, average deployment time, 5 stages, builds-per-day chart, latest builds), Pipelines (create/edit/delete, run history), Builds, Deployments, Releases, and a run screen with the five-stage graph, test results, SonarQube quality gate, Docker image and target environment.
- Role dashboards also show builds today, pipeline success rate, average deployment time and build stages, counted from the database.
- Every number is calculated from the tables. Nothing is hardcoded.

## Run it
1. Supabase SQL editor: run the migration above.
2. Reload the app, open a project, click **CI/CD**. It is empty until pipelines report runs.
3. Optional, to preview the screens: `supabase/dev/sample_cicd_data.sql` (edit the project key at the top) adds clearly labelled sample rows (`source = 'sample'`, shown with a banner). Remove them with `supabase/dev/remove_sample_cicd_data.sql`.

## Plan for the next stages
2. App Dockerfile and a local staging container (the Deploy target).
3. Jenkins and SonarQube in Docker, a Jenkinsfile with Build, Test, Sonar, Docker, Deploy, and a server-side service that reads Jenkins and writes runs into these tables.
4. GitHub Actions workflow and its reporting.
5. Release history and rollback (a rollback request the server-side service carries out).
6. Test results screen, the 8 demo screenshots, and the presentation.
