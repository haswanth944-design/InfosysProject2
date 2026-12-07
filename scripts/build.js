// Build stage: generate config from .env, syntax-check every source file, and write a deployable copy to dist/.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const version = process.env.APP_VERSION || 'dev';
const commit = process.env.GIT_SHA || 'unknown';

execFileSync(process.execPath, [join(root, 'scripts', 'gen-config.js')], { stdio: 'inherit', cwd: root });

const jsFiles = readdirSync(join(root, 'src')).filter(f => f.endsWith('.js'));
for (const f of jsFiles) execFileSync(process.execPath, ['--check', join(root, 'src', f)], { stdio: 'inherit' });
console.log(`syntax OK: ${jsFiles.length} source files`);

const dist = join(root, 'dist');
rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });
cpSync(join(root, 'index.html'), join(dist, 'index.html'));
cpSync(join(root, 'src'), join(dist, 'src'), { recursive: true });
writeFileSync(join(dist, 'version.json'), JSON.stringify({ version, commit, builtAt: new Date().toISOString() }) + '\n');
console.log(`Build OK: dist/ (version ${version}, commit ${commit})`);
