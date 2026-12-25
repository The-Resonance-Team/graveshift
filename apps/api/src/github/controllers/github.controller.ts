import { Body, Controller, HttpCode, Post, Res, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';

import { InternalGuard } from '../../internal/internal.guard';
import { GithubRepositoryDto } from '../github.dto';
import { GithubService } from '../services/github.service';

interface JsonReply {
  status(code: number): JsonReply;
  json(value: unknown): void;
}

@ApiExcludeController()
@UseGuards(InternalGuard)
@Controller('internal/github')
export class GithubController {
  constructor(private readonly github: GithubService) {}

  @Post('repository')
  @HttpCode(200)
  async repository(@Body() input: GithubRepositoryDto, @Res() response: JsonReply): Promise<void> {
    response.status(200).json(await this.github.forService(input));
  }
}
