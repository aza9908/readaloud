/**
 * voiceQueue.ts — whose turn it is to use Shyraq's voice.
 *
 * Owner review 2026-12-10: "иногда Шырак не договаривает свои слова". Every new line used to stop
 * the one being said, so an automatic line (the praise after a page, an idle hint, the next warm-up
 * word, a question after the feedback) cut Shyraq off in the middle of a sentence. Now:
 *  - a line the child asked for (a tap) interrupts at once: the child is always in charge;
 *  - an automatic line waits until the current one has finished, then plays;
 *  - stop() (a tap on stop, a page turn, leaving the screen) also cancels the automatic lines that
 *    were waiting, so nothing old is said after the child moved on.
 *
 * Pure and framework-free (test/voiceQueue.test.mjs); useGuideVoice holds one per screen.
 */
export interface VoiceTurn {
  /** Resolves when this turn ends (finished or interrupted). */
  readonly finished: Promise<void>;
  /** False once stop() or a user line took the voice away. */
  readonly live: boolean;
}

interface Turn extends VoiceTurn { finish: () => void; epoch: number }

export class VoiceQueue {
  private epoch = 0;
  private current: Turn | null = null;

  /** Something is being said (or is about to be). */
  get busy() { return this.current !== null; }

  /**
   * Take the voice. `automatic`: wait for the current line to finish first; null when the wait was
   * cancelled by stop() or by a line the child asked for. Otherwise the current line is interrupted
   * (the caller silences its audio) and the turn is given at once.
   */
  async claim(automatic: boolean): Promise<VoiceTurn | null> {
    if (!automatic) this.interrupt();
    const epoch = this.epoch;
    while (this.current) {
      await this.current.finished;
      if (this.epoch !== epoch) return null;
    }
    let finish!: () => void;
    const finished = new Promise<void>(resolve => { finish = resolve; });
    const queue = this;
    const turn: Turn = { finished, finish, epoch, get live() { return queue.current === turn && queue.epoch === epoch; } };
    this.current = turn;
    return turn;
  }

  /** The turn has finished speaking: the next waiting automatic line may start. */
  release(turn: VoiceTurn | null) {
    if (!turn) return;
    const own = turn as Turn;
    if (this.current === own) this.current = null;
    own.finish();
  }

  /** Stop: the current line ends and every waiting automatic line is dropped. */
  interrupt() {
    this.epoch++;
    const current = this.current;
    this.current = null;
    current?.finish();
    return current !== null;
  }
}
