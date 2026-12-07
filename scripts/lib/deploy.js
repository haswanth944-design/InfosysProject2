// Deploys a Docker image to the local staging container and PROVES it is serving the requested version.
// If the new version does not become healthy, the previous image is put back automatically.
// Rollback = deploying an earlier version tag with the same function.
export const STAGING_URL = 'http://localhost:8081';

export async function deployStaging({
  version, image, run, fetchJson, sleep, log = () => {},
  tries = 30, delayMs = 2000, composeFile = 'docker-compose.staging.yml', container = 'nexus-staging', now = () => Date.now(),
}) {
  const started = now();
  const img = image || `neuroforge-nexus:${version}`;
  const done = extra => ({ version, image: img, seconds: Math.round((now() - started) / 1000), ...extra });

  try { run('docker', ['image', 'inspect', img]); }
  catch { return done({ status: 'failed', error: `Image ${img} was not found locally. Build it first (docker build -t ${img} .).` }); }

  let previous = null;
  try { previous = (run('docker', ['inspect', container, '--format', '{{.Config.Image}}']) || '').trim() || null; } catch { previous = null; }

  const up = tag => run('docker', ['compose', '-f', composeFile, 'up', '-d'], { NEXUS_IMAGE: tag });
  log(`deploying ${img} (currently running: ${previous || 'nothing'})`);
  try { up(img); }
  catch (e) { return done({ status: 'failed', previous, error: `docker compose failed: ${e.message}` }); }

  for (let i = 0; i < tries; i++) {
    try {
      const v = await fetchJson(`${STAGING_URL}/version.json`);
      if (v && v.version === version) { log(`staging is serving version ${version}`); return done({ status: 'success', previous }); }
    } catch { /* not ready yet */ }
    await sleep(delayMs);
  }

  let restoredTo = null;
  if (previous && previous !== img) {
    try { up(previous); restoredTo = previous; log(`restored previous image ${previous}`); } catch { /* report below */ }
  }
  return done({ status: 'failed', previous, restoredTo, error: 'The new version did not become healthy in time.' });
}
