"""Package a Windows Ollama runtime and start it with the prepared ThemeMap demo."""
import argparse
import hashlib
import json
import os
import re
import shutil
import socket
import stat
import subprocess
import sys
import time
from pathlib import Path, PurePosixPath
from tempfile import TemporaryDirectory
from urllib.error import URLError
from urllib.request import ProxyHandler, build_opener
from zipfile import BadZipFile, ZipFile

MODEL = 'qwen3-vl:4b'
MANIFEST = Path('manifests/registry.ollama.ai/library/qwen3-vl/4b')
PROJECT = Path(__file__).resolve().parents[1]
BUNDLE = PROJECT / '.local' / 'portable-ai'
OLLAMA_HOST = '127.0.0.1:11435'


def copy_model(models, destination):
    manifest = models / MANIFEST
    data = json.loads(manifest.read_bytes())
    descriptors = [data['config'], *data['layers']]
    if len(descriptors) < 2:
        raise ValueError('The model manifest has no layers.')
    blobs = destination / 'blobs'
    blobs.mkdir(parents=True)
    for descriptor in descriptors:
        digest = descriptor['digest']
        if not re.fullmatch(r'sha256:[0-9a-f]{64}', digest):
            raise ValueError('The model manifest contains an invalid digest.')
        name = digest.replace(':', '-')
        output = blobs / name
        if output.exists():
            continue
        source = models / 'blobs' / name
        if source.stat().st_size != descriptor['size']:
            raise ValueError(f'Model blob is incomplete: {name}')
        with source.open('rb') as original, output.open('wb') as copied:
            checksum = hashlib.sha256()
            for chunk in iter(lambda: original.read(1024 * 1024), b''):
                checksum.update(chunk)
                copied.write(chunk)
        if checksum.hexdigest() != digest.split(':', 1)[1]:
            raise ValueError(f'Model blob checksum does not match: {name}')
    output_manifest = destination / MANIFEST
    output_manifest.parent.mkdir(parents=True)
    shutil.copyfile(manifest, output_manifest)


def pack(runtime_zip, models, output=BUNDLE):
    output.parent.mkdir(parents=True, exist_ok=True)
    if output.exists():
        raise FileExistsError(f'Bundle already exists: {output}')
    with TemporaryDirectory(dir=output.parent, prefix='portable-ai-') as staging:
        staged = Path(staging) / 'bundle'
        with ZipFile(runtime_zip) as runtime:
            members = runtime.infolist()
            if 'ollama.exe' not in runtime.namelist():
                raise ValueError('Use the official standalone Windows Ollama ZIP with ollama.exe at its root.')
            for member in members:
                name = member.filename
                path = PurePosixPath(name)
                if (path.is_absolute() or '..' in path.parts or '\\' in name or ':' in name
                        or stat.S_ISLNK(member.external_attr >> 16)):
                    raise ValueError('The runtime ZIP contains an unsafe path.')
            runtime.extractall(staged / 'runtime')
        copy_model(models, staged / 'models')
        staged.rename(output)


def wait_for_model(process):
    opener = build_opener(ProxyHandler({}))
    deadline = time.monotonic() + 30
    while time.monotonic() < deadline:
        if process.poll() is not None:
            raise RuntimeError('Portable Ollama exited while starting.')
        try:
            with opener.open(f'http://{OLLAMA_HOST}/api/tags', timeout=1) as response:
                tags = json.load(response)['models']
        except (URLError, TimeoutError):
            time.sleep(0.25)
            continue
        if not any(item.get('name') == MODEL for item in tags):
            raise RuntimeError(f'{MODEL} is missing from the portable bundle. Rebuild the bundle.')
        return
    raise RuntimeError('Portable Ollama did not start within 30 seconds.')


def run():
    runtime = BUNDLE / 'runtime' / 'ollama.exe'
    models = BUNDLE / 'models'
    if not runtime.is_file() or not (models / MANIFEST).is_file():
        raise FileNotFoundError('Portable AI bundle is missing. See docs/PORTABLE-AI.md.')
    if not (PROJECT / 'frontend/dist/index.html').is_file() or not (PROJECT / '.local/semiconductor-demo.db').is_file():
        raise FileNotFoundError('Run start-demo.cmd semiconductor once to prepare ThemeMap.')
    with socket.socket() as port:
        try:
            port.bind(('127.0.0.1', 11435))
        except OSError:
            raise RuntimeError('Port 11435 is already in use. Close the other portable AI instance.') from None
    env = os.environ | {'OLLAMA_HOST': OLLAMA_HOST, 'OLLAMA_MODELS': str(models), 'OLLAMA_NO_CLOUD': '1'}
    process = subprocess.Popen([str(runtime), 'serve'], env=env, cwd=runtime.parent)
    try:
        wait_for_model(process)
        print(f'Portable {MODEL} ready. ThemeMap: http://127.0.0.1:8000/explore/', flush=True)
        return subprocess.call(
            [sys.executable, '-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', '8000'],
            cwd=PROJECT, env=os.environ | {'THEMEMAP_OFFLINE_DEMO': '1', 'THEMEMAP_PORTABLE_AI': '1',
                                           'DATABASE_URL': 'sqlite:///./.local/semiconductor-demo.db'},
        )
    finally:
        if process.poll() is None:
            process.terminate()
            process.wait()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='command', required=True)
    bundle = commands.add_parser('pack')
    bundle.add_argument('--runtime-zip', type=Path, required=True)
    bundle.add_argument('--models', type=Path, required=True)
    commands.add_parser('run')
    args = parser.parse_args()
    try:
        if args.command == 'pack':
            pack(args.runtime_zip, args.models)
            print(f'Portable AI bundle: {BUNDLE}')
        else:
            return run()
    except (OSError, ValueError, KeyError, RuntimeError, BadZipFile) as error:
        parser.exit(1, f'Portable AI: {error}\n')
    except KeyboardInterrupt:
        return 130


if __name__ == '__main__':
    raise SystemExit(main())
