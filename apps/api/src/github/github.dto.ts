import { ApiProperty } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export const GITHUB_OAUTH_ISSUER = 'https://github.com/login/oauth';

export class GithubRepositoryDto {
  @IsString()
  @MinLength(1)
  @MaxLength(20)
  projectId!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(100)
  service!: string;
}

export class GithubRepositoryListDto {
  @ApiProperty({ pattern: '^[0-9]{1,20}$' })
  @Matches(/^[0-9]{1,20}$/)
  projectId!: string;
}

export class GithubConnectDto {
  @ApiProperty({ pattern: '^[0-9]{1,20}$' })
  @Matches(/^[0-9]{1,20}$/)
  projectId!: string;

  @ApiProperty({ pattern: '^[1-9][0-9]{0,14}$' })
  @Matches(/^[1-9][0-9]{0,14}$/)
  installationId!: string;

  @ApiProperty({ maxLength: 201 })
  @Matches(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/)
  @MaxLength(201)
  fullName!: string;

  @ApiProperty({ minLength: 1, maxLength: 100 })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  service!: string;
}

export class GithubIssueSettingsDto {
  @ApiProperty({ pattern: '^[0-9]{1,20}$' })
  @Matches(/^[0-9]{1,20}$/)
  projectId!: string;

  @ApiProperty({ minLength: 1, maxLength: 100 })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  service!: string;

  @ApiProperty()
  @IsBoolean()
  autoIssues!: boolean;

  @ApiProperty({ default: false })
  @IsBoolean()
  confirmPublic!: boolean;
}

export class GithubCallbackDto {
  @ApiProperty({ minLength: 1, maxLength: 4096 })
  @IsString()
  @MinLength(1)
  @MaxLength(4096)
  code!: string;

  @ApiProperty({ pattern: '^[A-Za-z0-9_-]{43}$' })
  @Matches(/^[A-Za-z0-9_-]{43}$/)
  state!: string;

  @ApiProperty({ required: false, enum: [GITHUB_OAUTH_ISSUER] })
  @IsOptional()
  @IsString()
  @IsIn([GITHUB_OAUTH_ISSUER])
  iss?: string;
}
