import { z } from 'zod';

import { createSbxClient } from './local-sbx';
import { createSbxInvoker } from './local-sbx-process';
import { startLocalSupervisor } from './local-supervisor';

const config = z
  .object({
    HOME: z.string().min(1),
    GRAVESHIFT_SANDBOX_STATE: z.string().min(1),
    GRAVESHIFT_SANDBOX_WORK_ROOT: z.string().min(1),
    GRAVESHIFT_SBX_BIN: z.string().min(1),
  })
  .parse(process.env);

const client = createSbxClient(
  createSbxInvoker({
    executable: config.GRAVESHIFT_SBX_BIN,
    home: config.HOME,
  }),
);
let reported = false;
const supervisor = await startLocalSupervisor({
  state: config.GRAVESHIFT_SANDBOX_STATE,
  workspaceBase: config.GRAVESHIFT_SANDBOX_WORK_ROOT,
  client,
  onCleanup: () => {
    reported = false;
    process.stdout.write('sandbox cleanup confirmed\n');
  },
  onFailure: () => {
    if (!reported) console.error('sandbox cleanup is unavailable; retrying');
    reported = true;
  },
});

let stopping = false;
function stop(): void {
  if (stopping) return;
  stopping = true;
  void supervisor.stop().catch(() => {
    process.exitCode = 1;
  });
}
process.once('SIGTERM', stop);
process.once('SIGINT', stop);
