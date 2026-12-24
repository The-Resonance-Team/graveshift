/** Prisma 8 updateFirst/deleteFirst return null when no row matched; v7 threw. */
export function requireRow<T>(row: T | null, message = 'Record not found'): T {
  if (row === null) throw new Error(message);
  return row;
}

/** PostgreSQL unique violation (v7 P2002). */
export function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'sqlState' in error &&
    (error as { sqlState?: unknown }).sqlState === '23505'
  );
}

/** Included to-one relations are typed nullable in v8; assert is non-null when the FK is NOT NULL. */
export function asRow<T>(row: T | null | undefined, message = 'Related row is missing'): T {
  if (row === null || row === undefined) throw new Error(message);
  return row;
}

export function asRows<T>(rows: readonly (T | null | undefined)[]): T[] {
  return rows.map((row) => asRow(row));
}
