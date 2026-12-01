from fastapi.testclient import TestClient

from app import main
from app.migrate import migrate


def test_frontend_entry_before_and_after_build(monkeypatch, tmp_path):
    dist = tmp_path / 'dist'
    monkeypatch.setattr(main, 'FRONTEND_DIST', dist)
    database = f'sqlite:///{tmp_path / "frontend.db"}'

    app = main.create_app(database)
    migrate(app.state.engine)
    with TestClient(app) as client:
        response = client.get('/explore/')
        assert response.status_code == 503
        assert 'start-demo.cmd' in response.text
        assert response.headers['cache-control'] == 'no-store'
        assert 'href="/explore/"' in client.get('/').text
        assert client.get('/api/themes').status_code == 200

    dist.mkdir()
    (dist / 'index.html').write_text('<h1>ThemeMap</h1>', encoding='utf-8')
    (dist / 'asset.js').write_text('console.log("ThemeMap")', encoding='utf-8')
    with TestClient(main.create_app(database)) as client:
        response = client.get('/explore')
        assert response.status_code == 200
        assert response.text == '<h1>ThemeMap</h1>'
        assert response.headers['cache-control'] == 'no-cache'
        assert client.get('/explore/asset.js').status_code == 200
