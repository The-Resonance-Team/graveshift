import { createHmac } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { describe, expect, mock, test } from 'bun:test';

import { rootEnvSchema } from '../../config/env.schema';
import { TEST_ROOT_ENV } from '../../../test/fakes/auth-test-config';
import { GithubWebhookRepo } from '../github-webhook.repo';
import { GithubWebhookService } from './github-webhook.service';

const secret = 'webhook-test-secret-value-32chars';
const deliveryId = '123e4567-e89b-42d3-a456-426614174000';
const env = rootEnvSchema.parse({
  ...TEST_ROOT_ENV,
  GRAVESHIFT_GITHUB_WEBHOOK_SECRET: secret,
});
const body = Buffer.from(
  JSON.stringify({
    repository: { id: 123, full_name: 'team/api' },
    issue: { number: 7, state: 'closed' },
    labels: [{ name: 'grave:code_bug' }],
  }),
);
const signature = (value: Buffer) =>
  'sha256=' + createHmac('sha256', secret).update(value).digest('hex');

function setup(withSecret = true) {
  const accept = mock<GithubWebhookRepo['accept']>(async () => ({ duplicate: false }));
  const repo = { accept } as unknown as GithubWebhookRepo;
  const service = new GithubWebhookService(
    repo,
    new ConfigService(withSecret ? env : rootEnvSchema.parse(TEST_ROOT_ENV)),
  );
  return { service, accept };
}

const input = (value = body) => ({
  rawBody: value,
  deliveryId,
  event: 'issues',
  action: 'closed',
  signature: signature(value),
});

describe('GitHub webhook verification', () => {
  test('verifies the raw body and keeps only the required payload fields', async () => {
    const { service, accept } = setup();
    await expect(service.handle(input())).resolves.toEqual({ received: true, duplicate: false });
    expect(accept).toHaveBeenCalledWith(
      expect.objectContaining({
        deliveryId,
        event: 'issues',
        payload: expect.objectContaining({
          repository: { id: 123, full_name: 'team/api' },
          issue: { number: 7, state: 'closed' },
        }),
      }),
    );
    const accepted = accept.mock.calls[0]?.[0];
    expect(accepted?.payload).not.toHaveProperty('labels');
  });

  test('rejects a modified body before durable acceptance', async () => {
    const { service, accept } = setup();
    const changed = Buffer.from(body.toString().replace('closed', 'open'));
    await expect(service.handle({ ...input(), rawBody: changed })).rejects.toMatchObject({
      status: 400,
    });
    expect(accept).not.toHaveBeenCalled();
  });

  test('fails closed when the webhook secret is absent', async () => {
    const { service, accept } = setup(false);
    await expect(service.handle(input())).rejects.toMatchObject({ status: 503 });
    expect(accept).not.toHaveBeenCalled();
  });

  test('rejects malformed JSON and unsupported events', async () => {
    const { service, accept } = setup();
    const malformed = Buffer.from('{');
    await expect(service.handle(input(malformed))).rejects.toMatchObject({ status: 400 });
    await expect(service.handle({ ...input(), event: 'push' })).rejects.toMatchObject({
      status: 400,
    });
    expect(accept).not.toHaveBeenCalled();
  });
});
