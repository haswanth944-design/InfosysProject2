import { mapGithubRun, parseGithubRepo, parseDetails, stageKey } from './mappers.js';
import { persistRun, isFinal } from './persist.js';

export async function ensureGithubWorkflow({ http, pipeline, token }) {
  const repo = parseGithubRepo(pipeline.repo_url);
  if (!repo) throw new Error('This pipeline has no valid GitHub repository URL.');
  if (!token) throw new Error('GITHUB_TOKEN is not set in devops-service/.env, so the missing workflow cannot be created automatically.');
  const branch = pipeline.branch || 'main';
  const file = pipeline.external_ref || 'ci.yml';
  const workflowPath = file.startsWith('.github/workflows/') ? file : `.github/workflows/${file}`;
  const existingRes = await http.raw(`https://api.github.com/repos/${repo.owner}/${repo.repo}/contents/${workflowPath}?ref=${encodeURIComponent(branch)}`, {
    extraHeaders: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
  });
  if (existingRes.status === 200 && existingRes.text) {
    try {
      const existing = JSON.parse(existingRes.text);
      if (existing.type === 'file') return { created: false, branch, workflow: file };
    } catch {}
  }
  const workflow = `name: NeuroForge Nexus CI

on:
  push:
    branches: [${branch}]
  workflow_dispatch:

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - name: Install dependencies
        run: npm install --legacy-peer-deps --no-audit --no-fund
      - name: Build
        run: npm run build
`;
  const res = await http.raw(`https://api.github.com/repos/${repo.owner}/${repo.repo}/contents/${workflowPath}`, {
    method: 'PUT',
    extraHeaders: { Accept: 'application/vnd.github+json', 'Content-Type': 'application/json', 'X-GitHub-Api-Version': '2022-11-28' },
    body: JSON.stringify({ message: `chore: add ${workflowPath}`, content: Buffer.from(workflow).toString('base64'), branch }),
  });
  if (res.status === 201) return { created: true, branch, workflow: file };
  if (res.status === 403) throw new Error('GitHub rejected automatic workflow creation. The token needs "Contents: write" and "Actions: write" permissions plus access to this repository.');
  if (res.status === 404) throw new Error(`GitHub could not find or create workflow "${workflowPath}" in ${repo.owner}/${repo.repo}. Check the repository URL, branch "${branch}", and token access.`);
  if (res.status === 422) throw new Error(`GitHub refused to create "${workflowPath}" on branch "${branch}".`);
  throw new Error(`GitHub returned HTTP ${res.status} while creating the workflow.`);
}

export async function syncGithub({ store, pipeline, http, token }) {
  const repo = parseGithubRepo(pipeline.repo_url);
  if (!repo) return { synced: 0, note: 'pipeline has no GitHub repository URL' };
  if (!/\.(ya?ml)$/i.test(pipeline.external_ref || '') && store.updatePipeline) {
    pipeline.external_ref = 'ci.yml';
    await store.updatePipeline(pipeline.id, { external_ref: 'ci.yml' });
  }
  const base = `https://api.github.com/repos/${repo.owner}/${repo.repo}`;
  const wf = encodeURIComponent(pipeline.external_ref || 'ci.yml');
  const workflowFile = pipeline.external_ref || 'ci.yml';
  try {
    const catalog = await http.json(`${base}/actions/workflows?per_page=100`);
    const workflows = catalog.workflows || [];
    if (!workflows.some(w => w.path && w.path.replace(/^\.github\/workflows\//, '') === workflowFile.replace(/^\.github\/workflows\//, ''))) {
      const created = await ensureGithubWorkflow({ http, pipeline, token });
      return { synced: 0, note: `created workflow "${workflowFile}" on branch "${created.branch}"`, createdWorkflow: true };
    }
  } catch (e) {
    if (/HTTP 404|HTTP 401|HTTP 403/.test(String(e.message || e))) throw e;
  }
  const list = await http.json(`${base}/actions/workflows/${wf}/runs?per_page=15`);
  const known = new Map((await store.listRuns(pipeline.id, 50)).map(r => [r.run_number, r]));
  let synced = 0;
  for (const run of [...(list.workflow_runs || [])].reverse()) {
    if (isFinal(known.get(run.run_number))) continue;
    const jobs = ((await http.json(`${base}/actions/runs/${run.id}/jobs?per_page=30`)).jobs) || [];
    const details = {};
    if (run.status === 'completed') {
      for (const j of jobs) {
        const k = stageKey(j.name);
        if (!k) continue;
        const d = parseDetails(await http.json(`${base}/check-runs/${j.id}/annotations`).catch(() => []));
        if (d) details[k] = d;
      }
    }
    await persistRun({ store, pipeline, mapped: mapGithubRun({ run, jobs, details }) });
    synced++;
  }
  return { synced };
}

// Starts the workflow for real (GitHub "workflow_dispatch"). GitHub only lets a signed-in token do this,
// even for a public repository, so GITHUB_TOKEN is required here. Throws a plain-language reason on failure.
export async function dispatchWorkflow({ http, pipeline, token }) {
  const repo = parseGithubRepo(pipeline.repo_url);
  if (!repo) throw new Error('This pipeline has no valid GitHub repository URL (expected https://github.com/owner/repo).');
  if (!token) throw new Error('GITHUB_TOKEN is not set in devops-service/.env. GitHub only lets a token start a workflow (create one with the "workflow" permission, then restart devops-service).');
  const file = pipeline.external_ref || 'ci.yml';
  const ref = pipeline.branch || 'main';
  const res = await http.raw(`https://api.github.com/repos/${repo.owner}/${repo.repo}/actions/workflows/${encodeURIComponent(file)}/dispatches`, {
    method: 'POST',
    extraHeaders: { Accept: 'application/vnd.github+json', 'Content-Type': 'application/json', 'X-GitHub-Api-Version': '2022-11-28' },
    body: JSON.stringify({ ref }),
  });
  if (res.status === 204) return { dispatched: true, ref, workflow: file };
  if (res.status === 404) throw new Error(`GitHub could not find workflow "${file}" in ${repo.owner}/${repo.repo}. Check the workflow file name, that the repository has it on branch "${ref}", and that the token can access this repository.`);
  if (res.status === 422) throw new Error(`GitHub refused to start "${file}": the workflow must contain "on: workflow_dispatch", and branch "${ref}" must exist.`);
  if (res.status === 401 || res.status === 403) throw new Error('GitHub rejected the token. It needs the "workflow" permission and access to this repository.');
  throw new Error(`GitHub returned HTTP ${res.status} when starting the workflow.`);
}
