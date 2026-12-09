"""Read publication metadata from OpenDART for the verified demo companies."""
import os
import re
from datetime import date, datetime, timedelta
from pathlib import Path
from threading import Lock
from time import monotonic
from typing import Literal

import httpx
from dotenv import dotenv_values
from pydantic import BaseModel, Field

from .market_data import KST

LIST_URL = 'https://opendart.fss.or.kr/api/list.json'
DART_ENV_FILE = Path(__file__).resolve().parents[1] / '.env.opendart'
CORP_CODES = {'005930': '00126380', '000660': '00164779'}


class Filing(BaseModel):
    receipt: str
    title: str
    filed_on: date
    url: str


class FilingResult(BaseModel):
    status: Literal['disabled', 'unsupported', 'unavailable', 'empty', 'ready']
    checked_at: datetime | None = None
    items: list[Filing] = Field(default_factory=list)


class RecentFilings:
    def __init__(self, *, offline):
        config = {} if offline else dotenv_values(DART_ENV_FILE, encoding='utf-8-sig', interpolate=False)
        self.api_key = '' if offline else (os.getenv('OPENDART_API_KEY', config.get('OPENDART_API_KEY')) or '').strip()
        self.cache = {}
        self.lock = Lock()

    def get(self, code):
        corp_code = CORP_CODES.get(code)
        if not corp_code:
            return FilingResult(status='unsupported')
        if not self.api_key:
            return FilingResult(status='disabled')
        with self.lock:
            cached = self.cache.get(code)
            if cached and cached[0] > monotonic():
                return cached[1]
            now = datetime.now(KST)
            try:
                with httpx.Client(timeout=6, follow_redirects=False) as client:
                    response = client.get(LIST_URL, params={
                        'crtfc_key': self.api_key, 'corp_code': corp_code,
                        'bgn_de': (now.date() - timedelta(days=89)).strftime('%Y%m%d'),
                        'end_de': now.strftime('%Y%m%d'), 'sort': 'date', 'sort_mth': 'desc',
                        'page_count': '10', 'last_reprt_at': 'Y',
                    })
                    response.raise_for_status()
                    payload = response.json()
                if payload['status'] == '013':
                    items = []
                elif payload['status'] == '000' and isinstance(payload.get('list'), list):
                    items = parse_filings(payload['list'], corp_code, now.date())
                else:
                    raise ValueError('OpenDART did not return filings')
                result = FilingResult(status='ready' if items else 'empty', checked_at=now, items=items)
                ttl = 900
            except (httpx.HTTPError, ValueError, KeyError, TypeError, AttributeError):
                result = FilingResult(status='unavailable', checked_at=now)
                ttl = 60
            self.cache[code] = (monotonic() + ttl, result)
            return result


def parse_filings(rows, corp_code, today):
    filings = {}
    for row in rows:
        receipt = row.get('rcept_no', '')
        title = ' '.join(row.get('report_nm', '').split())
        if row.get('corp_code') != corp_code or not re.fullmatch(r'[0-9]{14}', receipt) or not title:
            continue
        try:
            date_text = row.get('rcept_dt', '')
            if not re.fullmatch(r'[0-9]{8}', date_text):
                continue
            filed_on = datetime.strptime(date_text, '%Y%m%d').date()
        except ValueError:
            continue
        if not today - timedelta(days=89) <= filed_on <= today:
            continue
        filings.setdefault(receipt, Filing(receipt=receipt, title=title[:300], filed_on=filed_on,
                                           url=f'https://dart.fss.or.kr/dsaf001/main.do?rcpNo={receipt}'))
    if rows and not filings:
        raise ValueError('OpenDART returned no usable filings')
    return sorted(filings.values(), key=lambda item: (item.filed_on, item.receipt), reverse=True)[:3]
