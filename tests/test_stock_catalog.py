import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.semiconductor_demo import prepare_demo
from app.stock_catalog import import_catalog, parse_listings


def listed_company_table(*rows):
    header = '<tr><th>회사명</th><th>시장구분</th><th>종목코드</th><th>업종</th></tr>'
    body = ''.join('<tr>' + ''.join(f'<td>{cell}</td>' for cell in row) + '</tr>' for row in rows)
    return f'<table>{header}{body}</table>'.encode('cp949')


def test_catalog_preview_then_addition_preserves_existing_evidence(tmp_path):
    app = create_app(f'sqlite:///{tmp_path / "catalog.db"}')
    prepare_demo(app.state.engine)
    rows = parse_listings(listed_company_table(
        ('삼성전자', '유가', '005930', '전자부품'),
        ('기아', '유가', '000270', '자동차'),
    ), '유가', 'KOSPI')
    rows.update(parse_listings(listed_company_table(
        ('샘플테크', '코스닥', '0068Y0', '소프트웨어'),
    ), '코스닥', 'KOSDAQ'))

    with TestClient(app) as client:
        original = client.get('/api/stocks/005930').json()
        assert import_catalog(app.state.engine, rows)['new_stocks'] == 2
        assert client.get('/api/stocks/000270').status_code == 404
        assert import_catalog(app.state.engine, rows, apply=True)['new_stocks'] == 2
        assert import_catalog(app.state.engine, rows, apply=True)['new_stocks'] == 0
        assert client.get('/api/stocks/005930').json() == original
        assert client.get('/api/stocks/000270').json()['themes'] == []
        assert client.get('/api/stocks', params={'q': '0068y0'}).json()[0]['market'] == 'KOSDAQ'
        catalog = client.get('/api/stocks/catalog', params={'market': 'kospi', 'q': '00', 'limit': 1}).json()
        assert (catalog['total'], catalog['limit'], catalog['offset']) == (4, 1, 0)
        assert catalog['items'][0]['code'] == '000660'
        assert catalog['items'][0]['theme_count'] == 2
        second = client.get('/api/stocks/catalog', params={'market': 'KOSPI', 'q': '00', 'limit': 1, 'offset': 1}).json()
        assert second['items'][0]['code'] == '000270'
        assert second['items'][0]['theme_count'] == 0
        kosdaq = client.get('/api/stocks/catalog', params={'market': 'KOSDAQ', 'q': '0068y0'}).json()
        assert [item['code'] for item in kosdaq['items']] == ['0068Y0']
        assert client.get('/api/stocks/catalog', params={'q': '%'}).json()['total'] == 0
        assert client.get('/api/stocks/catalog', params={'limit': 101}).status_code == 422


def test_kind_parser_rejects_wrong_market_and_invalid_table():
    with pytest.raises(ValueError, match='did not contain'):
        parse_listings(b'<html>error</html>', '유가', 'KOSPI')
    with pytest.raises(ValueError, match='unexpected market'):
        parse_listings(listed_company_table(('기아', '코스닥', '000270', '자동차')), '유가', 'KOSPI')
