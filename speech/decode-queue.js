const { SAMPLE_RATE } = require("./audio");

// A first word has only ~400 ms to return. When the CPU is full, let a
// short live look go before substantially longer windows from other readers.
// Clips and unknown-size inputs are FIFO barriers. At most two passes per
// request, even if new readers keep arriving. No timer or batching delay.
const SHORT = SAMPLE_RATE;
const SAVING = SAMPLE_RATE * 0.75;
const MAX_PASSES = 2;
const MAX_AGE_MS = 400;
const MAX_EXTRA = SAMPLE_RATE * 1.4;

class DecodeQueue {
  #jobs = [];

  get length() { return this.#jobs.length; }

  wait(uid, samples, response, now = performance.now()) {
    if (response.destroyed) return Promise.resolve(false);
    return new Promise(resolve => {
      const job = { uid, samples, at: now, passed: 0, extra: 0, start: () => {
        response.off("close", cancel);
        resolve(true);
      } };
      const cancel = () => {
        const index = this.#jobs.indexOf(job);
        if (index < 0) return;
        this.#jobs.splice(index, 1);
        resolve(false);
      };
      response.once("close", cancel);
      let index = this.#jobs.length;
      if (samples > 0 && samples <= SHORT) {
        while (index) {
          const older = this.#jobs[index - 1];
          if (older.uid === uid || older.samples < samples + SAVING ||
              older.passed >= MAX_PASSES || older.extra + samples > MAX_EXTRA || now - older.at >= MAX_AGE_MS) break;
          older.passed++;
          older.extra += samples;
          index--;
        }
      }
      this.#jobs.splice(index, 0, job);
    });
  }

  next() {
    const job = this.#jobs.shift();
    if (!job) return false;
    job.start();
    return true;
  }
}

module.exports = { DecodeQueue };
