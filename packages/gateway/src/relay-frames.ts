const MAX_FRAME_BYTES = 8 * 1024 * 1024;

export function encodeFrame(body: Uint8Array): Uint8Array {
  if (body.length === 0 || body.length > MAX_FRAME_BYTES) {
    throw new Error('invalid relay frame size');
  }
  const frame = new Uint8Array(4 + body.length);
  new DataView(frame.buffer).setUint32(0, body.length);
  frame.set(body, 4);
  return frame;
}

// The receiver must synchronously admit each frame to its own bounded queue.
// Returning false closes the decoder rather than buffering work without limit.
// The transport must bound incoming messages before it allocates their bytes.
export function createFrameDecoder(onFrame: (frame: Uint8Array) => boolean) {
  const header = new Uint8Array(4);
  let headerBytes = 0;
  let body: Uint8Array | undefined;
  let bodyBytes = 0;
  let closed = false;
  let processing = false;

  return {
    push(chunk: Uint8Array): void {
      if (closed) throw new Error('relay decoder closed');
      if (processing) {
        closed = true;
        throw new Error('relay decoder is busy');
      }
      if (chunk.length > 2 * MAX_FRAME_BYTES) {
        closed = true;
        throw new Error('relay chunk too large');
      }
      processing = true;
      let offset = 0;
      try {
        while (offset < chunk.length) {
          if (body === undefined) {
            const count = Math.min(4 - headerBytes, chunk.length - offset);
            header.set(chunk.subarray(offset, offset + count), headerBytes);
            headerBytes += count;
            offset += count;
            if (headerBytes < 4) continue;
            const length = new DataView(header.buffer).getUint32(0);
            if (length === 0) throw new Error('empty relay frame');
            if (length > MAX_FRAME_BYTES) throw new Error('relay frame too large');
            body = new Uint8Array(length);
            headerBytes = 0;
          }
          const count = Math.min(body.length - bodyBytes, chunk.length - offset);
          body.set(chunk.subarray(offset, offset + count), bodyBytes);
          bodyBytes += count;
          offset += count;
          if (bodyBytes === body.length) {
            const frame = body;
            body = undefined;
            bodyBytes = 0;
            if (onFrame(frame) !== true) throw new Error('relay frame not accepted');
            if (closed) throw new Error('relay decoder closed');
          }
        }
      } catch (error) {
        closed = true;
        body = undefined;
        throw error;
      } finally {
        processing = false;
      }
    },
    finish(): void {
      if (closed) throw new Error('relay decoder closed');
      if (processing) {
        closed = true;
        throw new Error('relay decoder is busy');
      }
      closed = true;
      if (headerBytes !== 0 || body !== undefined) throw new Error('incomplete relay frame');
    },
  };
}
