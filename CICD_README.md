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

## Stage 3: Jenkins, SonarQube, GitHub Actions, rollback - COMPLETE (code; not run in this environment)

### 1. Start Jenkins and SonarQube
```
docker compose -f docker-compose.cicd.yml up -d
```
Needs about 6-8 GB of free Docker memory (on top of the Kafka stack). Then:
- **Jenkins** http://localhost:8082 - first run shows an initial admin password; find it with
  `docker exec nexus-jenkins cat /var/jenkins_home/secrets/initialAdminPassword`. Install the suggested plugins, create an admin user.
  Create a **Pipeline** job, point it at this repository, and it will use the `Jenkinsfile` at the repo root automatically.
  Give the job the same name as your pipeline's "Jenkins job name or workflow file" field in the app (see step 4).
- **SonarQube** http://localhost:9000 - see `devops-service/SONARQUBE.md` for the one-time setup (token, and linking it to Jenkins).
- Docker-in-Jenkins: the compose file mounts the host's Docker socket, and `jenkins/Dockerfile` builds a Jenkins image that also contains Node.js 20, the Docker command-line client and the SonarScanner (the stock Jenkins image has none of them). After pulling this version, rebuild once: `docker compose -f docker-compose.cicd.yml up -d --build jenkins` (your Jenkins settings and jobs are kept in a volume).

### 2. GitHub Actions
Already in the repo at `.github/workflows/ci.yml` - it runs on every push to `main` (Build, Test, Docker image, using GitHub's own runners). It cannot deploy to your local staging container, so Deploy stays in Jenkins.

### 3. devops-service (reads Jenkins + GitHub, writes the CI/CD tables, carries out rollbacks)
```
cd devops-service
copy .env.example .env      # fill in JENKINS_TOKEN (Jenkins -> your user -> Security -> API Token) and, optionally, GITHUB_TOKEN
npm install
npm start
```
It polls Jenkins and GitHub Actions, maps their runs into `pipelines` / `pipeline_runs` / `pipeline_stage_runs` / `deployments` / `releases`, and checks for rollback requests every few seconds. It shares the Supabase key with `kafka-service/.env` if you don't set it again here.

### 4. Register the two pipelines in the app
CI/CD tab -> Pipelines -> New pipeline:
- **Jenkins**: provider "Jenkins", "Jenkins job name or workflow file" = the exact Jenkins job name.
- **GitHub Actions**: provider "GitHub Actions", repository URL = this repo, "Jenkins job name or workflow file" = `ci.yml`.

### 5. Release History and Rollback
Every successful Deploy stage (Jenkins) creates a deployment and a release automatically - nothing extra to do.
On the **Releases** view, admin / the project manager / DevOps members see a **Roll back to this** button next to any successful version. Clicking it asks for a reason and inserts a `rollback_requests` row (the browser cannot do anything else to it: it cannot mark it done, and only one rollback can be pending per project/environment). `devops-service` picks it up within a few seconds, redeploys that version to staging, marks the old deployment and release as `rolled_back`, and the request as `done` or `failed`.

### 6. Test results, eight demo screenshots
The build detail screen already shows all of this for any build - open it from Builds / Pipelines / Overview:
1. **Build tracking dashboard** - CI/CD -> Builds.
2. **Pipeline execution screen** - CI/CD -> Pipelines -> Runs, or a build's detail screen.
3. **Jenkins integration details** - open a Jenkins-sourced build; its detail screen, "source: jenkins", and the Jenkins console/stage view for the same build number.
4. **GitHub Actions workflow details** - open a GitHub-sourced build; "source: github_actions", and the Actions tab on GitHub for the same run.
5. **Test results screen** - a build's detail screen, "Test results" tile (passed / failed / skipped).
6. **Deployment status screen** - CI/CD -> Deployments.
7. **Rollback capability** - CI/CD -> Releases -> Roll back to this, then the Rollback requests table showing it go to `done`.
8. **Pipeline success rate** - CI/CD -> Overview, top tile.

### What is real vs. what is still manual
- Real, written by code: all CI/CD data (pipelines/runs/stages/deployments/releases/rollbacks), the Jenkinsfile, the GitHub Actions workflow, the devops-service sync and rollback logic, the local staging deploy with automatic restore. 68 unit tests cover the logic (mappers, persistence, rollback, deploy, pipeline runner, UI rendering) with mocked Jenkins/GitHub/Docker/Supabase.
- **Not run in this environment** (no Docker/Jenkins/GitHub Actions access here): the actual Jenkins job, the actual GitHub Actions run, the actual SonarQube scan, and devops-service's real sync against them. Please run steps 1-4 above and tell me what you see - I'll fix anything that doesn't match.
- Sonar stage: records a real quality gate once SonarQube + the Jenkins plugin are configured (`devops-service/SONARQUBE.md`); until then it is recorded as `skipped` with a note, never faked as passing.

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

## Stage 4: the human-gated release flow (Run / Tester review / DevOps deploy)

This replaces automatic deploy with the workflow you sketched: **Developer clicks Run → Jenkins runs Build, Test, Sonar (now a real gate), Docker → a Tester marks Passed or Not Passed → if Passed, a DevOps Engineer clicks Deploy.**

What changed from Stage 3:
- **Sonar now actually gates the pipeline.** `waitForQualityGate` aborts the Jenkins job if the gate isn't OK, so Docker (and everything after it) never runs on a failing build.
- **The Jenkinsfile no longer has a Deploy stage.** Once Build/Test/Sonar/Docker succeed, the build sits with its **deploy** stage `pending`, waiting for a human decision.
- **"Run" button** on each Jenkins pipeline (Pipelines tab), visible to Developers and managers. It inserts a request; `devops-service` picks it up and triggers the real Jenkins job through Jenkins's own REST API — nothing in the browser ever talks to Jenkins directly.
- **Tester review**, on the build's detail screen, once CI succeeds: Testers (and managers) see **Passed** / **Not Passed** buttons. Not Passed requires a short comment, fails the run and the deploy stage immediately (a database trigger, instant, no service needed), and that comment is what the Developer sees as the error. Passed clears the build but deploys nothing by itself.
- **DevOps deploy**, same screen, once a build is Passed: DevOps Engineers (and managers) see a **Deploy to staging** button. It inserts a request; `devops-service` carries out the actual deploy (the same `deployStaging()` used for rollback) and only then records the deployment and release.
- Everyone else (and anyone before their turn) sees the current state — "Awaiting Tester review", "Awaiting a DevOps engineer", or the rejection comment — but has no buttons. Visibility is open to any project member; only the action is gated.

New database objects (`supabase/migrations/20261212100000_neuroforge_m3_release_gate.sql`, applied): `run_trigger_requests`, `run_reviews` (with a trigger that applies the verdict immediately), `deploy_requests`, and a `version` column on `pipeline_runs`. The browser can only insert into these three request tables and never update them; only `devops-service`, using the service-role key, resolves them.

Tested: 103 unit tests across the app, `kafka-service` and `devops-service` (mocked Jenkins/HTTP/Supabase). A live dry run against your actual Supabase project, inside a transaction forced to roll back, confirmed every path: a Developer could trigger a run and not a duplicate; a stranger and a Developer were blocked from reviewing; a short rejection comment was rejected by the database itself; a Tester's Passed review left the deploy stage `pending` with the verdict recorded; DevOps could then request a deploy, but not a second one, and not before a review, and not after a rejection; a Not Passed review immediately failed the run and the stage with the comment attached. All test data was rolled back — your real data is untouched.

**Not yet run for real:** an actual Jenkins job triggered through this flow, an actual Tester click, and an actual DevOps deploy against your live Docker. Please run the demo script below and tell me what you see.

### Demo script for your 8 screenshots
1. **Board/Pipelines:** Developer account, click **Run** on the Jenkins pipeline.
2. Watch Jenkins (`localhost:8082`) run Build → Test → Sonar → Docker. If you want to see the gate work, make Sonar fail once (e.g. lower the quality gate threshold) and confirm Docker never runs and the build shows failed, deploy shows skipped.
3. Once it succeeds, open the build in the app (CI/CD → Builds). It shows "Awaiting Tester review."
4. Switch to a Tester account: click **Not Passed** with a comment once (see it fail the build and the comment appear), then trigger Run again, let it pass CI, and this time click **Passed**.
5. Switch to a DevOps account: click **Deploy to staging**. Confirm `localhost:8081` now serves that version, and the build shows "Deployed to staging."
6. CI/CD → Releases now has an entry; try **Roll back to this** on an older one.

## Developer build history (who clicked Run, and how it went)
Every build started from the app's **Run** button is attributed to the Developer who clicked it (`pipeline_runs.triggered_by`). The `devops-service` links the oldest unclaimed Run request on a pipeline to the next new Jenkins build it sees; Jenkins runs one build at a time here (`disableConcurrentBuilds()`), so this ordering is reliable.
- **Developer dashboard:** four extra tiles — *My builds*, *My passed*, *My failed*, *My success rate* (finished builds only; running ones don't count against you).
- **CI/CD → Builds:** a **Triggered by** filter (All developers / each team member / "Not started from the app") that narrows both the tiles and the table, so a PM or admin can see any developer's history.
- Builds that weren't started from the app (a `git push` picked up by Jenkins, or a manual click inside Jenkins itself, or any GitHub Actions run) have no attribution and appear under "Not started from the app". GitHub Actions runs keep the Git commit author's name on the build instead.
- Migration: `supabase/migrations/20261212150000_neuroforge_m3_build_attribution.sql` (already applied to your Supabase project).


## Connecting Jenkins and SonarQube (checklist, in order)
Both already running? Then:

**A. Rebuild Jenkins once** (adds Node.js, Docker CLI, SonarScanner): `docker compose -f docker-compose.cicd.yml up -d --build jenkins`. Check: `docker exec nexus-jenkins node -v` and `docker exec nexus-jenkins docker version` both print versions.

**B. SonarQube** (http://localhost:9000)
1. Log in `admin` / `admin`, set a new password.
2. Top right avatar -> My Account -> Security -> **Generate Tokens** (type: User token). Copy it now; it is shown once.
3. Administration -> Configuration -> **Webhooks** -> Create: name `jenkins`, URL `http://jenkins:8080/sonarqube-webhook/` (`jenkins` is the compose service name; without this webhook the Jenkins "waitForQualityGate" step just waits until it times out).

**C. Jenkins** (http://localhost:8082)
1. Manage Jenkins -> Plugins: make sure **SonarQube Scanner**, **Pipeline: Stage View** and **Git** are installed (the rebuilt image adds them).
2. Manage Jenkins -> Credentials -> System -> Global -> Add credentials: kind **Secret text**, secret = the Sonar token, ID `sonar-token`.
3. Manage Jenkins -> System -> **SonarQube servers** -> Add: name exactly `local-sonarqube`, URL `http://sonarqube:9000`, server authentication token = `sonar-token`. Save.
4. New Item -> name e.g. `nexus-ci` -> **Pipeline** -> Pipeline script from SCM -> Git -> your repository URL, branch `*/main`, script path `Jenkinsfile`. Save. (The latest `Jenkinsfile` must already be pushed to GitHub.)
5. Your user (top right) -> Security -> **API Token** -> Add new token. Copy it.

**D. devops-service**: in `devops-service/.env` set `JENKINS_URL=http://localhost:8082`, `JENKINS_USER=<your Jenkins user>`, `JENKINS_TOKEN=<the API token>`; then `npm start` there.

**E. The app**: CI/CD -> Pipelines -> New pipeline: provider **Jenkins**, "Jenkins job name or workflow file" = `nexus-ci` (exactly the Jenkins job name). A **Run** button now appears for Developers.

**If the Sonar stage fails:** that is the gate doing its job. Open the build's SonarQube link (or http://localhost:9000, project `neuroforge-nexus`) to see which condition failed. Coverage is excluded on purpose, because there is no coverage report; if another condition fails you can fix the code or loosen the gate under Quality Gates.


## The Run button: what it does and what must be running
Click **Run** on a pipeline (Developers and managers). Next to the button you see what is happening: *requested -> starting -> started*, or *failed* with the reason.
- **Jenkins pipeline:** devops-service calls Jenkins and starts the job named in the pipeline ("Jenkins job name"). Needs `JENKINS_URL`, `JENKINS_USER`, `JENKINS_TOKEN` in `devops-service/.env`.
- **GitHub Actions pipeline:** devops-service starts the workflow named in the pipeline ("workflow file", e.g. `ci.yml`) on the pipeline's branch. Needs `GITHUB_TOKEN` in `devops-service/.env` (classic token, scope `workflow`), and the workflow file must contain `on: workflow_dispatch:` and exist in that repository.
- **devops-service must be running** (`cd devops-service`, `npm start`). If it is not, Run is greyed out and the card says so.
- The new run then appears under **Runs** within a few seconds (Jenkins) or about 10 seconds (GitHub, which is checked every 10 s for 3 minutes after a Run).
- Migration `20261214100000_neuroforge_m3_run_any_provider.sql` (already applied to your Supabase project) lets Run work for GitHub pipelines too.
