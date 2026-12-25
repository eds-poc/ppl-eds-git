/*
 * sync: one find sync run for every site (lib/sites.mjs), started by fragment-event, or by hand
 * (`force: true` syncs even with no changes waiting). One run at a time (lib/queue.mjs). The tag
 * backups and each run's report are kept in App Builder's file storage (find-sync/…).
 */
import { Core, Files, State } from '@adobe/aio-sdk';
import { runQueued } from '../../lib/queue.mjs';
import settings from '../../lib/settings.mjs';
import { syncSites } from '../../lib/sites.mjs';

// eslint-disable-next-line import/prefer-default-export
export async function main(params) {
  const logger = Core.Logger('sync', { level: params.LOG_LEVEL || 'info' });
  const lines = [];
  const out = (line) => {
    lines.push(line);
    logger.info(line);
  };
  try {
    const [state, files] = await Promise.all([State.init(), Files.init()]);
    const saveBackup = async (name, data) => {
      const path = `find-sync/${name}`;
      await files.write(path, JSON.stringify(data, null, 1));
      return path;
    };
    const runId = `run-${new Date().toISOString().replace(/[:.]/g, '-')}`;
    const result = await runQueued(params, {
      state,
      runId,
      syncSites: () => syncSites(params, { settings, out, saveBackup }),
    });
    if (result.ran) await files.write(`find-sync/runs/${runId}.txt`, lines.join('\n'));
    const failed = result.results.some((r) => r.error || r.sites?.some((s) => s.failed));
    return { statusCode: failed ? 500 : 200, body: { runId, ...result } };
  } catch (error) {
    logger.error(error);
    return { statusCode: 500, body: { error: error.message } };
  }
}
