import { mapJenkinsBuild } from './mappers.js';
import { persistRun, isFinal } from './persist.js';

export function jenkinsJobPath(job) {
  return String(job || '')
    .split('/')
    .map(s => s.trim())
    .filter(Boolean)
    .map(s => `job/${encodeURIComponent(s)}`)
    .join('/');
}

function normalizeQueueUrl(location, jenkinsUrl) {
  const root = jenkinsUrl.replace(/\/+$/, '');
  const loc = String(location || '').trim();
  if (!loc) return null;
  let target = loc;
  try {
    const l = new URL(loc, root + '/');
    const r = new URL(root);
    // Preserve path/query/hash against the configured JENKINS_URL origin (handles Docker internal hostnames)
    if (l.host !== r.host && l.pathname.startsWith('/queue/')) {
      target = `${r.origin}${l.pathname}`;
    } else {
      target = l.toString();
    }
  } catch {
    return null;
  }
  return `${target}${target.endsWith('/') ? '' : '/'}api/json`;
}

export async function syncJenkins({ store, pipeline, http, jenkinsUrl }) {
  const job = pipeline.external_ref;
  if (!job) return { synced: 0, note: 'pipeline has no Jenkins job name' };
  const root = String(jenkinsUrl || '').replace(/\/+$/, '');
  if (!root) return { synced: 0, note: 'JENKINS_URL is not configured' };
  const base = `${root}/${jenkinsJobPath(job)}`;
  const list = await http.json(`${base}/api/json?tree=builds[number,url,result,building,timestamp,duration]{0,15}`);
  const known = new Map((await store.listRuns(pipeline.id, 50)).map(r => [r.run_number, r]));
  let synced = 0;
  for (const build of [...(list.builds || [])].reverse()) {
    const prior = known.get(build.number);
    if (isFinal(prior)) continue;
    const isNew = !prior; // only true the first time we ever see this build number
    const describe = await http.json(`${base}/${build.number}/wfapi/describe`).catch(() => null);
    const artifacts = {};
    if (!build.building) {
      for (const name of ['meta', 'build', 'test', 'sonar', 'docker', 'deploy']) {
        artifacts[name] = await http.json(`${base}/${build.number}/artifact/ci/${name}.json`).catch(() => null);
      }
    }
    const mapped = mapJenkinsBuild({ build, describe, artifacts });
    // Attribute the build to whoever clicked Run, so a Developer's own pass/fail history can be
    // shown. Only attempted on a build we've never recorded before, and only once: the oldest
    // still-unclaimed "done" trigger request for this pipeline is assumed to be this build's
    // (Jenkins runs one build at a time here - disableConcurrentBuilds() in the Jenkinsfile).
    let trigger = null;
    if (isNew) { trigger = await store.nextUnlinkedTrigger(pipeline.id); if (trigger) mapped.run.triggered_by = trigger.requested_by; }
    const saved = await persistRun({ store, pipeline, mapped });
    if (isNew && trigger) await store.linkTrigger(trigger.id, saved.id);
    synced++;
  }
  return { synced };
}

// Triggers a Jenkins job for real, through Jenkins's own REST API (never from the browser).
// Jenkins answers 201 with a Location header pointing at a queue item; that item gets a build
// number once an executor picks it up, which can take a moment, so we poll briefly for it.
export async function triggerJenkinsBuild({ http, jenkinsUrl, job }) {
  const root = String(jenkinsUrl || '').replace(/\/+$/, '');
  if (!root) throw new Error('JENKINS_URL is not configured in devops-service/.env');
  const jobPath = jenkinsJobPath(job);
  if (!jobPath) throw new Error('Jenkins job name is empty');
  let crumbHeader = {};
  try {
    const crumb = await http.json(`${root}/crumbIssuer/api/json`);
    if (crumb && crumb.crumbRequestField) crumbHeader = { [crumb.crumbRequestField]: crumb.crumb };
  } catch { /* crumb issuer disabled or unreachable: Jenkins may still accept the request without one */ }

  const res = await http.raw(`${root}/${jobPath}/build`, { method: 'POST', extraHeaders: crumbHeader });
  if (res.status !== 201 && res.status !== 200) throw new Error(`Jenkins returned HTTP ${res.status} when triggering "${job}"`);
  const location = res.headers.get ? res.headers.get('location') : res.headers.location;
  const queueUrl = normalizeQueueUrl(location, root);
  if (!queueUrl) return { queued: true, buildNumber: null };

  for (let i = 0; i < 15; i++) {
    await new Promise(r => setTimeout(r, 1000));
    let q;
    try { q = await http.json(queueUrl); } catch { continue; }
    if (q.cancelled) throw new Error('Jenkins cancelled the queued build before it started');
    if (q.executable && q.executable.number) return { queued: true, buildNumber: q.executable.number };
  }
  return { queued: true, buildNumber: null }; // still in Jenkins's queue; the regular sync will record it once it starts
}
