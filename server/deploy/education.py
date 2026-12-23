"""Install only the Bookser classroom and reading changes, as root on the VPS."""
import contextlib
import fcntl
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
import tarfile
import tempfile
import time

NGINX = Path('/etc/nginx')
NODE = Path('/opt/bookser-speech/runtime/node-v22.23.5-linux-x64/bin/node')
ENV = Path('/etc/bookser-data.env')
KEY = Path('/etc/bookser-iap/Bookser.p8')
DROP = Path('/etc/systemd/system/bookser-data.service.d/education.conf')
HOST = 'bookser.airl.kz'
MARK = '# Bookser education installer, managed configuration'
INCLUDE = 'include snippets/bookser-education.conf;'
DATA_FILES = ('app.mjs', 'main.mjs', 'subscriptions.mjs', 'classroom.mjs',
              'classroomBilling.mjs', 'classroomSandbox.mjs', 'classroomStories.mjs')


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def run(*args, capture=False, timeout=90):
    # Never print the nginx dump, service logs, environment or credential paths.
    return subprocess.run(args, check=True, text=True, timeout=timeout, stdin=subprocess.DEVNULL,
                          stdout=subprocess.PIPE if capture else subprocess.DEVNULL,
                          stderr=subprocess.DEVNULL).stdout


def check_provisioning(env, key):
    for path in (env, key):
        info = path.lstat()
        require(stat.S_ISREG(info.st_mode) and info.st_uid == 0 and not info.st_mode & 0o077
                and info.st_size > 0 and path.resolve() == path, 'Invalid root-only provisioning')
    # Only check names. systemd reads and interprets the values. Never source a shell file.
    names = set(re.findall(r'(?m)^\s*([A-Za-z_]\w*)\s*=', env.read_text()))
    require({'BOOKSER_IAP_KEY_ID', 'BOOKSER_IAP_ISSUER_ID', 'BOOKSER_IAP_ROOTS',
             'BOOKSER_IAP_ENVIRONMENT', 'BOOKSER_IAP_SANDBOX'} <= names,
            'Missing Apple configuration')
    require(not names.intersection(('NODE_PATH', 'BOOKSER_IAP_KEY_FILE', 'CREDENTIALS_DIRECTORY')),
            'Conflicting service environment')


def tls_site(root):
    paths = [*(root / 'sites-enabled').glob('*'), *(root / 'conf.d').glob('*.conf')]
    matches = []
    for path in sorted({p.resolve() for p in paths if p.is_file() and '.backup-' not in p.name}):
        text = path.read_text()
        clean = re.sub(r"""#[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\\.""",
                       lambda m: ' ' * len(m[0]), text)
        for server in re.finditer(r'(?m)^\s*server\s*\{', clean):
            depth = 1
            for brace in re.finditer(r'[{}]', clean[server.end():]):
                depth += 1 if brace[0] == '{' else -1
                if depth == 0:
                    block = clean[server.end():server.end() + brace.start()]
                    names = re.findall(r'\bserver_name\s+([^;]+);', block)
                    if (any(HOST in row.split() for row in names) and
                            re.search(r'\blisten\s+(?:\S+:)?443\b[^;]*\bssl\b', block)):
                        matches.append((path, text, block, server.end()))
                    break
    require(len(matches) == 1, 'Expected one Bookser TLS site')
    return matches[0]


def proxy_changes(root, deploy):
    path, text, block, offset = tls_site(root)
    limits = root / 'conf.d/bookser-education-limits.conf'
    routes = root / 'snippets/bookser-education.conf'
    for candidate in (limits, routes):
        require(not candidate.exists() or candidate.read_text().startswith(MARK + '\n'),
                'Existing unmanaged nginx file')
    require(block.count(INCLUDE) <= 1 and text.count(INCLUDE) == block.count(INCLUDE),
            'Conflicting include')
    if INCLUDE not in block:
        text = text[:offset] + '\n    ' + INCLUDE + text[offset:]
    scope = MARK + '\n'
    locations = MARK + '\n'
    for service, zone, names in (
        ('data', 'bookser_classroom_ip', ['/api/bookser/classroom', '/api/bookser/classroom/sandbox']),
        ('speech', 'bookser_reading_ip', ['/api/speech/reading']),
    ):
        zones = (deploy / ('bookser-' + service + '-limits.nginx.conf')).read_text()
        picked = [line for line in zones.splitlines() if ' zone=' + zone + ':' in line]
        require(len(picked) == 1, 'Invalid request limits')
        scope += picked[0] + '\n'
        template = (deploy / ('bookser-' + service + '.nginx.conf')).read_text()
        for name in names:
            pattern = r'(?m)^location = ' + re.escape(name) + r' \{[^{}]+^\}'
            found = re.findall(pattern, template)
            require(len(found) == 1 and ('zone=' + zone + ' ') in found[0], 'Invalid location')
            # The deployed web/OCR, fallback speech and streaming locations remain in place.
            locations += found[0].replace('    proxy_http_version', '    proxy_set_header X-Real-IP $remote_addr;\n    proxy_http_version') + '\n'
    return {limits: scope.encode(), routes: locations.encode(), path: text.encode()}


def extract_runtime(archive, root):
    # No arbitrary paths, links, devices, ownership or executable bits from the archive.
    with tarfile.open(archive, 'r:gz') as bundle:
        total = 0
        for member in bundle:
            path = Path(member.name)
            require(path.parts and path.parts[0] == 'node_modules' and '..' not in path.parts,
                    'Invalid SDK archive path')
            if member.isdir():
                continue
            total += member.size
            require(member.isfile() and total < 80 * 1024 * 1024, 'Invalid SDK contents')
            destination = root / path
            destination.parent.mkdir(parents=True, exist_ok=True)
            with bundle.extractfile(member) as src, destination.open('xb') as output:
                shutil.copyfileobj(src, output)
    require((root / 'node_modules/@apple/app-store-server-library/package.json').is_file(), 'Missing SDK')


def replace_file(path, content, info):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=path.parent, prefix='.bookser-stage-') as d:
        temp = Path(d) / 'file'
        temp.write_bytes(content)
        if info:
            os.chown(temp, info.st_uid, info.st_gid)
        temp.chmod(stat.S_IMODE(info.st_mode) if info else 0o644)
        temp.replace(path)


@contextlib.contextmanager
def overlay(changes, backup):
    backup.mkdir(mode=0o700)
    originals = {}
    for path in changes:
        require(not path.is_symlink(), 'Refusing an unexpected symlink')
        if path.exists():
            require(path.is_file(), 'Invalid existing destination')
            dst = backup / path.relative_to('/')
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(path, dst)
            originals[path] = (dst, path.stat())
        else:
            originals[path] = (None, None)
    (backup / 'added-files').write_text(''.join(str(p) + '\n' for p, (src, _) in originals.items() if not src))
    changed = []
    try:
        for path, content in changes.items():
            if originals[path][0] and originals[path][0].read_bytes() == content:
                continue
            replace_file(path, content, originals[path][1])
            changed.append(path)
        yield
    except BaseException:
        failed = False
        for path in reversed(changed):
            src, info = originals[path]
            try:
                if src:
                    replace_file(path, src.read_bytes(), info)
                else:
                    path.unlink(missing_ok=True)
            except OSError:
                failed = True
        if failed:
            raise RuntimeError('Restore requires operator attention') from None
        raise


def health():
    for url in ('http://127.0.0.1:8798/readyz', 'http://127.0.0.1:8797/healthz'):
        run('curl', '-fsS', '--retry', '15', '--retry-connrefused', '--retry-delay', '1',
            '--max-time', '3', url)


def smoke():
    for route in ('bookser/retell/material', 'bookser/classroom', 'bookser/classroom/billing',
                  'bookser/classroom/sandbox', 'bookser/classroom/sandbox/billing', 'speech/reading'):
        status = run('curl', '--max-time', '7', '-sS', '-o', '/dev/null', '-w', '%{http_code}',
                     '--resolve', HOST + ':443:127.0.0.1', '-H', 'Origin: capacitor://localhost',
                     '-H', 'Content-Type: application/json', '-d', '{}', 'https://' + HOST + '/api/' + route,
                     capture=True)
        require(status == '401', 'Missing authentication gate')


def install(work):
    data = Path('/opt/bookser-data/current').resolve(strict=True)
    speech = Path('/opt/bookser-speech/current').resolve(strict=True)
    deploy = work / 'server/deploy'
    check_provisioning(ENV, KEY)
    require((data / 'webBooks.mjs').is_file() and (data / 'localOcr.mjs').is_file(),
            'Expected current web import service')
    require(not DROP.exists() or DROP.read_text().startswith(MARK + '\n'), 'Unmanaged service override')
    health()
    run('nginx', '-t')
    changes = proxy_changes(NGINX, deploy)
    for name in DATA_FILES:
        run(NODE, '--check', work / 'server' / name)
        changes[data / name] = (work / 'server' / name).read_bytes()
    run(NODE, '--check', work / 'speech/kazakhstan.js')
    changes[speech / 'kazakhstan.js'] = (work / 'speech/kazakhstan.js').read_bytes()
    stamp = str(time.time_ns())
    backup = Path('/opt/bookser-data/education-backup-' + stamp)
    sdk = Path('/opt/bookser-data/education-sdk-' + stamp)
    sdk.mkdir(mode=0o755)
    installed = False
    restarted = False
    try:
        extract_runtime(deploy / 'education-runtime.tgz', sdk)
        # systemd exposes the root-only key inside the service's private credential directory.
        # NODE_PATH is limited to this service. Existing application dependencies stay untouched.
        credential = 'LoadCredential=bookser-iap.p8:' + str(KEY)
        modules = 'Environment=NODE_PATH=' + str(sdk / 'node_modules')
        changes[DROP] = (MARK + '\n[Service]\n' + credential + '\n' + modules +
                         '\nEnvironment=BOOKSER_IAP_KEY_FILE=%d/bookser-iap.p8\n').encode()
        with overlay(changes, backup):
            run('nginx', '-t')
            dump = run('nginx', '-T', capture=True)
            require(MARK in dump and 'bookser_classroom_ip:1m' in dump and 'bookser_reading_ip:1m' in dump,
                    'New nginx limits not active')
            name = 'bookser-iap-check-' + stamp
            run('systemd-run', '--wait', '--collect', '--quiet', '--unit=' + name,
                '--property=DynamicUser=yes', '--property=WorkingDirectory=' + str(data),
                '--property=EnvironmentFile=' + str(ENV), '--property=' + credential, '--property=' + modules,
                '--setenv=BOOKSER_IAP_KEY_FILE=/run/credentials/' + name + '.service/bookser-iap.p8',
                NODE, '--input-type=module', '--eval', (deploy / 'education-check.mjs').read_text())
            run('systemctl', 'daemon-reload')
            restarted = True
            run('systemctl', 'restart', 'bookser-data', 'bookser-speech', timeout=150)
            health()
            run('systemctl', 'reload', 'nginx')
            smoke()
            health()
            installed = True
    except BaseException:
        print('Classroom verification failed. Restoring previous service state.', file=sys.stderr)
        run('systemctl', 'daemon-reload')
        if restarted:
            run('systemctl', 'restart', 'bookser-data', 'bookser-speech', timeout=150)
            run('nginx', '-t')
            run('systemctl', 'reload', 'nginx')
            health()
        raise
    finally:
        if not installed:
            shutil.rmtree(sdk, ignore_errors=True)


if __name__ == '__main__':
    try:
        require(os.geteuid() == 0, 'Requires root')
        os.umask(0o022)
        with open('/run/lock/bookser-education.lock', 'a') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            install(Path(sys.argv[1]).resolve(strict=True))
        print('Classroom code installed. Authentication and health checks passed. No live purchase attempted.')
    except Exception:
        sys.exit('Bookser classroom release failed. Check host provisioning, service health and nginx configuration.')
