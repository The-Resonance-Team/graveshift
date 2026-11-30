import {
  BadRequestException,
  Controller,
  Header,
  Headers,
  HttpCode,
  Post,
  Req,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';

import { GithubWebhookService } from '../services/github-webhook.service';

interface RawRequest {
  body?: Buffer;
}

@ApiExcludeController()
@Controller('api/github')
export class GithubWebhookController {
  constructor(private readonly github: GithubWebhookService) {}

  @Post('webhook')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  receive(
    @Req() request: RawRequest,
    @Headers('x-github-delivery') deliveryId: string | undefined,
    @Headers('x-github-event') event: string | undefined,
    @Headers('x-github-action') action: string | undefined,
    @Headers('x-hub-signature-256') signature: string | undefined,
  ) {
    if (!Buffer.isBuffer(request.body))
      throw new BadRequestException('GitHub webhook body is required');
    return this.github.handle({ rawBody: request.body, deliveryId, event, action, signature });
  }
}
