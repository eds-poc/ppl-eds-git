/*
 * fragment-event: called by I/O Events for each AEM Content Fragment event (created, modified,
 * deleted). A fragment in the find folder marks changes waiting and starts the sync action
 * (without waiting for it) unless a run is going; that run takes the change too.
 */
import { Core, State } from '@adobe/aio-sdk';
import openwhisk from 'openwhisk';
import { onFragmentEvent } from '../../lib/queue.mjs';
import settings from '../../lib/settings.mjs';

// eslint-disable-next-line import/prefer-default-export
export async function main(params) {
  const logger = Core.Logger('fragment-event', { level: params.LOG_LEVEL || 'info' });
  try {
    const state = await State.init();
    const ow = openwhisk();
    const result = await onFragmentEvent(params, {
      state,
      root: settings.root,
      startSync: async () => {
        await ow.actions.invoke({ name: 'find-sync/sync', blocking: false });
      },
    });
    logger.info(`${result.queued ? 'queued' : 'ignored'}${result.started ? ', sync started' : ''}: ${result.why}`);
    return { statusCode: 200, body: result };
  } catch (error) {
    logger.error(error);
    // `error` makes the activation show as failed
    return { error: { statusCode: 500, body: { error: error.message } } };
  }
}
