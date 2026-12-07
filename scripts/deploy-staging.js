// Usage: node scripts/deploy-staging.js --version 1.0.7 [--image neuroforge-nexus:1.0.7]
// Deploying an older version tag is a rollback. Prints a final "DEPLOY_RESULT {json}" line for Jenkins / automation.
import { execFileSync } from 'node:child_process';
import { deployStaging } from './lib/deploy.js';

const args = process.argv.slice(2);
const get = k => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : undefined; };
const version = get('version');
const image = get('image');
const SAFE = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,100}$/;
if (!version || !SAFE.test(version) || (image && !SAFE.test(image))) {
  console.error('Usage: node scripts/deploy-staging.js --version 1.0.7 [--image neuroforge-nexus:1.0.7]');
  process.exit(2);
}

const run = (cmd, a, env = {}) => execFileSync(cmd, a, { encoding: 'utf8', env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
const fetchJson = async url => { const r = await fetch(url, { cache: 'no-store' }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

const result = await deployStaging({ version, image, run, fetchJson, sleep, log: m => console.log(m) });
console.log('DEPLOY_RESULT ' + JSON.stringify(result));
process.exit(result.status === 'success' ? 0 : 1);
