"""Record the commit and hashes of the OneShot runtime, and verify before publication."""

import argparse
from hashlib import file_digest
from io import BytesIO
import json
import os
from pathlib import Path, PurePosixPath
import re
import subprocess
import tarfile
from tempfile import NamedTemporaryFile

REPO = Path(__file__).resolve().parents[1]
WEB_RUNTIME = ("server.py", "requirements-web.txt", "requirements-editor.txt", "oneshot", "static")
SCOPES = {"web": WEB_RUNTIME, "full": (*WEB_RUNTIME, "engine.sh", "requirements.txt", "engine")}
MANIFEST_PATH = Path("static/release.json")


def git(*args):
    return subprocess.check_output(["git", "-C", str(REPO), *args])


def build(revision, scope):
    commit = git("rev-parse", "--verify", "--end-of-options", revision + "^{commit}").decode().strip()
    files = {}
    archive = BytesIO(git("archive", "--format=tar", commit, "--", *SCOPES[scope]))
    with tarfile.open(fileobj=archive) as tree:
        for entry in tree:
            if entry.isdir():
                continue
            if not entry.isfile():
                raise ValueError(f"Runtime archive contains a non-file entry: {entry.name}")
            with tree.extractfile(entry) as stream:
                files[entry.name] = file_digest(stream, "sha256").hexdigest()
    return {"commit": commit, "scope": scope, "files": files}


def verify(manifest, root):
    if not re.fullmatch(r"[0-9a-f]{40,64}", manifest["commit"]):
        raise ValueError("Invalid release commit")
    scope = manifest["scope"]
    runtime = SCOPES[scope]
    files = manifest["files"]
    required = {"server.py", "oneshot/app.py", "static/index.html"}
    if scope=="full":
        required.add("engine/service.py")
    if not isinstance(files, dict) or not required.issubset(files):
        raise ValueError("Incomplete runtime manifest")
    for name, expected in files.items():
        path = PurePosixPath(name)
        if not path.parts or path.parts[0] not in runtime or ".." in path.parts or str(path) != name:
            raise ValueError(f"Invalid manifest path: {name}")
        installed = root / path
        if installed.resolve().is_relative_to(root) and installed.is_file():
            with installed.open("rb") as stream:
                if file_digest(stream, "sha256").hexdigest() == expected:
                    continue
        raise ValueError(f"Missing or different runtime file: {name}")


def atomic_json(path, payload):
    with NamedTemporaryFile("w", dir=path.parent, encoding="utf-8", delete=False) as stream:
        temporary = Path(stream.name)
        try:
            json.dump(payload, stream, sort_keys=True, indent=2)
            stream.write("\n")
            stream.flush()
            os.fchmod(stream.fileno(), 0o644)
            temporary.replace(path)
        finally:
            temporary.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    build_parser = commands.add_parser("build")
    build_parser.add_argument("--commit", default="HEAD")
    build_parser.add_argument("--scope", choices=SCOPES, default="full")
    build_parser.add_argument("--output", type=Path, required=True)
    for name in ("verify", "publish"):
        operation = commands.add_parser(name)
        operation.add_argument("--root", type=Path, required=True)
        operation.add_argument("--manifest", type=Path, required=True)
    args = parser.parse_args()
    try:
        if args.command == "build":
            manifest = build(args.commit,args.scope)
            atomic_json(args.output, manifest)
        else:
            manifest = json.loads(args.manifest.read_text())
            root = args.root.resolve()
            verify(manifest, root)
            if args.command == "publish":
                atomic_json(root / MANIFEST_PATH, manifest)
        print(f"{manifest['commit']} · {manifest['scope']} · {len(manifest['files'])} runtime files")
    except (OSError, ValueError, KeyError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
