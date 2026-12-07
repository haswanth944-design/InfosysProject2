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
3. Jenkins and SonarQube in Docker, a Jenkinsfile with Build, Test, Sonar, Docker, Deploy, and a server-side service that reads Jenkins and writes runs into these tables.
4. GitHub Actions workflow and its reporting.
5. Release history and rollback (a rollback request the server-side service carries out).
6. Test results screen, the 8 demo screenshots, and the presentation.

## Stage 2: build, test, Docker image and local staging deploy
These are the real commands the Jenkins and GitHub Actions stages will run.

| Stage | Command | What it does |
|---|---|---|
| Build | `npm run build` | Generates `src/config.js` from `.env`, syntax-checks every source file, writes `dist/` and `dist/version.json` |
| Test | `npm test` | Runs all unit tests (app logic, CI/CD metrics, deploy logic, Kafka service) |
| Docker | `docker build -t neuroforge-nexus:1.0.1 --build-arg APP_VERSION=1.0.1 --build-arg GIT_SHA=abc1234 .` | Packages the app into an nginx image |
| Deploy | `node scripts/deploy-staging.js --version 1.0.1` | Starts the image as the `nexus-staging` container on http://localhost:8081 and checks that `/version.json` reports that version |

- If the new version does not become healthy, the previous image is put back automatically.
- **Rollback** is the same command with an older version: `node scripts/deploy-staging.js --version 1.0.0` (the older image must still exist locally).
- The last line printed is `DEPLOY_RESULT {...}` (status, version, previous version, seconds) so Jenkins can read the outcome.
- The app image contains only the public `.env` values (Supabase URL and publishable key). `kafka-service` and secrets are excluded by `.dockerignore`.
- Ports: app dev server 5173, staging 8081, Kafka UI 8080, Kafka 29092.

Try it (Docker Desktop running):
```
npm test
npm run build
docker build -t neuroforge-nexus:1.0.1 --build-arg APP_VERSION=1.0.1 .
node scripts/deploy-staging.js --version 1.0.1
```
Then open http://localhost:8081. Check with `docker ps` that `nexus-staging` is healthy.

Status: the tests above pass; the Docker build and the live container have not been run yet.

### One command that runs the whole pipeline and records it in the CI/CD tab
```
node scripts/run-pipeline.js --project NEXUS
```
(`NEXUS` is your project key.) It runs Build, Test, Sonar, Docker and Deploy for real and writes the run, each stage, the deployment and the release into the CI/CD tables, so the **Builds**, **Pipelines**, **Deployments** and **Releases** views show real data.
- Needs Docker Desktop running and `SUPABASE_SERVICE_ROLE_KEY` in `kafka-service/.env` (the same secret key as for Kafka; it stays on your PC and is git-ignored).
- Options: `--pipeline "Local pipeline"` (name shown in the app), `--version 1.0.7` (default `1.0.<build number>`).
- Sonar is recorded as **skipped** until SonarQube is connected (Stage 3). If a stage fails, the later stages are marked skipped and nothing is deployed.
- These runs are labelled `source: manual` in the app. Runs from Jenkins and GitHub Actions will be labelled with their own source.
- Tested here with a stand-in database and Docker, not with your real Supabase project or Docker.
