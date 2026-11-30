import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class GithubWebhookInstallationDto {
  @IsInt()
  @Min(1)
  id!: number;
}

export class GithubWebhookRepositoryDto {
  @IsInt()
  @Min(1)
  id!: number;

  @IsString()
  @MaxLength(201)
  full_name!: string;
}

export class GithubWebhookIssueDto {
  @IsInt()
  @Min(1)
  number!: number;

  @IsIn(['open', 'closed'])
  state!: 'open' | 'closed';
}

export class GithubWebhookPullRequestDto {
  @IsInt()
  @Min(1)
  number!: number;

  @IsBoolean()
  merged!: boolean;

  @IsOptional()
  @IsUrl({ protocols: ['https'], require_protocol: true })
  html_url?: string;
}

export class GithubWebhookPayloadDto {
  @IsOptional()
  @ValidateNested()
  @Type(() => GithubWebhookInstallationDto)
  installation?: GithubWebhookInstallationDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => GithubWebhookRepositoryDto)
  repository?: GithubWebhookRepositoryDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => GithubWebhookIssueDto)
  issue?: GithubWebhookIssueDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => GithubWebhookPullRequestDto)
  pull_request?: GithubWebhookPullRequestDto;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => GithubWebhookRepositoryDto)
  repositories_removed?: GithubWebhookRepositoryDto[];
}
