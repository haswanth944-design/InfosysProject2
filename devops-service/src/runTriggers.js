import { triggerJenkinsBuild } from './jenkins.js';
import { dispatchWorkflow, ensureGithubWorkflow } from './github.js';

// Processes one pending "Run" click: starts the real Jenkins job or the real GitHub Actions workflow.
// It does not write a pipeline_runs row itself - the regular sync picks the new run up once the
// provider actually starts it, the same way it finds any other run.
export async function processRunTrigger({ store, http, jenkinsHttp, jenkinsUrl, githubHttp, githubToken, log = () => {} }) {
  const req = await store.nextRunTriggerRequest();
  if (!req) return { idle: true };
  const claimed = await store.claimRunTrigger(req.id);
  if (!claimed) return { idle: true }; // another instance took it first

  const fail = async message => {
    await store.finishRunTrigger(req.id, { status: 'failed', completed_at: new Date().toISOString(), result: { error: String(message).slice(0, 400) } });
    log(`Run FAILED: ${message}`);
    return { failed: true };
  };
  const pipeline = await store.getPipeline(req.pipeline_id);
  if (!pipeline) return fail('The pipeline no longer exists.');

  try {
    if (pipeline.provider === 'jenkins') {
      const jh = jenkinsHttp || http;
      if (!jh) return fail('JENKINS_TOKEN is not set in devops-service/.env, so Jenkins cannot be started yet.');
      if (!pipeline.external_ref) return fail('This pipeline has no Jenkins job name configured (Edit the pipeline and fill in the job name).');
      log(`Run requested: starting Jenkins job "${pipeline.external_ref}" for "${pipeline.name}"`);
      const r = await triggerJenkinsBuild({ http: jh, jenkinsUrl, job: pipeline.external_ref });
      await store.finishRunTrigger(req.id, { status: 'done', completed_at: new Date().toISOString(), result: { provider: 'jenkins', ...r } });
      log(`Jenkins build started${r.buildNumber ? ' (#' + r.buildNumber + ')' : ' (queued)'}`);
      return { done: true, provider: 'jenkins' };
    }
    if (pipeline.provider === 'github_actions') {
      log(`Run requested: starting GitHub workflow "${pipeline.external_ref || 'ci.yml'}" for "${pipeline.name}"`);
      if (!/^(?:\.github\/workflows\/)?[^/]+\.(?:ya?ml)$/i.test(pipeline.external_ref || '') && store.updatePipeline) {
        pipeline.external_ref = 'ci.yml';
        await store.updatePipeline(pipeline.id, { external_ref: 'ci.yml' });
      }
      let r;
      try {
        r = await dispatchWorkflow({ http: githubHttp, pipeline, token: githubToken });
      } catch (e) {
        if (!/could not find workflow/.test(e.message || e)) throw e;
        try {
          await ensureGithubWorkflow({ http: githubHttp, pipeline, token: githubToken });
          r = await dispatchWorkflow({ http: githubHttp, pipeline, token: githubToken });
        } catch (repairError) {
          throw e;
        }
      }
      await store.finishRunTrigger(req.id, { status: 'done', completed_at: new Date().toISOString(), result: { provider: 'github_actions', ...r } });
      log('GitHub workflow started');
      return { done: true, provider: 'github_actions' };
    }
    return fail(`Unknown pipeline provider "${pipeline.provider}".`);
  } catch (e) {
    return fail(e.message || e);
  }
}
