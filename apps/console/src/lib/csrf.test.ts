import { describe, expect, test } from 'bun:test';

import { isTrustedMutation } from './csrf';

const trusted = {
  method: 'POST',
  origin: 'https://console.example.test',
  fetchSite: 'same-origin',
  requestOrigin: 'https://console.example.test',
  configuredOrigin: 'https://console.example.test',
};

describe('BFF mutation origin gate', () => {
  test('accepts same-origin browser mutations and idempotent reads', () => {
    expect(isTrustedMutation(trusted)).toBe(true);
    expect(
      isTrustedMutation({
        ...trusted,
        method: 'GET',
        origin: 'https://foreign.example.test',
        fetchSite: 'cross-site',
      }),
    ).toBe(true);
  });

  test('rejects missing, foreign, or cross-site mutation origins', () => {
    expect(isTrustedMutation({ ...trusted, origin: null })).toBe(false);
    expect(isTrustedMutation({ ...trusted, origin: 'https://foreign.example.test' })).toBe(false);
    expect(isTrustedMutation({ ...trusted, fetchSite: 'cross-site' })).toBe(false);
  });

  test('uses the configured public origin behind a proxy', () => {
    expect(isTrustedMutation({ ...trusted, requestOrigin: 'http://127.0.0.1:3001' })).toBe(true);
  });
});
