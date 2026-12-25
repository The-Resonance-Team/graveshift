import { ServiceUnavailableException, type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import request from 'supertest';
import { createInMemoryPublisher } from '@graveshift/events/testing';

import {
  accessToken,
  buildAuthApp,
  validEnvelope,
  type AuthTestApp,
} from './fakes/auth-test-helpers';
import { setupAuthDatabase } from './database/auth.fixture';
import { dbTestEnabled } from './database/fixtures';

describe.skipIf(!dbTestEnabled)('POST /api/events (e2e)', () => {
  const fixture = setupAuthDatabase();
  let ctx!: AuthTestApp;
  let app!: INestApplication;
  let manageToken!: string;

  beforeAll(async () => {
    ctx = await buildAuthApp(fixture);
    app = ctx.app;
    manageToken = accessToken(ctx.jwt, [
      'tokens:manage',
      'incidents:read',
      'logs:read',
      'events:publish',
    ]);
  });

  afterAll(async () => {
    await app.close();
  });

  async function createKey(body: object): Promise<string> {
    const payload =
      (body as { kind?: string }).kind === 'plugin' && !('service' in body)
        ? { ...body, service: 'api' }
        : body;
    const response = await request(app.getHttpServer())
      .post('/api/credentials')
      .set('authorization', `Bearer ${manageToken}`)
      .send(payload)
      .expect(201);
    return response.body.value as string;
  }

  const push = (key: string | undefined, body: object) => {
    const call = request(app.getHttpServer()).post('/api/events');
    return (key ? call.set('authorization', `Bearer ${key}`) : call).send(body);
  };

  test('accepts a valid envelope, redacts it and publishes it', async () => {
    const key = await createKey({ kind: 'plugin', name: 'publisher', scopes: ['events:publish'] });
    const envelope = validEnvelope({
      id: 'evt-ok',
      payload: { note: 'write to alice@example.com now', restarts: 3 },
    });
    await push(key, envelope).expect(202);
    expect(ctx.publisher.envelopes.some((item) => item.id === 'evt-ok')).toBe(true);
    const published = ctx.publisher.envelopes.find((item) => item.id === 'evt-ok');
    expect(published?.payload.note).not.toContain('alice@example.com');
    expect(published?.payload.restarts).toBe(3);
  });

  test('rejects a request without a bearer key', async () => {
    await push(undefined, validEnvelope()).expect(401);
  });

  test('rejects an MCP token at the ingest route', async () => {
    const key = await createKey({ kind: 'mcp', name: 'reader', scopes: ['incidents:read'] });
    await push(key, validEnvelope()).expect(401);
  });

  test('rejects a plugin key without events:publish', async () => {
    const key = await createKey({ kind: 'plugin', name: 'no-scope', scopes: ['events:publish'] });
    const record = await ctx.db.orm.public.Credential.where({ name: 'no-scope' }).firstOrThrow();
    await ctx.db.orm.public.Credential.where({ id: record.id }).updateFirst({ scopes: [] });
    await push(key, validEnvelope()).expect(403);
  });

  test('rejects an unknown field with 422', async () => {
    const key = await createKey({
      kind: 'plugin',
      name: 'unknown-field',
      scopes: ['events:publish'],
    });
    await push(key, { ...validEnvelope(), extra: 1 }).expect(422);
  });

  test('rejects a malformed envelope with 422', async () => {
    const key = await createKey({ kind: 'plugin', name: 'malformed', scopes: ['events:publish'] });
    await push(key, { ...validEnvelope(), observedAt: 'yesterday' }).expect(422);
    await push(key, { ...validEnvelope(), type: 'bad type' }).expect(422);
  });

  test('rejects an oversized envelope with 413', async () => {
    const key = await createKey({ kind: 'plugin', name: 'oversized', scopes: ['events:publish'] });
    await push(key, validEnvelope({ payload: { blob: 'x'.repeat(4000) } })).expect(413);
  });

  test('rejects a project mismatch with 403', async () => {
    const key = await createKey({ kind: 'plugin', name: 'project', scopes: ['events:publish'] });
    await push(key, validEnvelope({ projectId: 'project-2' })).expect(403);
  });

  test('checks an optional service binding', async () => {
    const key = await createKey({
      kind: 'plugin',
      name: 'bound',
      scopes: ['events:publish'],
      service: 'api',
    });
    await push(key, validEnvelope({ service: 'worker' })).expect(403);
    await push(key, validEnvelope({ service: 'api', id: 'evt-bound' })).expect(202);
  });

  test('an unbound plugin key publishes for any service in its project', async () => {
    const fresh = await buildAuthApp(fixture);
    const token = accessToken(fresh.jwt, ['tokens:manage', 'events:publish']);
    const created = await request(fresh.app.getHttpServer())
      .post('/api/credentials')
      .set('authorization', `Bearer ${token}`)
      .send({ kind: 'plugin', name: 'unbound', scopes: ['events:publish'] })
      .expect(201);
    const key = created.body.value as string;
    const pushFresh = (service: string, id: string) =>
      request(fresh.app.getHttpServer())
        .post('/api/events')
        .set('authorization', `Bearer ${key}`)
        .send(validEnvelope({ service, id }));
    await pushFresh('api', 'evt-unbound-1').expect(202);
    await pushFresh('worker', 'evt-unbound-2').expect(202);
    expect(fresh.publisher.envelopes.some((item) => item.id === 'evt-unbound-2')).toBe(true);
    await fresh.app.close();
  });

  test('rejects a revoked key', async () => {
    const key = await createKey({ kind: 'plugin', name: 'revoked', scopes: ['events:publish'] });
    const id = (await ctx.db.orm.public.Credential.where({ name: 'revoked' }).firstOrThrow()).id;
    await request(app.getHttpServer())
      .delete(`/api/credentials/${id}`)
      .set('authorization', `Bearer ${manageToken}`)
      .expect(204);
    await push(key, validEnvelope()).expect(401);
  });

  test('rejects an expired key', async () => {
    const key = await createKey({ kind: 'plugin', name: 'expired', scopes: ['events:publish'] });
    const record = await ctx.db.orm.public.Credential.where({ name: 'expired' }).firstOrThrow();
    await ctx.db.orm.public.Credential.where({ id: record.id }).updateFirst({
      expiresAt: new Date('2020-01-01T00:00:00.000Z'),
    });
    await push(key, validEnvelope()).expect(401);
  });

  test('preserves event identity and rejects sensitive metadata before publication', async () => {
    const key = await createKey({
      kind: 'plugin',
      name: 'identity-privacy',
      scopes: ['events:publish'],
    });
    const ids: [string, string] = [
      'c3b478e1-4fa8-4988-b3e6-572bd46d8c21',
      'a4927f1e-652e-4a10-9ec3-7d857bbaf504',
    ];
    const responses = await Promise.all(
      ids.map((id) =>
        push(
          key,
          validEnvelope({
            id,
            traceId: ids[0],
            fingerprint: 'api:oom',
            source: 'Bearer abcdefgh1234',
            payload: { note: 'write to alice@example.com', 'client@example.com': 'private field' },
          }),
        ).expect(202),
      ),
    );
    responses.forEach((accepted, index) => {
      const id = ids[index];
      expect(accepted.body.id).toBe(id);
    });
    const published = ctx.publisher.envelopes.filter((item) => ids.includes(item.id));
    expect(published).toHaveLength(2);
    // Parallel requests finish in an arbitrary order; only the set of ids is stable.
    expect(published.map((item) => item.id).sort()).toEqual([...ids].sort());
    for (const envelope of published) {
      expect(envelope.traceId).toBe(ids[0]);
      expect(envelope.fingerprint).toBe('api:oom');
      expect(envelope.source).not.toContain('abcdefgh1234');
      expect(JSON.stringify(envelope.payload)).not.toContain('alice@example.com');
      expect(JSON.stringify(envelope.payload)).not.toContain('client@example.com');
    }
    const count = ctx.publisher.envelopes.length;
    await Promise.all(
      [{ traceId: 'alice@example.com' }, { type: 'AKIAIOSFODNN7EXAMPLE' }].map((metadata) =>
        push(key, validEnvelope(metadata)).expect(422),
      ),
    );
    expect(ctx.publisher.envelopes).toHaveLength(count);
  });

  test('an oversized invalid body returns 413 before validation', async () => {
    const key = await createKey({
      kind: 'plugin',
      name: 'big-invalid',
      scopes: ['events:publish'],
    });
    await push(key, { blob: 'x'.repeat(4000) }).expect(413);
  });

  test('returns 503 when the NATS publisher is unavailable', async () => {
    const failing = createInMemoryPublisher();
    failing.publish = async () => {
      throw new ServiceUnavailableException('NATS is not configured');
    };
    const down = await buildAuthApp(fixture, {}, failing);
    const token = accessToken(down.jwt, ['tokens:manage', 'events:publish']);
    const created = await request(down.app.getHttpServer())
      .post('/api/credentials')
      .set('authorization', `Bearer ${token}`)
      .send({ kind: 'plugin', name: 'down', scopes: ['events:publish'], service: 'api' })
      .expect(201);
    await request(down.app.getHttpServer())
      .post('/api/events')
      .set('authorization', `Bearer ${created.body.value as string}`)
      .send(validEnvelope())
      .expect(503);
    await down.app.close();
  });

  test('rotating invalid tokens share one throttle bucket', async () => {
    const limited = await buildAuthApp(fixture, { eventRateLimit: 3 });
    const call = (token: string) =>
      request(limited.app.getHttpServer())
        .post('/api/events')
        .set('authorization', `Bearer ${token}`)
        .send(validEnvelope({ id: 'rotating' }));
    // Each token is distinct, but none resolves to a client, so all share the IP bucket.
    await call('garbage-token-1-not-a-key').expect(401);
    await call('garbage-token-2-not-a-key').expect(401);
    await call('garbage-token-3-not-a-key').expect(401);
    await call('garbage-token-4-not-a-key').expect(429);
    await limited.app.close();
  });

  test('event traffic does not consume the credential route throttle bucket', async () => {
    const limited = await buildAuthApp(fixture, { eventRateLimit: 2 });
    const call = (token: string) =>
      request(limited.app.getHttpServer())
        .post('/api/events')
        .set('authorization', `Bearer ${token}`)
        .send(validEnvelope());
    await call('bad-event-1').expect(401);
    await call('bad-event-2').expect(401);
    await request(limited.app.getHttpServer())
      .post('/api/credentials')
      .set('authorization', 'Bearer invalid-management-token')
      .send({ kind: 'mcp', name: 'reader', scopes: ['incidents:read'] })
      .expect(401);
    await limited.app.close();
  });

  test('bounds the request rate', async () => {
    const limited = await buildAuthApp(fixture, { eventRateLimit: 3 });
    const token = accessToken(limited.jwt, ['tokens:manage', 'events:publish']);
    const created = await request(limited.app.getHttpServer())
      .post('/api/credentials')
      .set('authorization', `Bearer ${token}`)
      .send({ kind: 'plugin', name: 'limited', scopes: ['events:publish'], service: 'api' })
      .expect(201);
    const pushLimited = (body: object) =>
      request(limited.app.getHttpServer())
        .post('/api/events')
        .set('authorization', `Bearer ${created.body.value as string}`)
        .send(body);
    await pushLimited(validEnvelope({ id: 'r1' })).expect(202);
    await pushLimited(validEnvelope({ id: 'r2' })).expect(202);
    await pushLimited(validEnvelope({ id: 'r3' })).expect(202);
    await pushLimited(validEnvelope({ id: 'r4' })).expect(429);
    await limited.app.close();
  });
});
