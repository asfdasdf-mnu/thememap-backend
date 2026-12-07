import { useEffect, useRef, useState } from 'react'
import { HttpError, request } from './api'
import type { Evidence } from './api'
import { themeUrl } from './routes'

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
}

const money = new Intl.NumberFormat('ko-KR')

export function StockAnalysisPanel({code, capture}: {code: string; capture?: () => ChartSnapshot}) {
  const [result, setResult] = useState<{analysis: Analysis; snapshot?: ChartSnapshot}>()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const inFlight = useRef<AbortController | null>(null)
  useEffect(() => () => inFlight.current?.abort(), [])

  async function analyze() {
    if (inFlight.current) return
    const controller = new AbortController()
    inFlight.current = controller
    setResult(undefined)
    setError('')
    setLoading(true)
    try {
      const snapshot = capture?.()
      const analysis = await request<Analysis>('/api/analysis/stock', {
        method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({code, chart: snapshot}), signal: controller.signal,
      })
      if (!controller.signal.aborted) setResult({analysis, snapshot})
    } catch (failure) {
      if (controller.signal.aborted) return
      const status = failure instanceof HttpError ? failure.status : 0
      setError(status === 503 ? 'AI 분석을 사용할 수 없습니다. 로컬 모드는 Ollama 실행과 qwen3-vl:4b 설치를 확인하고, 호스팅 모드는 .env.ai의 인증키를 확인해 주세요.'
        : status === 429 ? '다른 분석이 진행 중입니다. 완료된 뒤 다시 시도해 주세요.'
        : 'AI 설명을 가져오지 못했습니다. 잠시 후 다시 시도해 주세요.')
    } finally {
      if (inFlight.current === controller) {
        inFlight.current = null
        if (!controller.signal.aborted) setLoading(false)
      }
    }
  }

  const analysis = result?.analysis
  const snapshot = result?.snapshot
  return <section className="stock-analysis panel" aria-labelledby="stock-analysis-title">
    <div className="stock-analysis-heading">
      <h3 id="stock-analysis-title">AI 테마 설명</h3>
      <button type="button" className="secondary" disabled={loading} onClick={analyze}>
        {capture ? '차트와 근거 분석' : '연결 근거 설명'}
      </button>
    </div>
    <p className="stock-analysis-meta">{capture ? '현재 차트 이미지와 등록 근거를 설정된 AI 서비스에 보냅니다.' : '등록된 연결 근거를 설정된 AI 서비스에 보냅니다.'}</p>
    <div className="stock-analysis-status" role="status">{loading ? 'AI가 연결 근거를 정리하고 있습니다…' : analysis ? '분석이 완료되었습니다.' : ''}</div>
    {error && <p role="alert">{error}</p>}
    {analysis && <div className="stock-analysis-result">
      <div>
        <h4>테마에 연결된 이유</h4>
        {analysis.sources.length === 0 ? <p>등록된 연결 근거가 없습니다.</p>
          : <ul className="stock-analysis-sources">
            {analysis.sources.map(source => {
              const note = analysis.theme_notes.find(item => item.theme_id === source.theme_id)
              const url = source.source_url && /^https?:\/\//i.test(source.source_url) ? source.source_url : null
              return <li key={source.theme_id}>
                <a className="stock-analysis-link" href={themeUrl(source.theme_id)}>{source.theme_name}</a>
                {source.is_sample && <span className="badge sample">가상 샘플</span>}
                <p>{note?.explanation}</p>
                <details><summary>등록 근거와 출처</summary>
                  <p>{source.reason}</p>
                  {url ? <a className="stock-analysis-link" href={url} target="_blank" rel="noreferrer">{source.source_title || '출처 원문'}</a>
                    : <span className="stock-analysis-meta">{source.source_title || '등록된 원문 없음'}</span>}
                </details>
              </li>
            })}
          </ul>}
      </div>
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
      <p className="stock-analysis-meta"><b>확인 범위</b> {analysis.limitation} · {analysis.model}</p>
    </div>}
  </section>
}
