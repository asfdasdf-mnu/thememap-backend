"""Prepare the local demo database with two sourced semiconductor links."""
import json
from pathlib import Path

from .database import make_engine, session_factory
from .import_data import import_rows, read_rows
from .migrate import migrate
from .models import Theme

CSV_PATH = Path(__file__).resolve().parents[1] / 'examples' / 'semiconductor-demo.csv'
DATABASE_PATH = Path('.local/semiconductor-demo.db')


def prepare_demo(engine):
    rows = read_rows(CSV_PATH)
    theme_id = rows[0].theme_id
    migrate(engine)
    with session_factory(engine)() as session:
        theme = session.get(Theme, theme_id)
        if theme is None:
            session.add(Theme(
                id=theme_id, name='반도체',
                description='사업보고서에서 확인한 반도체 사업을 근거로 종목을 연결한 프로젝트 분류입니다.',
            ))
            session.commit()
        elif theme.name != '반도체':
            raise ValueError('The demo theme ID is already used for a different theme.')
    return import_rows(engine, rows, apply=True)


def main():
    DATABASE_PATH.parent.mkdir(parents=True, exist_ok=True)
    engine = make_engine(f'sqlite:///{DATABASE_PATH.as_posix()}')
    try:
        result = prepare_demo(engine)
    finally:
        engine.dispose()
    print(json.dumps(result))


if __name__ == '__main__':
    main()
