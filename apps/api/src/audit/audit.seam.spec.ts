import 'reflect-metadata';
import type { AuditDraft, AuditEntry } from '@graveshift/core';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { describe, expect, test } from 'bun:test';

import { PrismaInfraModule } from '../infra/prisma.module';
import { PrismaService } from '../infra/prisma.service';
import { InternalAccessModule } from '../internal/internal.module';
import { ProjectGrant } from '../internal/project-grant';
import { AuditRepo } from './audit.repo';
import { AUDIT_READER, AUDIT_SINK, type AuditReader, type AuditSink } from './audit.sink';
import { AuditModule } from './audit.module';
import type { AuditRow } from './audit.select';

type StoredRow = AuditRow & { projectId: string; eventKey: string | null };

/** A fake store behind PrismaService. The test asserts only through the two seam tokens. */
function fakePrisma() {
  const byProject = new Map<string, StoredRow[]>();
  const rows = () => [...byProject.values()].flat();
  type Predicate = (row: StoredRow) => boolean;

  // Chainable fake of the v8 ORM collection: where/select/orderBy/limit return the
  // same builder with accumulated predicates, so production query chains execute as written.
  const collection = (predicates: Predicate[] = [], descending = false): any => {
    const matches = () => {
      const found = rows().filter((row) => predicates.every((p) => p(row)));
      return descending ? [...found].reverse() : found;
    };
    const api: any = {
      where: (criteria: any) => {
        const predicate: Predicate =
          typeof criteria === 'function'
            ? () => true
            : (row) =>
                Object.entries(criteria).every(
                  ([key, value]) => (row as unknown as Record<string, unknown>)[key] === value,
                );
        return collection([...predicates, predicate], descending);
      },
      select: () => api,
      orderBy: (order: any) => {
        const list = Array.isArray(order) ? order : [order];
        return collection(
          predicates,
          list.some((item) => String(item).includes('desc()')),
        );
      },
      limit: () => api,
      offset: () => api,
      first: async () => matches()[0] ?? null,
      firstOrThrow: async () => {
        const row = matches()[0];
        if (!row) throw new Error('Record not found');
        return row;
      },
      all: async () => matches(),
      create: async (data: StoredRow) => {
        byProject.set(data.projectId, [...(byProject.get(data.projectId) ?? []), data]);
        return data;
      },
      updateFirst: async (data: Partial<StoredRow>) => {
        const target = matches()[0];
        if (!target) return null;
        Object.assign(target, data);
        return target;
      },
    };
    return api;
  };

  const tx = {
    raw: {
      sql: () => ({ affectedCount: () => ({ build: () => ({}) }) }),
    },
    execute: async () => ({ affectedRows: 0 }),
    orm: { public: { AuditEntry: collection() } },
  };

  const prisma = {
    transaction: (work: (client: typeof tx) => Promise<unknown>) => work(tx),
    client: {
      query: async () => [
        {
          actionsLast10Min: 0n,
          diagnosisLoops: 0n,
          modelCalls: 0n,
          unknownCosts: 0n,
          spentUsd: null,
        },
      ],
    },
    orm: { public: { AuditEntry: collection() } },
  } as unknown as PrismaService;
  return prisma;
}

const draft = (key: string, payload: Record<string, unknown> = { n: 1 }): AuditDraft => ({
  key,
  actor: 'client-1',
  type: 'policy.decision',
  payload,
});

const build = async () => {
  const moduleRef = await Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({ isGlobal: true, load: [() => ({})], cache: true }),
      PrismaInfraModule,
      InternalAccessModule,
      AuditModule,
    ],
  })
    .overrideProvider(PrismaService)
    .useValue(fakePrisma())
    .overrideProvider(ProjectGrant)
    .useValue({ assert: async () => undefined })
    .compile();
  const app = moduleRef.createNestApplication({ logger: false });
  await app.init();
  return app;
};

describe('one audit append seam', () => {
  test('AUDIT_SINK and AUDIT_READER are one Postgres implementation', async () => {
    const app = await build();
    try {
      const sink = app.get<AuditSink>(AUDIT_SINK);
      const reader = app.get<AuditReader>(AUDIT_READER);
      expect(sink).toBeInstanceOf(AuditRepo);
      expect(Object.is(reader, sink)).toBe(true);
    } finally {
      await app.close();
    }
  });

  test('a write through the seam is deduped by eventKey and read back through the reader', async () => {
    const app = await build();
    try {
      const sink = app.get<AuditSink>(AUDIT_SINK);
      const reader = app.get<AuditReader>(AUDIT_READER);

      await sink.append('project-1', draft('proposal:1'));
      await sink.append('project-1', draft('proposal:1', { n: 1 }));
      const chain: AuditEntry[] = await reader.list('project-1');
      expect(chain).toHaveLength(1);
      expect(await reader.verifyChain('project-1')).toEqual({ ok: true, length: 1 });

      await expect(sink.append('project-1', draft('proposal:1', { n: 2 }))).rejects.toHaveProperty(
        'code',
        'AUDIT_KEY_CONFLICT',
      );
      expect(await reader.verifyChain('project-1')).toEqual({ ok: true, length: 1 });
    } finally {
      await app.close();
    }
  });

  test('the seam refuses a write with no authenticated project or actor', async () => {
    const app = await build();
    try {
      const sink = app.get<AuditSink>(AUDIT_SINK);
      const reader = app.get<AuditReader>(AUDIT_READER);
      await expect(
        Promise.resolve().then(() => sink.append('  ', draft('proposal:2'))),
      ).rejects.toThrow('authenticated');
      await expect(
        Promise.resolve().then(() =>
          sink.append('project-1', { ...draft('proposal:2'), actor: ' ' }),
        ),
      ).rejects.toThrow('authenticated');
      expect(await reader.list('project-1')).toEqual([]);
    } finally {
      await app.close();
    }
  });
});
