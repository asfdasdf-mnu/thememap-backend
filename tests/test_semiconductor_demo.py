from fastapi.testclient import TestClient

from app.database import session_factory
from app.import_data import import_rows, read_rows
from app.main import create_app
from app.migrate import migrate
from app.models import Theme
from app.semiconductor_demo import CSV_PATH, prepare_demo


def test_existing_demo_gains_ai_semiconductor_links_without_replacing_evidence(tmp_path):
    app = create_app(f'sqlite:///{tmp_path / "demo.db"}')
    engine = app.state.engine
    migrate(engine)
    with session_factory(engine)() as session:
        session.add(Theme(id=1, name='반도체', description='기존 설명'))
        session.commit()
    import_rows(engine, [row for row in read_rows(CSV_PATH) if row.theme_id == 1], apply=True)

    assert prepare_demo(engine) == {'rows': 6, 'new_stocks': 2, 'new_links': 4, 'applied': True}
    assert prepare_demo(engine) == {'rows': 6, 'new_stocks': 0, 'new_links': 0, 'applied': True}
    with TestClient(app) as client:
        ai_theme = client.get('/api/themes/4/stocks').json()
        assert ai_theme['theme']['name'] == 'AI 반도체'
        assert [stock['code'] for stock in ai_theme['items']] == ['000660', '005930']
        assert all(not stock['is_sample'] and 'HBM' in stock['reason'] for stock in ai_theme['items'])
        overlap, = client.get('/api/themes/4/related').json()
        assert (overlap['id'], overlap['shared_count']) == (1, 2)
        assert [stock['code'] for stock in overlap['shared_stocks']] == ['000660', '005930']
        assert all(not stock['is_sample'] for stock in overlap['shared_stocks'])
        assert client.get('/api/themes/1/stocks').json()['theme']['description'] == '기존 설명'
        for code in ['000660', '005930']:
            themes = client.get(f'/api/stocks/{code}').json()['themes']
            assert [theme['name'] for theme in themes] == ['반도체', 'AI 반도체']
            assert themes[0]['reason'] != themes[1]['reason']
        for code, name, theme_id, theme_name, source_host in [
            ('005380', '현대차', 5, '전기차', 'https://www.hyundai.com/'),
            ('035420', 'NAVER', 6, '클라우드', 'https://www.ncloud.com/'),
        ]:
            result = client.get('/api/stocks', params={'q': name}).json()
            assert [stock['code'] for stock in result] == [code]
            source, = client.get(f'/api/stocks/{code}').json()['themes']
            assert (source['id'], source['name'], source['is_sample']) == (theme_id, theme_name, False)
            assert source['source_url'].startswith(source_host)
