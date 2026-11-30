import { createHmac, timingSafeEqual } from 'node:crypto';
import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

import type { RootEnv } from '../../config/env.schema';
import { GithubWebhookPayloadDto } from '../dto/github-webhook.dto';
import { GithubWebhookRepo } from '../github-webhook.repo';

const EVENTS = new Set([
  'issues',
  'pull_request',
  'installation_repositories',
  'installation',
  'ping',
]);
const DELIVERY = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SIGNATURE = /^sha256=[0-9a-f]{64}$/i;

@Injectable()
export class GithubWebhookService {
  constructor(
    private readonly repo: GithubWebhookRepo,
    private readonly config: ConfigService<RootEnv, true>,
  ) {}

  async handle(input: {
    rawBody: Buffer;
    deliveryId: string | undefined;
    event: string | undefined;
    action: string | undefined;
    signature: string | undefined;
  }): Promise<{ received: true; duplicate: boolean }> {
    const secret = this.config.get('GRAVESHIFT_GITHUB_WEBHOOK_SECRET', { infer: true });
    if (!secret) throw new ServiceUnavailableException('GitHub webhooks are not configured');
    if (
      input.rawBody.length === 0 ||
      input.rawBody.length > 1_048_576 ||
      input.deliveryId === undefined ||
      !DELIVERY.test(input.deliveryId) ||
      input.event === undefined ||
      !EVENTS.has(input.event) ||
      (input.action !== undefined && (input.action.length === 0 || input.action.length > 100)) ||
      input.signature === undefined ||
      !SIGNATURE.test(input.signature)
    )
      throw new BadRequestException('GitHub webhook headers or body are invalid');
    const expected = createHmac('sha256', secret).update(input.rawBody).digest();
    const provided = Buffer.from(input.signature.slice(7), 'hex');
    if (provided.length !== expected.length || !timingSafeEqual(provided, expected))
      throw new BadRequestException('GitHub webhook signature is invalid');
    let json: unknown;
    try {
      json = JSON.parse(input.rawBody.toString('utf8')) as unknown;
    } catch {
      throw new BadRequestException('GitHub webhook body is invalid');
    }
    if (typeof json !== 'object' || json === null || Array.isArray(json))
      throw new BadRequestException('GitHub webhook payload is invalid');
    const payload = plainToInstance(GithubWebhookPayloadDto, json);
    // GitHub owns the full payload. Validate and retain only the fields this integration needs.
    if (validateSync(payload, { whitelist: true, forbidNonWhitelisted: false }).length > 0)
      throw new BadRequestException('GitHub webhook payload is invalid');
    if (
      input.event === 'issues' &&
      (payload.repository === undefined || payload.issue === undefined)
    )
      throw new BadRequestException('GitHub issue payload is incomplete');
    if (
      input.event === 'pull_request' &&
      (payload.repository === undefined || payload.pull_request === undefined)
    )
      throw new BadRequestException('GitHub pull request payload is incomplete');
    if (
      ['installation_repositories', 'installation'].includes(input.event) &&
      payload.installation === undefined
    )
      throw new BadRequestException('GitHub installation payload is incomplete');
    const result = await this.repo.accept({
      deliveryId: input.deliveryId,
      event: input.event,
      action: input.action,
      payloadHash: createHmac('sha256', secret).update(input.rawBody).digest('hex'),
      payload,
    });
    return { received: true as const, duplicate: result.duplicate };
  }
}
