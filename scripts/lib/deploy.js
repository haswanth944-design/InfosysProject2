// Deploys a NeuroForge Nexus Docker image to the local staging container and checks /version.json.
// Automatically restores the previous image if the new container does not become healthy.

export async function waitForVersion({ url, version, fetchJson, sleep, attempts = 15, delayMs = 1000 }) {
  const healthUrl = `${url.replace(/\/+$/, '')}/version.json`;
  for (let i = 0; i < attempts; i++) {
    try {
      const data = await fetchJson(healthUrl);
      if (data && data.version === version) return { ok: true, data };
    } catch { /* container still booting */ }
    if (i < attempts - 1) await sleep(delayMs);
  }
  return { ok: false, error: `Health check timed out waiting for version ${version} at ${healthUrl}` };
}

export async function deployStaging({
  version,
  image,
  containerName = 'nexus-staging',
  port = 8081,
  url = `http://localhost:${port}`,
  run,
  fetchJson,
  sleep = ms => new Promise(r => setTimeout(r, ms)),
  log = () => {},
}) {
  if (!version) throw new Error('deployStaging requires version');
  const tag = image || `neuroforge-nexus:${version}`;
  const t0 = Date.now();
  let previousImage = null;
  let previousVersion = null;

  try {
    const out = run('docker', ['inspect', '-f', '{{.Config.Image}}', containerName]).trim();
    if (out) {
      previousImage = out;
      const m = out.match(/:([^:]+)$/);
      previousVersion = m ? m[1] : null;
    }
  } catch { /* no existing container */ }

  const startContainer = img => {
    try { run('docker', ['rm', '-f', containerName]); } catch { /* ignore if absent */ }
    run('docker', ['run', '-d', '--name', containerName, '-p', `${port}:80`, '--restart', 'unless-stopped', img]);
  };

  try {
    log(`Starting ${containerName} with ${tag} on port ${port}`);
    startContainer(tag);
    const check = await waitForVersion({ url, version, fetchJson, sleep });
    const seconds = Math.round((Date.now() - t0) / 1000);
    if (check.ok) {
      return { status: 'success', version, previousVersion, image: tag, url, seconds };
    }
    throw new Error(check.error);
  } catch (err) {
    const seconds = Math.round((Date.now() - t0) / 1000);
    const msg = String(err.message || err).slice(0, 300);
    if (previousImage && previousImage !== tag) {
      log(`Deploy failed (${msg}); restoring previous image ${previousImage}`);
      try { startContainer(previousImage); } catch { /* restore best-effort */ }
    }
    return { status: 'failed', version, previousVersion, image: tag, error: msg, seconds, restored: !!previousImage };
  }
}
