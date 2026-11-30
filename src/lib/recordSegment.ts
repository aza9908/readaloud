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
    const stop = () => { if (recorder.state !== "inactive") recorder.stop(); };
    const timer = setTimeout(stop, maxSeconds * 1000);
    const cleanup = () => {
      clearTimeout(timer);
      stopSignal?.removeEventListener("abort", stop);
    };
    recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
    recorder.onerror = () => { cleanup(); resolve(null); };
    recorder.onstop = async () => {
      cleanup();
      const durationSec = Math.min(maxSeconds, (performance.now() - startedAt) / 1000);
      try {
        const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
        if (!bytes.length) { resolve(null); return; }
        let binary = "";
        for (const byte of bytes) binary += String.fromCharCode(byte);
        resolve({ base64: btoa(binary), mimeType, durationSec });
      } catch { resolve(null); }
    };
    try {
      recorder.start();
      stopSignal?.addEventListener("abort", stop, { once: true });
    } catch { cleanup(); resolve(null); }
  });
}
