/*
 * csv-job: one locations CSV job (lib/csv-jobs.mjs) in the background, started by the csv action
 * with the author's AEM sign-in (`token`); a long import starts itself again to go on.
 */
import { Core, Files, State } from '@adobe/aio-sdk';
import openwhisk from 'openwhisk';
import { authorClient } from '../../../../../../tools/find-sync/lib/aem.mjs';
import { edgeClient } from '../../../../../../tools/find-sync/lib/edge.mjs';
import { runJob } from '../../../../lib/csv-jobs.mjs';
import settings, { definitions } from '../../../../lib/settings.mjs';

// eslint-disable-next-line import/prefer-default-export
export async function main(params) {
  const logger = Core.Logger('csv-job', { level: params.LOG_LEVEL || 'info' });
  try {
    const { token } = params;
    if (!token) throw new Error('No AEM sign-in');
    const site = settings.sites[params.SITE] || settings.sites['ppl-eds'];
    const [state, files] = await Promise.all([State.init(), Files.init()]);
    const ow = openwhisk();
    const job = await runJob({ jobId: params.jobId, resume: Boolean(params.resume) }, {
      state,
      files,
      settings,
      definitions,
      author: authorClient(settings.author, { token, log: (m) => logger.info(m) }),
      edge: edgeClient(site, {}),
      invoke: (p) => ow.actions.invoke({ name: 'find-csv/csv-job', blocking: false, params: { ...p, token } }),
      log: (line) => logger.info(line),
    });
    const body = { id: job.id, kind: job.kind, status: job.status };
    // `error` makes the activation show as failed
    return job.status === 'failed' ? { error: { statusCode: 500, body: { ...body, error: job.error } } }
      : { statusCode: 200, body };
  } catch (error) {
    logger.error(error.message);
    return { error: { statusCode: 500, body: { error: error.message } } };
  }
}
