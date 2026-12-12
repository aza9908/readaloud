class ReaderMicrophone extends AudioWorkletProcessor {
  constructor(options) {
    super();
    // Live syllable tracking needs samples before the next paint. Batch about 8 ms in
    // whole 128-frame render quanta (125 messages/s at 16, 48 and 96 kHz). The other
    // recognizers still receive their usual 1024 samples, including during dictation.
    this.size = options?.processorOptions?.liveReading
      ? 128 * Math.max(1, Math.round(sampleRate * 0.008 / 128)) : 1024;
    this.chunk = new Float32Array(this.size);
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
        this.chunk = new Float32Array(this.size);
        this.used = 0;
      }
    }
    return true;
  }
}
registerProcessor("bookser-reading-input", ReaderMicrophone);
