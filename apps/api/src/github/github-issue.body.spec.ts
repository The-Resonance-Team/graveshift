import { describe, expect, test } from 'bun:test';

import { HAUNTING_FIXTURE, HAUNTING_SECRET } from '../hauntings/testing/haunting.fixture';
import { workFromHaunting } from '../work-items/work-haunting.mapper';
import { issueBody, issueTitle, prCommentBody } from './github-issue.body';

const prepared = workFromHaunting('project-1', HAUNTING_FIXTURE, []);
const diagnosis = prepared.diagnosis;

describe('GitHub outbound summaries', () => {
  test('publishes a redacted summary without evidence excerpts or raw detection data', () => {
    const body = issueBody({ ...prepared, marker: 'graveshift:fixture' });
    expect(body).toContain('graveshift:fixture');
    expect(body).toContain('Service:');
    expect(body).toContain('api');
    expect(body).toContain('Confidence: 90%');
    expect(body).not.toContain(HAUNTING_SECRET);
    expect(body).not.toContain(diagnosis.evidence[0]?.excerpt ?? '');
    expect(body).not.toContain('detection-1');
    expect(body).not.toContain(diagnosis.rootCause);
    expect(issueTitle(prepared.item)).toContain('Graveshift: api');
    expect(issueTitle(prepared.item)).not.toContain(HAUNTING_SECRET);
  });

  test.each([
    'http://github.com/team/api/pull/3',
    'https://github.com/team/api/pull/4',
    'https://github.com/team/api/pull/3?token=secret',
    'https://user@github.com/team/api/pull/3',
  ])('rejects an unsafe pull request URL: %s', (url) => {
    expect(
      prCommentBody({ marker: 'graveshift-pr:fixture', repo: 'team/api', number: 3, url }),
    ).toBeUndefined();
  });

  test('links only the matching draft pull request', () => {
    expect(
      prCommentBody({
        marker: 'graveshift-pr:fixture',
        repo: 'team/api',
        number: 3,
        url: 'https://github.com/team/api/pull/3',
      }),
    ).toContain('https://github.com/team/api/pull/3');
  });
});
