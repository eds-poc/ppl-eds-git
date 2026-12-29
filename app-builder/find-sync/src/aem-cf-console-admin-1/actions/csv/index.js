/*
 * csv: the "Locations CSV" dialog's calls (web action, signed-in callers only).
 *   {op: 'export'}                       start an export of the current locations
 *   {op: 'check', csv, fileName}         start a check of a CSV (gzip, base64), read only
 *   {op: 'import', checkId}              start the import of a checked CSV (update only)
 *   {op: 'status', jobId}                a job's status
 *   {op: 'download', jobId, file}        a 30-minute link to a job's file (csv, report, backup)
 * The jobs run in csv-job as the caller: their AEM sign-in goes with the job, nothing keeps it.
 */
import { Core, Files, State } from '@adobe/aio-sdk';
import openwhisk from 'openwhisk';
import {
  downloadUrl, getJob, KINDS, startJob, userOf,
} from '../../../../lib/csv-jobs.mjs';

const answer = (statusCode, body) => ({ statusCode, headers: { 'Cache-Control': 'no-store' }, body });

// eslint-disable-next-line import/prefer-default-export
export async function main(params) {
  const logger = Core.Logger('csv', { level: params.LOG_LEVEL || 'info' });
  try {
    // eslint-disable-next-line no-underscore-dangle
    const headers = params.__ow_headers || {};
    const token = String(headers.authorization || '').replace(/^Bearer\s+/i, '');
    const user = userOf(token);
    if (!user) return answer(401, { error: 'Sign in to AEM again' });
    const [state, files] = await Promise.all([State.init(), Files.init()]);
    const { op } = params;
    if (op === 'status') {
      const job = await getJob(state, params.jobId);
      if (!job || job.user !== user) return answer(404, { error: 'No such job' });
      return answer(200, job);
    }
    if (op === 'download') {
      const url = await downloadUrl(state, files, { id: params.jobId, file: params.file, user });
      return answer(200, { url });
    }
    if (!KINDS.includes(op)) return answer(400, { error: `Unknown op ${op}` });
    const ow = openwhisk();
    const job = await startJob(op, params, {
      state,
      files,
      user,
      invoke: (p) => ow.actions.invoke({ name: 'find-csv/csv-job', blocking: false, params: { ...p, token } }),
    });
    logger.info(`${op} ${job.id} started`);
    return answer(202, job);
  } catch (error) {
    logger.error(error.message);
    return answer(error.status || 500, { error: error.message });
  }
}
