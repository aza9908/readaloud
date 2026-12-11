"""Prepare and score the public Bookser Kazakh ASR comparison (Python 3.9+)."""
import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import re
import shutil
import statistics
import subprocess
import tarfile
import time
import unicodedata
from urllib.request import urlopen

REVISION = "70bb2e84b976b7e960aa89f1c648e09c59f894dd"
BASE = f"https://huggingface.co/datasets/google/fleurs/resolve/{REVISION}/data/kk_kz"


def fetch(directory, remote, checksum):
    target = directory / Path(remote).name
    if not target.exists():
        temp = target.with_suffix(".part")
        with urlopen(f"{BASE}/{remote}") as src, temp.open("wb") as dst:
            shutil.copyfileobj(src, dst)
        temp.replace(target)
    digest = hashlib.sha256()
    with target.open("rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            digest.update(block)
    if digest.hexdigest() != checksum:
        raise ValueError(f"Wrong checksum for {target}")
    return target


def prepare(directory):
    directory.mkdir(parents=True, exist_ok=True)
    meta = fetch(directory, "test.tsv", "16b40d7a3c0a3be482f3bea949d3297ccdd13e42042683ffd298f8b6e469508a")
    archive = fetch(directory, "audio/test.tar.gz", "f29331a9731a00f544e2cb7d1dbcbb5a4258fd200323811ec837d15dd3c2e8a0")
    rows = [line.split("\t") for line in meta.read_text(encoding="utf-8").splitlines()]
    pool = [r for r in rows if 16000 <= int(r[5]) <= 15 * 16000]
    pool.sort(key=lambda r: hashlib.sha256(("bookser-kk-v1:" + r[1]).encode()).digest())
    selected = {}
    for gender in ("FEMALE", "MALE"):
        for row in [r for r in pool if r[6] == gender][:32]:
            selected[row[1]] = {"path": row[1], "reference": row[2], "seconds": int(row[5]) / 16000}
    assert len(selected) == 64
    found = set()
    with tarfile.open(archive, "r|gz") as archive_file:
        for member in archive_file:
            name = Path(member.name).name
            if member.isfile() and name in selected:
                data = archive_file.extractfile(member).read()
                (directory / name).write_bytes(data)
                subprocess.run([os.environ.get("BOOKSER_FFMPEG", "ffmpeg"), "-v", "error", "-y", "-i", "pipe:0",
                                "-ac", "1", "-ar", "16000", "-f", "s16le", str(directory / (name + ".s16"))],
                               input=data, check=True)
                found.add(name)
    if found != set(selected):
        raise ValueError("Incomplete test archive")
    (directory / "manifest.json").write_text(json.dumps([selected[k] for k in sorted(selected)], ensure_ascii=False))


def edits(a, b):
    prev = list(range(len(b) + 1))
    for i, left in enumerate(a, 1):
        row = [i]
        for j, right in enumerate(b, 1):
            row.append(min(prev[j] + 1, row[-1] + 1, prev[j - 1] + (left != right)))
        prev = row
    return prev[-1]


def tokens(text):
    return re.findall(r"[^\W_]+", unicodedata.normalize("NFKC", text).casefold())


def score(directory, outputs):
    reference = json.loads((directory / "manifest.json").read_text())
    for output in outputs:
        decoded = json.loads(output.read_text())
        by_path = {r["path"]: r for r in decoded}
        if len(decoded) != len(reference) or set(by_path) != {r["path"] for r in reference}:
            raise ValueError(f"Incomplete or duplicated predictions in {output}")
        we = ce = words = chars = 0
        times = []
        for row in reference:
            result = by_path[row["path"]]
            a, b = tokens(row["reference"]), tokens(result["text"])
            we += edits(a, b)
            words += len(a)
            ca, cb = "".join(a), "".join(b)
            ce += edits(ca, cb)
            chars += len(ca)
            times.append(result["ms"])
        rtf = sum(times) / (1000 * sum(r["seconds"] for r in reference))
        p95 = sorted(times)[math.ceil(.95 * len(times)) - 1]
        print(f"{output.stem}: WER {100*we/words:.2f}% ({we}/{words}), CER {100*ce/chars:.2f}% "
              f"({ce}/{chars}), RTF {rtf:.3f}, p50/p95 {statistics.median(times):.0f}/{p95:.0f} ms")


def run_vosk(directory, model_dir, output):
    import vosk  # Optional, only used for the two Vosk baselines.
    vosk.SetLogLevel(-1)
    model = vosk.Model(str(model_dir))
    results = []
    for row in json.loads((directory / "manifest.json").read_text()):
        audio = (directory / (row["path"] + ".s16")).read_bytes()
        start = time.perf_counter()
        recognizer = vosk.KaldiRecognizer(model, 16000)
        parts = []
        for index in range(0, len(audio), 16000):
            if recognizer.AcceptWaveform(audio[index:index + 16000]):
                parts.append(json.loads(recognizer.Result())["text"])
        parts.append(json.loads(recognizer.FinalResult())["text"])
        results.append({"path": row["path"], "text": " ".join(parts).strip(), "ms": 1000 * (time.perf_counter() - start)})
    output.write_text(json.dumps(results, ensure_ascii=False))


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    commands = cli.add_subparsers(dest="command", required=True)
    for command in ("prepare", "score", "vosk"):
        sub = commands.add_parser(command)
        sub.add_argument("directory", type=Path)
        if command == "score":
            sub.add_argument("outputs", type=Path, nargs="+")
        elif command == "vosk":
            sub.add_argument("model_dir", type=Path)
            sub.add_argument("output", type=Path)
    args = cli.parse_args()
    if args.command == "prepare":
        prepare(args.directory)
    elif args.command == "score":
        score(args.directory, args.outputs)
    else:
        run_vosk(args.directory, args.model_dir, args.output)
