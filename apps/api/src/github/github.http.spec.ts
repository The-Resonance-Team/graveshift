import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import request from 'supertest';

import { InternalGuard } from '../internal/internal.guard';
import { ProjectGrant } from '../internal/project-grant';
import { testProjectGrant } from '../internal/testing/project-grant.fixture';
import { GithubController } from './controllers/github.controller';
import { GithubRepo } from './github.repo';
import { GithubService } from './services/github.service';

const token = 'github-test-internal-only-32-chars';
const find = mock<GithubRepo['forService']>(async () => undefined);
let app: INestApplication;

describe('private GitHub repository boundary', () => {
  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [GithubController],
      providers: [
        GithubService,
        InternalGuard,
        { provide: ProjectGrant, useValue: testProjectGrant(['project-1']) },
        {
          provide: ConfigService,
          useValue: new ConfigService({ GRAVESHIFT_API_INTERNAL_TOKEN: token }),
        },
        { provide: GithubRepo, useValue: { forService: find } },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, errorHttpStatusCode: 422 }),
    );
    await app.init();
  });

  afterAll(async () => app.close());

  test('rejects unauthenticated and foreign Project requests before repository access', async () => {
    await request(app.getHttpServer()).post('/internal/github/repository').send({}).expect(401);
    await request(app.getHttpServer())
      .post('/internal/github/repository')
      .set('Authorization', `Bearer ${token}`)
      .send({ projectId: 'foreign', service: 'api' })
      .expect(403);
    expect(find).not.toHaveBeenCalled();
  });

  test('rejects undeclared fields and returns null when no grant exists', async () => {
    await request(app.getHttpServer())
      .post('/internal/github/repository')
      .set('Authorization', `Bearer ${token}`)
      .send({ projectId: 'project-1', service: 'api', extra: true })
      .expect(422);
    const response = await request(app.getHttpServer())
      .post('/internal/github/repository')
      .set('Authorization', `Bearer ${token}`)
      .send({ projectId: 'project-1', service: 'api' })
      .expect(200);
    expect(response.body).toBeNull();
    expect(find).toHaveBeenCalledWith('project-1', 'api');
  });

  test('returns the accessible repository for the granted Project and service', async () => {
    const repo = {
      id: 'link-1',
      githubId: '123',
      installationId: '456',
      fullName: 'example/repo',
      private: true,
      accessible: true,
      autoIssues: false,
      publicConfirmed: false,
    };
    find.mockResolvedValueOnce(repo as never);
    const response = await request(app.getHttpServer())
      .post('/internal/github/repository')
      .set('Authorization', `Bearer ${token}`)
      .send({ projectId: 'project-1', service: 'api' })
      .expect(200);
    expect(response.body).toEqual(repo);
  });
});
