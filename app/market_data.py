"""Read-only, on-demand KIS pilot for two KRX symbols."""
import os
from datetime import datetime, timedelta, timezone
from ipaddress import ip_address
from pathlib import Path
from threading import Lock
from time import monotonic
from typing import Literal

import httpx
from dotenv import dotenv_values
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, FiniteFloat, PositiveInt

KST = timezone(timedelta(hours=9))
KIS_URL = 'https://openapi.koreainvestment.com:9443'
KIS_ENV_FILE = Path(__file__).resolve().parents[1] / '.env.kis'
MINUTE_PATH = '/uapi/domestic-stock/v1/quotations/inquire-time-itemchartprice'
PRICE_PATH = '/uapi/domestic-stock/v1/quotations/inquire-price'
PilotCode = Literal['005930', '000660']
PILOT_CODES: tuple[PilotCode, ...] = ('005930', '000660')
QUOTE_CACHE_SECONDS = 15
READY_CACHE_SECONDS = 5
EMPTY_CACHE_SECONDS = 60
ERROR_CACHE_SECONDS = 30


class MinuteCandle(BaseModel):
    timestamp: datetime
    open: int
    high: int
    low: int
    close: int
    volume: int


class MinuteSeries(BaseModel):
    status: Literal['disabled', 'empty', 'ready']
    candles: list[MinuteCandle]
    fetched_at: datetime | None = None


class StockQuote(BaseModel):
    price: PositiveInt
    change_pct: FiniteFloat
    fetched_at: datetime


class FeaturedQuote(BaseModel):
    code: PilotCode
    status: Literal['ready', 'stale', 'unavailable']
    quote: StockQuote | None = None


class FeaturedQuotes(BaseModel):
    status: Literal['disabled', 'ready']
    items: list[FeaturedQuote]


def normalize_minutes(rows, now):
    candles = {}
    for row in rows:
        timestamp = datetime.strptime(
            row['stck_bsop_date'] + row['stck_cntg_hour'], '%Y%m%d%H%M%S'
        ).replace(tzinfo=KST)
        if timestamp.date() != now.date() or timestamp > now:
            continue
        candle = MinuteCandle(
            timestamp=timestamp.replace(second=0),
            open=int(row['stck_oprc']), high=int(row['stck_hgpr']),
            low=int(row['stck_lwpr']), close=int(row['stck_prpr']),
            volume=int(row['cntg_vol']),
        )
        if (
            0 < candle.low <= min(candle.open, candle.close)
            and max(candle.open, candle.close) <= candle.high
            and candle.volume >= 0
        ):
            # KIS returns the most recent entry first.
            candles.setdefault(candle.timestamp, candle)
    return [candles[timestamp] for timestamp in sorted(candles)]


class KisMarketClient:
    def __init__(self, app_key, app_secret):
        self.app_key = app_key
        self.app_secret = app_secret
        self.token = ''
        self.token_expiry = 0
        self.cache = {}
        self.quote_cache: dict[PilotCode, tuple[float, FeaturedQuote]] = {}
        self.lock = Lock()

    def access_token(self, client):
        if monotonic() >= self.token_expiry:
            response = client.post('/oauth2/tokenP', json={
                'grant_type': 'client_credentials',
                'appkey': self.app_key,
                'appsecret': self.app_secret,
            })
            response.raise_for_status()
            payload = response.json()
            token = payload['access_token']
            if not isinstance(token, str) or not token:
                raise ValueError('Invalid token')
            self.token_expiry = monotonic() + max(1, int(payload['expires_in']) - 60)
            self.token = token
        return self.token

    def fetch_market_payload(self, client, path, tr_id, params):
        response = client.get(path, headers={
            'authorization': f'Bearer {self.access_token(client)}',
            'appkey': self.app_key,
            'appsecret': self.app_secret,
            'tr_id': tr_id,
            'custtype': 'P',
        }, params=params)
        if response.status_code == 401:
            self.token_expiry = 0
        response.raise_for_status()
        payload = response.json()
        if payload.get('msg_cd') == 'EGW00123':
            self.token_expiry = 0
        if payload.get('rt_cd') != '0':
            raise ValueError('Invalid KIS response')
        return payload

    def get_quote(self, code: PilotCode):
        with self.lock:
            cached = self.quote_cache.get(code)
            if cached and cached[0] > monotonic():
                return cached[1]

            try:
                with httpx.Client(base_url=KIS_URL, timeout=7, follow_redirects=False) as client:
                    payload = self.fetch_market_payload(client, PRICE_PATH, 'FHKST01010100', {
                        'FID_COND_MRKT_DIV_CODE': 'J',
                        'FID_INPUT_ISCD': code,
                    })['output']
                quote = StockQuote(price=payload['stck_prpr'], change_pct=payload['prdy_ctrt'],
                                   fetched_at=datetime.now(KST))
                result = FeaturedQuote(code=code, status='ready', quote=quote)
                ttl = QUOTE_CACHE_SECONDS
            except (httpx.HTTPError, TypeError, KeyError, ValueError, AttributeError):
                previous = cached[1].quote if cached else None
                result = FeaturedQuote(code=code, status='stale' if previous else 'unavailable',
                                       quote=previous)
                ttl = ERROR_CACHE_SECONDS

            self.quote_cache[code] = (monotonic() + ttl, result)
            return result

    def get_minutes(self, code):
        with self.lock:
            cached = self.cache.get(code)
            if cached and cached[0] > monotonic():
                if cached[1] is None:
                    raise HTTPException(502, 'KIS minute data unavailable')
                return cached[1]
            try:
                with httpx.Client(base_url=KIS_URL, timeout=7, follow_redirects=False) as client:
                    now = datetime.now(KST)
                    payload = self.fetch_market_payload(client, MINUTE_PATH, 'FHKST03010200', {
                        'FID_COND_MRKT_DIV_CODE': 'J',
                        'FID_INPUT_ISCD': code,
                        'FID_INPUT_HOUR_1': now.strftime('%H%M%S'),
                        'FID_PW_DATA_INCU_YN': 'Y',
                        'FID_ETC_CLS_CODE': '',
                    })
                    if not isinstance(payload.get('output2'), list):
                        raise ValueError('Invalid KIS minute response')
                    candles = normalize_minutes(payload['output2'], now)
                    result = MinuteSeries(
                        status='ready' if candles else 'empty', candles=candles,
                        fetched_at=datetime.now(KST),
                    )
            except (httpx.HTTPError, TypeError, KeyError, ValueError, AttributeError):
                self.cache[code] = (monotonic() + ERROR_CACHE_SECONDS, None)
                raise HTTPException(502, 'KIS minute data unavailable') from None
            ttl = READY_CACHE_SECONDS if candles else EMPTY_CACHE_SECONDS
            self.cache[code] = (monotonic() + ttl, result)
            return result


def market_router():
    router = APIRouter(prefix='/api/market', tags=['시세'])
    key_name, secret_name = 'KIS_APP_KEY', 'KIS_APP_SECRET'
    values = os.environ
    if key_name not in values and secret_name not in values:
        values = dotenv_values(KIS_ENV_FILE, encoding='utf-8-sig', interpolate=False)
    app_key = (values.get(key_name) or '').strip()
    app_secret = (values.get(secret_name) or '').strip()
    kis = KisMarketClient(app_key, app_secret) if app_key and app_secret else None

    def require_local(request: Request):
        try:
            is_local = request.client is not None and ip_address(request.client.host).is_loopback
        except ValueError:
            is_local = False
        if not is_local:
            raise HTTPException(403, 'KIS pilot is local only')

    @router.get('/featured/quotes', response_model=FeaturedQuotes)
    def featured_quotes(request: Request):
        if not kis:
            return FeaturedQuotes(status='disabled', items=[])
        require_local(request)
        return FeaturedQuotes(status='ready', items=[kis.get_quote(code) for code in PILOT_CODES])

    @router.get('/{code}/minutes', response_model=MinuteSeries)
    def minutes(code: PilotCode, request: Request):
        if not kis:
            return MinuteSeries(status='disabled', candles=[])
        require_local(request)
        return kis.get_minutes(code)

    return router
