"""Private JSON-lines bridge: python3 -u reading-stream.py LIBVOSK MODEL_ROOT."""

import base64
import ctypes
import json
import os
import select
import sys
import time

RATE = 16000
MAX_SESSIONS = 16
IDLE_SECONDS = 30
MAX_PACKET = 2 * RATE * 2  # two seconds, signed 16-bit mono
MAX_LINE = 4 * ((MAX_PACKET + 2) // 3) + 2048
MAX_PHRASE = 30 * RATE * 2


def load_vosk(path):
    # Use the C ABI in the wheel, without importing the Python package or
    # bringing in any of its download, network or CLI dependencies.
    lib = ctypes.CDLL(path)
    ptr, string, integer = ctypes.c_void_p, ctypes.c_char_p, ctypes.c_int

    def bind(name, result, *args):
        fn = getattr(lib, "vosk_" + name)
        fn.argtypes = args
        fn.restype = result

    bind("set_log_level", None, integer)
    bind("model_new", ptr, string)
    bind("model_free", None, ptr)
    bind("recognizer_new", ptr, ptr, ctypes.c_float)
    bind("recognizer_free", None, ptr)
    bind("recognizer_accept_waveform", integer, ptr, string, integer)
    for kind in ("partial_result", "result", "final_result"):
        bind("recognizer_" + kind, string, ptr)
    lib.vosk_set_log_level(-1)
    return lib


class Streams:
    def __init__(self, lib, root):
        self.lib = lib
        self.root = root
        self.models = {}
        self.active = {}

    def start(self, sid, language):
        if language not in ("ru", "en", "kk") or sid in self.active or len(self.active) >= MAX_SESSIONS:
            raise ValueError
        if language not in self.models:
            path = os.path.join(self.root, language, "model")
            model = self.lib.vosk_model_new(os.fsencode(path))
            if not model:
                raise RuntimeError
            self.models[language] = model
        # No page grammar. A tentative word must come from the microphone.
        recognizer = self.lib.vosk_recognizer_new(self.models[language], RATE)
        if not recognizer:
            raise RuntimeError
        self.active[sid] = (recognizer, 0, time.monotonic())

    def end(self, sid):
        item = self.active.pop(sid, None)
        if item:
            self.lib.vosk_recognizer_free(item[0])

    def expire(self):
        now = time.monotonic()
        timeout = None
        for sid, (_, _, last) in list(self.active.items()):
            left = last + IDLE_SECONDS - now
            if left <= 0:
                self.end(sid)
            elif timeout is None or left < timeout:
                timeout = left
        return timeout

    def audio(self, sid, encoded):
        if not isinstance(encoded, str):
            raise ValueError
        pcm = base64.b64decode(encoded, validate=True)
        if not pcm or len(pcm) > MAX_PACKET or len(pcm) % 2:
            raise ValueError
        recognizer, size, _ = self.active[sid]
        try:
            status = self.lib.vosk_recognizer_accept_waveform(recognizer, pcm, len(pcm))
            size += len(pcm)
            # Vosk starts a fresh hypothesis on the next packet after Result
            # or FinalResult. Bound the decoder graph even in unbroken noise.
            if status == 1:
                raw = self.lib.vosk_recognizer_result(recognizer)
            elif status != 0:
                raise RuntimeError
            elif size >= MAX_PHRASE:
                raw = self.lib.vosk_recognizer_final_result(recognizer)
            else:
                # Keep Vosk's best-path partial. PartialWords waits for the
                # alignment lattice and can delay the first visible word.
                raw = self.lib.vosk_recognizer_partial_result(recognizer)
            final = status == 1 or size >= MAX_PHRASE
            text = json.loads(raw)["text" if final else "partial"]
            if not isinstance(text, str):
                raise ValueError
        except Exception:
            # Never continue a potentially corrupted native decoder.
            self.end(sid)
            raise
        self.active[sid] = (recognizer, 0 if final else size, time.monotonic())
        return {"text": text.strip(), "final": final}

    def reply(self, line):
        seq = None
        try:
            request = json.loads(line)
            number = request["id"]
            if type(number) is not int or abs(number) > 2**53 - 1:
                raise ValueError
            seq = number
            sid = request["sid"]
            if not isinstance(sid, str) or not 0 < len(sid) <= 128:
                raise ValueError
            op = request["op"]
            result = {}
            if op == "start":
                self.start(sid, request.get("language"))
            elif op == "audio":
                result = self.audio(sid, request.get("pcm"))
            elif op == "end":
                self.end(sid)
            else:
                raise ValueError
            return {"id": seq, "ok": True, **result}
        except Exception:
            return {"id": seq, "ok": False}

    def close(self):
        for sid in list(self.active):
            self.end(sid)
        for model in self.models.values():
            self.lib.vosk_model_free(model)
        self.models.clear()


def serve(streams, output):
    def send(message):
        output.write(json.dumps(message, ensure_ascii=False, separators=(",", ":")) + "\n")
        output.flush()

    send({"ready": True})
    pending = bytearray()
    while True:
        # Expire even if the parent stops sending traffic. Read the pipe
        # directly so buffered lines cannot get stranded behind select().
        if not select.select([0], [], [], streams.expire())[0]:
            continue
        chunk = os.read(0, 65536)
        if not chunk:
            if pending is None or pending:
                send(streams.reply(pending))
            return
        for index, part in enumerate(chunk.split(b"\n")):
            if index:
                send(streams.reply(pending))
                pending = bytearray()
            if pending is not None:
                if len(pending) + len(part) <= MAX_LINE:
                    pending.extend(part)
                else:
                    pending = None  # Discard through the next newline.


def main():
    # Only this protocol may write to the parent. Silence native diagnostics
    # too: decoder exceptions can contain paths or a child's transcript.
    with os.fdopen(os.dup(1), "w", encoding="utf-8") as output, open(os.devnull, "w") as null:
        os.dup2(null.fileno(), 1)
        os.dup2(null.fileno(), 2)
        os.environ["OPENBLAS_NUM_THREADS"] = "1"
        os.environ["OMP_NUM_THREADS"] = "1"
        streams = Streams(load_vosk(sys.argv[1]), sys.argv[2])
        try:
            serve(streams, output)
        finally:
            streams.close()


if __name__ == "__main__":
    main()
