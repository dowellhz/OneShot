import copy
import shutil
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from scripts import release_manifest


class ReleaseManifestTests(unittest.TestCase):
    def setUp(self):
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        root = Path(temporary.name).resolve()
        self.repository = root / "source"
        self.installed = root / "installed"
        self.repository.mkdir()
        self.git("init", "-q")
        for name in ("server.py", "requirements-web.txt", "requirements-editor.txt", "oneshot/app.py",
                     "static/index.html", "static/generation.js", "engine.sh", "requirements.txt", "engine/service.py"):
            path = self.repository / name
            path.parent.mkdir(exist_ok=True)
            path.write_text(f"fixture {name}\n")
        self.git("add", ".")
        self.git("-c", "user.name=Manifest Test", "-c", "user.email=manifest@example.com", "commit", "-qm", "Fixture")
        shutil.copytree(self.repository, self.installed, ignore=shutil.ignore_patterns(".git"))
        self.manifest = release_manifest.build("HEAD", "web", self.repository)

    def git(self, *args):
        subprocess.run(["git", "-C", str(self.repository), *args], check=True)

    def verify(self, manifest):
        release_manifest.verify(manifest, self.installed, self.repository)

    def test_requires_exact_file_list_and_hashes_from_the_commit(self):
        self.verify(self.manifest)
        for name, change in (
            ("missing", lambda files: files.pop("static/generation.js")),
            ("extra", lambda files: files.update({"static/extra.js": "0" * 64})),
            ("changed", lambda files: files.update({"static/generation.js": "0" * 64})),
        ):
            with self.subTest(name=name):
                altered = copy.deepcopy(self.manifest)
                change(altered["files"])
                with self.assertRaisesRegex(ValueError, "does not match"):
                    self.verify(altered)
        (self.installed / "static/generation.js").write_text("changed")
        with self.assertRaisesRegex(ValueError, "Missing or different runtime file"):
            self.verify(self.manifest)
