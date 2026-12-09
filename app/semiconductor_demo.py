"""Prepare the local demo database with sourced links for the featured stocks."""
import json
from pathlib import Path

from .database import make_engine, session_factory
from .import_data import import_rows, read_rows
from .migrate import migrate
from .models import Theme

CSV_PATH = Path(__file__).resolve().parents[1] / 'examples' / 'semiconductor-demo.csv'
DATABASE_PATH = Path('.local/semiconductor-demo.db')
THEMES = {
    1: ('반도체', '사업보고서에서 확인한 반도체 사업을 근거로 종목을 연결한 프로젝트 분류입니다.'),
    4: ('AI 반도체', 'AI 연산에 쓰이는 고대역폭 메모리(HBM) 사업이 확인된 종목을 연결한 프로젝트 분류입니다.'),
    5: ('전기차', '공식 제품 자료에서 배터리 전기차 사업을 확인한 종목을 연결한 프로젝트 분류입니다.'),
    6: ('클라우드', '컴퓨팅 등 클라우드 인프라 서비스를 제공하는 사업을 근거로 종목을 연결한 프로젝트 분류입니다.'),
}


def prepare_demo(engine):
    rows = read_rows(CSV_PATH)
    if {row.theme_id for row in rows} != THEMES.keys():
        raise ValueError('The demo CSV does not match the configured themes.')
    migrate(engine)
    with session_factory(engine)() as session:
        for theme_id, (name, description) in THEMES.items():
            theme = session.get(Theme, theme_id)
            if theme is None:
                session.add(Theme(id=theme_id, name=name, description=description))
            elif theme.name != name:
                raise ValueError(f'Demo theme ID {theme_id} is already used for a different theme.')
        session.commit()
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
