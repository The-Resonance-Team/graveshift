import { createHmac } from 'node:crypto';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import request from 'supertest';

import { rootEnvSchema } from '../config/env.schema';
import { TEST_ROOT_ENV } from '../../test/fakes/auth-test-config';
import { GithubWebhookController } from './controllers/github-webhook.controller';
import { GithubWebhookService } from './services/github-webhook.service';

const secret = 'webhook-http-test-secret-value-32chars';
const rawBody = Buffer.from(
  JSON.stringify({
    repository: { id: 123, full_name: 'team/api' },
    issue: { number: 7, state: 'closed' },
  }),
);
const handle = mock(async () => ({ received: true as const, duplicate: false }));
let app: INestApplication;

describe('GitHub webhook raw HTTP boundary', () => {
  beforeAll(async () => {
    const env = rootEnvSchema.parse({ ...TEST_ROOT_ENV, GRAVESHIFT_GITHUB_WEBHOOK_SECRET: secret });
    const moduleRef = await Test.createTestingModule({
      controllers: [GithubWebhookController],
      providers: [
        { provide: GithubWebhookService, useValue: { handle } },
        { provide: ConfigService, useValue: new ConfigService(env) },
      ],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    (app as NestExpressApplication).useBodyParser('raw', {
      type: 'application/json',
      limit: '1mb',
    });
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        errorHttpStatusCode: 422,
      }),
    );
    await app.init();
  });

  afterAll(async () => app.close());

  test('passes the exact raw bytes and GitHub headers to the verifier', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/github/webhook')
      .set('content-type', 'application/json')
      .set('x-github-delivery', '123e4567-e89b-42d3-a456-426614174000')
      .set('x-github-event', 'issues')
      .set('x-github-action', 'closed')
      .set(
        'x-hub-signature-256',
        'sha256=' + createHmac('sha256', secret).update(rawBody).digest('hex'),
      )
      .send(rawBody.toString())
      .expect(200);
    expect(response.body).toEqual({ received: true, duplicate: false });
    expect(response.headers['cache-control']).toBe('no-store');
    expect(handle).toHaveBeenCalledWith({
      rawBody,
      deliveryId: '123e4567-e89b-42d3-a456-426614174000',
      event: 'issues',
      action: 'closed',
      signature: expect.stringMatching(/^sha256=[0-9a-f]{64}$/),
    });
  });
});
