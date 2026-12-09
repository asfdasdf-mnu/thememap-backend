from datetime import datetime, timedelta

import httpx
from fastapi.testclient import TestClient
from fastapi import HTTPException
import pytest

from app import market_data
from app.main import create_app
from app.migrate import migrate


def minute(day, time, close='72000'):
    return {
        'stck_bsop_date': day, 'stck_cntg_hour': time, 'stck_oprc': '72000',
        'stck_hgpr': '72100', 'stck_lwpr': '71900', 'stck_prpr': close,
        'cntg_vol': '42',
    }


def test_minutes_normalize_trade_day_and_order():
    now = datetime(2026, 12, 1, 10, 5, tzinfo=market_data.KST)
    bars = market_data.normalize_minutes([
        minute('20261201', '100100'),
        minute('20261201', '095900', '71950'),
        minute('20261201', '095900'),
        minute('20261130', '153000'),
        minute('20261201', '110000'),
        minute('20261201', '095800', '72300'),
    ], now)
    assert [bar.timestamp.strftime('%H:%M %z') for bar in bars] == ['09:59 +0900', '10:01 +0900']
    assert bars[0].close == 71950
    assert bars[0].volume == 42


def test_kis_queries_two_symbols_with_cached_token_and_responses(monkeypatch):
    now = datetime(2026, 12, 1, 10, 5, tzinfo=market_data.KST)
    class FrozenClock(datetime):
        @classmethod
        def now(cls, tz=None):
            return now.astimezone(tz)

    calls = []
    def endpoint(request):
        calls.append(request.url.path)
        if request.url.path == '/oauth2/tokenP':
            return httpx.Response(200, json={'access_token': 'fake-token', 'expires_in': 86400})
        assert request.url.path == market_data.MINUTE_PATH
        assert request.headers['authorization'] == 'Bearer fake-token'
        assert request.headers['tr_id'] == 'FHKST03010200'
        assert request.url.params['FID_COND_MRKT_DIV_CODE'] == 'J'
        assert request.url.params['FID_INPUT_HOUR_1'] == '100500'
        code = request.url.params['FID_INPUT_ISCD']
        if code == '005930':
            data = [minute('20261201', '100400')]
        else:
            assert code == '000660'
            data = []
        return httpx.Response(200, json={'rt_cd': '0', 'output2': data})

    real_client = httpx.Client
    monkeypatch.setattr(market_data.httpx, 'Client',
                        lambda **kwargs: real_client(transport=httpx.MockTransport(endpoint), **kwargs))
    monkeypatch.setattr(market_data, 'datetime', FrozenClock)
    now_seconds = 100
    monkeypatch.setattr(market_data, 'monotonic', lambda: now_seconds)
    service = market_data.KisMarketClient('mock-key', 'mock-secret')
    assert service.get_minutes('005930').status == 'ready'
    now_seconds = 104
    assert service.get_minutes('005930').candles[0].close == 72000
    assert service.get_minutes('000660').status == 'empty'
    assert calls == ['/oauth2/tokenP', market_data.MINUTE_PATH, market_data.MINUTE_PATH]
    now_seconds = 105
    assert service.get_minutes('005930').status == 'ready'
    assert service.get_minutes('000660').status == 'empty'
    assert calls.count(market_data.MINUTE_PATH) == 3


def test_provider_error_is_cached_and_sanitized(monkeypatch):
    calls = []
    def endpoint(request):
        calls.append(request.url.path)
        return httpx.Response(429, json={'message': 'upstream account detail'})

    real_client = httpx.Client
    monkeypatch.setattr(market_data.httpx, 'Client',
                        lambda **kwargs: real_client(transport=httpx.MockTransport(endpoint), **kwargs))
    service = market_data.KisMarketClient('mock-key', 'mock-secret')
    for _ in range(2):
        with pytest.raises(HTTPException) as error:
            service.get_minutes('005930')
        assert error.value.status_code == 502
        assert error.value.detail == 'KIS minute data unavailable'
    assert calls == ['/oauth2/tokenP']


def test_market_pilot_is_disabled_without_keys_and_local_when_configured(monkeypatch, tmp_path):
    database = f'sqlite:///{tmp_path / "pilot.db"}'
    monkeypatch.setattr(market_data, 'KIS_ENV_FILE', tmp_path / '.env.kis')
    monkeypatch.delenv('KIS_APP_KEY', raising=False)
    monkeypatch.delenv('KIS_APP_SECRET', raising=False)
    app = create_app(database)
    migrate(app.state.engine)
    with TestClient(app) as client:
        assert client.get('/api/market/005930/minutes').json()['status'] == 'disabled'
        assert client.get('/api/market/005930/daily').json()['status'] == 'disabled'
        assert client.get('/api/market/featured/quotes').json() == {'status': 'disabled', 'items': []}
        assert client.get('/api/market/900001/minutes').status_code == 422
        assert client.get('/api/market/900001/daily').status_code == 422

    monkeypatch.setenv('KIS_APP_KEY', 'mock-key')
    monkeypatch.setenv('KIS_APP_SECRET', 'mock-secret')
    app = create_app(database)
    def fake_minutes(self, code):
        assert code == '005930'
        return market_data.MinuteSeries(status='empty', candles=[])
    monkeypatch.setattr(market_data.KisMarketClient, 'get_minutes', fake_minutes)
    with TestClient(app) as client:
        assert client.get('/api/market/005930/minutes').status_code == 403
        assert client.get('/api/market/005930/daily').status_code == 403
        assert client.get('/api/market/featured/quotes').status_code == 403
    with TestClient(app, client=('127.0.0.1', 50000)) as client:
        assert client.get('/api/market/005930/minutes').json()['status'] == 'empty'


@pytest.mark.parametrize('code', ['005930', '005380', '035420'])
def test_kis_daily_history_is_sorted_and_cached_separately(monkeypatch, tmp_path, code):
    now = datetime(2026, 12, 7, 10, 5, tzinfo=market_data.KST)

    class FrozenClock(datetime):
        @classmethod
        def now(cls, tz=None):
            return now.astimezone(tz)

    def row(day, close):
        return dict(stck_bsop_date=day, stck_oprc='72000', stck_hgpr='72100',
                    stck_lwpr='71900', stck_clpr=close, acml_vol='1400')

    calls = []

    def endpoint(request):
        calls.append(request.url.path)
        if request.url.path == '/oauth2/tokenP':
            return httpx.Response(200, json={'access_token': 'mock-token', 'expires_in': 86400})
        if request.url.path == market_data.MINUTE_PATH:
            assert request.url.params['FID_INPUT_ISCD'] == code
            return httpx.Response(200, json={'rt_cd': '0', 'output2': [minute('20261207', '100400')]})
        assert request.url.path == market_data.DAILY_PATH
        assert request.headers['tr_id'] == 'FHKST03010100'
        assert dict(request.url.params) == {
            'FID_COND_MRKT_DIV_CODE': 'J', 'FID_INPUT_ISCD': code, 'FID_PERIOD_DIV_CODE': 'D',
            'FID_INPUT_DATE_1': (now - timedelta(days=150)).strftime('%Y%m%d'),
            'FID_INPUT_DATE_2': '20261207', 'FID_ORG_ADJ_PRC': '1',
        }
        return httpx.Response(200, json={'rt_cd': '0', 'output2': [
            row('20261207', '72050'), row('20261204', '71950'), row('20261204', '72000'),
            row('20261208', '72050'), row('20261203', '72500'),
        ]})

    real_client = httpx.Client
    monkeypatch.setattr(market_data.httpx, 'Client',
                        lambda **kwargs: real_client(transport=httpx.MockTransport(endpoint), **kwargs))
    monkeypatch.setattr(market_data, 'datetime', FrozenClock)
    monkeypatch.setenv('KIS_APP_KEY', 'mock-key')
    monkeypatch.setenv('KIS_APP_SECRET', 'mock-secret')
    elapsed = 100
    monkeypatch.setattr(market_data, 'monotonic', lambda: elapsed)
    app = create_app(f'sqlite:///{tmp_path / "daily.db"}')
    migrate(app.state.engine)
    with TestClient(app, client=('127.0.0.1', 50000)) as client:
        assert client.get(f'/api/market/{code}/minutes').json()['status'] == 'ready'
        path = f'/api/market/{code}/daily'
        result = client.get(path).json()
        assert result['status'] == 'ready'
        assert [candle['timestamp'] for candle in result['candles']] == [
            '2026-12-04T00:00:00+09:00', '2026-12-07T00:00:00+09:00',
        ]
        assert result['candles'][0]['close'] == 71950
        assert result['candles'][0]['volume'] == 1400
        elapsed = 159
        assert client.get(path).json() == result
        assert calls == ['/oauth2/tokenP', market_data.MINUTE_PATH, market_data.DAILY_PATH]
        elapsed = 160
        assert client.get(path).json() == result
        assert calls.count(market_data.DAILY_PATH) == 2


def test_kis_reads_private_file_unless_process_credentials_are_set(monkeypatch, tmp_path):
    config = tmp_path / '.env.kis'
    config.write_text("KIS_APP_KEY=file-key\nKIS_APP_SECRET='file-${literal}#value'\n",
                      encoding='utf-8-sig')
    monkeypatch.setattr(market_data, 'KIS_ENV_FILE', config)
    monkeypatch.delenv('KIS_APP_KEY', raising=False)
    monkeypatch.delenv('KIS_APP_SECRET', raising=False)
    created = []

    def record_client(key, secret):
        created.append((key, secret))

    monkeypatch.setattr(market_data, 'KisMarketClient', record_client)
    market_data.market_router()
    assert created == [('file-key', 'file-${literal}#value')]
    assert 'KIS_APP_KEY' not in market_data.os.environ

    monkeypatch.setenv('KIS_APP_KEY', 'env-key')
    market_data.market_router()
    assert len(created) == 1

    monkeypatch.setenv('KIS_APP_SECRET', 'env-secret')
    market_data.market_router()
    assert created[-1] == ('env-key', 'env-secret')


def test_featured_quotes_cache_failures_independently_and_keep_last_price(monkeypatch, tmp_path):
    now_seconds = 100
    price_calls = []

    def endpoint(request):
        if request.url.path == '/oauth2/tokenP':
            return httpx.Response(200, json={'access_token': 'fake-token', 'expires_in': 86400})
        assert request.url.path == market_data.PRICE_PATH
        assert request.headers['tr_id'] == 'FHKST01010100'
        assert request.headers['authorization'] == 'Bearer fake-token'
        assert request.url.params['FID_COND_MRKT_DIV_CODE'] == 'J'
        code = request.url.params['FID_INPUT_ISCD']
        price_calls.append(code)
        if code == '005930' and now_seconds >= 115:
            return httpx.Response(429)
        if code == '000660' and now_seconds < 130:
            return httpx.Response(200, json={'rt_cd': '0', 'output': {'stck_prpr': '0', 'prdy_ctrt': 'nan'}})
        return httpx.Response(200, json={
            'rt_cd': '0', 'output': {'stck_prpr': '72000', 'prdy_ctrt': '-1.23'},
        })

    real_client = httpx.Client
    monkeypatch.setattr(market_data.httpx, 'Client',
                        lambda **kwargs: real_client(transport=httpx.MockTransport(endpoint), **kwargs))
    monkeypatch.setattr(market_data, 'monotonic', lambda: now_seconds)
    monkeypatch.setenv('KIS_APP_KEY', 'mock-key')
    monkeypatch.setenv('KIS_APP_SECRET', 'mock-secret')
    app = create_app(f'sqlite:///{tmp_path / "quotes.db"}')
    migrate(app.state.engine)
    route = '/api/market/featured/quotes'
    with TestClient(app, client=('127.0.0.1', 50000)) as client:
        first = client.get(route).json()
        assert first['status'] == 'ready'
        first_quote, missing, hyundai, naver = first['items']
        assert first_quote['status'] == 'ready'
        assert first_quote['quote']['price'] == 72000
        assert first_quote['quote']['change_pct'] == -1.23
        assert missing == {'code': '000660', 'status': 'unavailable', 'quote': None}
        assert [(item['code'], item['status']) for item in [hyundai, naver]] == [
            ('005380', 'ready'), ('035420', 'ready'),
        ]
        now_seconds = 114
        assert client.get(route).json() == first
        assert price_calls == ['005930', '000660', '005380', '035420']
        now_seconds = 115
        next_prices = client.get(route).json()
        assert next_prices['items'][0] == {**first_quote, 'status': 'stale'}
        assert next_prices['items'][1] == missing
        now_seconds = 130
        final_prices = client.get(route).json()
        assert final_prices['items'][0]['status'] == 'stale'
        assert final_prices['items'][1]['status'] == 'ready'
        assert price_calls == [
            '005930', '000660', '005380', '035420',
            '005930', '005380', '035420',
            '000660', '005380', '035420',
        ]
