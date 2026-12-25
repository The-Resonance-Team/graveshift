import { expect, test } from 'bun:test';

import { createFrameDecoder, encodeFrame } from './relay-frames';

test('reassembles a frame split across headers and payload chunks', () => {
  const frames: Uint8Array[] = [];
  const decoder = createFrameDecoder((frame) => {
    frames.push(frame);
    return true;
  });
  decoder.push(Uint8Array.of(0, 0));
  decoder.push(Uint8Array.of(0, 3, 97));
  expect(frames).toEqual([]);
  decoder.push(Uint8Array.of(98, 99));
  expect(frames).toEqual([Uint8Array.of(97, 98, 99)]);
  expect(() => decoder.finish()).not.toThrow();
});

test('rejects a declared frame larger than eight mebibytes before receiving its body', () => {
  const decoder = createFrameDecoder(() => true);
  expect(() => decoder.push(Uint8Array.of(0, 128, 0, 1))).toThrow('frame too large');
  expect(() => decoder.push(Uint8Array.of(0, 0, 0, 1, 65))).toThrow('decoder closed');
});

test('rejects empty frames and closes the decoder', () => {
  const decoder = createFrameDecoder(() => true);
  expect(() => decoder.push(Uint8Array.of(0, 0, 0, 0))).toThrow('empty relay frame');
  expect(() => decoder.finish()).toThrow('decoder closed');
});

test('rejects an oversized input chunk before processing frames', () => {
  const decoder = createFrameDecoder(() => true);
  expect(() => decoder.push(new Uint8Array(16 * 1024 * 1024 + 1))).toThrow('chunk too large');
  expect(() => decoder.finish()).toThrow('decoder closed');
});

test('delivers coalesced frames incrementally without a chunk-dependent frame limit', () => {
  let received = 0;
  const decoder = createFrameDecoder(() => {
    received++;
    return true;
  });
  const chunk = new Uint8Array(257 * 5);
  for (let index = 0; index < 257; index++) {
    chunk[index * 5 + 3] = 1;
    chunk[index * 5 + 4] = 65;
  }
  decoder.push(chunk);
  expect(received).toBe(257);
});

test('encodes payloads using a big-endian byte-length header', () => {
  expect(encodeFrame(Uint8Array.of(97, 98, 99))).toEqual(Uint8Array.of(0, 0, 0, 3, 97, 98, 99));
});

test('accepts a two-mebibyte payload for source plus JSON encoding overhead', () => {
  const payload = new Uint8Array(2 * 1024 * 1024);
  expect(encodeFrame(payload).length).toBe(2 * 1024 * 1024 + 4);
});

test('closes when the receiver cannot accept a frame', () => {
  const decoder = createFrameDecoder(() => false);
  expect(() => decoder.push(Uint8Array.of(0, 0, 0, 1, 65))).toThrow('frame not accepted');
  expect(() => decoder.finish()).toThrow('decoder closed');
});

test.each([Uint8Array.of(0, 0), Uint8Array.of(0, 0, 0, 2, 65)])(
  'a truncated stream fails closed %#',
  (chunk) => {
    const decoder = createFrameDecoder(() => true);
    decoder.push(chunk);
    expect(() => decoder.finish()).toThrow('incomplete relay frame');
    expect(() => decoder.push(Uint8Array.of(0))).toThrow('decoder closed');
  },
);

test('rejects reentrant decoding even if the receiver catches the nested error', () => {
  let decoder: ReturnType<typeof createFrameDecoder>;
  decoder = createFrameDecoder(() => {
    expect(() => decoder.push(Uint8Array.of(0))).toThrow('decoder is busy');
    return true;
  });
  expect(() => decoder.push(Uint8Array.of(0, 0, 0, 1, 65))).toThrow('decoder closed');
});
