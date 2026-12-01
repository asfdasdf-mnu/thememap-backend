"""Read-only, on-demand KIS pilot for two KRX symbols."""
import os
from datetime import datetime, timedelta, timezone
from ipaddress import ip_address
from threading import Lock
from time import monotonic
from typing import Literal

import httpx
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

KST = timezone(timedelta(hours=9))
KIS_URL = 'https://openapi.koreainvestment.com:9443'
MINUTE_PATH = '/uapi/domestic-stock/v1/quotations/inquire-time-itemchartprice'
PilotCode = Literal['005930', '000660']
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


class KisMinuteClient:
    def __init__(self, app_key, app_secret):
        self.app_key = app_key
        self.app_secret = app_secret
        self.token = ''
        self.token_expiry = 0
        self.cache = {}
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

    def get_minutes(self, code):
        with self.lock:
            cached = self.cache.get(code)
            if cached and cached[0] > monotonic():
                if cached[1] is None:
                    raise HTTPException(502, 'KIS minute data unavailable')
                return cached[1]
            try:
                with httpx.Client(base_url=KIS_URL, timeout=7, follow_redirects=False) as client:
                    token = self.access_token(client)
                    now = datetime.now(KST)
                    response = client.get(MINUTE_PATH, headers={
                        'authorization': f'Bearer {token}',
                        'appkey': self.app_key,
                        'appsecret': self.app_secret,
                        'tr_id': 'FHKST03010200',
                        'custtype': 'P',
                    }, params={
                        'FID_COND_MRKT_DIV_CODE': 'J',
                        'FID_INPUT_ISCD': code,
                        'FID_INPUT_HOUR_1': now.strftime('%H%M%S'),
                        'FID_PW_DATA_INCU_YN': 'Y',
                        'FID_ETC_CLS_CODE': '',
                    })
                    if response.status_code == 401:
                        self.token_expiry = 0
                    response.raise_for_status()
                    payload = response.json()
                    if payload.get('rt_cd') != '0' or not isinstance(payload.get('output2'), list):
                        raise ValueError('Invalid KIS response')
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
    app_key = os.getenv('KIS_APP_KEY', '').strip()
    app_secret = os.getenv('KIS_APP_SECRET', '').strip()
    kis = KisMinuteClient(app_key, app_secret) if app_key and app_secret else None

    @router.get('/{code}/minutes', response_model=MinuteSeries)
    def minutes(code: PilotCode, request: Request):
        if not kis:
            return MinuteSeries(status='disabled', candles=[])
        try:
            is_local = request.client is not None and ip_address(request.client.host).is_loopback
        except ValueError:
            is_local = False
        if not is_local:
            raise HTTPException(403, 'KIS pilot is local only')
        return kis.get_minutes(code)

    return router
