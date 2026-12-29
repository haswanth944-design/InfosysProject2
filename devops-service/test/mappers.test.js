import test from 'node:test';
import assert from 'node:assert/strict';
import { mapJenkinsBuild, mapGithubRun, parseGithubRepo, parseDetails, stageKey } from '../src/mappers.js';

test('stageKey matches stage names case-insensitively', () => {
  assert.equal(stageKey('Build'), 'build'); assert.equal(stageKey('SonarQube Analysis'), 'sonar'); assert.equal(stageKey('Docker Image'), 'docker'); assert.equal(stageKey('nope'), null);
});

test('Jenkins: a successful build maps run, five stages, version, and NEVER auto-creates a deployment', () => {
  const build = { number: 7, building: false, result: 'SUCCESS', timestamp: 1000000, duration: 300000, url: 'http://j/7' };
  // Even if Jenkins itself still reports an explicit (legacy) Deploy stage as SUCCESS, deploy is
  // never auto-recorded as a deployment: only the tester-approved DevOps flow creates one.
  const describe = { stages: [
    { name: 'Build', status: 'SUCCESS', startTimeMillis: 1000000, durationMillis: 40000 },
    { name: 'Test', status: 'SUCCESS', startTimeMillis: 1040000, durationMillis: 60000 },
    { name: 'Sonar', status: 'SUCCESS', startTimeMillis: 1100000, durationMillis: 50000 },
    { name: 'Docker Build', status: 'SUCCESS', startTimeMillis: 1150000, durationMillis: 80000 },
    { name: 'Deploy', status: 'SUCCESS', startTimeMillis: 1230000, durationMillis: 70000 } ] };
  const artifacts = { meta: { branch: 'main', sha: 'abcdef1', message: 'fix: x\nmore', author: 'dev', version: '1.0.7' },
    test: { passed: 40, failed: 0 }, sonar: { quality_gate: 'OK', coverage: 82 }, docker: { image: 'nexus:1.0.7' } };
  const { run, stages, deployment } = mapJenkinsBuild({ build, describe, artifacts });
  assert.equal(run.status, 'success'); assert.equal(run.version, '1.0.7'); assert.equal(run.commit_message, 'fix: x'); assert.equal(run.duration_seconds, 300);
  assert.deepEqual(stages.map(s => s.stage), ['build', 'test', 'sonar', 'docker', 'deploy']);
  assert.deepEqual(stages.map(s => s.status), ['success', 'success', 'success', 'success', 'success']);
  assert.equal(stages[1].details.passed, 40); assert.equal(stages[3].details.image, 'nexus:1.0.7');
  assert.equal(deployment, null);
});
test('Jenkins: the new Jenkinsfile has no Deploy stage - CI success leaves deploy pending for the app to gate', () => {
  const build = { number: 10, building: false, result: 'SUCCESS', timestamp: 1000000, duration: 200000 };
  const describe = { stages: [
    { name: 'Build', status: 'SUCCESS', startTimeMillis: 1000000, durationMillis: 40000 },
    { name: 'Test', status: 'SUCCESS', startTimeMillis: 1040000, durationMillis: 60000 },
    { name: 'Sonar', status: 'SUCCESS', startTimeMillis: 1100000, durationMillis: 50000 },
    { name: 'Docker', status: 'SUCCESS', startTimeMillis: 1150000, durationMillis: 50000 } ] };
  const { stages, deployment } = mapJenkinsBuild({ build, describe, artifacts: { meta: { version: '1.0.10' } } });
  assert.equal(stages.find(s => s.stage === 'deploy').status, 'pending');
  assert.equal(deployment, null);
});
test('Jenkins: a failed CI run (no Deploy stage reported) marks deploy skipped, not pending', () => {
  const build = { number: 11, building: false, result: 'FAILURE', timestamp: 1000000, duration: 100000 };
  const describe = { stages: [
    { name: 'Build', status: 'SUCCESS', startTimeMillis: 1000000, durationMillis: 40000 },
    { name: 'Test', status: 'FAILED', startTimeMillis: 1040000, durationMillis: 50000 } ] };
  const { stages } = mapJenkinsBuild({ build, describe, artifacts: {} });
  assert.equal(stages.find(s => s.stage === 'deploy').status, 'skipped');
});
test('Jenkins: a failed test stage marks later stages skipped, no deployment', () => {
  const build = { number: 8, building: false, result: 'FAILURE', timestamp: 1000000, duration: 90000 };
  const describe = { stages: [
    { name: 'Build', status: 'SUCCESS', startTimeMillis: 1000000, durationMillis: 40000 },
    { name: 'Test', status: 'FAILED', startTimeMillis: 1040000, durationMillis: 50000 } ] };
  const { run, stages, deployment } = mapJenkinsBuild({ build, describe, artifacts: { meta: {}, test: { passed: 10, failed: 2 } } });
  assert.equal(run.status, 'failed');
  assert.deepEqual(stages.map(s => s.status), ['success', 'failed', 'skipped', 'skipped', 'skipped']);
  assert.equal(deployment, null);
});
test('Jenkins: a running build has no finished_at/duration and pending stages', () => {
  const { run, stages } = mapJenkinsBuild({ build: { number: 9, building: true, timestamp: 1000000 }, describe: { stages: [{ name: 'Build', status: 'IN_PROGRESS', startTimeMillis: 1000000 }] }, artifacts: {} });
  assert.equal(run.status, 'running'); assert.equal(run.finished_at, null); assert.equal(run.duration_seconds, null);
  assert.equal(stages[0].status, 'running'); assert.equal(stages[1].status, 'pending');
});

test('GitHub: repo URL parsing handles .git suffix and trailing slash', () => {
  assert.deepEqual(parseGithubRepo('https://github.com/haswanth944-design/InfosysProject2.git'), { owner: 'haswanth944-design', repo: 'InfosysProject2' });
  assert.deepEqual(parseGithubRepo('https://github.com/a/b/'), { owner: 'a', repo: 'b' });
  assert.deepEqual(parseGithubRepo('https://www.github.com/a/b.git/'), { owner: 'a', repo: 'b' });
  assert.equal(parseGithubRepo('not a url'), null);
});
test('GitHub: ci-details annotation is parsed, others ignored', () => {
  assert.deepEqual(parseDetails([{ title: 'other', message: '{}' }, { title: 'ci-details', message: '{"passed":5}' }]), { passed: 5 });
  assert.equal(parseDetails([{ title: 'ci-details', message: 'not json' }]), null);
  assert.equal(parseDetails([]), null);
});
test('GitHub: a completed run maps status, duration and per-job stages; deploy is marked as Jenkins\u2019 job when absent', () => {
  const run = { run_number: 12, status: 'completed', conclusion: 'success', event: 'push', head_branch: 'main', head_sha: 'abcdef1234',
    head_commit: { message: 'feat: y', author: { name: 'dev' } }, run_started_at: '2026-01-01T00:00:00Z', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:05:00Z', html_url: 'http://gh/run/12' };
  const jobs = [
    { name: 'Build', status: 'completed', conclusion: 'success', started_at: '2026-01-01T00:00:00Z', completed_at: '2026-01-01T00:01:00Z' },
    { name: 'Test', status: 'completed', conclusion: 'success', started_at: '2026-01-01T00:01:00Z', completed_at: '2026-01-01T00:03:00Z' } ];
  const { run: mapped, stages } = mapGithubRun({ run, jobs, details: { test: { passed: 12 } } });
  assert.equal(mapped.status, 'success'); assert.equal(mapped.duration_seconds, 300); assert.equal(mapped.commit_sha, 'abcdef1'); assert.equal(mapped.source, 'github_actions');
  assert.equal(stages[0].status, 'success'); assert.equal(stages[0].duration_seconds, 60); assert.equal(stages[1].details.passed, 12);
  assert.equal(stages[4].status, 'skipped'); assert.match(stages[4].details.note, /Jenkins/);
});
test('GitHub: an in-progress run reports running/pending and no stage durations yet', () => {
  const { run, stages } = mapGithubRun({ run: { run_number: 13, status: 'in_progress', event: 'push', created_at: '2026-01-01T00:00:00Z' },
    jobs: [{ name: 'Build', status: 'in_progress', started_at: '2026-01-01T00:00:00Z' }] });
  assert.equal(run.status, 'running'); assert.equal(stages[0].status, 'running'); assert.equal(stages[1].status, 'pending');
});
