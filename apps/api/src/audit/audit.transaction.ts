import type { PrismaService } from '../infra/prisma.service';
import { AuditBusy } from './audit.errors';

/** PostgreSQL transaction/sqlState codes that make a serializable audit write retryable. */
function retryable(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('sqlState' in error)) return false;
  const state = (error as { sqlState?: unknown }).sqlState;
  if (state === '40001' || state === '40P01') return true;
  if (state !== '23505') return false;
  const table = 'table' in error ? (error as { table?: unknown }).table : undefined;
  const constraint =
    'constraint' in error ? (error as { constraint?: unknown }).constraint : undefined;
  return (
    table === 'audit_entries' ||
    (typeof constraint === 'string' && constraint.startsWith('audit_entries_'))
  );
}

/** Repository-only composition: retry the complete database unit, with no external effects. */
export async function inAuditTransaction<Result>(
  prisma: PrismaService,
  task: (tx: Parameters<Parameters<typeof prisma.transaction>[0]>[0]) => Promise<Result>,
): Promise<Result> {
  async function run(attempt: number): Promise<Result> {
    try {
      return await prisma.transaction(task, {
        isolationLevel: 'Serializable',
        timeout: 15_000,
      });
    } catch (error) {
      if (!retryable(error)) throw error;
      if (attempt >= 19) throw new AuditBusy(error);
      await Bun.sleep(Math.min(5 * 2 ** attempt, 100) + Math.random() * 10);
      return run(attempt + 1);
    }
  }
  return run(0);
}
