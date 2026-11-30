import { FixerFault } from './faults';
import { localSandboxDue, recoverLocalSandbox } from './local-sandbox';
import type { LocalRecoveryInput } from './local-sandbox';

export async function startLocalSupervisor(
  input: LocalRecoveryInput & {
    readonly intervalMs?: number;
    readonly onCleanup?: () => void;
    readonly onFailure?: () => void;
  },
): Promise<{ stop: () => Promise<void> }> {
  const interval = input.intervalMs ?? 1000;
  if (!Number.isSafeInteger(interval) || interval < 1 || interval > 60_000) {
    throw new FixerFault('SANDBOX_UNAVAILABLE', 'sandbox supervisor interval is invalid');
  }
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: Promise<void>;
  const tick = async () => {
    try {
      if (await localSandboxDue(input)) {
        await recoverLocalSandbox(input);
        input.onCleanup?.();
      }
    } catch {
      input.onFailure?.();
    } finally {
      if (!stopped)
        timer = setTimeout(() => {
          pending = tick();
        }, interval);
    }
  };
  pending = tick();
  return {
    stop: async () => {
      stopped = true;
      if (timer !== undefined) clearTimeout(timer);
      await pending;
    },
  };
}
