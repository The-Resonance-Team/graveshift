import { expect, test } from 'bun:test';

import { chooseSandboxSize } from './sandbox-sizing';

test('starts with small when a workload has no measured runs', () => {
  expect(
    chooseSandboxSize({
      rates: { micro: 0.00001944, small: 0.00003889, medium: 0.00007778 },
      deadlineMs: 900_000,
      history: [],
    }),
  ).toBe('small');
});

test('chooses the least expensive measured successful size within the deadline', () => {
  expect(
    chooseSandboxSize({
      rates: { micro: 0.00001944, small: 0.00003889, medium: 0.00007778 },
      deadlineMs: 900_000,
      history: [
        { size: 'micro', durationMs: 800_000, outcome: 'success' },
        { size: 'small', durationMs: 200_000, outcome: 'success' },
        { size: 'medium', durationMs: 40_000, outcome: 'success' },
      ],
    }),
  ).toBe('medium');
});

test('does not choose a size when its latest run exceeded the deadline', () => {
  expect(
    chooseSandboxSize({
      rates: { small: 0.00003889, medium: 0.00007778 },
      deadlineMs: 900_000,
      history: [
        { size: 'small', durationMs: 40_000, outcome: 'success' },
        { size: 'medium', durationMs: 120_000, outcome: 'success' },
        { size: 'small', durationMs: 900_000, outcome: 'timeout' },
      ],
    }),
  ).toBe('medium');
});

test('rejects missing prices instead of choosing a size with unknown cost', () => {
  expect(() => chooseSandboxSize({ rates: {}, deadlineMs: 900_000, history: [] })).toThrow();
});

test('ignores invalid prices and measurements when comparing sizes', () => {
  expect(
    chooseSandboxSize({
      rates: { small: 0.00003889, medium: -1 },
      deadlineMs: 900_000,
      history: [
        { size: 'small', durationMs: 100_000, outcome: 'success' },
        { size: 'medium', durationMs: 1, outcome: 'success' },
      ],
    }),
  ).toBe('small');
});

test('tries the next larger priced size on a later run after a timeout', () => {
  expect(
    chooseSandboxSize({
      rates: { small: 0.00003889, medium: 0.00007778, large: 0.00015556 },
      deadlineMs: 900_000,
      history: [{ size: 'small', durationMs: 900_000, outcome: 'timeout' }],
    }),
  ).toBe('medium');
});

test('does not repeat a timed-out size when no larger size is available', () => {
  expect(() =>
    chooseSandboxSize({
      rates: { small: 0.00003889 },
      deadlineMs: 900_000,
      history: [{ size: 'small', durationMs: 900_000, outcome: 'timeout' }],
    }),
  ).toThrow();
});

test('rejects an invalid deadline', () => {
  expect(() =>
    chooseSandboxSize({ rates: { small: 0.00003889 }, deadlineMs: 0, history: [] }),
  ).toThrow();
});

test('honors an operator size override with a known price', () => {
  expect(
    chooseSandboxSize({
      rates: { small: 0.00003889, medium: 0.00007778 },
      deadlineMs: 900_000,
      history: [],
      override: 'medium',
    }),
  ).toBe('medium');
});
