import { FixerFault } from './faults';
import type { CommandResult, SandboxRequest, SandboxRunner } from './sandbox';

// Only a trusted opener may use this before it has recorded or started a sandbox.
export class PreAdmissionFailure extends FixerFault {
  constructor(message: string) {
    super('SANDBOX_UNAVAILABLE', message);
  }
}

export interface VerificationSession {
  readonly run: SandboxRunner;
  readonly close: () => Promise<void>;
  readonly finalize?: () => Promise<void>;
}

export type SessionOpener = (workspace: {
  readonly root: string;
  readonly cwd: string;
  readonly timeoutMs: number;
}) => Promise<VerificationSession>;

async function finishStep(
  operation: (() => Promise<void>) | undefined,
  timeoutMs: number,
): Promise<void> {
  if (!operation) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      operation(),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('sandbox cleanup timed out')), timeoutMs);
      }),
    ]);
  } catch {
    throw new FixerFault('SANDBOX_UNAVAILABLE', 'sandbox cleanup could not be confirmed');
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export async function closeSession(
  session: VerificationSession | undefined,
  timeoutMs: number,
): Promise<void> {
  await finishStep(session?.close, timeoutMs);
}

export async function finalizeSession(
  session: VerificationSession | undefined,
  timeoutMs: number,
): Promise<void> {
  await finishStep(session?.finalize, timeoutMs);
}

export async function openSession(
  open: SessionOpener,
  workspace: Parameters<SessionOpener>[0],
  cleanupTimeoutMs: number,
): Promise<VerificationSession> {
  let expired = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const opening = open(workspace).then((session) => {
    if (expired) {
      // The provider must retain a durable cleanup record if deletion is uncertain.
      void closeSession(session, cleanupTimeoutMs)
        .then(() => finalizeSession(session, cleanupTimeoutMs))
        .catch(() => undefined);
    }
    return session;
  });
  try {
    return await Promise.race([
      opening,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          expired = true;
          reject(new FixerFault('CHECK_FAILED', 'verification timed out'));
        }, workspace.timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export async function runSession(
  runner: SandboxRunner,
  request: SandboxRequest,
): Promise<CommandResult> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      runner(request),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new FixerFault('CHECK_FAILED', 'verification timed out')),
          request.timeoutMs,
        );
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
