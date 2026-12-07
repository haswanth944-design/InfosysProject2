// Runs the real pipeline on this machine and records it in the CI/CD tab:
//   Build -> Test -> Sonar -> Docker -> Deploy (local staging container)
// Usage: node scripts/run-pipeline.js --project NEXUS [--pipeline "Local pipeline"] [--version 1.0.5]
// Needs: Docker Desktop running, and SUPABASE_SERVICE_ROLE_KEY in kafka-service/.env (server-side key, never committed).
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runPipeline } from './lib/pipeline.js';
import { createRestStore, loadEnv } from './lib/rest-store.js';
import { deployStaging, STAGING_URL } from './lib/deploy.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const get = k => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : undefined; };
const SAFE = /^[A-Za-z0-9][A-Za-z0-9._ -]{0,79}$/;

const env = loadEnv(fileURLToPath(new URL('../kafka-service/.env', import.meta.url)));
if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY. Fill in kafka-service/.env first.');
  process.exit(2);
}
const store = createRestStore({ url: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_ROLE_KEY });

const projectKey = get('project');
if (!projectKey) {
  const list = await store.listProjects();
  console.error('Usage: node scripts/run-pipeline.js --project <KEY> [--pipeline "Local pipeline"] [--version 1.0.5]\nProjects: ' + list.map(p => `${p.project_key} (${p.name})`).join(', '));
  process.exit(2);
}
const project = await store.findProject(projectKey);
if (!project) { console.error(`No project with key ${projectKey}.`); process.exit(2); }
const pipelineName = get('pipeline') || 'Local pipeline';
const version = get('version');
if (!SAFE.test(pipelineName) || (version && !SAFE.test(version))) { console.error('Pipeline name or version contains unsupported characters.'); process.exit(2); }

const git = a => { try { return execFileSync('git', a, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } };
const sha = git(['rev-parse', '--short', 'HEAD']) || 'unknown';
const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']) || null;
const commit = { message: git(['log', '-1', '--pretty=%s']) || null, author: git(['log', '-1', '--pretty=%an']) || null };

const sh = (cmd, a, extraEnv = {}) => {
  const r = spawnSync(cmd, a, { cwd: root, encoding: 'utf8', env: { ...process.env, ...extraEnv }, maxBuffer: 50 * 1024 * 1024, shell: false });
  const out = `${r.stdout || ''}${r.stderr || ''}`;
  return { ok: r.status === 0 && !r.error, out, error: r.error ? r.error.message : null };
};
const tail = s => s.split(/\r?\n/).filter(Boolean).slice(-12).join('\n').slice(-1500);

const executors = {
  async build({ version: v }) {
    const r = sh(process.execPath, ['scripts/build.js'], { APP_VERSION: v, GIT_SHA: sha });
    return r.ok ? { status: 'success', details: { version: v } } : { status: 'failed', details: { log_tail: tail(r.out || r.error || '') } };
  },
  async test() {
    const r = sh(process.execPath, ['--test', '--test-reporter=tap']);
    const n = k => { const m = r.out.match(new RegExp('^# ' + k + ' (\\d+)', 'm')); return m ? Number(m[1]) : null; };
    const passed = n('pass') ?? (r.out.match(/^ok /gm) || []).length, failed = n('fail') ?? (r.out.match(/^not ok /gm) || []).length;
    const details = { passed, failed, skipped: n('skipped') || 0 };
    if (!r.ok) details.log_tail = tail(r.out || r.error || '');
    return { status: r.ok ? 'success' : 'failed', details };
  },
  async sonar() { return { status: 'skipped', details: { note: 'SonarQube is not connected yet (added in Milestone 3, Stage 3).' } }; },
  async docker({ version: v }) {
    const image = `neuroforge-nexus:${v}`;
    const r = sh('docker', ['build', '-t', image, '--build-arg', `APP_VERSION=${v}`, '--build-arg', `GIT_SHA=${sha}`, '.']);
    return r.ok ? { status: 'success', details: { image } } : { status: 'failed', details: { image, log_tail: tail(r.out || r.error || '') } };
  },
  async deploy({ version: v }) {
    const run = (cmd, a, e = {}) => { const r = sh(cmd, a, e); if (!r.ok) throw new Error(tail(r.out || r.error || 'command failed')); return r.out; };
    const fetchJson = async url => { const r = await fetch(url, { cache: 'no-store' }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); };
    const res = await deployStaging({ version: v, run, fetchJson, sleep: ms => new Promise(r => setTimeout(r, ms)), log: m => console.log('  ' + m) });
    const ok = res.status === 'success';
    return {
      status: ok ? 'success' : 'failed',
      details: { environment: 'staging', url: STAGING_URL, ...(ok ? {} : { error: res.error, restoredTo: res.restoredTo || null }) },
      deployment: { environment: 'staging', image_tag: res.image, status: ok ? 'success' : 'failed', notes: ok ? null : res.error },
    };
  },
};

const result = await runPipeline({ store, executors, project, pipeline: { name: pipelineName, provider: 'jenkins' }, version, sha, branch, commit, log: m => console.log(m) });
console.log(`\nPipeline ${result.status.toUpperCase()}: build #${result.runNumber}, version ${result.version}`);
console.log(result.stages.map(s => `${s.stage}=${s.status}`).join('  '));
console.log('Open the CI/CD tab in the app to see it.');
process.exit(result.status === 'success' ? 0 : 1);
