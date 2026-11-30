export type SandboxSize = 'micro' | 'small' | 'medium' | 'large' | 'xl';

export interface SandboxRun {
  readonly size: SandboxSize;
  readonly durationMs: number;
  readonly outcome: 'success' | 'failed' | 'timeout';
}

export interface SizingInput {
  readonly rates: Partial<Record<SandboxSize, number>>;
  readonly deadlineMs: number;
  readonly history: readonly SandboxRun[];
  readonly override?: SandboxSize;
}

const sizes: readonly SandboxSize[] = ['micro', 'small', 'medium', 'large', 'xl'];

// History is oldest first and belongs to one project's agent or verification workload.
// Prices use one common per-second unit. Unknown sizes are not benchmarked automatically.
export function chooseSandboxSize(input: SizingInput): SandboxSize {
  if (!Number.isFinite(input.deadlineMs) || input.deadlineMs <= 0) {
    throw new Error('a positive sandbox deadline is required');
  }
  if (input.override !== undefined) {
    const rate = input.rates[input.override];
    if (rate === undefined || !Number.isFinite(rate) || rate <= 0) {
      throw new Error('the override needs a positive sandbox price');
    }
    return input.override;
  }
  if (!Number.isFinite(input.rates.small) || (input.rates.small ?? 0) <= 0) {
    throw new Error('a positive small sandbox price is required');
  }
  const latest = new Map(input.history.map((run) => [run.size, run]));
  const candidates = [...latest.values()].flatMap((run) => {
    const rate = input.rates[run.size];
    if (
      run.outcome !== 'success' ||
      !Number.isFinite(run.durationMs) ||
      run.durationMs <= 0 ||
      run.durationMs > input.deadlineMs ||
      rate === undefined ||
      !Number.isFinite(rate) ||
      rate <= 0
    ) {
      return [];
    }
    return [{ size: run.size, cost: rate * run.durationMs }];
  });
  candidates.sort((left, right) => left.cost - right.cost);
  if (candidates[0]) return candidates[0].size;
  if (input.history.length === 0) return 'small';
  const last = input.history.at(-1);
  if (last?.outcome === 'timeout') {
    const larger = sizes.slice(sizes.indexOf(last.size) + 1).find((size) => {
      const rate = input.rates[size];
      return !latest.has(size) && rate !== undefined && Number.isFinite(rate) && rate > 0;
    });
    if (larger) return larger;
  }
  throw new Error('no suitable sandbox size has been measured');
}
