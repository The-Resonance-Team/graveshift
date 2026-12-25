import type { Diagnosis, WorkItem } from '@graveshift/core';
import { redact } from '@graveshift/redactor';

const clean = (value: string) =>
  redact(value)
    .replace(/\r\n?/g, '\n')
    .replace(/\p{Cc}/gu, (char) => (char === '\n' || char === '\t' ? char : ''))
    .trim();
const line = (value: string) => clean(value).replace(/\s+/g, ' ');

export function issueTitle(item: WorkItem): string {
  return line(`Graveshift: ${item.service} ${item.id}`).slice(0, 240) || 'Graveshift incident';
}

export function issueBody(input: { item: WorkItem; diagnosis: Diagnosis; marker: string }): string {
  const { item, diagnosis, marker } = input;
  return [
    `<!-- ${marker} -->`,
    `Sync marker: ${marker}`,
    '',
    '## Graveshift incident',
    '',
    `- Work item: \`${line(item.id)}\``,
    `- Incident: \`${line(diagnosis.incidentId)}\``,
    `- Service: \`${line(item.service)}\``,
    `- Confidence: ${Math.round(diagnosis.confidence * 100)}%`,
    '',
    '### Summary',
    `Verified incident in ${line(item.service)}. Review the Work item in Graveshift for diagnosis details.`,
    '',
    '> Created by Graveshift. Issue state does not control Haunting state.',
  ].join('\n');
}

export function prCommentBody(input: {
  marker: string;
  repo: string;
  number: number;
  url: string;
}): string | undefined {
  let parsed: URL;
  try {
    parsed = new URL(input.url);
  } catch {
    return undefined;
  }
  if (
    parsed.protocol !== 'https:' ||
    parsed.hostname !== 'github.com' ||
    parsed.username !== '' ||
    parsed.password !== '' ||
    parsed.search !== '' ||
    parsed.hash !== '' ||
    parsed.pathname.toLowerCase() !== `/${input.repo}/pull/${input.number}`.toLowerCase()
  )
    return undefined;
  return [
    `<!-- ${input.marker} -->`,
    `Draft pull request: ${parsed.href}`,
    '',
    '> Graveshift opened this draft. It never merges pull requests automatically.',
  ].join('\n');
}
