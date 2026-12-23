"""Offline deployment checks. Run from the repository root with python3 -IB server/test/education_deploy.py."""
from pathlib import Path
import importlib.util
import io
import shutil
import tarfile
import tempfile
import unittest

BASE = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('education', BASE/'server/deploy/education.py')
edu = importlib.util.module_from_spec(spec)
spec.loader.exec_module(edu)


class Deployment(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name).resolve()
        self.nginx = self.root/'nginx'
        self.deploy = self.root/'release'
        for folder in (self.deploy, self.nginx/'sites-enabled', self.nginx/'conf.d'):
            folder.mkdir(parents=True, exist_ok=True)
        for src in ('server', 'speech'):
            for path in (BASE/src/'deploy').glob('bookser-*.nginx.conf'):
                shutil.copy(path, self.deploy)
        self.site = self.root/'real'
        self.site.write_bytes((BASE/'deploy/bookser.airl.kz.conf').read_bytes())
        (self.nginx/'sites-enabled/bookser').symlink_to(self.site)

    def test_exact_routes_preserve_tls_and_stream(self):
        self.site.write_text(self.site.read_text().replace('    listen 443 ssl;',
            '    listen 443 ssl;\n    location = /api/speech/stream { proxy_pass http://127.0.0.1:8797; }'))
        before = self.site.read_text()
        changes = edu.proxy_changes(self.nginx, self.deploy)
        with edu.overlay(changes, self.root/'backup'):
            site = self.site.read_text()
            self.assertEqual(site.replace('\n    ' + edu.INCLUDE, ''), before)
            self.assertEqual(site.count(edu.INCLUDE), 1)
            self.assertIn(edu.INCLUDE, site.split('server {')[-1])
            self.assertEqual(edu.proxy_changes(self.nginx, self.deploy), changes)
            locations = (self.nginx/'snippets/bookser-education.conf').read_text()
            self.assertEqual(locations.count('location ='), 3)
            for route in ('/api/bookser/classroom', '/api/bookser/classroom/sandbox', '/api/speech/reading'):
                self.assertIn('location = ' + route + ' {', locations)
            self.assertNotIn('location ^~', locations)
            self.assertEqual(locations.count('access_log off;'), 3)
            self.assertEqual(locations.count('proxy_set_header X-Real-IP $remote_addr;'), 3)
            zones = (self.nginx/'conf.d/bookser-education-limits.conf').read_text()
            self.assertIn('rate=100r/s;', zones)
            self.assertIn('rate=40r/s;', zones)
            self.assertNotIn('bookser_data_ip', zones)

    def test_bad_health_restores_modified_and_new_files(self):
        old = self.site.read_bytes()
        changes = edu.proxy_changes(self.nginx, self.deploy)
        with self.assertRaisesRegex(RuntimeError, 'probe rejected'):
            with edu.overlay(changes, self.root/'recovery'):
                self.assertNotEqual(self.site.read_bytes(), old)
                raise RuntimeError('probe rejected')
        self.assertEqual(self.site.read_bytes(), old)
        for dest in changes:
            if dest != self.site:
                self.assertFalse(dest.exists())
        self.assertTrue((self.nginx/'sites-enabled/bookser').is_symlink())

    def test_conflicting_sites_rejected(self):
        (self.nginx/'conf.d/another.conf').write_bytes(self.site.read_bytes())
        with self.assertRaises(RuntimeError):
            edu.proxy_changes(self.nginx, self.deploy)

    def test_unmanaged_route_file_rejected(self):
        location = self.nginx/'snippets/bookser-education.conf'
        location.parent.mkdir()
        location.write_text('# existing site configuration')
        with self.assertRaises(RuntimeError):
            edu.proxy_changes(self.nginx, self.deploy)
        self.assertEqual(location.read_text(), '# existing site configuration')

    def test_unprovisioned_or_world_readable_cannot_install(self):
        with self.assertRaises(FileNotFoundError):
            edu.check_provisioning(self.root/'env', self.root/'key')
        file = self.root/'data.conf'
        file.write_text('invalid')
        file.chmod(0o644)
        with self.assertRaises(RuntimeError):
            edu.check_provisioning(file, file)

    def test_sdk_cannot_escape_destination(self):
        archive = self.root/'trial.tgz'
        with tarfile.open(archive, 'w:gz') as package:
            item = tarfile.TarInfo('node_modules/../../other')
            item.size = 1
            package.addfile(item, io.BytesIO(b'x'))
        with self.assertRaises(RuntimeError):
            edu.extract_runtime(archive, self.root/'runtime')
        self.assertFalse((self.root/'other').exists())


if __name__ == '__main__':
    unittest.main()
