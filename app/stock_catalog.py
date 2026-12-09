"""Preview or import the KRX KIND listed-company catalog into the local demo DB."""
import argparse
import json
from collections import Counter
from html.parser import HTMLParser

import httpx
from sqlalchemy import insert, select
from sqlalchemy.exc import IntegrityError

from .database import make_engine, session_factory
from .migrate import require_current
from .models import Stock
from .schemas import StockCreate
from .semiconductor_demo import DATABASE_PATH

KIND_LIST = 'https://kind.krx.co.kr/corpgeneral/corpList.do'
MARKETS = {
    'stockMkt': ('유가', 'KOSPI'),
    'kosdaqMkt': ('코스닥', 'KOSDAQ'),
    'konexMkt': ('코넥스', 'KONEX'),
}
COLUMNS = ('회사명', '시장구분', '종목코드', '업종')


class ListingTable(HTMLParser):
    def __init__(self):
        super().__init__()
        self.rows = []
        self.row = None
        self.cell = None

    def handle_starttag(self, tag, attrs):
        if tag == 'tr':
            self.row = []
        elif tag in ('th', 'td') and self.row is not None:
            self.cell = []

    def handle_data(self, data):
        if self.cell is not None:
            self.cell.append(data)

    def handle_endtag(self, tag):
        if tag in ('th', 'td') and self.cell is not None:
            self.row.append(' '.join(''.join(self.cell).split()))
            self.cell = None
        elif tag == 'tr' and self.row is not None:
            self.rows.append(self.row)
            self.row = None


def parse_listings(document, market_label, market):
    table = ListingTable()
    table.feed(document.decode('cp949'))
    table.close()
    if len(table.rows) < 2 or not set(COLUMNS).issubset(table.rows[0]):
        raise ValueError(f'{market}: the KIND export did not contain a listed-company table.')
    indices = [table.rows[0].index(column) for column in COLUMNS]
    stocks = {}
    for number, row in enumerate(table.rows[1:], 2):
        if len(row) <= max(indices):
            raise ValueError(f'{market}: incomplete KIND row {number}.')
        name, label, code, industry = (row[index] for index in indices)
        if label != market_label or code in stocks:
            raise ValueError(f'{market}: unexpected market or duplicate code on KIND row {number}.')
        description = f'KRX KIND 업종 · {industry}' if industry else ''
        stocks[code] = StockCreate(code=code, name=name, market=market, description=description).model_dump()
    return stocks


def download_catalog():
    stocks = {}
    with httpx.Client(timeout=20, follow_redirects=False) as client:
        for code, (label, market) in MARKETS.items():
            response = client.get(KIND_LIST, params={'method': 'download', 'searchType': '13', 'marketType': code})
            response.raise_for_status()
            rows = parse_listings(response.content, label, market)
            if stocks.keys() & rows.keys():
                raise ValueError('A stock code appeared in more than one market.')
            stocks.update(rows)
    return stocks


def import_catalog(engine, stocks, *, apply=False):
    require_current(engine)
    with session_factory(engine)() as session:
        existing = dict(session.execute(select(Stock.code, Stock.market)).all())
        new = [stock for code, stock in stocks.items() if code not in existing]
        market_differences = sorted(code for code, stock in stocks.items()
                                    if code in existing and existing[code] != stock['market'])
        if apply and new:
            session.execute(insert(Stock), new)
            session.commit()
    return {
        'markets': dict(Counter(stock['market'] for stock in stocks.values())),
        'listed_companies': len(stocks), 'new_stocks': len(new),
        'kept_existing': len(stocks) - len(new), 'market_differences': market_differences, 'applied': apply,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--apply', action='store_true', help='Add new stock codes after validation')
    args = parser.parse_args()
    if not DATABASE_PATH.is_file():
        parser.exit(1, 'Prepare the demo DB first with start-demo.cmd semiconductor.\n')
    engine = make_engine(f'sqlite:///{DATABASE_PATH.as_posix()}')
    try:
        result = import_catalog(engine, download_catalog(), apply=args.apply)
    except IntegrityError:
        parser.exit(1, 'Stock catalog import conflicted with another update. No rows were imported.\n')
    except (httpx.HTTPError, OSError, ValueError, RuntimeError) as error:
        parser.exit(1, f'Stock catalog import failed: {error}\n')
    finally:
        engine.dispose()
    print(json.dumps(result, ensure_ascii=False))


if __name__ == '__main__':
    main()
