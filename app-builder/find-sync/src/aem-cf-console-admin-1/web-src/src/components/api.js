// The dialog's calls to the csv action, with the author's sign-in from the console.
import actions from '../config.json';
import { ACTION } from './constants';

export function client(auth) {
  const call = async (body) => {
    const response = await fetch(actions[ACTION], {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${auth.imsToken}`,
        'x-gw-ims-org-id': auth.imsOrg,
      },
      body: JSON.stringify(body),
    });
    const json = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(json.error || `The app answered ${response.status}`);
    return json;
  };
  return {
    start: (op, input = {}) => call({ op, ...input }),
    status: (jobId) => call({ op: 'status', jobId }),
    // a short-lived link to one of a job's files (csv, report, backup)
    link: async (jobId, file) => (await call({ op: 'download', jobId, file })).url,
  };
}

// a file as gzip + base64: a whole locations CSV (about 0.7 MB) fits in one call
export async function zipped(file) {
  const stream = file.stream().pipeThrough(new CompressionStream('gzip'));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(text);
}

// asks for a job's status until it has finished
export async function waitFor(api, jobId, onProgress) {
  for (;;) {
    // eslint-disable-next-line no-await-in-loop
    const job = await api.status(jobId);
    onProgress(job);
    if (job.status === 'done' || job.status === 'failed') return job;
    // eslint-disable-next-line no-await-in-loop
    await new Promise((resolve) => { setTimeout(resolve, 3000); });
  }
}
