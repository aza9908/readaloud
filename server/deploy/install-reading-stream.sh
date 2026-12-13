#!/usr/bin/env bash
# Optional companion to /api/speech/reading. A failed setup must leave that path available.
# The release script restarts bookser-speech after this step. No pip, no system Python changes.
set -euo pipefail
if ! python3 -I - "${1:?unpacked release}" "${2:?speech directory}" <<'PY'
import gzip
import hashlib
import io
import json
import os
import platform
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import urllib.request
import zipfile
from contextlib import ExitStack, contextmanager
from pathlib import Path

work, speech = map(Path, sys.argv[1:])
root = Path("/opt/bookser-speech/stream-v1")
nginx = Path("/etc/nginx")
worker = work / "server/deploy/reading-stream.py"
target = speech / worker.name
os.umask(0o022)

# prepare-device-speech.mjs builds deterministic tars. Hash the exact tar bytes after
# gunzip: Node's gzip header (in particular the OS byte) varies between Mac and Linux.
# The suffix in the filename is the upstream ZIP digest, not the tar digest.
models = {
    "ru": ("ru-0.22-961d5ff98a17", "01c8943fdb163399d22ac5cefe4b51cdd0f3bfa0ebced148ce7eadd533f9dc79"),
    "en": ("en-us-0.15-30f26242c4eb", "80df5d7d980cd4ae59134fc944191fd62901e30b92366e81bf94ef86fd2faa20"),
    "kk": ("kz-0.42-b6d6bfe6195c", "5ded1e707afffd3d94f6c688da6f3e196c4309e9e5929789fe24b11a3c814f68"),
}
# https://pypi.org/project/vosk/0.3.45/#files
wheel = "vosk-0.3.45-py3-none-manylinux_2_12_x86_64.manylinux2010_x86_64.whl"
wheel_url = "https://files.pythonhosted.org/packages/fc/ca/83398cfcd557360a3d7b2d732aee1c5f6999f68618d1645f38d53e14c9ff/" + wheel
wheel_sha = "25e025093c4399d7278f543568ed8cc5460ac3a4bf48c23673ace1e25d26619f"


chunks = {"ru": 3, "en": 6, "kk": 6}


def unpack_models(stage):
    for language, (name, digest) in models.items():
        packed = work / "web/assets/speech" / ("vosk-model-small-" + name + ".vosk")
        with gzip.open(packed, "rb") as source:
            data = source.read(110 * 1024 * 1024)
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError("Vosk archive checksum mismatch: " + language)
        with tarfile.open(fileobj=io.BytesIO(data), mode="r:") as archive:
            for entry in archive:
                if entry.isdir():
                    continue
                if not entry.isfile() or not entry.name.startswith("model/") or ".." in Path(entry.name).parts:
                    raise ValueError("unexpected Vosk archive entry")
                path = stage / language / entry.name
                path.parent.mkdir(mode=0o755, parents=True, exist_ok=True)
                with archive.extractfile(entry) as src, path.open("xb") as dest:
                    shutil.copyfileobj(src, dest)
        del data
        # Smaller acoustic blocks for the live marker only. The verifier keeps
        # its original model and the browser's packaged files are untouched.
        with (stage / language / "model/conf/model.conf").open("a") as conf:
            conf.write(f"\n--frames-per-chunk={chunks[language]}\n")


def install_library(stage):
    def download(url):
        with urllib.request.urlopen(url, timeout=15) as src:
            return src.read(8 * 1024 * 1024)

    try:
        data = download(wheel_url)
    except OSError:
        # Same wheel and digest, independently hosted by the Vosk developers.
        data = download("https://github.com/alphacep/vosk-api/releases/download/v0.3.45/" + wheel)
    if hashlib.sha256(data).hexdigest() != wheel_sha:
        raise ValueError("Vosk wheel checksum mismatch")
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        (stage / "libvosk.so").write_bytes(archive.read("vosk/libvosk.so"))


def fingerprint(directory):
    # Verify the installed contents on subsequent releases, without needing PyPI again.
    digest = hashlib.sha256(repr((models, wheel_sha, chunks)).encode())
    for path in sorted(directory.rglob("*")):
        if path.is_file() and path.name != ".verified":
            digest.update(str(path.relative_to(directory)).encode() + b"\0")
            digest.update(hashlib.sha256(path.read_bytes()).digest())
    return digest.hexdigest()


@contextmanager
def activate(new, current, backup):
    if current.exists():
        os.replace(current, backup)
    try:
        os.replace(new, current)
        yield
    except BaseException:
        if not new.exists():
            os.replace(current, new)
        if backup.exists():
            os.replace(backup, current)
        raise


def check_worker(directory):
    # Exercise the actual JSON-lines bridge and all three models before switching files.
    requests = "".join(json.dumps(dict(id=i, op="start", sid=lang, language=lang)) + "\n"
                       for i, lang in enumerate(models))
    run = subprocess.run([sys.executable, "-I", "-u", str(worker), str(directory / "libvosk.so"), str(directory)],
                         input=requests, text=True, stdout=subprocess.PIPE, timeout=45, check=True)
    if [json.loads(line) for line in run.stdout.splitlines()] != [{"ready": True}] + [
            {"id": i, "ok": True} for i in range(len(models))]:
        raise RuntimeError("Vosk worker could not open all three models")


def tls_site():
    # Edit the named HTTPS server, never a shared speech include or the HTTP redirect.
    # Ignore comments, quoted braces and braces inside regex strings when counting depth.
    paths = list((nginx / "sites-enabled").glob("*")) + list((nginx / "conf.d").glob("*.conf"))
    matches = []
    for path in sorted({p.resolve() for p in paths if p.is_file() and ".backup-" not in p.name}):
        text = path.read_text()
        cleaned = re.sub(r'''#[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\\.''',
                         lambda match: " " * len(match[0]), text)
        for server in re.finditer(r"(?m)^\s*server\s*\{", cleaned):
            depth = 1
            for brace in re.finditer(r"[{}]", cleaned[server.end():]):
                depth += 1 if brace[0] == "{" else -1
                if depth == 0:
                    block = cleaned[server.end():server.end() + brace.start()]
                    names = re.findall(r"\bserver_name\s+([^;]+);", block)
                    if (any("bookser.airl.kz" in row.split() for row in names)
                            and re.search(r"\blisten\s+(?:\S+:)?443\b[^;]*\bssl\b", block)):
                        matches.append((path, text, block, server.end()))
                    break
    if len(matches) != 1:
        raise RuntimeError("could not identify a unique Bookser HTTPS server")
    return matches[0]


def configure_nginx():
    path, old, block, offset = tls_site()
    if re.search(r"\blocation\s*=\s*/api/speech/stream\s*\{", block):
        return
    # The production limits live in a separate include. Keep their protections
    # where installed, and inherit CSP/HSTS from the server (no local add_header).
    config = subprocess.check_output(["nginx", "-T"], text=True, stderr=subprocess.DEVNULL)
    limits = ""
    if re.search(r"\blimit_req_zone\s+[^;]*zone=bookser_speech_ip:", config):
        limits += "        limit_req zone=bookser_speech_ip burst=20 nodelay;\n        limit_req_status 429;\n"
    if re.search(r"\blimit_conn_zone\s+[^;]*zone=bookser_speech_connections:", config):
        limits += "        limit_conn bookser_speech_connections 32;\n        limit_conn_status 429;\n"
    location = """
    location = /api/speech/stream {
""" + limits + """        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_read_timeout 90s;
        proxy_buffering off;
        access_log off;
        proxy_pass http://127.0.0.1:8797;
    }
"""
    # Hidden files avoid nginx's sites-enabled/* glob. Preserve symlinks and file mode.
    with tempfile.TemporaryDirectory(dir=path.parent, prefix=".stream-") as temp:
        backup, candidate = Path(temp) / "old", Path(temp) / "new"
        shutil.copy2(path, backup)
        candidate.write_text(old[:offset] + location + old[offset:])
        shutil.copymode(path, candidate)
        os.replace(candidate, path)
        try:
            subprocess.run(["nginx", "-t"], check=True)
            subprocess.run(["systemctl", "reload", "nginx"], check=True)
        except BaseException:
            os.replace(backup, path)
            raise


def install():
    if platform.system() != "Linux" or platform.machine() != "x86_64":
        raise RuntimeError("requires Linux x86_64")
    marker = root / ".verified"
    refresh = not marker.is_file() or marker.read_text() != fingerprint(root)
    with tempfile.TemporaryDirectory(dir=root.parent, prefix=".stream-") as temp, ExitStack() as changes:
        stage = Path(temp) / "models"
        if refresh:
            if shutil.disk_usage(root.parent).free < 640 * 1024 * 1024:
                raise RuntimeError("insufficient space for speech models")
            stage.mkdir(mode=0o755)
            unpack_models(stage)
            install_library(stage)
            (stage / ".verified").write_text(fingerprint(stage))
        check_worker(stage if refresh else root)
        if refresh:
            changes.enter_context(activate(stage, root, Path(temp) / "previous"))
        if not target.is_file() or target.read_bytes() != worker.read_bytes():
            candidate = Path(temp) / "worker"
            shutil.copyfile(worker, candidate)
            changes.enter_context(activate(candidate, target, Path(temp) / "old-worker"))
        configure_nginx()
    print("Bookser reading stream ready: Vosk ru/en/kk, nginx WebSocket")


try:
    install()
except Exception as error:
    print("Bookser reading stream setup:", error, file=sys.stderr)
    sys.exit(1)
PY
then
    echo "Optional reading stream unavailable; continuing with the standard reading API" >&2
fi
