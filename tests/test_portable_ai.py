import hashlib
import json
from zipfile import ZipFile

import pytest

from app import portable_ai


def model_fixture(root):
    blobs = root / 'blobs'
    blobs.mkdir(parents=True)
    descriptors = []
    for payload in [b'model config', b'model weights']:
        digest = hashlib.sha256(payload).hexdigest()
        (blobs / f'sha256-{digest}').write_bytes(payload)
        descriptors.append({'digest': f'sha256:{digest}', 'size': len(payload)})
    manifest = root / portable_ai.MANIFEST
    manifest.parent.mkdir(parents=True)
    manifest.write_text(json.dumps({'config': descriptors[0], 'layers': descriptors[1:]}))
    return descriptors


def runtime_fixture(path, unsafe=None):
    with ZipFile(path, 'w') as archive:
        archive.writestr('ollama.exe', b'test executable')
        archive.writestr('lib/ollama/runner.dll', b'test library')
        if unsafe:
            archive.writestr(unsafe, b'test invalid path')


def test_pack_copies_only_selected_model_and_preserves_existing_bundle(tmp_path):
    models = tmp_path / 'models'
    model_fixture(models)
    (models / 'blobs' / 'unrelated').write_bytes(b'unrelated model')
    archive = tmp_path / 'ollama.zip'
    runtime_fixture(archive)
    output = tmp_path / 'release' / 'portable-ai'
    portable_ai.pack(archive, models, output)
    assert (output / 'runtime/lib/ollama/runner.dll').is_file()
    assert (output / 'models' / portable_ai.MANIFEST).is_file()
    assert len(list((output / 'models/blobs').iterdir())) == 2
    with pytest.raises(FileExistsError):
        portable_ai.pack(archive, models, output)
    assert (output / 'runtime/ollama.exe').read_bytes() == b'test executable'


@pytest.mark.parametrize('unsafe', ['../escaped.txt', 'lib/runner.dll:stream'])
def test_pack_rejects_unsafe_archive_paths(tmp_path, unsafe):
    archive = tmp_path / 'ollama.zip'
    runtime_fixture(archive, unsafe)
    output = tmp_path / 'portable-ai'
    with pytest.raises(ValueError, match='unsafe path'):
        portable_ai.pack(archive, tmp_path / 'models', output)
    assert not output.exists()


def test_pack_rejects_bad_model_digest_without_publishing_partial_bundle(tmp_path):
    models = tmp_path / 'models'
    _, layer = model_fixture(models)
    blob = models / 'blobs' / layer['digest'].replace(':', '-')
    blob.write_bytes(b'x' * layer['size'])
    archive = tmp_path / 'ollama.zip'
    runtime_fixture(archive)
    output = tmp_path / 'portable-ai'
    with pytest.raises(ValueError, match='checksum does not match'):
        portable_ai.pack(archive, models, output)
    assert not output.exists()


def test_launcher_uses_prepared_files_and_stops_only_its_ollama_process(monkeypatch, tmp_path):
    bundle = tmp_path / '.local/portable-ai'
    model_fixture(bundle / 'models')
    runtime = bundle / 'runtime/ollama.exe'
    runtime.parent.mkdir()
    runtime.touch()
    (tmp_path / '.local/semiconductor-demo.db').touch()
    (tmp_path / 'frontend/dist').mkdir(parents=True)
    (tmp_path / 'frontend/dist/index.html').touch()
    monkeypatch.setattr(portable_ai, 'PROJECT', tmp_path)
    monkeypatch.setattr(portable_ai, 'BUNDLE', bundle)
    events = []

    class Ollama:
        def poll(self):
            return None

        def terminate(self):
            events.append('stopped')

        def wait(self):
            events.append('reaped')

    def start(cmd, *, env, cwd):
        assert cmd == [str(runtime), 'serve']
        assert cwd == runtime.parent
        assert env['OLLAMA_HOST'] == '127.0.0.1:11435'
        assert env['OLLAMA_MODELS'] == str(bundle / 'models')
        assert env['OLLAMA_NO_CLOUD'] == '1'
        events.append('started')
        return Ollama()

    def serve(cmd, *, env, cwd):
        assert cmd[1:4] == ['-m', 'uvicorn', 'app.main:app']
        assert cwd == tmp_path
        assert env['THEMEMAP_OFFLINE_DEMO'] == env['THEMEMAP_PORTABLE_AI'] == '1'
        assert env['DATABASE_URL'] == 'sqlite:///./.local/semiconductor-demo.db'
        events.append('served')
        return 0

    def ready(_process):
        events.append('ready')

    class FreePort:
        def __enter__(self):
            return self

        def __exit__(self, *_):
            return False

        def bind(self, _address):
            pass

    monkeypatch.setattr(portable_ai.socket, 'socket', FreePort)
    monkeypatch.setattr(portable_ai.subprocess, 'Popen', start)
    monkeypatch.setattr(portable_ai.subprocess, 'call', serve)
    monkeypatch.setattr(portable_ai, 'wait_for_model', ready)
    assert portable_ai.run() == 0
    assert events == ['started', 'ready', 'served', 'stopped', 'reaped']
