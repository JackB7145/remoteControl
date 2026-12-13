export const HEADER_BYTES = 20;

/**
 * Splits the capture worker's stdout byte stream back into frames.
 * Each frame is a 20-byte header (5 little-endian int32s) followed by `length` JPEG bytes.
 */
export class FrameReader {
  #buffer = Buffer.alloc(0);

  /** Adds a chunk and returns every frame it completed (possibly none). */
  push(chunk) {
    this.#buffer = this.#buffer.length ? Buffer.concat([this.#buffer, chunk]) : chunk;
    const frames = [];

    while (this.#buffer.length >= HEADER_BYTES) {
      const length = this.#buffer.readInt32LE(0);
      if (length < 0) throw new Error(`Corrupt frame header (length ${length})`);
      const end = HEADER_BYTES + length;
      if (this.#buffer.length < end) break;

      frames.push({
        jpeg: length > 0 ? Buffer.from(this.#buffer.subarray(HEADER_BYTES, end)) : null,
        screenWidth: this.#buffer.readInt32LE(4),
        screenHeight: this.#buffer.readInt32LE(8),
        cursorX: this.#buffer.readInt32LE(12),
        cursorY: this.#buffer.readInt32LE(16),
      });
      this.#buffer = this.#buffer.subarray(end);
    }

    return frames;
  }

  reset() {
    this.#buffer = Buffer.alloc(0);
  }
}
