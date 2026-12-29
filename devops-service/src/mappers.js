// Pure functions: turn Jenkins / GitHub Actions API data into rows for the CI/CD tables.
export const STAGES = ['build', 'test', 'sonar', 'docker', 'deploy'];
// Checked in this order so a name like "Docker Build" or "Deploy Build" matches the more specific
// stage (docker/deploy) rather than the generic word "build".
const STAGE_PRIORITY = ['sonar', 'docker', 'deploy', 'test', 'build'];
export const stageKey = name => { const n = String(name || '').toLowerCase(); return STAGE_PRIORITY.find(s => n.includes(s)) || null; };
const iso = ms => (ms == null ? null : new Date(ms).toISOString());
const sec = ms => (ms == null ? null : Math.max(0, Math.round(ms / 1000)));
const firstLine = s => (s ? String(s).split('\n')[0].slice(0, 200) : null);

// ---------------------------------------------------------------- Jenkins
const J_STAGE = { SUCCESS: 'success', FAILED: 'failed', FAILURE: 'failed', UNSTABLE: 'failed', ABORTED: 'failed', IN_PROGRESS: 'running', PAUSED_PENDING_INPUT: 'running', NOT_EXECUTED: 'skipped' };

// build: item of /job/<name>/api/json builds[]; describe: /job/<name>/<n>/wfapi/describe;
// artifacts: parsed ci/meta.json, ci/test.json, ci/sonar.json, ci/docker.json, ci/deploy.json written by the Jenkinsfile.
export function mapJenkinsBuild({ build, describe, artifacts = {} }) {
  const building = !!build.building;
  const status = building ? 'running' : build.result === 'SUCCESS' ? 'success' : build.result === 'ABORTED' ? 'cancelled' : build.result ? 'failed' : 'queued';
  const meta = artifacts.meta || {};
  const started = build.timestamp ?? null;
  const duration = building ? null : (build.duration ?? null);
  const final = status === 'success' || status === 'failed' || status === 'cancelled';
  const run = {
    run_number: build.number, status, version: meta.version || null, trigger_type: 'push', branch: meta.branch || null, commit_sha: meta.sha || null,
    commit_message: firstLine(meta.message), author: meta.author || null, started_at: iso(started),
    finished_at: final && started != null && duration != null ? iso(started + duration) : null,
    duration_seconds: final ? sec(duration) : null, external_id: String(build.number), external_url: build.url || null, source: 'jenkins',
  };
  const byKey = {};
  for (const st of (describe && describe.stages) || []) { const k = stageKey(st.name); if (k && !byKey[k]) byKey[k] = st; }
  const ciOk = status === 'success';
  const stages = STAGES.map(stage => {
    const st = byKey[stage];
    if (!st) {
      // Deploy is a manual, tester-approved step the Jenkinsfile no longer runs: once CI finishes
      // successfully it waits here (pending) for a Tester review and a DevOps deploy, both driven
      // from the app. If CI itself failed, there is nothing to deploy, so it is skipped like the rest.
      const missingStatus = stage === 'deploy' ? (final ? (ciOk ? 'pending' : 'skipped') : 'pending') : (final ? 'skipped' : 'pending');
      return { stage, status: missingStatus, started_at: null, finished_at: null, duration_seconds: null, details: {} };
    }
    const s = J_STAGE[st.status] || 'pending';
    const timed = st.startTimeMillis && st.durationMillis != null && s !== 'running';
    const d = artifacts[stage];
    return {
      stage, status: s, started_at: st.startTimeMillis ? iso(st.startTimeMillis) : null,
      finished_at: timed ? iso(st.startTimeMillis + st.durationMillis) : null, duration_seconds: timed ? sec(st.durationMillis) : null,
      details: d && typeof d === 'object' ? d : {},
    };
  });
  // Deploy is never auto-recorded from Jenkins: a deployment row is only ever created by the
  // tester-approved, DevOps-triggered deploy flow (see deployApproval.js), even if some stage
  // reporting of "deploy" exists for other reasons.
  return { run, stages, deployment: null };
}

// ---------------------------------------------------------------- GitHub Actions
export function parseGithubRepo(url) {
  const m = String(url || '').trim().replace(/\/+$/, '').replace(/\.git$/, '').match(/^https?:\/\/(?:www\.)?github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/i);
  return m ? { owner: m[1], repo: m[2] } : null;
}
// The workflow prints  ::notice title=ci-details::{json}  in each job; GitHub exposes it as a check-run annotation.
export function parseDetails(annotations) {
  for (const a of annotations || []) {
    if (a && a.title === 'ci-details') { try { const o = JSON.parse(a.message); if (o && typeof o === 'object') return o; } catch { /* ignore */ } }
  }
  return null;
}
const G_EVENT = { push: 'push', schedule: 'schedule', workflow_dispatch: 'manual' };
function gJob(job) {
  if (job.status !== 'completed') return job.status === 'in_progress' ? 'running' : 'pending';
  return { success: 'success', skipped: 'skipped', neutral: 'skipped' }[job.conclusion] || 'failed';
}
// details: { build: {...}, test: {...}, ... } parsed from annotations
export function mapGithubRun({ run, jobs = [], details = {} }) {
  const completed = run.status === 'completed';
  const status = completed ? (run.conclusion === 'success' ? 'success' : run.conclusion === 'cancelled' ? 'cancelled' : 'failed')
    : run.status === 'in_progress' ? 'running' : 'queued';
  const started = run.run_started_at || run.created_at || null;
  const finished = completed ? run.updated_at || null : null;
  const duration = started && finished ? Math.max(0, Math.round((Date.parse(finished) - Date.parse(started)) / 1000)) : null;
  const msg = run.head_commit && run.head_commit.message;
  const mapped = {
    run_number: run.run_number, status, trigger_type: G_EVENT[run.event] || 'api', branch: run.head_branch || null,
    commit_sha: run.head_sha ? String(run.head_sha).slice(0, 7) : null, commit_message: firstLine(msg),
    author: (run.head_commit && run.head_commit.author && run.head_commit.author.name) || (run.actor && run.actor.login) || null,
    started_at: started, finished_at: finished, duration_seconds: duration, external_id: String(run.id), external_url: run.html_url || null, source: 'github_actions',
  };
  const byKey = {};
  for (const j of jobs) { const k = stageKey(j.name); if (k && !byKey[k]) byKey[k] = j; }
  const stages = STAGES.map(stage => {
    const j = byKey[stage];
    if (!j) {
      const note = stage === 'deploy' ? { note: 'Deploy runs in Jenkins (local staging); GitHub Actions covers build, test and the Docker image.' } : {};
      return { stage, status: completed ? 'skipped' : 'pending', started_at: null, finished_at: null, duration_seconds: null, details: note };
    }
    const s = gJob(j);
    const done = j.completed_at && j.started_at;
    return {
      stage, status: s, started_at: j.started_at || null, finished_at: done ? j.completed_at : null,
      duration_seconds: done ? Math.max(0, Math.round((Date.parse(j.completed_at) - Date.parse(j.started_at)) / 1000)) : null,
      details: details[stage] || {},
    };
  });
  return { run: mapped, stages, deployment: null };
}
