class ReaderMicrophone extends AudioWorkletProcessor {
  constructor(options) {
    super();
    // Align Russian and Kazakh streaming to the 10 ms acoustic hop. Two messages
    // make one packet at 44.1/48 kHz, with no extra partial block to wait
    // for. process() already carries the remainder of each render quantum.
    const { liveReading, alignHops } = options?.processorOptions ?? {};
    this.size = 1024;
    if (liveReading) {
      this.size = alignHops && Number.isInteger(sampleRate / 100)
        ? sampleRate / 100 : 128 * Math.max(1, Math.round(sampleRate * 0.008 / 128));
    }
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
