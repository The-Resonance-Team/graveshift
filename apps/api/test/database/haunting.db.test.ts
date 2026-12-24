import { all } from '@prisma/orm-postgres/orm-client';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { DiagnosisSchema, IncidentSchema } from '@graveshift/core';

import { AuditRepo } from '../../src/audit/audit.repo';
import { HAUNTING_FIXTURE } from '../../src/hauntings/testing/haunting.fixture';
import { HauntingRepo } from '../../src/hauntings/haunting.repo';
import type { PrismaService } from '../../src/infra/prisma.service';
import {
  FIXTURE_AT,
  dbTestEnabled,
  modelCounts,
  openTestDatabase,
  resetDatabase,
} from './fixtures';

const at = new Date(FIXTURE_AT).toISOString();
const diagnosis = DiagnosisSchema.parse({
  id: 'diagnosis-1',
  incidentId: 'haunting-1',
  rootCause: 'Fixture condition',
  evidence: [{ ref: 'signal-1', excerpt: 'Fixture evidence' }],
  confidence: 0.9,
  createdAt: at,
});
const incident = IncidentSchema.parse({
  id: 'haunting-1',
  service: 'fixture',
  state: 'diagnosed',
  signalIds: ['signal-1'],
  diagnosis,
  openedAt: at,
  updatedAt: at,
});
const facts = {
  id: incident.id,
  service: incident.service,
  state: incident.state,
  incident,
  diagnosis,
  detections: [{ signalId: 'signal-1', kind: 'crash_loop' }],
  pr: { repo: 'fixture/repo', number: 1, branch: 'fixture' },
  timeline: [{ type: 'diagnosed', at }],
  openedAt: new Date(at),
  updatedAt: new Date(at),
};
let db: PrismaService;

describe.skipIf(!dbTestEnabled)('Postgres recorded Haunting facts', () => {
  beforeAll(async () => {
    db = await openTestDatabase();
  });
  beforeEach(async () => resetDatabase(db));
  afterAll(async () => db.onModuleDestroy());

  test('all recorded read facts survive a closed client and a new client', async () => {
    const original = await db.orm.public.Haunting.create({
      projectId: 'project-1',
      ...facts,
    } as never);
    await db.onModuleDestroy();
    db = await openTestDatabase();
    const restored = await db.orm.public.Haunting.where({
      projectId: 'project-1',
      id: incident.id,
    }).firstOrThrow();
    expect(restored).toEqual(original);
    expect(IncidentSchema.parse(restored.incident)).toEqual(incident);
    expect(DiagnosisSchema.parse(restored.diagnosis)).toEqual(diagnosis);
    expect(restored.detections).toEqual(facts.detections);
    expect(restored.pr).toEqual(facts.pr);
    expect(restored.timeline).toEqual(facts.timeline);
  });

  test('the same Haunting id holds independent facts in two projects', async () => {
    await db.orm.public.Haunting.create({ projectId: 'project-1', ...facts } as never);
    const other = await db.orm.public.Haunting.create({
      projectId: 'project-2',
      ...facts,
      state: 'resolved',
    } as never);
    await db.orm.public.Haunting.where({
      projectId: 'project-1',
      id: incident.id,
    }).updateFirst({ state: 'acting', timeline: [{ type: 'acting', at }] } as never);
    expect(
      await db.orm.public.Haunting.where({
        projectId: 'project-2',
        id: incident.id,
      }).first(),
    ).toEqual(other);
    expect(
      await db.orm.public.Haunting.where({ projectId: 'project-1', service: 'fixture' }).all(),
    ).toHaveLength(1);
    expect(
      await db.orm.public.Haunting.where({ projectId: 'absent', service: 'fixture' }).all(),
    ).toEqual([]);
  });

  test('a later Event through the real repo keeps the opening Deployment pair', async () => {
    await db.orm.public.Organization.where(all()).deleteAll();
    const org = await db.orm.public.Organization.create({ name: 'Alpha', slug: 'alpha' });
    await db.orm.public.Project.create({
      projectId: 'project-1',
      orgId: org.id,
      name: 'First',
      slug: 'first',
    });
    const repo = new HauntingRepo(db, new AuditRepo(db));
    const laterAt = '2026-11-21T00:02:00.000Z';
    await repo.upsert('project-1', 'event-1', HAUNTING_FIXTURE, 'production');
    await repo.upsert(
      'project-1',
      'event-2',
      {
        ...HAUNTING_FIXTURE,
        deploymentId: 'b'.repeat(40),
        deploymentEnvironment: 'staging',
        incident: { ...HAUNTING_FIXTURE.incident, updatedAt: laterAt },
      },
      'staging',
    );
    const saved = await repo.get('project-1', HAUNTING_FIXTURE.incident.id);
    expect(saved?.deploymentId).toBe('a'.repeat(40));
    expect(saved?.deploymentEnvironment).toBe('production');
  });

  test('reset and counts include Haunting without deleting another model list', async () => {
    await db.orm.public.Haunting.create({ projectId: 'project-1', ...facts } as never);
    expect(await modelCounts(db)).toMatchObject({ haunting: 1 });
    await resetDatabase(db);
    const first = await modelCounts(db);
    expect(first.haunting).toBe(0);
    expect(Object.values(first).every((count) => count === 0)).toBe(true);
    await resetDatabase(db);
    expect(await modelCounts(db)).toEqual(first);
  });
});
