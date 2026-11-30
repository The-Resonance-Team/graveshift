import { Body, Controller, Get, Header, HttpCode, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';

import { RequestAccountId } from '../../identity/controllers/account.controller';
import { AccountAuthGuard } from '../../identity/guards/account-auth.guard';
import { GithubCallbackDto, GithubConnectDto } from '../github.dto';
import { GithubConnectService } from '../services/github-connect.service';

@ApiTags('github')
@Controller('api/github')
export class GithubConnectController {
  constructor(private readonly github: GithubConnectService) {}

  @Post('connect')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @UseGuards(AccountAuthGuard)
  @ApiBearerAuth()
  @ApiOkResponse({
    description: 'A one-use GitHub authorization URL bound to the Account and Project.',
    standardSchema: z.object({ authorizationUrl: z.url() }),
  })
  start(@RequestAccountId() accountId: string, @Body() input: GithubConnectDto) {
    return this.github.start(accountId, input);
  }

  @Get('callback')
  @Header('Cache-Control', 'no-store')
  @Header('Referrer-Policy', 'no-referrer')
  @ApiOkResponse({
    description: 'The GitHub repository was verified and linked to the Project.',
    standardSchema: z.object({ connected: z.literal(true) }),
  })
  finish(@Query() input: GithubCallbackDto) {
    return this.github.finish(input);
  }
}
