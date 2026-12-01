import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Activity, BarChart3, Search } from 'lucide-react'
import { request } from './api'
import type { Stock } from './api'

const featured = [
  { code: '005930', name: '삼성전자', market: 'KOSPI', base: 71200, move: 1.52 },
  { code: '000660', name: 'SK하이닉스', market: 'KOSPI', base: 182500, move: -0.86 },
  { code: '005380', name: '현대차', market: 'KOSPI', base: 216500, move: 0.72 },
  { code: '035420', name: 'NAVER', market: 'KOSPI', base: 204000, move: -0.34 },
]
const pilotCodes = new Set(['005930', '000660'])
type Candle = { open: number; high: number; low: number; close: number; volume: number; timestamp?: string }
type MinuteSeries = { status: 'disabled' | 'empty' | 'ready'; candles: Candle[]; fetched_at: string | null }
type FeaturedQuote = {
  code: string
  status: 'ready' | 'stale' | 'unavailable'
  quote: { price: number; change_pct: number; fetched_at: string } | null
}
type FeaturedQuotes = { status: 'disabled' | 'ready'; items: FeaturedQuote[] }
const marketTime = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})
const fetchTime = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
})
const marketDate = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric',
})

function withinRegularHours() {
  const korea = new Date(Date.now() + 9 * 60 * 60 * 1000)
  const day = korea.getUTCDay()
  const minute = korea.getUTCHours() * 60 + korea.getUTCMinutes()
  return day >= 1 && day <= 5 && minute >= 9 * 60 && minute < 15 * 60 + 30
}

function useMarketQuery<T extends {status: 'disabled' | 'empty' | 'ready'}>(path: string, interval: number) {
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState<{path: string; data?: T; error?: boolean; loading?: boolean}>()
  const lastResponse = useRef<{path: string; data: T} | undefined>(undefined)

  useEffect(() => {
    if (!path) return
    const controller = new AbortController()
    let timer: number | undefined
    let pending = false
    let lastData = lastResponse.current?.path === path ? lastResponse.current.data : undefined
    let delay = interval

    function plan() {
      window.clearTimeout(timer)
      const enabled = lastData?.status === 'ready' || lastData?.status === 'empty'
      if (pending || document.hidden || !enabled || controller.signal.aborted) return
      timer = window.setTimeout(
        () => !document.hidden && withinRegularHours() ? void load() : plan(),
        withinRegularHours() ? delay : 60000,
      )
    }

    async function load() {
      if (pending || controller.signal.aborted) return
      pending = true
      setResult(previous => ({path, loading:true, data:previous?.path === path ? previous.data : undefined}))
      try {
        lastData = await request<T>(path, {signal:controller.signal})
        delay = lastData.status === 'empty' ? 60000 : interval
        if (!controller.signal.aborted) {
          lastResponse.current = {path, data:lastData}
          setResult({path, data:lastData})
        }
      } catch {
        delay = 30000
        if (!controller.signal.aborted) setResult(previous => ({
          path, error:true, data:previous?.path === path ? previous.data : undefined,
        }))
      } finally {
        pending = false
        plan()
      }
    }

    void load()
    document.addEventListener('visibilitychange', plan)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', plan)
    }
  }, [path, interval, revision])

  return {
    current: result?.path === path ? result : undefined,
    refresh: () => setRevision(value => value + 1),
  }
}

const periods = ['1분', '5분', '일봉'] as const
type Period = typeof periods[number]
type Featured = typeof featured[number]
const won = new Intl.NumberFormat('ko-KR')
const movement = (move: number) => (move >= 0 ? '+' : '') + move.toFixed(2) + '%'
const price = (amount: number) => won.format(Math.round(amount)) + '원'

function makeCandles(stock: Featured, period: Period): Candle[] {
  const count = 45
  const amplitude = periods.indexOf(period) + 1
  const unit = Math.round(stock.base * .0012 * amplitude)
  const previousClose = stock.base / (1 + stock.move / 100)
  return Array.from({ length: count }, (_, i) => {
    const walk = (n: number) => previousClose + (stock.base - previousClose) * n / (count - 1)
      + unit * (Math.sin(n * .46) * 1.65 + Math.sin(n * 1.74) * .65) * (1 - n / count)
    const open = Math.round(walk(i - 1))
    const close = Math.round(walk(i))
    return { open, close, high: Math.max(open, close) + Math.round(unit * (.22 + (i % 5) * .13)),
      low: Math.min(open, close) - Math.round(unit * (.23 + (i % 3) * .16)),
      volume: 7 + Math.abs(close - open) / unit * 12 + (i * 19) % 16 }
  })
}

function Candles({ stock, period, data, sample }: { stock: Featured; period: Period; data: Candle[]; sample: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current!
    function draw() {
      const width = canvas.clientWidth, height = canvas.clientHeight
      if (!width || !height) return
      const ratio = Math.min(devicePixelRatio || 1, 2)
      canvas.width = width * ratio
      canvas.height = height * ratio
      const ctx = canvas.getContext('2d')!
      ctx.scale(ratio, ratio)
      const left = 6, right = width - 67, top = 12, bottom = height - 69
      const min = Math.min(...data.map(c => c.low))
      const max = Math.max(min + 1, ...data.map(c => c.high))
      const maxVolume = Math.max(1, ...data.map(c => c.volume))
      const y = (value: number) => top + (max - value) * (bottom - top) / (max - min)
      const spacing = (right - left) / data.length
      ctx.font = '11px system-ui'
      ctx.textBaseline = 'middle'
      for (let i = 0; i <= 4; i++) {
        const value = min + (max - min) * i / 4, row = y(value)
        ctx.strokeStyle = '#e5ebe7'
        ctx.beginPath(); ctx.moveTo(left, row); ctx.lineTo(right, row); ctx.stroke()
        ctx.fillStyle = '#52655d'; ctx.fillText(won.format(Math.round(value)), right + 8, row)
      }
      data.forEach((c, i) => {
        const x = left + (i + .5) * spacing, bar = Math.max(2, spacing * .59)
        ctx.fillStyle = ctx.strokeStyle = c.close >= c.open ? '#c13b44' : '#315ab0'
        ctx.beginPath(); ctx.moveTo(x, y(c.high)); ctx.lineTo(x, y(c.low)); ctx.stroke()
        ctx.fillRect(x - bar / 2, Math.min(y(c.open), y(c.close)), bar, Math.max(2, Math.abs(y(c.open) - y(c.close))))
        ctx.globalAlpha = .45
        const volumeHeight = c.volume / maxVolume * 28
        ctx.fillRect(x - bar / 2, height - 26 - volumeHeight, bar, volumeHeight)
        ctx.globalAlpha = 1
      })
      const ticks = !sample
        ? Array.from({length: Math.min(data.length, 4)}, (_, i) => {
          const count = Math.min(data.length, 4)
          return marketTime.format(new Date(data[Math.round(i * (data.length - 1) / Math.max(1, count - 1))].timestamp!))
        })
        : period === '일봉' ? ['45거래일 전', '30거래일 전', '15거래일 전', '최근'] : period === '5분'
        ? ['09:00','10:15','11:30','12:40'] : ['09:00','09:15','09:30','09:44']
      ctx.fillStyle = '#52655d'
      ticks.forEach((label, i) => {
        if (width >= 350 || i === 0 || i === ticks.length - 1) {
          ctx.fillText(label, left + (right - left - 54) * i / Math.max(1, ticks.length - 1), height - 9)
        }
      })
    }
    draw()
    const observer = new ResizeObserver(draw)
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [data, period, sample])
  const latest = data.at(-1)!
  return <canvas ref={ref} role="img" aria-label={stock.name + ' ' + period + (sample ? ' 가상' : ' KIS') + ' 캔들 차트. 시가 ' + price(latest.open) + ', 종가 ' + price(latest.close)}/>
}

export function Market() {
  const [selected, select] = useState(featured[0])
  const [period, setPeriod] = useState<Period>('1분')
  const [input, setInput] = useState('')
  const [query, setQuery] = useState('')
  const [lookup, setLookup] = useState<{query: string; items?: Stock[]; error?: boolean}>({query:''})
  const minuteCode = period === '1분' && pilotCodes.has(selected.code) ? selected.code : ''
  const minutePath = minuteCode ? '/api/market/' + minuteCode + '/minutes' : ''
  const { current: currentSeries, refresh } = useMarketQuery<MinuteSeries>(minutePath, 5000)
  const { current: currentQuotes } = useMarketQuery<FeaturedQuotes>('/api/market/featured/quotes', 15000)
  const previewQuotes = currentQuotes?.data?.status === 'disabled'

  useEffect(() => {
    if (!query) return
    const controller = new AbortController()
    request<Stock[]>('/api/stocks?' + new URLSearchParams({q:query}), {signal:controller.signal}).then(items => {
      if (!controller.signal.aborted) setLookup({query, items})
    }).catch(() => {
      if (!controller.signal.aborted) setLookup({query, error:true})
    })
    return () => controller.abort()
  }, [query])

  function choose(stock: Featured) {
    select(stock)
    setQuery('')
  }
  function submit(event: FormEvent) {
    event.preventDefault()
    const value = input.trim()
    setQuery(value)
  }

  const sampleMatches = query ? featured.filter(stock => stock.name.toLowerCase().includes(query.toLowerCase()) || stock.code.includes(query)) : []
  const databaseMatches = lookup.query === query ? lookup.items ?? [] : []
  const results = [...databaseMatches, ...sampleMatches.filter(item => !databaseMatches.some(stock => stock.code === item.code))]
  const demoCandles = useMemo(() => makeCandles(selected, period), [selected, period])
  const sample = !minuteCode || currentSeries?.data?.status === 'disabled'
  const actual = currentSeries?.data
  const candles = sample ? demoCandles : actual?.candles ?? []
  const latest = candles.at(-1)
  const timestamp = latest?.timestamp ? new Date(latest.timestamp) : null

  return <section className="market" aria-labelledby="market-title">
    <div className="market-intro">
      <div><div className="market-kicker"><Activity size={15}/> THEMEMAP MARKET</div><h1 id="market-title">시장 탐색</h1><p>대표 종목의 흐름을 보고, 테마의 연결 근거를 찾아보세요.</p></div>
      <form className="market-search" role="search" onSubmit={submit}>
        <Search size={17} aria-hidden="true"/><input type="search" aria-label="종목 이름 또는 코드" placeholder="종목 이름 또는 코드" value={input} maxLength={100} onChange={event => {setInput(event.target.value); if (!event.target.value.trim()) setQuery('')}}/>
        <button className="primary">검색</button>
      </form>
    </div>
    {query && <div className="panel market-results">
      <div className="market-heading"><h2>종목 검색 결과</h2><button className="secondary" onClick={() => {setInput('');setQuery('')}}>닫기</button></div>
      {lookup.query !== query && <p role="status">등록 종목을 검색하는 중입니다…</p>}
      {lookup.query === query && lookup.error && <p role="alert">등록 종목을 불러오지 못했습니다.</p>}
      {lookup.query === query && !lookup.error && !results.length && <p>검색 결과가 없습니다.</p>}
      {results.map(item => {
        const demo = featured.find(stock => stock.code === item.code)
        const registered = databaseMatches.some(stock => stock.code === item.code)
        return <div className="market-result" key={item.code}>
          <span><strong>{item.name}</strong> <small>{item.code} · {item.market}</small></span>
          <div>{demo && <button className="secondary" onClick={() => choose(demo)}>차트 보기</button>}
          {registered && <a className="secondary" href={'#/stocks/' + item.code}>종목 상세</a>}</div>
        </div>
      })}
    </div>}
    <section className="market-featured" aria-labelledby="market-featured-title">
      <div className="market-heading">
        <div>
          <h2 id="market-featured-title">대표 종목</h2>
          <p className="market-quote-label">{previewQuotes ? '예시 가격 · 등락률' : '현재가 · 전일 대비'}</p>
        </div>
        <a className="market-theme-link" href="#theme-list" onClick={event => {event.preventDefault(); document.getElementById('theme-list')?.scrollIntoView()}}>테마 탐색</a>
      </div>
      <div className="market-stock-grid">
        {featured.map(stock => {
          const active = stock.code === selected.code
          const item = currentQuotes?.data?.items.find(quote => quote.code === stock.code)
          const live = item?.quote
          const change = live?.change_pct ?? stock.move
          const fetchedAt = live && new Date(live.fetched_at)
          const stale = item?.status === 'stale' || currentQuotes?.error
          return <button key={stock.code} type="button" className="market-stock" aria-pressed={active} aria-controls="market-chart" onClick={() => choose(stock)}>
            <span className="market-stock-name"><strong>{stock.name}</strong><small>{stock.code}</small></span>
            {previewQuotes || live ? <>
              <span className="market-stock-price">
                <strong>{price(live?.price ?? stock.base)}</strong>
                <span className={change > 0 ? 'market-up' : change < 0 ? 'market-down' : ''}>{movement(change)}</span>
              </span>
              {live && fetchedAt && <time className="market-quote-time" dateTime={live.fetched_at}>{stale ? '이전 조회 ' + marketDate.format(fetchedAt) + ' ' : '조회 '}{fetchTime.format(fetchedAt)}</time>}
            </> : <span className="market-stock-status">{!pilotCodes.has(stock.code) ? '연동 준비 중' : item || currentQuotes?.error ? '조회 불가' : '조회 중…'}</span>}
          </button>
        })}
      </div>
      <p className="market-quote-label">{previewQuotes ? '대표 종목의 가격과 등락률은 가상 시세입니다.'
        : currentQuotes?.error ? '대표 종목 갱신에 실패했습니다.'
        : currentQuotes?.data && 'KIS 조회 시각은 한국 시간으로 표시합니다.'}</p>
    </section>
    <div className="panel market-chart" id="market-chart">
      <div className="market-heading"><div><span className="market-tag">{sample ? '가상 시세' : 'KIS · 당일 1분봉'}</span><h2>{selected.name}</h2><small>{selected.code} · {selected.market}</small></div><BarChart3 size={21} aria-hidden="true"/></div>
      {latest && <div className="market-price"><strong>{price(latest.close)}</strong>{sample && <span className={selected.move >= 0 ? 'market-up' : 'market-down'}>{movement(selected.move)}</span>}</div>}
      <div className="market-heading market-controls"><div className="segmented" aria-label="봉 간격">{periods.map(value => <button key={value} className="secondary" aria-pressed={period === value} onClick={() => setPeriod(value)}>{value}</button>)}</div>
        {!sample && <button type="button" className="secondary" disabled={!currentSeries || currentSeries.loading} onClick={refresh}>시세 다시 조회</button>}
      </div>
      {latest ? <>
        <Candles stock={selected} period={period} data={candles} sample={sample}/>
        <div className="market-legend"><span className="market-up">▲ 양봉</span><span className="market-down">▼ 음봉</span></div>
        <div className="market-ohlc"><span>시가 <b>{price(latest.open)}</b></span><span>고가 <b>{price(latest.high)}</b></span><span>저가 <b>{price(latest.low)}</b></span><span>종가 <b>{price(latest.close)}</b></span></div>
        {timestamp && actual?.fetched_at && <p className="market-caption">마지막 봉 {marketDate.format(timestamp)} {marketTime.format(timestamp)} · 조회 {fetchTime.format(new Date(actual.fetched_at))} (한국 시간)</p>}
        {currentSeries?.error && <p className="market-caption" role="status">갱신에 실패했습니다. 마지막으로 받은 시세를 표시합니다.</p>}
      </> : <p className="market-caption" role={currentSeries?.error ? 'alert' : 'status'}>{currentSeries?.error
        ? 'KIS 시세를 불러오지 못했습니다. 서버의 인증 설정을 확인한 뒤 다시 조회해 주세요.'
        : actual?.status === 'empty' ? '오늘 조회된 1분봉이 없습니다.' : '당일 1분봉을 불러오는 중입니다…'}</p>}
    </div>
  </section>
}
