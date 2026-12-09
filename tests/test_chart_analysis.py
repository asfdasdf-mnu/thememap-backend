import json

import httpx
from fastapi.testclient import TestClient
import pytest

from app import chart_analysis, filings
from app.main import create_app
from app.semiconductor_demo import prepare_demo


URL = '/api/analysis/stock'
COMPARISON_URL = '/api/analysis/themes/1/comparison'
PNG = ('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lE'
       'QVR42mP8/x8AAwMCAO+/p1sAAAAASUVORK5CYII=')


@pytest.fixture
def app(monkeypatch, tmp_path):
    monkeypatch.setenv('AI_PROVIDER', 'openai')
    monkeypatch.setenv('OPENAI_API_KEY', 'test-only-key')
    app = create_app(f'sqlite:///{tmp_path / "analysis.db"}')
    prepare_demo(app.state.engine)
    return app


def provider_response(model_output):
    return httpx.Response(200, json={
        'status': 'completed',
        'output': [{'type': 'message', 'content': [
            {'type': 'output_text', 'text': json.dumps(model_output)},
        ]}],
    })


def mock_provider(monkeypatch, handle):
    client = httpx.Client
    monkeypatch.setattr(chart_analysis.httpx, 'Client',
                        lambda **kwargs: client(transport=httpx.MockTransport(handle), **kwargs))


def local(app):
    return TestClient(app, base_url='http://127.0.0.1:8000', client=('127.0.0.1', 50000))


def test_analysis_sends_chart_and_registered_evidence_then_resolves_source(monkeypatch, app):
    def handle(request):
        assert str(request.url) == chart_analysis.RESPONSES_URL
        assert request.headers['Authorization'] == 'Bearer test-only-key'
        payload = json.loads(request.content)
        assert payload['store'] is False
        assert payload['text']['format']['strict'] is True
        text, image = payload['input'][0]['content']
        assert image == {'type': 'input_image', 'image_url': PNG, 'detail': 'high'}
        context = json.loads(text['text'])
        assert context['chart_context']['computed_close_stats']['close_change_pct'] == 10
        assert context['chart_context']['is_sample'] is True
        source, ai_source = context['registered_theme_evidence']
        assert [source['theme_name'], ai_source['theme_name']] == ['반도체', 'AI 반도체']
        assert 'DS 부문' in source['reason']
        assert 'source_url' not in source
        return provider_response({
            'chart_observation': '예시 차트의 끝부분에 상승 봉이 있습니다.',
            'theme_notes': [{'theme_id': source['theme_id'], 'explanation': '칩을 설계하고 생산합니다.'},
                            {'theme_id': ai_source['theme_id'], 'explanation': 'HBM 사업을 합니다.'}],
            'limitation': '테마 근거와 가격 움직임의 관계는 확인할 수 없습니다.',
        })

    mock_provider(monkeypatch, handle)
    with local(app) as client:
        result = client.post(URL, json={'code': '005930', 'chart': {
            'chart_png': PNG, 'period': '일봉', 'sample': True, 'closes': [70000, 77000],
        }})
    assert result.status_code == 200
    data = result.json()
    assert data['stats']['last_close'] == 77000
    assert data['theme_notes'][0]['explanation'] == '칩을 설계하고 생산합니다.'
    assert data['sources'][0]['source_url'].startswith('https://images.samsung.com/')


def test_analysis_includes_recent_filing_dates_and_server_supplied_links(monkeypatch, tmp_path):
    from datetime import datetime

    class FixedClock(datetime):
        @classmethod
        def now(cls, tz=None):
            return datetime(2026, 12, 10, 10, tzinfo=filings.KST)

    monkeypatch.setenv('AI_PROVIDER', 'openai')
    monkeypatch.setenv('OPENAI_API_KEY', 'test-only-key')
    monkeypatch.setenv('OPENDART_API_KEY', 'test-dart-key')
    monkeypatch.setattr(filings, 'datetime', FixedClock)
    app = create_app(f'sqlite:///{tmp_path / "recent.db"}')
    prepare_demo(app.state.engine)
    dart_calls = []

    def handle(request):
        if request.url.host == 'opendart.fss.or.kr':
            dart_calls.append(request.url.path)
            assert request.url.params['corp_code'] == '00164779'
            assert request.url.params['end_de'] == '20261210'
            assert request.url.params['bgn_de'] == '20260912'
            assert request.url.params['crtfc_key'] == 'test-dart-key'
            def row(receipt, day, title):
                return dict(corp_code='00164779', rcept_no=receipt, rcept_dt=day, report_nm=title)
            return httpx.Response(200, json={'status': '000', 'list': [
                row('20261116000100', '20261116', '분기보고서'),
                row('20261208000300', '20261208', '주요사항보고서'),
                row('20261208000300', '20261208', '중복'),
                row('20260831000500', '20260831', '조회 기간 이전'),
                row('not-a-receipt', '20261209', '잘못된 접수번호'),
            ]})
        payload = json.loads(request.content)
        context = json.loads(payload['input'][0]['content'][0]['text'])
        assert context['recent_filing_metadata'] == [
            {'title': '주요사항보고서', 'filed_on': '2026-12-08'},
            {'title': '분기보고서', 'filed_on': '2026-11-16'},
        ]
        return provider_response({
            'chart_observation': None, 'limitation': '최근 공시는 제목과 날짜 범위입니다.',
            'theme_notes': [{'theme_id': theme['theme_id'], 'explanation': '메모리 사업 근거'}
                            for theme in context['registered_theme_evidence']],
        })

    mock_provider(monkeypatch, handle)
    with local(app) as client:
        for _ in range(2):
            response = client.post(URL, json={'code': '000660'})
            assert response.status_code == 200
            recent = response.json()['filings']
            assert recent['status'] == 'ready'
            assert recent['items'][0]['url'] == 'https://dart.fss.or.kr/dsaf001/main.do?rcpNo=20261208000300'
    assert dart_calls == ['/api/list.json']


def test_text_mode_rejects_model_invented_source_and_does_not_send_image(monkeypatch, app):
    calls = []

    def handle(request):
        content = json.loads(request.content)['input'][0]['content']
        calls.append(content)
        return provider_response({
            'chart_observation': None,
            'theme_notes': [{'theme_id': 999 if len(calls) == 1 else 1, 'explanation': '메모리를 생산합니다.'},
                            {'theme_id': 4, 'explanation': 'HBM 사업을 합니다.'}],
            'limitation': '등록 근거 범위의 설명입니다.',
        })

    mock_provider(monkeypatch, handle)
    with local(app) as client:
        assert client.post(URL, json={'code': '900001'}).status_code == 404
        assert client.post(URL, json={'code': '000660'}).status_code == 502
        response = client.post(URL, json={'code': '000660'})
        assert response.status_code == 200
        assert response.json()['stats'] is None
    assert len(calls) == 2
    assert all([part['type'] for part in content] == ['input_text'] for content in calls)


def test_missing_key_bad_image_and_remote_origin_do_not_call_model(monkeypatch, tmp_path, app):
    def handle(_request):
        pytest.fail('The model must not be called')

    mock_provider(monkeypatch, handle)
    with local(app) as client:
        assert client.post(URL, json={'code': '005930'}, headers={'Origin': 'https://example.com'}).status_code == 403
        assert client.post(URL, json={'code': '005930', 'chart': {
            'chart_png': 'https://example.com/' * 5, 'period': '일봉', 'sample': True, 'closes': [1],
        }}).status_code == 422
    monkeypatch.setenv('OPENAI_API_KEY', '')
    missing_key_app = create_app(f'sqlite:///{tmp_path / "missing.db"}')
    prepare_demo(missing_key_app.state.engine)
    with local(missing_key_app) as client:
        assert client.post(URL, json={'code': '005930'}).status_code == 503


@pytest.mark.parametrize('with_chart', [False, True])
def test_huggingface_uses_qwen_with_the_same_source_checks(monkeypatch, tmp_path, with_chart):
    monkeypatch.delenv('AI_PROVIDER', raising=False)
    monkeypatch.delenv('HF_TOKEN', raising=False)
    config = tmp_path / '.env.ai'
    config.write_text('AI_PROVIDER=huggingface\nHF_TOKEN=test-hf-token\n', encoding='utf-8')
    monkeypatch.setattr(chart_analysis, 'AI_ENV_FILE', config)
    app = create_app(f'sqlite:///{tmp_path / "hf.db"}')
    prepare_demo(app.state.engine)

    def handle(request):
        assert str(request.url) == chart_analysis.HF_CHAT_URL
        assert request.headers['Authorization'] == 'Bearer test-hf-token'
        payload = json.loads(request.content)
        assert payload['model'] == 'Qwen/Qwen3-VL-8B-Instruct'
        assert payload['response_format']['json_schema']['strict'] is True
        system, user = payload['messages']
        assert system['role'] == 'system'
        text, *images = user['content']
        assert text['type'] == 'text'
        sources = json.loads(text['text'])['registered_theme_evidence']
        assert [source['theme_name'] for source in sources] == ['반도체', 'AI 반도체']
        assert images == ([{'type': 'image_url', 'image_url': {'url': PNG}}] if with_chart else [])
        return httpx.Response(200, json={'choices': [{'finish_reason': 'stop', 'message': {
            'content': json.dumps({
                'chart_observation': '예시 차트의 상승 봉을 확인했습니다.' if with_chart else None,
                'theme_notes': [{'theme_id': source['theme_id'], 'explanation': '메모리를 제조합니다.'}
                                for source in sources],
                'limitation': '등록된 사업 근거를 요약했습니다.',
            }),
        }}]})

    mock_provider(monkeypatch, handle)
    body = {'code': '000660'}
    if with_chart:
        body['chart'] = {'chart_png': PNG, 'period': '일봉', 'sample': True, 'closes': [1000]}
    with local(app) as client:
        response = client.post(URL, json=body)
    assert response.status_code == 200
    result = response.json()
    assert result['model'] == chart_analysis.HF_MODEL
    assert result['sources'][0]['source_url'].startswith('https://kind.krx.co.kr/')
    assert (result['chart_observation'] is not None) == with_chart


@pytest.mark.parametrize(('with_chart', 'offline', 'portable', 'configured_model'), [
    (False, False, False, 'qwen3-vl:4b'),
    (True, False, False, 'qwen3-vl:2b'),
    (True, True, False, 'qwen3-vl:4b'),
    (True, True, True, 'qwen3-vl:2b'),
])
def test_ollama_runs_locally_without_api_key(monkeypatch, tmp_path, with_chart, offline, portable, configured_model):
    monkeypatch.delenv('AI_PROVIDER', raising=False)
    monkeypatch.delenv('HF_TOKEN', raising=False)
    monkeypatch.delenv('OPENAI_API_KEY', raising=False)
    monkeypatch.delenv('OLLAMA_MODEL', raising=False)
    config = tmp_path / '.env.ai'
    config.write_text('AI_PROVIDER=huggingface\nHF_TOKEN=test-unused\n' if offline
                      else f'AI_PROVIDER=ollama\nOLLAMA_MODEL={configured_model}\n', encoding='utf-8')
    monkeypatch.setattr(chart_analysis, 'AI_ENV_FILE', config)
    if offline:
        monkeypatch.setenv('THEMEMAP_OFFLINE_DEMO', '1')
        monkeypatch.setenv('KIS_APP_KEY', 'test-unused')
        monkeypatch.setenv('KIS_APP_SECRET', 'test-unused')
    if portable:
        monkeypatch.setenv('THEMEMAP_PORTABLE_AI', '1')
        monkeypatch.setenv('OLLAMA_MODEL', configured_model)
    expected_model = 'qwen3-vl:4b' if portable else configured_model
    app = create_app(f'sqlite:///{tmp_path / "ollama.db"}')
    prepare_demo(app.state.engine)

    def handle(request):
        port = 11435 if portable else 11434
        assert str(request.url) == f'http://127.0.0.1:{port}/api/chat'
        assert 'Authorization' not in request.headers
        data = json.loads(request.content)
        assert data['model'] == expected_model
        assert data['stream'] is True
        assert data['think'] is False
        assert 'theme_notes' in data['format']['properties']
        system, user = data['messages']
        assert system['role'] == 'system'
        sources = json.loads(user['content'])['registered_theme_evidence']
        assert user.get('images') == ([PNG.removeprefix(chart_analysis.PNG_PREFIX)] if with_chart else None)
        result = {'done': True, 'message': {
            'content': json.dumps({
                'chart_observation': '예시 차트의 상승 봉을 확인했습니다.' if with_chart else None,
                'theme_notes': [{'theme_id': source['theme_id'], 'explanation': '메모리를 제조합니다.'}
                                for source in sources],
                'limitation': '등록된 사업 근거를 요약했습니다.',
            }),
        }}
        if expected_model == 'qwen3-vl:2b':
            content = result['message']['content']
            split = content.index('},') + 1
            packets = [{'done': False, 'message': {'content': part}}
                       for part in [content[:split], content[split:]]]
            # A complete object can be returned before Ollama sends its final event.
            return httpx.Response(200, text='\n'.join(map(json.dumps, packets)))
        if with_chart:
            result['done_reason'] = 'stop'
        return httpx.Response(200, json=result)

    mock_provider(monkeypatch, handle)
    body = {'code': '000660'}
    if with_chart:
        body['chart'] = {'chart_png': PNG, 'period': '일봉', 'sample': True, 'closes': [1000]}
    with local(app) as client:
        if offline:
            assert client.get('/api/market/featured/quotes').json()['status'] == 'disabled'
            for interval in ['minutes', 'daily']:
                assert client.get(f'/api/market/000660/{interval}').json()['status'] == 'disabled'
        response = client.post(URL, json=body)
    assert response.status_code == 200
    assert response.json()['model'] == expected_model
    assert response.json()['sources'][0]['source_url'].startswith('https://kind.krx.co.kr/')


@pytest.mark.parametrize(('upstream', 'status', 'detail'), [
    ('offline', 503, 'Ollama is not running'),
    ('missing_model', 503, 'ollama_model_missing'),
    ('timeout', 504, 'analysis_timeout'),
    ('failed_runtime', 502, 'ollama_runtime_error'),
    ('truncated', 200, 'incomplete'),
    ('bad_format', 502, 'analysis_invalid_response'),
])
def test_ollama_failures_return_actionable_status(monkeypatch, tmp_path, upstream, status, detail):
    monkeypatch.setenv('AI_PROVIDER', 'ollama')
    app = create_app(f'sqlite:///{tmp_path / "ollama-setup.db"}')
    prepare_demo(app.state.engine)

    def handle(request):
        if upstream == 'offline':
            raise httpx.ConnectError('simulated connection failure', request=request)
        if upstream == 'timeout':
            raise httpx.ReadTimeout('simulated timeout', request=request)
        if upstream == 'missing_model':
            return httpx.Response(404)
        if upstream == 'failed_runtime':
            return httpx.Response(500, json={'error': 'private runner detail'})
        if upstream == 'truncated':
            return httpx.Response(200, json={'done': True, 'done_reason': 'length',
                                             'message': {'content': '{"theme_notes": ['}})
        return httpx.Response(200, json={'done': True, 'done_reason': 'stop', 'message': {'content': 'not JSON'}})

    mock_provider(monkeypatch, handle)
    with local(app) as client:
        response = client.post(URL, json={'code': '000660'})
        assert response.status_code == status
        result = response.json()
        if upstream == 'truncated':
            assert result['fallback_reason'] == detail
            assert result['theme_notes'] == []
            assert result['sources'][0]['source_url'].startswith('https://kind.krx.co.kr/')
        else:
            assert result['detail'] == detail


def test_theme_comparison_uses_selected_registered_evidence(monkeypatch, app):
    calls = []

    def handle(request):
        payload = json.loads(request.content)
        text, = payload['input'][0]['content']
        context = json.loads(text['text'])
        assert context['theme_name'] == '반도체'
        rows = context['registered_evidence']
        assert [(row['stock_code'], row['stock_name']) for row in rows] == [
            ('005930', '삼성전자'), ('000660', 'SK하이닉스'),
        ]
        assert all('source_url' not in row for row in rows)
        calls.append(context)
        return provider_response({
            'common_ground': '두 기업은 메모리 반도체 사업을 합니다.',
            'differences': '삼성전자에는 칩 설계와 위탁생산 사업도 등록되어 있습니다.',
            'notes': [
                {'stock_code': '005930', 'explanation': '반도체를 설계하고 생산합니다.'},
                {'stock_code': '000660' if len(calls) == 1 else '035420', 'explanation': '메모리를 생산합니다.'},
            ],
        })

    mock_provider(monkeypatch, handle)
    with local(app) as client:
        for invalid in [['005930'], ['005930', '005930'], ['005930', '035420']]:
            assert client.post(COMPARISON_URL, json={'stock_codes': invalid}).status_code == 422
        body = {'stock_codes': ['005930', '000660']}
        assert client.post('/api/analysis/themes/999/comparison', json=body).status_code == 404
        response = client.post(COMPARISON_URL, json=body)
        assert response.status_code == 200
        result = response.json()
        assert result['common_ground'] == '두 기업은 메모리 반도체 사업을 합니다.'
        assert result['sources'][1]['source_url'].startswith('https://kind.krx.co.kr/')
        assert client.post(COMPARISON_URL, json=body).status_code == 502
    assert len(calls) == 2
