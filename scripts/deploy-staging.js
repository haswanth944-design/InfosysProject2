// CLI wrapper for scripts/lib/deploy.js.
// Usage: node scripts/deploy-staging.js --version 1.0.1 [--image neuroforge-nexus:1.0.1] [--port 8081]
import { execFileSync } from 'node:child_process';
import { deployStaging } from './lib/deploy.js';

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) {
      const k = argv[i].slice(2);
      const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'true';
      args[k] = v;
    }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
if (!args.version) {
  console.error('Usage: node scripts/deploy-staging.js --version <version> [--image <tag>] [--port <port>]');
  process.exit(1);
}

const port = Number(args.port || 8081);
const run = (cmd, a) => execFileSync(cmd, a, { encoding: 'utf8' });
const fetchJson = async url => {
  const r = await fetch(url, { cache: 'no-store' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
};

const result = await deployStaging({
  version: args.version,
  image: args.image,
  containerName: args.container || 'nexus-staging',
  port,
  url: args.url || `http://localhost:${port}`,
  run,
  fetchJson,
  log: m => console.log(m),
});

console.log(`DEPLOY_RESULT ${JSON.stringify(result)}`);
if (result.status !== 'success') process.exit(1);
