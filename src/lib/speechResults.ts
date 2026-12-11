export interface SpeechResultEvent {
  results: ArrayLike<{ 0: { transcript: string; confidence?: number }; isFinal: boolean }>;
  resultIndex: number;
}

export interface LocalSpeechRecognition {
  processLocally: boolean;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  lang: string;
  onstart: (() => void) | null;
  onspeechstart?: (() => void) | null;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  start(): void;
  stop(): void;
  abort?(): void;
}

export function localRecognitionConstructor() {
  type Constructor = new () => LocalSpeechRecognition;
  const browser = window as Window & { SpeechRecognition?: Constructor; webkitSpeechRecognition?: Constructor };
  return [browser.SpeechRecognition, browser.webkitSpeechRecognition]
    .find(Ctor => Ctor && "processLocally" in Ctor.prototype);
}

/** Continuous recognition normally appends final results. Some engines replace their result list between utterances. */
export class SpeechResults {
  private finals: string[] = [];

  read(event: SpeechResultEvent, minimumConfidence?: number): { utterances: string[]; interim: string } {
    const items = Array.from(event.results);
    const firstChange = Math.max(0, event.resultIndex || 0);
    if (items.length < this.finals.length || (firstChange < this.finals.length && items[firstChange] &&
        (!items[firstChange].isFinal || items[firstChange][0]?.transcript.trim() !== this.finals[firstChange]))) {
      let common = 0;
      while (common < this.finals.length && items[common]?.isFinal &&
          items[common][0]?.transcript.trim() === this.finals[common]) common++;
      this.finals.length = common;
    }
    const utterances: string[] = [], partials: string[] = [];
    for (let i = this.finals.length; i < items.length; i++) {
      const item = items[i];
      const text = item[0]?.transcript.trim() ?? "";
      if (item.isFinal) {
        this.finals.push(text);
        const confidence = item[0]?.confidence ?? 0;
        utterances.push(text && minimumConfidence !== undefined && !(confidence >= minimumConfidence) ? "[unk]" : text);
      } else if (text) partials.push(text);
    }
    return {utterances, interim: partials.join(" ")};
  }
}
