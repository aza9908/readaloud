// Batch small rendering quanta into ~21 ms at 48 kHz, keeping recognition off the audio thread.
// Larger batches held the end of every word back by up to 85 ms before a look could include it.
const CHUNK = 1024;

class ReaderMicrophone extends AudioWorkletProcessor {
  constructor() {
    super();
    this.chunk = new Float32Array(CHUNK);
    this.used = 0;
    this.finished = false;
    this.port.onmessage = ({ data }) => {
      if (data !== "finish" || this.finished) return;
      this.finished = true;
      if (this.used) this.port.postMessage(this.chunk.slice(0, this.used));
      this.used = 0;
      this.port.postMessage("finished");
    };
  }

  process(inputs) {
    if (this.finished) return false;
    const input = inputs[0]?.[0];
    if (!input) return true;
    let offset = 0;
    while (offset < input.length) {
      const count = Math.min(input.length - offset, this.chunk.length - this.used);
      this.chunk.set(input.subarray(offset, offset + count), this.used);
      this.used += count;
      offset += count;
      if (this.used === this.chunk.length) {
        this.port.postMessage(this.chunk, [this.chunk.buffer]);
        this.chunk = new Float32Array(CHUNK);
        this.used = 0;
      }
    }
    return true;
  }
}
registerProcessor("bookser-reading-input", ReaderMicrophone);
