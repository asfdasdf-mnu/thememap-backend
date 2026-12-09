import os
from contextlib import asynccontextmanager
from pathlib import Path as FilePath
from typing import Annotated
from fastapi import Depends, FastAPI, HTTPException, Path, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import func, select, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, aliased
from .admin import admin_router
from .chart_analysis import analysis_router
from .market_data import market_router
from .migrate import require_current
from .database import make_engine, session_factory
from .models import Stock, Theme, ThemeStock
from .schemas import StockCatalog, StockDetail, StockOut, ThemeList, ThemeOverlap, ThemeStocks

FRONTEND_DIST = FilePath(__file__).resolve().parent.parent / 'frontend' / 'dist'


class FrontendFiles(StaticFiles):
    """Serve browser assets independently of the OS MIME type registry."""

    CONTENT_TYPES = {
        '.js': 'text/javascript; charset=utf-8',
        '.mjs': 'text/javascript; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
    }

    def file_response(self, full_path, stat_result, scope, status_code=200):
        response = super().file_response(full_path, stat_result, scope, status_code)
        content_type = self.CONTENT_TYPES.get(FilePath(full_path).suffix.lower())
        if content_type and isinstance(response, FileResponse):
            response.headers['Content-Type'] = content_type
        return response


def create_app(database_url=None):
    engine = make_engine(database_url)
    sessions = session_factory(engine)

    @asynccontextmanager
    async def lifespan(app):
        require_current(engine)
        yield
        engine.dispose()

    app = FastAPI(title='ThemeMap 조회 API', version='0.1.0', lifespan=lifespan,
                  description='주식 테마 탐색 백엔드. 샘플은 가상 기업이며 실제 시세·투자 정보가 아닙니다.')
    app.state.engine = engine
    app.state.sessions = sessions
    origins = [s.strip() for s in os.getenv('CORS_ORIGINS', 'http://localhost:5173,http://127.0.0.1:5173').split(',') if s.strip()]
    app.add_middleware(CORSMiddleware, allow_origins=origins, allow_methods=['GET', 'POST', 'PUT'], allow_headers=['Content-Type', 'X-Admin-Key'])

    app.include_router(admin_router(sessions))
    app.include_router(market_router())
    app.include_router(analysis_router(sessions))
    frontend_ready = (FRONTEND_DIST / 'index.html').is_file()
    @app.get('/explore/', include_in_schema=False, response_model=None)
    def frontend_page():
        if not frontend_ready:
            return HTMLResponse(
                '<!doctype html><html lang="ko"><meta charset="utf-8">'
                '<meta name="viewport" content="width=device-width, initial-scale=1">'
                '<title>ThemeMap 실행 안내</title><main><h1>테마 탐색 화면 준비가 필요합니다</h1>'
                '<p>Windows에서는 프로젝트 폴더에서 start-demo.cmd를 실행하세요.</p>'
                '<p>직접 실행할 때는 프로젝트 폴더에서 <code>npm --prefix frontend ci</code>와 '
                '<code>npm --prefix frontend run build</code>를 실행한 뒤 서버를 다시 시작하세요.</p>'
                '<p><a href="/docs">API 문서 열기</a></p></main></html>',
                status_code=503,
                headers={'Cache-Control': 'no-store'},
            )
        return FileResponse(FRONTEND_DIST / 'index.html', headers={'Cache-Control': 'no-cache'})

    if frontend_ready:
        app.mount('/explore', FrontendFiles(directory=FRONTEND_DIST, html=True), name='frontend')

    def get_session():
        with sessions() as session:
            yield session
    DB = Annotated[Session, Depends(get_session)]

    def theme_summary(session, theme):
        count = session.scalar(select(func.count()).select_from(ThemeStock).where(ThemeStock.theme_id == theme.id))
        return dict(id=theme.id, name=theme.name, description=theme.description, stock_count=count)

    def evidence(link):
        return {key: getattr(link, key) for key in ('reason', 'source_title', 'source_url', 'is_sample')}

    @app.get('/health', tags=['상태'])
    def health(session: DB):
        try:
            session.execute(text('SELECT 1'))
        except SQLAlchemyError:
            raise HTTPException(503, 'Database unavailable') from None
        return dict(status='ok', database=engine.dialect.name, version='0.1.0')

    @app.get('/api/themes', response_model=ThemeList, tags=['테마'])
    def themes(session: DB, q: Annotated[str, Query(max_length=100)] = '',
               limit: Annotated[int, Query(ge=1, le=100)] = 20,
               offset: Annotated[int, Query(ge=0)] = 0):
        stmt = select(Theme)
        if q.strip():
            stmt = stmt.where(Theme.name.contains(q.strip(), autoescape=True))
        total = session.scalar(select(func.count()).select_from(stmt.subquery()))
        items = session.scalars(stmt.order_by(Theme.id).offset(offset).limit(limit))
        return dict(items=[theme_summary(session, t) for t in items], total=total, limit=limit, offset=offset)

    @app.get('/api/themes/{theme_id}/stocks', response_model=ThemeStocks, tags=['테마'])
    def theme_stocks(session: DB, theme_id: Annotated[int, Path(ge=1)]):
        theme = session.get(Theme, theme_id)
        if theme is None:
            raise HTTPException(404, 'Theme not found')
        rows = session.execute(select(Stock, ThemeStock).join(ThemeStock, Stock.code == ThemeStock.stock_code)
                               .where(ThemeStock.theme_id == theme_id).order_by(Stock.code))
        return dict(theme=theme_summary(session, theme), items=[dict(code=s.code, name=s.name, market=s.market, description=s.description, **evidence(link)) for s, link in rows])

    @app.get('/api/themes/{theme_id}/related', response_model=list[ThemeOverlap], tags=['테마'])
    def related_themes(session: DB, theme_id: Annotated[int, Path(ge=1)]):
        if session.get(Theme, theme_id) is None:
            raise HTTPException(404, 'Theme not found')
        original = aliased(ThemeStock)
        matches = (
            select(ThemeStock.theme_id, ThemeStock.stock_code,
                   (original.is_sample | ThemeStock.is_sample).label('is_sample'))
            .join(original, original.stock_code == ThemeStock.stock_code)
            .where(original.theme_id == theme_id, ThemeStock.theme_id != theme_id)
            .cte()
        )
        shared_count = func.count().label('shared_count')
        top = (select(matches.c.theme_id, shared_count).group_by(matches.c.theme_id)
               .order_by(shared_count.desc(), matches.c.theme_id).limit(6).cte())
        ranked = select(matches, func.row_number().over(
            partition_by=matches.c.theme_id,
            order_by=(matches.c.is_sample, matches.c.stock_code),
        ).label('position')).join(top, top.c.theme_id == matches.c.theme_id).subquery()
        rows = session.execute(
            select(Theme.id, Theme.name, top.c.shared_count, Stock.code, Stock.name, ranked.c.is_sample)
            .select_from(top).join(Theme, Theme.id == top.c.theme_id)
            .join(ranked, ranked.c.theme_id == top.c.theme_id).join(Stock, Stock.code == ranked.c.stock_code)
            .where(ranked.c.position <= 4)
            .order_by(top.c.shared_count.desc(), Theme.id, ranked.c.position)
        )
        result = {}
        for related_id, name, count, code, stock_name, is_sample in rows:
            item = result.setdefault(related_id, dict(id=related_id, name=name, shared_count=count, shared_stocks=[]))
            item['shared_stocks'].append(dict(code=code, name=stock_name, is_sample=is_sample))
        return list(result.values())

    def stock_search(q):
        query = q.strip()
        statement = select(Stock)
        if query:
            statement = statement.where(
                Stock.name.icontains(query, autoescape=True) |
                Stock.code.contains(query.upper(), autoescape=True)
            )
        return statement

    @app.get('/api/stocks', response_model=list[StockOut], tags=['종목'])
    def search_stocks(session: DB, q: Annotated[str, Query(max_length=100)] = '',
                      limit: Annotated[int, Query(ge=1, le=30)] = 10):
        return session.scalars(stock_search(q).order_by(Stock.name, Stock.code).limit(limit)).all()

    @app.get('/api/stocks/catalog', response_model=StockCatalog, tags=['종목'])
    def stock_catalog(session: DB, q: Annotated[str, Query(max_length=100)] = '',
                      market: Annotated[str, Query(max_length=20)] = '',
                      limit: Annotated[int, Query(ge=1, le=100)] = 25,
                      offset: Annotated[int, Query(ge=0, le=100_000)] = 0):
        statement = stock_search(q)
        if market.strip():
            statement = statement.where(Stock.market == market.strip().upper())
        total = session.scalar(select(func.count()).select_from(statement.subquery()))
        theme_count = (select(func.count()).select_from(ThemeStock)
                       .where(ThemeStock.stock_code == Stock.code).scalar_subquery())
        page = statement.add_columns(theme_count).order_by(Stock.name, Stock.code).limit(limit).offset(offset)
        items = [dict(code=stock.code, name=stock.name, market=stock.market, description=stock.description,
                      theme_count=count) for stock, count in session.execute(page)]
        return dict(items=items, total=total, limit=limit, offset=offset)

    @app.get('/api/stocks/{code}', response_model=StockDetail, tags=['종목'])
    def stock_detail(session: DB, code: Annotated[str, Path(pattern=r'^[0-9A-Z]{6}$')]):
        stock = session.get(Stock, code)
        if stock is None:
            raise HTTPException(404, 'Stock not found')
        rows = session.execute(select(Theme, ThemeStock).join(ThemeStock, Theme.id == ThemeStock.theme_id)
                               .where(ThemeStock.stock_code == code).order_by(Theme.id))
        return dict(code=stock.code, name=stock.name, market=stock.market, description=stock.description,
                    themes=[dict(id=t.id, name=t.name, **evidence(link)) for t, link in rows])

    @app.get('/', response_class=HTMLResponse, include_in_schema=False)
    def home():
        return '''<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ThemeMap API</title>
        <style>body{font-family:system-ui,sans-serif;background:#f3f6fa;color:#192c46;max-width:850px;margin:10vh auto;padding:24px}h1{font-size:46px}a{color:#12634e}li{margin:18px 0}small{color:#526477}</style>
        <small>THEMEMAP · BACKEND PROTOTYPE · v0.1.0</small><h1>주식 테마 탐색 API</h1><p>테마와 종목의 연결 관계를 조회하는 백엔드 시연입니다.</p>
        <p>샘플은 모두 가상 기업입니다. 실제 주가·공시 데이터는 아직 연결하지 않았습니다.</p>
        <ul><li><a href="/explore/">ThemeMap 테마 탐색 화면</a></li><li><a href="/docs">API 문서에서 직접 요청하기</a></li><li><a href="/api/themes">테마 목록</a></li><li><a href="/api/themes/1/stocks">반도체 테마의 관련 종목</a></li><li><a href="/api/stocks/900001">두 테마에 연결된 가상 종목</a></li><li><a href="/health">서버·DB 연결 확인</a></li></ul></html>'''
    return app

app = create_app()
