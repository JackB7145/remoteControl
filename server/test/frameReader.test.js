import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FrameReader, HEADER_BYTES } from '../src/frameReader.js';

function encode(jpeg, [w, h, x, y]) {
  const header = Buffer.alloc(HEADER_BYTES);
  [jpeg.length, w, h, x, y].forEach((v, i) => header.writeInt32LE(v, i * 4));
  return Buffer.concat([header, jpeg]);
}

test('parses frames split across arbitrary chunk boundaries', () => {
  const stream = Buffer.concat([
    encode(Buffer.from('first'), [2560, 1440, 10, -20]),
    encode(Buffer.from('second!'), [1920, 1080, 0, 0]),
  ]);
  const reader = new FrameReader();
  const frames = [];
  for (let i = 0; i < stream.length; i += 3) frames.push(...reader.push(stream.subarray(i, i + 3)));

  assert.equal(frames.length, 2);
  assert.equal(frames[0].jpeg.toString(), 'first');
  assert.deepEqual(
    [frames[0].screenWidth, frames[0].screenHeight, frames[0].cursorX, frames[0].cursorY],
    [2560, 1440, 10, -20],
  );
  assert.equal(frames[1].jpeg.toString(), 'second!');
});

test('a zero-length frame means the screen could not be captured', () => {
  const [frame] = new FrameReader().push(encode(Buffer.alloc(0), [100, 50, 1, 2]));
  assert.equal(frame.jpeg, null);
  assert.equal(frame.screenWidth, 100);
});

test('rejects a corrupt header', () => {
  const bad = Buffer.alloc(HEADER_BYTES);
  bad.writeInt32LE(-5, 0);
  assert.throws(() => new FrameReader().push(bad), /Corrupt/);
});
