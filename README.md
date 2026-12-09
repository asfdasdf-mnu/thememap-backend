# ThemeMap

국내 주식 테마 탐색 화면과 조회·관리 API를 제공하는 프로젝트입니다. 기본 DB에는 가상 기업 4개·테마 3개·연결 5개가 있습니다. 기본 화면의 대표 종목 가격·등락률·캔들은 가상 시세입니다. KIS 키를 설정하면 로컬에서 삼성전자·SK하이닉스·현대차·NAVER의 현재가·등락률과 1분봉·5분봉·일봉을 시험할 수 있습니다.

## 테마 탐색 화면 실행

Windows에서는 Python 3.11과 Node.js 22.12 이상을 설치한 뒤 프로젝트 폴더의 `start-demo.cmd`를 실행합니다. 스크립트가 프론트 의존성을 설치하고 화면을 빌드한 뒤 서버를 실행합니다.

macOS/Linux에서 또는 수동으로 빌드할 때는 저장소 루트에서 아래 명령을 실행합니다.

```sh
npm --prefix frontend ci
npm --prefix frontend run build
```

수동 빌드 후에는 아래 빠른 시연 절의 Python 설치·마이그레이션·서버 실행 명령을 사용합니다. 서버가 실행되면 [ThemeMap 화면](http://127.0.0.1:8000/explore/)에 접속합니다. 이미 서버를 켜 둔 상태에서 처음 빌드했다면 서버를 다시 시작하세요.

- 테마 이름 검색 → 관련 종목 → 종목의 연결 테마와 근거를 확인할 수 있습니다.
- 테마 상세의 관련 종목에서 종목명·코드·연결 이유·출처 제목을 검색하고 **실제 근거** 또는 **가상 샘플**만 볼 수 있습니다.
- 테마 상세의 **관련 테마**에는 공통 종목이 많은 테마가 먼저 표시됩니다. 공통 종목에서 해당 기업의 테마별 연결 근거로 이동할 수 있습니다.
- 홈에서 대표 종목을 선택하고 1분·5분·일봉을 전환할 수 있습니다. 기본값은 고정 예시 차트입니다. 로컬 KIS 검증을 켜면 대표 종목의 분봉에는 마지막 봉 시각, 일봉에는 마지막 거래일이 표시됩니다.
- 차트에서 봉을 선택하면 시가·고가·저가·종가와 거래량을 함께 확인할 수 있습니다. `시세 다시 조회`를 누르면 요청 중임을 버튼 옆에 표시합니다.
- 일봉에서는 받아온 데이터 중 최근 **20거래일**, **60거래일** 또는 **전체**를 표시할 수 있습니다. 표시 범위를 바꿔도 KIS 요청을 추가로 보내지 않습니다.
- 일봉의 **5일선**과 **20일선**은 각 거래일까지의 종가 단순 평균입니다. 표시 범위 앞에서 이미 받아온 거래일도 계산에 포함하며, 필요한 거래일 수가 부족하면 평균값을 표시하지 않습니다.
- 상단 종목 검색은 이름 또는 코드로 등록 종목을 조회합니다. 기본 샘플의 예시는 `900001`입니다. 대표 종목은 검색 결과에서 차트를 열 수 있습니다.
- 차트 아래에서 선택한 종목의 연결 테마를 확인할 수 있습니다. **종목 상세 및 근거**를 열면 연결 이유와 등록된 출처가 표시됩니다. 기본 샘플 DB에 없는 대표 종목은 등록 여부가 표시됩니다.
- 테마의 관련 종목 카드나 종목 상세에서 **차트 보기**를 누르면 같은 종목의 차트가 열립니다. 대표 종목을 바꾸면 주소에도 반영되므로 새로고침하거나 링크를 다시 열어도 해당 종목을 볼 수 있습니다.
- 종목 상세의 **연결 근거 설명**은 등록 근거를 AI가 요약합니다. 차트의 **차트와 근거 분석**은 차트 이미지와 같은 근거를 함께 사용합니다. 실행 설정과 발표 시나리오는 [최종 시연 안내](docs/FINAL-DEMO.md)를 참고하세요.
- 삼성전자·SK하이닉스의 AI 설명에서 최근 공시를 보려면 `.env.opendart.example`을 `.env.opendart`로 복사하고 `OPENDART_API_KEY`를 설정한 뒤 서버를 재시작합니다. 최근 90일 공시의 제목·접수일·원문 링크를 조회합니다. [OpenDART 공시검색](https://opendart.fss.or.kr/guide/detail.do?apiGrpCd=DS001&apiId=2019001)
- 테마 상세의 **AI 테마 종목 비교**에서 연결 종목 2~4개를 선택할 수 있습니다. 등록 근거를 바탕으로 공통점·차이점·종목별 연결 이유를 설명하며 출처도 확인할 수 있습니다.
- 발표용 노트북에서 반도체 모드와 Ollama 모델을 준비했다면 `start-demo.cmd offline`으로 의존성을 다시 설치하지 않고 시연을 시작할 수 있습니다.
- Ollama와 모델을 다른 Windows PC로 함께 옮기려면 [이동식 AI 묶음 안내](docs/PORTABLE-AI.md)를 따릅니다.
- 대표 종목 네 개의 실제 사업 근거를 보려면 Windows 명령 프롬프트에서 `start-demo.cmd semiconductor`를 실행합니다. 별도 SQLite DB에 **반도체**·**AI 반도체**·**전기차**·**클라우드** 테마를 준비합니다. 연결 근거와 출처 링크는 KIS 키 없이도 볼 수 있습니다. [테마 데이터 안내](docs/REAL-DATA-PILOT.md#thememap-프론트에서-시연)
- 로컬 검색 범위를 넓히려면 KRX KIND 상장법인 목록을 시연 DB에 일괄 등록할 수 있습니다. [상장 종목 등록 안내](docs/DATA-SOURCES.md#상장-종목-검색-목록-일괄-등록)
- 상단의 **전체 종목**에서 종목명·코드와 시장으로 목록을 검색하고, 연결 테마 수를 확인할 수 있습니다.
- 관리자 화면을 쓰려면 서버를 시작하기 전에 `ADMIN_API_KEY`를 설정합니다. 화면에는 같은 키를 입력합니다. 테마 상세에서 테마 ID를 확인할 수 있습니다.
- 개발 중에는 백엔드를 8000번에서 실행한 뒤 `npm --prefix frontend run dev`로 Vite를 시작하고 `http://localhost:5173/explore/`를 엽니다.
- 실제 종목을 조회하려면 [실데이터 검증 안내](docs/REAL-DATA-PILOT.md)에 따라 준비한 별도 DB를 `DATABASE_URL`로 지정해 서버를 실행합니다.

## 한국투자증권 KIS 현재가·분봉·일봉 로컬 검증

[한국투자증권 Open API 개발자센터](https://apiportal.koreainvestment.com/intro)에서 실전용 앱 키와 앱 시크릿을 발급받습니다. 이 기능은 **개인 PC의 로컬 조회 검증**용입니다. 공개 서비스에서의 시세 표시 및 재전송 가능 범위는 별도로 확인해야 합니다.

Windows 명령 프롬프트에서 프로젝트 폴더를 열고, 처음 한 번만 빈 양식을 복사합니다.

```bat
copy /-Y .env.kis.example .env.kis
notepad .env.kis
```

`.env.kis`의 두 빈칸에 한국투자증권 실전투자용 앱 키와 시크릿을 저장하고 `start-demo.cmd`를 실행합니다. 이미 서버가 실행 중이면 종료한 뒤 다시 실행합니다. 이후 서버는 프로젝트 폴더의 `.env.kis`를 시작할 때 자동으로 읽습니다. macOS/Linux에서도 같은 파일을 사용하고 Uvicorn은 `--host 127.0.0.1`로 실행합니다. 기존 환경변수를 사용하는 경우 두 값을 모두 설정하면 그 쌍을 우선합니다.

GitHub에 공유하는 파일은 빈 `.env.kis.example`입니다. 본인의 다른 PC에서 이어서 사용할 때는 `.env.kis`를 개인적으로 새 프로젝트 폴더에 복사하고, 저장소나 공유 압축 파일에는 빈 양식만 넣습니다. 양식만 받은 사람도 예시 데이터로 사이트를 실행할 수 있습니다. OpenDART 키는 공시 조회용입니다.

서버가 시작되면 [ThemeMap](http://127.0.0.1:8000/explore/)에서 삼성전자(005930), SK하이닉스(000660), 현대차(005380), NAVER(035420) 중 하나를 선택합니다.

- 대표 종목은 [KIS 주식현재가 API](https://github.com/koreainvestment/open-trading-api/tree/main/examples_llm/domestic_stock/inquire_price)로 현재가와 전일 대비율을 조회합니다. 브라우저 탭이 보이고 정규장 시간일 때 약 15초마다 네 종목을 확인합니다. 서버는 정상 응답을 15초간 공유하며, 실패한 종목은 마지막 확인값과 시각 또는 조회 불가 상태를 표시합니다.
- 한국거래소(KRX) 당일 1분봉을 요청합니다. [공식 코드 예제](https://github.com/koreainvestment/open-trading-api/blob/main/examples_llm/domestic_stock/inquire_time_itemchartprice/inquire_time_itemchartprice.py)에 따라 한 번에 최근 최대 30개를 조회합니다.
- 종목 선택 또는 **시세 다시 조회**에서 즉시 조회합니다. 브라우저 탭이 보일 때 한국 시간 평일 09:00~15:30에 선택한 1분봉을 약 5초 간격으로 갱신합니다. 정상 응답은 종목별로 서버에서 5초간 공유합니다. 장 운영 시간은 정규장 기준이며 별도 휴장일 달력을 사용하지 않습니다. 빈 응답은 60초, 이전에 데이터를 받은 뒤의 조회 실패는 30초 간격으로 재시도합니다. 실패하면 마지막으로 받은 시세를 표시합니다.
- 5분봉은 같은 최근 1분봉 응답을 5분 단위로 묶어 보여줍니다. 두 간격 간 전환에서는 추가 시세 요청을 발생시키지 않습니다. 지난 구간은 1분봉 5개를 모두 받은 경우에 표시하며, 조회 시각이 속한 구간은 **진행 중**으로 표시합니다.
- 일봉은 [KIS 국내주식기간별시세 API](https://github.com/koreainvestment/open-trading-api/blob/main/examples_llm/domestic_stock/inquire_daily_itemchartprice/inquire_daily_itemchartprice.py)에서 원주가 기준으로 최근 최대 100개를 조회합니다. 장중 일봉을 보는 동안 약 60초마다 갱신하며 서버에서도 60초 동안 응답을 공유합니다. 정규장 밖에서도 일봉을 열거나 **시세 다시 조회**를 누르면 조회할 수 있습니다.
- KIS 미설정 상태는 가상 시세로 표시합니다. 활성화된 KIS 조회가 실패하면 차트에 오류 상태를 표시합니다. 시세 조회 범위는 대표 종목 네 개이며, 공시 근거와 연결 테마는 별도 DB에서 읽습니다.

실제 계정의 장중 동작을 확인하려면 대표 종목 카드의 현재가·등락률과 조회 시각을 확인합니다. 검색창에서 `삼성전자`와 `000660`을 각각 검색한 뒤 **1분봉 보기**를 누릅니다. 직전에 일봉을 보고 있었더라도 검색한 종목의 1분봉이 열리고, 차트 아래에 마지막 봉과 조회 시각이 한국 시간으로 표시됩니다. 연결 상태는 로컬의 [대표 종목 시세 응답](http://127.0.0.1:8000/api/market/featured/quotes)에서도 확인할 수 있습니다. `disabled`는 인증 환경변수가 없다는 뜻이며, 종목별 `unavailable`은 시세 없이 조회에 실패한 상태입니다.

## 빠른 시연

Windows에서 Python 3.11과 Node.js 22.12 이상 설치 후 `start-demo.cmd`를 실행합니다. 처음에는 인터넷이 필요합니다. 브라우저에서 http://127.0.0.1:8000/docs 를 엽니다. 종료는 실행 창에서 Ctrl+C입니다.

macOS/Linux 또는 직접 실행:

```sh
python -m venv .venv
# Windows: .venv\Scripts\activate
source .venv/bin/activate
pip install -r requirements.lock.txt
python -m app.migrate
python -m app.seed
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

기본 DB는 SQLite이며 실행 폴더에 `thememap.db`가 생성됩니다. 별도 서버 없이 조회 로직을 검증하기 위한 모드입니다.

## PostgreSQL 환경

Docker Engine와 Compose가 설치된 환경에서:

```sh
docker compose up --build -d
docker compose exec api python -m app.seed
```

http://127.0.0.1:8000/docs 에 접속합니다. `docker compose down`으로 종료합니다. DB는 이름 있는 볼륨에 남습니다. `down -v`는 데이터를 지우므로 사용하지 마세요. Compose의 DB 암호는 개발용 예시이며 운영 배포에 사용하지 않습니다.

## 다른 PC에서 이어가기

소스와 테스트, 패키지 버전, Docker 설정을 함께 GitHub에 보관합니다. DB 파일·개인 키는 Git에 올리지 않습니다.

1. 이 저장소를 clone하고 VS Code의 Dev Containers로 폴더를 다시 엽니다. 또는 GitHub의 Code → Codespaces에서 새 환경을 엽니다.
2. `.devcontainer/devcontainer.json`이 Python·PostgreSQL 환경과 샘플 데이터를 준비합니다.
3. 터미널에서 `python -m uvicorn app.main:app --host 0.0.0.0 --port 8000`을 실행합니다.
4. Ports에서 8000 포트를 열고 `/docs`로 이동합니다. 포트 공개 범위는 Private을 유지합니다.
5. 수정 후 `python -m pytest -q` 실행 → commit → push 합니다. 다른 환경에서는 작업 전 pull 합니다.

Codespaces 실제 생성·실행은 아직 확인 전입니다. 사용량/계정 제한은 GitHub 화면에서 확인해야 합니다. Git으로 동기화되는 것은 코드이며 DB 내용이나 실행 중인 프로세스가 아닙니다. 새 환경은 샘플 DB로 시작합니다.

## API

| 요청 | 용도 |
|---|---|
| GET /health | 서버와 DB 연결 확인 |
| GET /api/themes?q=반도&limit=20&offset=0 | 테마 검색·페이지 조회 |
| GET /api/themes/1/stocks | 테마의 관련 종목과 이유·출처 |
| GET /api/stocks/900001 | 종목 정보와 연결된 모든 테마 |
| GET /docs | Swagger UI에서 요청 실행 |

없는 테마·종목은 404, 잘못된 파라미터는 422입니다. 검색 결과가 없으면 200과 빈 목록을 반환합니다. 검색어의 `%`, `_`는 와일드카드가 아닌 문자로 처리합니다. 프론트 기본 허용 주소는 localhost:5173이며 `CORS_ORIGINS` 환경변수로 변경합니다.

## 검증 및 한계

`python -m pytest -q`: 검색·다대다 조회·샘플 출처 표시·404/422·중복/외래키 제약·재실행·CORS 등 16개 검사. 테스트는 임시 SQLite DB를 기본 사용합니다. `TEST_DATABASE_URL`은 반드시 **테스트 전용 PostgreSQL DB**를 지정하세요.

GitHub Actions의 Linux 환경에서도 SQLite 및 PostgreSQL 17 검사가 모두 통과했습니다. 증빙: https://github.com/asfdasdf-mnu/thememap-backend/actions/runs/43922277701 (코드 커밋 829b248). Docker Compose 전체 부팅과 Codespaces 실제 실행은 별도 확인이 필요합니다.

테이블 구조는 Alembic으로 관리합니다. 서버와 샘플 적재는 최신 DB 버전을 확인하며 임의로 테이블을 생성하지 않습니다. 실데이터 수집, 프론트 연동, 운영 배포는 아직 구현하지 않았습니다.

## 구조

- `app/models.py`: 테마·종목·연결 테이블
- `app/main.py`: 조회 API 및 오류 처리
- `app/schemas.py`: JSON 응답 계약
- `app/seed.py`: 충돌 검사 및 샘플 적재
- `tests/test_api.py`: 회귀 검사
- `docs/보고용-진행정리.md`: 발표 내용과 시연 순서
- `docs/openapi.json`: 프론트 담당자에게 전달할 API 계약

설정 참고: [FastAPI SQL 안내](https://fastapi.tiangolo.com/tutorial/sql-databases/), [FastAPI lifespan 테스트](https://fastapi.tiangolo.com/advanced/testing-events/), [Dev Container Compose 안내](https://containers.dev/guide/dockerfile).


## 관리자 등록·수정

서버 실행 전에 `ADMIN_API_KEY` 환경변수를 설정합니다. 미설정 시 관리자 요청은 503, 키 누락·불일치는 401입니다. 조회 API는 키 없이 사용할 수 있습니다. 키는 서버 환경변수에만 보관하며 프론트 소스나 Git에 넣지 않습니다. 공유 키 방식의 시제품이며 사용자별 로그인·권한·감사 기록은 다음 단계입니다.

Windows 명령 프롬프트에서 프로젝트 폴더를 연 뒤:

```bat
set ADMIN_API_KEY=여기에-직접-만든-긴-임의의-키
start-demo.cmd
```

macOS/Linux에서는 `export ADMIN_API_KEY='직접 만든 긴 임의의 키'` 설정 후 기존 실행 방법을 따릅니다. Docker Compose도 호스트의 `ADMIN_API_KEY`를 전달합니다. 변경 후 API 컨테이너를 다시 생성하세요.

`/docs`의 **Authorize**에 같은 키를 입력하고 관리자 API를 실행합니다.

| 요청 | 용도 |
|---|---|
| POST /api/admin/themes | 테마 등록: name, description(선택) |
| PUT /api/admin/themes/{theme_id} | 테마 이름·설명 전체 교체 |
| POST /api/admin/stocks | 종목 등록: code(대문자 영문·숫자 6자리), name, market, description(선택) |
| PUT /api/admin/stocks/{code} | 종목 이름·시장·설명 전체 교체 (코드 유지) |
| POST /api/admin/themes/{theme_id}/stocks/{code} | 테마–종목 연결 및 근거 등록 |
| PUT /api/admin/themes/{theme_id}/stocks/{code} | 기존 연결의 근거 전체 교체 |

연관 근거 본문 예시:

```json
{"reason":"가상 기업의 테마 연결 예시", "source_title":"샘플 자료", "source_url":null, "is_sample":true}
```

실데이터(`is_sample=false`)는 HTTP(S) 출처 URL이 필수입니다. URL 존재나 이용 권한을 자동 검증하지는 않습니다. 등록 성공은 201, 수정 성공은 200, 없는 대상은 404, 중복은 409, 잘못된 입력은 422입니다. PUT은 부분 수정이 아니며 설명 생략 시 빈 문자열로 교체됩니다.

이번 관리자 변경은 SQLite에서 인증, 등록·수정 후 조회, 중복, 입력 검증, CORS를 포함한 전체 테스트 20개를 통과했습니다. PostgreSQL에서 이번 변경의 실행 결과는 GitHub Actions에서 별도로 확인해야 합니다.


## DB 마이그레이션 (Alembic)

모든 명령은 저장소 루트에서 가상환경을 활성화하고 실행합니다. 기본 DB는 `sqlite:///./thememap.db`이며 PostgreSQL은 기존과 같이 `DATABASE_URL`로 지정합니다. 작업 전 서버를 종료하고 DB를 백업하세요.

### 새 DB

```sh
python -m app.migrate
python -m app.seed
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

`start-demo.cmd`, Docker API 시작, Dev Container 초기 구성에도 마이그레이션 명령을 포함했습니다. 이미 최신 버전이면 다시 실행해도 데이터를 변경하지 않습니다. 마이그레이션 이력이 없는 기존 DB는 자동 전환하지 않고 안내 오류로 중단합니다.

### 기존 DB를 처음 전환할 때

SQLite는 서버 종료 후 `thememap.db` 파일을 다른 이름으로 복사해 백업합니다. PostgreSQL은 `pg_dump` 등으로 백업한 뒤 진행합니다. 기존 DB와 같은 `DATABASE_URL`을 설정한 상태에서:

```sh
python -m app.migrate --adopt-existing
python -m alembic current
```

이 명령은 기존 구조를 고정된 `0001` 기준과 비교합니다. 일치하면 기존 데이터와 테이블을 유지하고 버전 이력만 붙입니다. 불일치하면 중단하므로 DB를 삭제하거나 강제로 `stamp`하지 말고 차이를 확인하세요. Docker의 기존 DB는 호스트에서 `docker compose run --rm api python -m app.migrate --adopt-existing` 실행 후 API를 다시 시작합니다.

### 앞으로 구조를 바꿀 때

모델 변경 후 `python -m alembic revision --autogenerate -m "변경 설명"`으로 변경 파일을 만들고 내용을 검토한 뒤 `python -m app.migrate`를 실행합니다. 자동 생성 결과는 데이터 변환과 일부 제약 변경을 놓칠 수 있으므로 검토해야 합니다. `migrations/baseline.py`와 `0001_initial.py`는 기존 DB 전환을 위한 고정 기준이므로 수정하지 않습니다.

`python -m alembic downgrade base`는 모든 테이블과 데이터를 삭제합니다. 테스트용 빈 DB의 롤백 검증에만 사용하세요. 실제 데이터가 있는 DB의 되돌리기는 백업 복구 및 해당 변경별 절차를 검토해야 합니다.

마이그레이션 테스트는 신규 생성, 재실행, 모델과의 일치, 롤백 후 재생성, 기존 데이터 유지, 구조 불일치 거부를 확인합니다. `TEST_DATABASE_URL`을 설정하면 해당 DB의 테이블을 삭제하고 검증하므로 반드시 폐기 가능한 테스트 전용 DB만 지정하세요.

## 실데이터 준비와 CSV 검증

공식 출처 검토 결과와 CSV 작성·입력 절차는 [DATA-SOURCES.md](docs/DATA-SOURCES.md)를 참고하세요. OpenDART 종목 식별 정보의 실제 파일 수신·변환을 확인했습니다. 검토 파일과 DB에 저장된 샘플 데이터는 별도로 관리합니다. 이미 등록된 테마에 종목과 근거를 연결하는 개발자용 입력 도구를 제공합니다.

```sh
# 기본은 검증만 수행 (DB 변경 없음)
python -m app.import_data examples/reviewed-data.sample.csv
# 검증한 파일을 일괄 입력
python -m app.import_data examples/reviewed-data.sample.csv --apply
```

예시는 가상 데이터이며 테마 ID 1이 필요합니다. 기존 DB 내용과 충돌하면 전체를 중단하며, 같은 파일 재입력은 기존 내용을 덮어쓰지 않습니다. 외부 출처 URL의 존재·내용·이용 권한은 별도 확인해야 합니다.

## OpenDART 종목 식별 정보 받기

OpenDART에서 발급한 인증키를 `OPENDART_API_KEY` 환경변수에 설정한 뒤, 저장소 루트에서 가상환경을 활성화하고 실행합니다. 키를 대화·Git·명령 인자로 보내지 마세요.

Windows 명령 프롬프트:

```bat
set OPENDART_API_KEY=발급받은40자리인증키
.venv\Scripts\python.exe -m app.opendart
```

PowerShell:

```powershell
$env:OPENDART_API_KEY='발급받은40자리인증키'
.\.venv\Scripts\python.exe -m app.opendart
```

macOS/Linux:

```sh
export OPENDART_API_KEY='발급받은40자리인증키'
python -m app.opendart
```

[OpenDART 인증키 신청](https://opendart.fss.or.kr/uss/umt/EgovMberInsertView.do)에서 발급 상태와 사용 IP 등을 확인하세요. 이 도구는 `.env` 파일을 자동으로 읽지 않습니다.

검토 결과는 Git 제외 경로인 `.local/dart-companies.json`에 저장합니다. DB와 기존 샘플은 변경하지 않습니다. 같은 파일이 있으면 덮어쓰지 않으므로 재수집 시 `--output .local/dart-companies-날짜.json`처럼 새 이름을 지정하세요.

종목 코드가 있는 항목의 `corp_code`(8자리), `stock_code`(6자리), `corp_name`, `modify_date`와 수집 시각·출처 URL을 저장합니다. 시장 구분·테마·연관 근거는 포함하지 않습니다. 원문 검토 후 필요한 종목을 골라 CSV에 옮기고 시장과 테마 근거를 별도로 확인해야 합니다. DART 변경일자는 수집 시각이나 상장 상태 확인 시각과 다릅니다.

연결·읽기 대기의 타임아웃은 30초이며 자동 재시도하지 않습니다. 전송이 계속 진행되면 전체 다운로드에는 몇 분 이상 걸릴 수 있습니다. 다운로드 16MiB·XML 64MiB 제한을 두고 ZIP 파일을 디스크에 추출하지 않습니다. 오류 시 기존 검토 파일을 유지합니다. 네트워크 실패 시 연결을, 인증/IP·한도 오류 시 OpenDART 계정 설정을 확인하세요. 인증키나 원문 오류 메시지는 출력하지 않습니다.

공식 계약은 [고유번호 개발가이드](https://opendart.fss.or.kr/guide/detail.do?apiGrpCd=DS001&apiId=2019018)를 따릅니다. 자동 테스트는 가상 ZIP/XML과 모의 응답을 사용합니다. 2026-11-24(한국 시간)에 실제 고유번호 파일 수신과 오프라인 CLI 변환을 별도로 확인했습니다. 결과는 [실데이터 검증 기록](docs/DATA-SOURCES.md#실제-파일-검증-기록)을 참고하세요.

이미 받은 원본 ZIP이 있으면 인증키나 네트워크 없이 변환을 다시 검증할 수 있습니다.

```sh
python -m app.opendart --input-zip .local/corpcode.zip --output .local/dart-companies-reviewed.json
```

`--input-zip` 모드는 입력 파일 크기와 내부 구조를 같은 기준으로 검사하고 DB에는 쓰지 않습니다. 원본 ZIP 및 변환 결과는 `.local/` 등 Git 제외 경로에 보관하세요. 출력 파일이 있으면 다른 이름을 지정해야 합니다.

종목 코드는 앞자리 0을 유지한 대문자 영문·숫자 6자리 문자열입니다. 실제 파일에서 영문 혼합 코드가 확인되어 조회·관리자·CSV 검사도 이 형식을 허용합니다. `fetched_at`은 온라인 수신 시각이며, `--input-zip` 변환은 원래 수신 시점을 알 수 없어 `null`로 기록합니다. `converted_at`은 변환 시각입니다.

## 검토한 실제 데이터의 입력·조회 검증

삼성전자·SK하이닉스의 시장과 사업보고서를 확인하고 별도 DB에서 입력·조회까지 검증했습니다. 출처·기준일·실행 결과와 노트북에서 확인하는 방법은 [실데이터 2종목 검증 기록](docs/REAL-DATA-PILOT.md)을 참고하세요. 기본 샘플 DB는 그대로 유지합니다.

검토한 CSV가 있으면 새 SQLite DB로 같은 흐름을 반복할 수 있습니다.

```sh
python -m app.verify_import .local/reviewed-semiconductor-20261124.csv --database-path .local/reviewed-pilot-new.db --theme-name 반도체
```

기존 DB 파일은 거부하고, 하나의 테마에 연결되며 모든 행이 `is_sample=false`인 CSV만 허용합니다. CSV의 테마 ID를 사용해 해당 이름의 테마를 생성한 뒤 미리보기·입력·재입력·조회 API 검증 결과를 JSON으로 출력합니다. 테마 분류와 출처 내용은 실행 전에 별도로 검토해야 합니다.
