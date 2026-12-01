export function recordingFormat(): string | undefined {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function" || !navigator.mediaDevices?.getUserMedia) return;
  return ["audio/mp4;codecs=mp4a.40.2", "audio/webm;codecs=opus", "audio/mp4", "audio/webm", "audio/ogg;codecs=opus"]
    .find(type => MediaRecorder.isTypeSupported(type));
}

export interface RecordedSegment { base64: string; mimeType: string; durationSec: number }

export function recordSegment(stream: MediaStream, maxSeconds: number, stopSignal?: AbortSignal): Promise<RecordedSegment | null> {
  const mimeType = recordingFormat();
  if (!mimeType || stopSignal?.aborted) return Promise.resolve(null);

  return new Promise(resolve => {
    const chunks: Blob[] = [];
    let recorder: MediaRecorder;
    try { recorder = new MediaRecorder(stream, { mimeType }); } catch { resolve(null); return; }
    const startedAt = performance.now();
    let settling: ReturnType<typeof setTimeout> | undefined;
    const finish = (segment: RecordedSegment | null) => {
      clearTimeout(timer);
      clearTimeout(settling);
      stopSignal?.removeEventListener("abort", stop);
      resolve(segment);
    };
    const stop = () => {
      if (recorder.state === "inactive") { finish(null); return; }
      settling = setTimeout(() => finish(null), 1500);
      try { recorder.stop(); } catch { finish(null); }
    };
    const timer = setTimeout(stop, maxSeconds * 1000);
    recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
    recorder.onerror = () => finish(null);
    recorder.onstop = async () => {
      const durationSec = Math.min(maxSeconds, (performance.now() - startedAt) / 1000);
      try {
        const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
        if (!bytes.length) { finish(null); return; }
        let binary = "";
        for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
        finish({ base64: btoa(binary), mimeType, durationSec });
      } catch { finish(null); }
    };
    try {
      recorder.start();
      stopSignal?.addEventListener("abort", stop, { once: true });
    } catch { finish(null); }
  });
}
