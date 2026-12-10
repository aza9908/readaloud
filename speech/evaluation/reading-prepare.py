"""Pick a fixed, speaker-balanced FLEURS test sample for one language (Python 3.9+).

Usage: reading-prepare.py ru|kk|en DIR [COUNT]
       reading-prepare.py ksc DIR [COUNT]
Writes 16 kHz mono PCM16 files and manifest.json with the reference text.
Kazakh reuses the checksummed sample from fleurs.py; other languages print the archive hash.

FLEURS (google/fleurs) is CC BY 4.0. "ksc" takes the test split of the ISSAI Kazakh Speech Corpus
(KSC, OpenSLR SLR102, CC BY 4.0) from its Hugging Face mirror Shirali/ISSAI_KSC_335RS_v_1_1, COUNT
recordings picked by a fixed hash of the utterance id. Needs pyarrow. Nothing is kept beyond the run.
"""
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tarfile
from pathlib import Path
from urllib.request import urlopen

REVISION = "70bb2e84b976b7e960aa89f1c648e09c59f894dd"
CODES = {"ru": "ru_ru", "kk": "kk_kz", "en": "en_us"}
KSC = "https://huggingface.co/api/datasets/Shirali/ISSAI_KSC_335RS_v_1_1"


def fetch(base, directory, remote):
    target = directory / Path(remote).name
    if not target.exists():
        with urlopen(f"{base}/{remote}") as src, target.with_suffix(".part").open("wb") as dst:
            shutil.copyfileobj(src, dst)
        target.with_suffix(".part").replace(target)
    digest = hashlib.sha256()
    with target.open("rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            digest.update(block)
    print(f"{remote} sha256 {digest.hexdigest()}")
    return target


def ksc(directory, count):
    """KSC test split: COUNT utterances of 1-15 s, picked by a fixed hash of the utterance id."""
    import pyarrow.parquet as pq
    directory.mkdir(parents=True, exist_ok=True)
    with urlopen(KSC) as response:
        revision = json.load(response)["sha"]
    with urlopen(f"{KSC}/tree/{revision}/data") as response:
        names = sorted(item["path"] for item in json.load(response) if Path(item["path"]).name.startswith("test"))
    print(f"ksc revision {revision}, {len(names)} test files")
    pool = []
    for name in names:
        target = fetch(f"https://huggingface.co/datasets/Shirali/ISSAI_KSC_335RS_v_1_1/resolve/{revision}", directory, name)
        table = pq.read_table(target, columns=["uttID", "text", "audio"]).to_pylist()
        for row in table:
            pool.append((hashlib.sha256(("bookser-ksc-v1:" + row["uttID"]).encode()).digest(), row))
        target.unlink()
    pool.sort(key=lambda item: item[0])
    rows = []
    for _, row in pool:
        if len(rows) >= count:
            break
        data = row["audio"]["bytes"]
        name = row["uttID"]
        out = directory / (name + ".s16")
        subprocess.run([os.environ.get("BOOKSER_FFMPEG", "ffmpeg"), "-v", "error", "-y", "-i", "pipe:0",
                        "-ac", "1", "-ar", "16000", "-f", "s16le", str(out)], input=data, check=True)
        seconds = out.stat().st_size / 32000
        if not 1 <= seconds <= 15 or not row["text"].strip():
            out.unlink()
            continue
        rows.append({"path": name, "reference": row["text"], "seconds": seconds})
    (directory / "manifest.json").write_text(json.dumps(rows, ensure_ascii=False))
    print(f"ksc: {len(rows)} recordings, {sum(r['seconds'] for r in rows):.0f} s, revision {revision}")


def main():
    language, directory = sys.argv[1], Path(sys.argv[2])
    count = int(sys.argv[3]) if len(sys.argv) > 3 else 32
    if language == "ksc":
        return ksc(directory, count)
    base = f"https://huggingface.co/datasets/google/fleurs/resolve/{REVISION}/data/{CODES[language]}"
    directory.mkdir(parents=True, exist_ok=True)
    meta = fetch(base, directory, "test.tsv")
    archive = fetch(base, directory, "audio/test.tar.gz")
    rows = [line.split("\t") for line in meta.read_text(encoding="utf-8").splitlines()]
    pool = [r for r in rows if 16000 <= int(r[5]) <= 15 * 16000]
    pool.sort(key=lambda r: hashlib.sha256((f"bookser-{language}-v1:" + r[1]).encode()).digest())
    selected = {}
    for gender in ("FEMALE", "MALE"):
        for row in [r for r in pool if r[6] == gender][:count]:
            selected[row[1]] = {"path": row[1], "reference": row[2], "seconds": int(row[5]) / 16000}
    found = set()
    with tarfile.open(archive, "r|gz") as archive_file:
        for member in archive_file:
            name = Path(member.name).name
            if member.isfile() and name in selected:
                data = archive_file.extractfile(member).read()
                subprocess.run([os.environ.get("BOOKSER_FFMPEG", "ffmpeg"), "-v", "error", "-y", "-i", "pipe:0",
                                "-ac", "1", "-ar", "16000", "-f", "s16le", str(directory / (name + ".s16"))],
                               input=data, check=True)
                found.add(name)
    rows = [selected[k] for k in sorted(found)]
    (directory / "manifest.json").write_text(json.dumps(rows, ensure_ascii=False))
    print(f"{language}: {len(rows)} recordings, {sum(r['seconds'] for r in rows):.0f} s")


main()
