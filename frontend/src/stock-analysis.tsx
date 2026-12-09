import { useEffect, useRef, useState } from 'react'
import { HttpError, request } from './api'
import type { Evidence } from './api'
import { stockUrl, themeUrl } from './routes'

export type ChartSnapshot = {
  period: '1분' | '5분' | '일봉'
  sample: boolean
  chart_png: string
  closes: number[]
  last_candle_at: string | null
}

type Analysis = {
  model: string
  chart_observation: string | null
  theme_notes: {theme_id: number; explanation: string}[]
  limitation: string
  stats: {candle_count: number; first_close: number; last_close: number; close_change_pct: number} | null
  sources: (Evidence & {theme_id: number; theme_name: string})[]
  fallback_reason?: 'incomplete' | null
  filings?: {
    status: 'disabled' | 'unsupported' | 'unavailable' | 'empty' | 'ready'
    items: {receipt: string; title: string; filed_on: string; url: string}[]
  }
}

const money = new Intl.NumberFormat('ko-KR')
const filingMessages = {
  disabled: '공시 조회를 사용하려면 OpenDART 설정과 실행 모드를 확인해 주세요.',
  unsupported: '이 종목의 OpenDART 회사 고유번호를 아직 연결하지 않았습니다.',
  unavailable: 'OpenDART에서 공시를 가져오지 못했습니다.',
  empty: '최근 90일 동안 조회된 공시가 없습니다.',
}
const analysisErrors = new Map([
  ['analysis_timeout', 'AI 응답 대기 시간이 초과됐습니다. Ollama를 쓰는 경우 qwen3-vl:2b 모델을 설치해 더 가벼운 모델로 다시 시도할 수 있습니다.'],
  ['analysis_incomplete', '모델 답변이 중간에 끊겼습니다. 다시 분석하거나 화면의 등록 근거를 확인해 주세요.'],
  ['analysis_invalid_response', '모델이 ThemeMap에서 읽을 수 있는 형식으로 답변하지 못했습니다.'],
  ['analysis_source_mismatch', '모델이 등록 근거와 일치하지 않는 항목을 반환했습니다. 화면의 등록 근거를 확인해 주세요.'],
  ['ollama_runtime_error', 'Ollama가 모델 실행 중 오류를 반환했습니다. .env.ai에서 선택한 모델을 Ollama에서 직접 실행해 보세요.'],
  ['ollama_model_not_supported', '.env.ai의 OLLAMA_MODEL에는 qwen3-vl:4b 또는 qwen3-vl:2b를 입력해 주세요.'],
  ['ollama_model_missing', '선택한 모델이 Ollama에 없습니다. .env.ai에서 선택한 모델을 ollama pull로 먼저 받아 주세요.'],
])

function useAnalysisRequest<T>() {
  const [result, setResult] = useState<T>()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const inFlight = useRef<AbortController | null>(null)
  useEffect(() => () => inFlight.current?.abort(), [])

  function reset() {
    setResult(undefined)
    setError('')
  }

  async function run(load: (signal: AbortSignal) => Promise<T>) {
    if (inFlight.current) return
    const controller = new AbortController()
    inFlight.current = controller
    reset()
    setLoading(true)
    try {
      const data = await load(controller.signal)
      if (!controller.signal.aborted) setResult(data)
    } catch (failure) {
      if (controller.signal.aborted) return
      const status = failure instanceof HttpError ? failure.status : 0
      const specific = failure instanceof HttpError && failure.detail ? analysisErrors.get(failure.detail) : undefined
      setError(specific ?? (status === 503 ? 'AI 분석을 사용할 수 없습니다. 로컬 모드는 Ollama 실행과 모델 설치를 확인하고, 호스팅 모드는 .env.ai의 인증키를 확인해 주세요.'
        : status === 429 ? '다른 분석이 진행 중입니다. 완료된 뒤 다시 시도해 주세요.'
        : 'AI 설명을 가져오지 못했습니다. 잠시 후 다시 시도해 주세요.'))
    } finally {
      if (inFlight.current === controller) {
        inFlight.current = null
        if (!controller.signal.aborted) setLoading(false)
      }
    }
  }
  return {result, error, loading, run, reset}
}

function postAnalysis<T>(path: string, body: object, signal: AbortSignal) {
  return request<T>('/api/analysis/' + path, {
    method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(body), signal,
  })
}

function AnalysisEvidence({source, open}: {source: Evidence; open?: boolean}) {
  const url = source.source_url && /^https?:\/\//i.test(source.source_url) ? source.source_url : null
  return <details open={open}><summary>등록 근거와 출처</summary>
    <p>{source.reason}</p>
    {url ? <a className="stock-analysis-link" href={url} target="_blank" rel="noreferrer">{source.source_title || '출처 원문'}</a>
      : <span className="stock-analysis-meta">{source.source_title || '등록된 원문 없음'}</span>}
  </details>
}

export function StockAnalysisPanel({code, capture}: {code: string; capture?: () => ChartSnapshot}) {
  const {result, error, loading, run} = useAnalysisRequest<{analysis: Analysis; snapshot?: ChartSnapshot}>()
  function analyze() {
    void run(async signal => {
      const snapshot = capture?.()
      const analysis = await postAnalysis<Analysis>('stock', {code, chart: snapshot}, signal)
      return {analysis, snapshot}
    })
  }
  const analysis = result?.analysis
  const snapshot = result?.snapshot
  const fallback = analysis?.fallback_reason === 'incomplete'
  return <section className="stock-analysis panel" aria-labelledby="stock-analysis-title">
    <div className="stock-analysis-heading">
      <h3 id="stock-analysis-title">AI 테마 설명</h3>
      <button type="button" className="secondary" disabled={loading} onClick={analyze}>
        {capture ? '차트와 근거 분석' : '연결 근거 설명'}
      </button>
    </div>
    <p className="stock-analysis-meta">{capture ? '현재 차트 이미지와 등록 근거를 설정된 AI 서비스에 보냅니다.' : '등록된 연결 근거를 설정된 AI 서비스에 보냅니다.'}</p>
    <div className="stock-analysis-status" role="status">{loading ? 'AI가 연결 근거를 정리하고 있습니다…'
      : fallback ? 'AI 답변이 중간에 끊겨 등록 근거를 표시합니다.'
      : analysis ? '분석이 완료되었습니다.' : ''}</div>
    {error && <p role="alert">{error}</p>}
    {analysis && <div className="stock-analysis-result">
      <div>
        <h4>{fallback ? '등록된 연결 근거' : '테마에 연결된 이유'}</h4>
        {analysis.sources.length === 0 ? <p>등록된 연결 근거가 없습니다.</p>
          : <ul className="stock-analysis-sources">
            {analysis.sources.map(source => {
              const note = analysis.theme_notes.find(item => item.theme_id === source.theme_id)
              return <li key={source.theme_id}>
                <a className="stock-analysis-link" href={themeUrl(source.theme_id)}>{source.theme_name}</a>
                {source.is_sample && <span className="badge sample">가상 샘플</span>}
                {note && <p>{note.explanation}</p>}
                <AnalysisEvidence source={source} open={fallback || undefined}/>
              </li>
            })}
          </ul>}
      </div>
      {analysis.filings && <div>
        <h4>최근 공시 · OpenDART</h4>
        {analysis.filings.status === 'ready'
          ? <ul className="stock-analysis-sources">
            {analysis.filings.items.map(filing => <li key={filing.receipt}>
              <time className="stock-analysis-meta" dateTime={filing.filed_on}>{filing.filed_on}</time>
              {' '}<a className="stock-analysis-link" href={filing.url} target="_blank" rel="noreferrer">{filing.title}</a>
            </li>)}
          </ul>
          : <p className="stock-analysis-meta">{filingMessages[analysis.filings.status]}</p>}
      </div>}
      {snapshot && analysis.stats && <div>
        <h4>{snapshot.sample ? '예시 차트 관찰' : '차트 관찰'} · {snapshot.period}</h4>
        <p>{analysis.chart_observation}</p>
        <p className="stock-analysis-meta">
          봉 {analysis.stats.candle_count}개 · 첫 봉 종가 {money.format(analysis.stats.first_close)}원 · 마지막 봉 종가 {money.format(analysis.stats.last_close)}원 · 구간 변화 {analysis.stats.close_change_pct.toFixed(2)}%
        </p>
        <details><summary>분석에 사용한 차트</summary>
          <img src={snapshot.chart_png} alt={snapshot.period + ' 분석에 사용한 차트 이미지'}/>
        </details>
      </div>}
      {!fallback && <p className="stock-analysis-meta"><b>확인 범위</b> {analysis.limitation} · {analysis.model}</p>}
    </div>}
  </section>
}

type ThemeComparison = {
  model: string
  common_ground: string
  differences: string
  notes: {stock_code: string; explanation: string}[]
  sources: (Evidence & {stock_code: string; stock_name: string})[]
}

export function ThemeComparisonPanel({themeId, stocks}: {themeId: number; stocks: {code: string; name: string}[]}) {
  const [codes, setCodes] = useState(() => stocks.slice(0, 2).map(stock => stock.code))
  const {result, error, loading, run, reset} = useAnalysisRequest<ThemeComparison>()

  function toggle(code: string) {
    reset()
    setCodes(previous => previous.includes(code) ? previous.filter(item => item !== code) : [...previous, code])
  }

  return <section className="stock-analysis panel theme-comparison" aria-labelledby="theme-comparison-title">
    <div className="stock-analysis-heading">
      <h2 id="theme-comparison-title">AI 테마 종목 비교</h2>
      <button type="button" className="secondary" disabled={loading || codes.length < 2}
        onClick={() => void run(signal => postAnalysis('themes/' + themeId + '/comparison', {stock_codes:codes}, signal))}>
        선택 종목 비교
      </button>
    </div>
    <fieldset className="theme-comparison-options" disabled={loading}>
      <legend>비교할 종목 선택 (2~4개)</legend>
      <div>
        {stocks.map(stock => <label key={stock.code}>
          <input type="checkbox" checked={codes.includes(stock.code)} onChange={() => toggle(stock.code)}
            disabled={codes.length >= 4 && !codes.includes(stock.code)}/>
          {stock.name}
        </label>)}
      </div>
    </fieldset>
    <p className="stock-analysis-meta">선택한 종목의 등록 근거를 설정된 AI 서비스에 보냅니다.</p>
    <div className="stock-analysis-status" role="status">{loading ? '공통점과 차이점을 정리하고 있습니다…' : result ? '비교가 완료되었습니다.' : ''}</div>
    {error && <p role="alert">{error}</p>}
    {result && <div className="stock-analysis-result">
      <div><h3>공통점</h3><p>{result.common_ground}</p></div>
      <div><h3>차이점</h3><p>{result.differences}</p></div>
      <div>
        <h3>종목별 연결 이유</h3>
        <ul className="stock-analysis-sources">
          {result.sources.map(source => <li key={source.stock_code}>
            <a className="stock-analysis-link" href={stockUrl(source.stock_code)}>{source.stock_name}</a>
            {source.is_sample && <span className="badge sample">가상 샘플</span>}
            <p>{result.notes.find(note => note.stock_code === source.stock_code)?.explanation}</p>
            <AnalysisEvidence source={source}/>
          </li>)}
        </ul>
      </div>
      <p className="stock-analysis-meta">등록 근거 기준 · {result.model}</p>
    </div>}
  </section>
}
