import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent, KeyboardEvent, PointerEvent } from 'react'
import { Activity, BarChart3, Search } from 'lucide-react'
import { request, useData } from './api'
import type { Stock, StockDetail } from './api'
import { stockUrl, themeUrl } from './routes'
import { StockAnalysisPanel } from './stock-analysis'
import type { ChartSnapshot } from './stock-analysis'

const featured = [
  { code: '005930', name: '삼성전자', market: 'KOSPI', base: 71200, move: 1.52 },
  { code: '000660', name: 'SK하이닉스', market: 'KOSPI', base: 182500, move: -0.86 },
  { code: '005380', name: '현대차', market: 'KOSPI', base: 216500, move: 0.72 },
  { code: '035420', name: 'NAVER', market: 'KOSPI', base: 204000, move: -0.34 },
]
export const findFeaturedStock = (code?: string) => featured.find(stock => stock.code === code)
type Candle = { open: number; high: number; low: number; close: number; volume: number; timestamp?: string; inProgress?: boolean }
type CandleSeries = { status: 'disabled' | 'empty' | 'ready'; candles: Candle[]; fetched_at: string | null }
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
const tradingDate = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: 'numeric', day: 'numeric',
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
const dailyRanges = [
  { label: '20거래일', limit: 20 },
  { label: '60거래일', limit: 60 },
  { label: '전체', limit: null },
] as const
type DailyLimit = typeof dailyRanges[number]['limit']
const averageOptions = [
  { days: 5, color: '#087859', dashed: false },
  { days: 20, color: '#92530e', dashed: true },
] as const
type AverageDays = typeof averageOptions[number]['days']
type AverageLine = typeof averageOptions[number] & { values: (number | null)[] }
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

const chartInset = { left: 6, right: 67 }

function aggregateFiveMinutes(series: CandleSeries): Candle[] {
  const interval = 5 * 60 * 1000
  const observedAt = series.fetched_at ? Date.parse(series.fetched_at) : 0
  // The minute endpoint returns unique, ascending timestamps. KST aligns with UTC on five-minute boundaries.
  const buckets = new Map<number, Candle[]>()
  for (const candle of series.candles) {
    if (!candle.timestamp) continue
    const start = Math.floor(Date.parse(candle.timestamp) / interval) * interval
    const minutes = buckets.get(start)
    if (minutes) minutes.push(candle)
    else buckets.set(start, [candle])
  }
  const result: Candle[] = []
  for (const [start, minutes] of buckets) {
    const inProgress = start <= observedAt && observedAt < start + interval
    // Only the current bucket may be partial. Older partial buckets can result from the API window or a gap.
    if (minutes.length !== 5 && !inProgress) continue
    result.push({
      timestamp: new Date(start).toISOString(),
      open: minutes[0].open,
      high: Math.max(...minutes.map(candle => candle.high)),
      low: Math.min(...minutes.map(candle => candle.low)),
      close: minutes[minutes.length - 1].close,
      volume: minutes.reduce((total, candle) => total + candle.volume, 0),
      inProgress,
    })
  }
  return result
}

function candleLabel(candle: Candle, index: number, count: number, period: Period, includeDate = false) {
  if (candle.timestamp) {
    const time = new Date(candle.timestamp)
    if (period === '일봉') return (includeDate ? tradingDate : marketDate).format(time)
    return (includeDate ? marketDate.format(time) + ' ' : '') + marketTime.format(time)
  }
  if (period === '일봉') return index === count - 1 ? '최근' : (count - 1 - index) + '거래일 전'
  const minute = index * (period === '5분' ? 5 : 1)
  return String(9 + Math.floor(minute / 60)).padStart(2, '0') + ':' + String(minute % 60).padStart(2, '0')
}

function Candles({ stock, period, data, sample, averages }: {
  stock: Featured; period: Period; data: Candle[]; sample: boolean; averages: AverageLine[]
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [selection, setSelection] = useState<string | number | null>(null)
  const [hover, setHover] = useState<string | number | null>(null)
  const lastIndex = data.length - 1
  const active = hover ?? selection
  const selectedIndex = typeof active === 'string'
    ? data.findIndex(candle => candle.timestamp === active)
    : active ?? -1
  const inspecting = selectedIndex >= 0 && selectedIndex <= lastIndex
  const index = inspecting ? selectedIndex : lastIndex
  const candle = data[index]
  const label = candleLabel(candle, index, data.length, period, true) + (candle.inProgress ? ' · 진행 중' : '')
  const prices = [
    ['시가', candle.open],
    ['고가', candle.high],
    ['저가', candle.low],
    ['종가', candle.close],
  ] as const
  const volumeLabel = sample ? '예시 거래량' : '거래량'
  const volume = won.format(Math.round(candle.volume)) + (sample ? '' : '주')
  const averageLabels = averages.map(({ days, values }) => ({
    label: days + '일 이동평균',
    value: values[index] === null ? '데이터 부족' : price(values[index]),
  }))

  function captureChart(): ChartSnapshot {
    const chart = ref.current
    if (!chart?.width || !chart.height) throw new Error('Chart is not ready')
    const snapshot = document.createElement('canvas')
    const scale = Math.min(1, 1152 / chart.width, 700 / chart.height)
    snapshot.width = Math.round(chart.width * scale)
    snapshot.height = Math.round(chart.height * scale)
    const graphics = snapshot.getContext('2d')!
    graphics.fillStyle = '#fff'
    graphics.fillRect(0, 0, snapshot.width, snapshot.height)
    graphics.drawImage(chart, 0, 0, snapshot.width, snapshot.height)
    return {period, sample, chart_png:snapshot.toDataURL('image/png'),
      closes:data.map(bar => bar.close), last_candle_at:data.at(-1)?.timestamp ?? null}
  }

  function selectIndex(nextIndex: number) {
    setHover(null)
    setSelection(data[nextIndex].timestamp ?? nextIndex)
  }

  function pickCandle(event: PointerEvent<HTMLCanvasElement>, pin: boolean) {
    const bounds = event.currentTarget.getBoundingClientRect()
    const x = event.clientX - bounds.left
    const plotWidth = bounds.width - chartInset.left - chartInset.right
    if (plotWidth <= 0 || x < chartInset.left || x >= chartInset.left + plotWidth) return
    const nextIndex = Math.min(lastIndex, Math.floor((x - chartInset.left) / plotWidth * data.length))
    if (pin) selectIndex(nextIndex)
    else setHover(data[nextIndex].timestamp ?? nextIndex)
  }

  function showLatest() {
    setHover(null)
    setSelection(null)
  }

  function navigate(event: KeyboardEvent<HTMLCanvasElement>) {
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowDown':
        selectIndex(Math.max(0, index - 1))
        break
      case 'ArrowRight':
      case 'ArrowUp':
        selectIndex(Math.min(lastIndex, index + 1))
        break
      case 'Home':
        selectIndex(0)
        break
      case 'End':
      case 'Escape':
        showLatest()
        break
      default:
        return
    }
    event.preventDefault()
  }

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
      const left = chartInset.left, right = width - chartInset.right, top = 12, bottom = height - 69
      const averageValues = averages.flatMap(line => line.values.filter(value => value !== null))
      const min = Math.min(...data.map(c => c.low), ...averageValues)
      const max = Math.max(min + 1, ...data.map(c => c.high), ...averageValues)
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
        ctx.fillStyle = ctx.strokeStyle = c.close > c.open ? '#c13b44' : c.close < c.open ? '#315ab0' : '#596b62'
        ctx.beginPath(); ctx.moveTo(x, y(c.high)); ctx.lineTo(x, y(c.low)); ctx.stroke()
        ctx.fillRect(x - bar / 2, Math.min(y(c.open), y(c.close)), bar, Math.max(2, Math.abs(y(c.open) - y(c.close))))
        ctx.globalAlpha = .45
        const volumeHeight = c.volume / maxVolume * 28
        ctx.fillRect(x - bar / 2, height - 26 - volumeHeight, bar, volumeHeight)
        ctx.globalAlpha = 1
      })
      for (const line of averages) {
        ctx.save()
        ctx.strokeStyle = ctx.fillStyle = line.color
        ctx.lineWidth = 1.6
        if (line.dashed) ctx.setLineDash([5, 3])
        ctx.beginPath()
        let firstPoint: [number, number] | undefined
        let points = 0
        line.values.forEach((value, i) => {
          if (value === null) return
          const x = left + (i + .5) * spacing
          const row = y(value)
          if (points === 0) {
            firstPoint = [x, row]
            ctx.moveTo(x, row)
          } else ctx.lineTo(x, row)
          points += 1
        })
        if (points === 1 && firstPoint) {
          ctx.beginPath()
          ctx.arc(firstPoint[0], firstPoint[1], 2, 0, Math.PI * 2)
          ctx.fill()
        } else ctx.stroke()
        ctx.restore()
      }
      if (inspecting) {
        const x = left + (index + .5) * spacing
        const closeY = y(data[index].close)
        ctx.save()
        ctx.strokeStyle = '#52655d'
        ctx.setLineDash([4, 3])
        ctx.beginPath()
        ctx.moveTo(x, top)
        ctx.lineTo(x, height - 25)
        ctx.moveTo(left, closeY)
        ctx.lineTo(right, closeY)
        ctx.stroke()
        ctx.restore()
      }
      const tickCount = Math.min(data.length, 4)
      const ticks = Array.from({length: tickCount}, (_, i) => {
        const tickIndex = Math.round(i * lastIndex / Math.max(1, tickCount - 1))
        return candleLabel(data[tickIndex], tickIndex, data.length, period)
      })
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
  }, [data, averages, period, index, inspecting, lastIndex])

  return <>
    <canvas
      ref={ref} tabIndex={0} role="slider"
      aria-label={stock.name + ' ' + period + (sample ? ' 가상' : ' KIS') + ' 캔들 선택'}
      aria-describedby="market-chart-help"
      aria-valuemin={1} aria-valuemax={data.length} aria-valuenow={index + 1}
      aria-valuetext={[label, ...prices.map(([name, value]) => name + ' ' + price(value)), volumeLabel + ' ' + volume,
        ...averageLabels.map(({label, value}) => label + ' ' + value)].join(', ')}
      onPointerMove={event => { if (event.pointerType === 'mouse') pickCandle(event, false) }}
      onPointerLeave={event => { if (event.pointerType === 'mouse') setHover(null) }}
      onPointerUp={event => { if (event.isPrimary && event.button === 0) pickCandle(event, true) }}
      onKeyDown={navigate}
    />
    <div className="market-legend"><span className="market-up">▲ 양봉</span><span className="market-down">▼ 음봉</span></div>
    <div className="market-candle-detail">
      <strong>{inspecting ? '선택한 봉' : '최근 봉'} · {label}</strong>
      {selection !== null && <button type="button" className="secondary" onClick={() => { showLatest(); ref.current?.focus() }}>최근 봉으로</button>}
      <div className="market-ohlc">
        {prices.map(([name, value]) => <span key={name}>{name} <b>{price(value)}</b></span>)}
        <span>{volumeLabel} <b>{volume}</b></span>
        {averageLabels.map(({label, value}) => <span key={label}>{label} <b>{value}</b></span>)}
      </div>
    </div>
    <p className="market-chart-help" id="market-chart-help">마우스, 터치 또는 방향키로 봉을 선택할 수 있습니다.</p>
    <StockAnalysisPanel code={stock.code} capture={captureChart}/>
  </>
}

function StockThemes({ stock }: { stock: Featured }) {
  const { data, error, status, retry } = useData<StockDetail>('/api/stocks/' + stock.code)
  return <section className="panel market-themes" aria-labelledby="market-themes-title">
    <div className="market-heading">
      <h3 id="market-themes-title">{stock.name} 연결 테마</h3>
      {data && <a className="secondary" href={stockUrl(stock.code)}>종목 상세 및 근거</a>}
    </div>
    {status === 404 ? <p>현재 데이터베이스에 등록되지 않은 종목입니다.</p>
      : error ? <div className="market-theme-error" role="alert"><p>연결 테마를 불러오지 못했습니다.</p><button type="button" className="secondary" onClick={retry}>다시 시도</button></div>
      : !data ? <p role="status">연결 테마를 불러오는 중입니다…</p>
      : !data.themes.length ? <p>등록된 연결 테마가 없습니다.</p>
      : <ul className="market-theme-links">
        {data.themes.map(theme => <li key={theme.id}><a href={themeUrl(theme.id)} className="secondary">
          {theme.name}{theme.is_sample && <span className="badge sample">가상 샘플</span>}
        </a></li>)}
      </ul>}
  </section>
}

export function Market({ chartCode, focusOnRoute, onSelectChart }: {
  chartCode?: string
  focusOnRoute: boolean
  onSelectChart: (code: string) => void
}) {
  const selected = findFeaturedStock(chartCode) ?? featured[0]
  const [period, setPeriod] = useState<Period>('1분')
  const [dailyLimit, setDailyLimit] = useState<DailyLimit>(null)
  const [enabledAverages, setEnabledAverages] = useState<AverageDays[]>([])
  const [input, setInput] = useState('')
  const [query, setQuery] = useState('')
  const [lookup, setLookup] = useState<{query: string; items?: Stock[]; error?: boolean}>({query:''})
  const chartTitle = useRef<HTMLHeadingElement>(null)
  const moveToChart = useRef(false)
  const daily = period === '일봉'
  const chartPath = '/api/market/' + selected.code + (daily ? '/daily' : '/minutes')
  const { current: currentSeries, refresh } = useMarketQuery<CandleSeries>(chartPath, daily ? 60000 : 5000)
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

  useEffect(() => {
    if (query || !moveToChart.current) return
    moveToChart.current = false
    focusChartHeading(chartTitle.current)
  }, [query])

  useEffect(() => {
    if (focusOnRoute && chartCode) focusChartHeading(chartTitle.current)
  }, [chartCode, focusOnRoute])

  function choose(stock: Featured) {
    onSelectChart(stock.code)
    setQuery('')
  }
  function openSearchChart(stock: Featured) {
    setPeriod('1분')
    moveToChart.current = true
    choose(stock)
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
  const sample = currentSeries?.data?.status === 'disabled'
  const actual = currentSeries?.data
  const liveCandles = useMemo(() => {
    if (!actual) return []
    return period === '5분' ? aggregateFiveMinutes(actual) : actual.candles
  }, [actual, period])
  const availableCandles = sample ? demoCandles : liveCandles
  const candles = useMemo(() => (
    daily && dailyLimit !== null ? availableCandles.slice(-dailyLimit) : availableCandles
  ), [availableCandles, daily, dailyLimit])
  const averages = useMemo<AverageLine[]>(() => {
    if (!daily || !candles.length) return []
    return averageOptions.filter(({days}) => enabledAverages.includes(days)).map(option => {
      let sum = 0
      const values = availableCandles.map(({close}, index) => {
        sum += close
        if (index >= option.days) sum -= availableCandles[index - option.days].close
        return index + 1 >= option.days ? sum / option.days : null
      })
      return {...option, values:values.slice(-candles.length)}
    })
  }, [availableCandles, candles.length, daily, enabledAverages])
  const latest = candles.at(-1)
  const lastCandleLabel = latest?.timestamp ? candleLabel(latest, candles.length - 1, candles.length, period, true) : null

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
        const chartStock = findFeaturedStock(item.code)
        const registered = databaseMatches.some(stock => stock.code === item.code)
        return <div className="market-result" key={item.code}>
          <span><strong>{item.name}</strong> <small>{item.code} · {item.market}</small>
            {!chartStock && <small className="market-result-status">KIS 시세 미연동</small>}
          </span>
          <div>{chartStock && <button type="button" className="secondary" onClick={() => openSearchChart(chartStock)}>{previewQuotes ? '예시 차트 보기' : '1분봉 보기'}</button>}
          {registered && <a className="secondary" href={stockUrl(item.code)}>종목 상세</a>}</div>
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
            </> : <span className="market-stock-status">{item || currentQuotes?.error ? '조회 불가' : '조회 중…'}</span>}
          </button>
        })}
      </div>
      <p className="market-quote-label">{previewQuotes ? '대표 종목의 가격과 등락률은 가상 시세입니다.'
        : currentQuotes?.error ? '대표 종목 갱신에 실패했습니다.'
        : currentQuotes?.data && 'KIS 조회 시각은 한국 시간으로 표시합니다.'}</p>
    </section>
    <div className="panel market-chart" id="market-chart">
      <div className="market-heading"><div><span className="market-tag">{sample ? '가상 시세' : daily ? 'KIS · 일봉' : 'KIS · 당일 ' + period + '봉'}</span><h2 ref={chartTitle} tabIndex={-1}>{selected.name}</h2><small>{selected.code} · {selected.market}</small></div><BarChart3 size={21} aria-hidden="true"/></div>
      {latest && <div className="market-price"><strong>{price(latest.close)}</strong>{sample && <span className={selected.move >= 0 ? 'market-up' : 'market-down'}>{movement(selected.move)}</span>}</div>}
      <div className="market-heading market-controls"><div className="segmented" aria-label="봉 간격">{periods.map(value => <button key={value} className="secondary" aria-pressed={period === value} onClick={() => setPeriod(value)}>{value}</button>)}</div>
        {!sample && <div className="market-refresh">
          <button type="button" className="secondary" disabled={!currentSeries || currentSeries.loading} onClick={refresh}>시세 다시 조회</button>
          <span className="market-refresh-status" role="status">
            {currentSeries?.loading && <><span className="market-refresh-spinner" aria-hidden="true"/>조회 중…</>}
          </span>
        </div>}
      </div>
      {!sample && period === '5분' && <p className="market-chart-help">최근 1분봉을 5분 단위로 묶습니다. 지난 구간은 1분봉이 5개 모두 있을 때 표시합니다.</p>}
      {!sample && daily && <p className="market-chart-help">최근 최대 100거래일 · 원주가 기준. 오늘 봉은 장중에 바뀔 수 있습니다.</p>}
      {daily && availableCandles.length > 0 && <div className="market-heading market-controls market-daily-range">
        <div className="segmented" role="group" aria-label="일봉 표시 범위">
          {dailyRanges.map(({label, limit}) => <button key={label} type="button" className="secondary"
            aria-pressed={limit === dailyLimit} onClick={() => setDailyLimit(limit)}>{label}</button>)}
        </div>
        <span className="market-chart-help" role="status">전체 {availableCandles.length}개 중 {candles.length}개 표시</span>
      </div>}
      {daily && availableCandles.length > 0 && <div className="segmented market-controls" role="group" aria-label="일봉 이동평균선">
        {averageOptions.map(({days, color, dashed}) => <button key={days} type="button" className="secondary"
          aria-label={days + '일 이동평균선'} aria-pressed={enabledAverages.includes(days)}
          onClick={() => setEnabledAverages(previous => previous.includes(days)
            ? previous.filter(value => value !== days) : [...previous, days])}>
          <span className="market-average-swatch" aria-hidden="true" style={{borderColor:color, borderTopStyle:dashed ? 'dashed' : 'solid'}}/>
          {days}일선
        </button>)}
      </div>}
      {latest ? <>
        <Candles key={selected.code + period + sample + (daily ? dailyLimit : '')} stock={selected} period={period} data={candles} sample={sample} averages={averages}/>
        {lastCandleLabel && actual?.fetched_at && <p className="market-caption">마지막 봉 {lastCandleLabel} · 조회 {fetchTime.format(new Date(actual.fetched_at))} (한국 시간)</p>}
        {currentSeries?.error && <p className="market-caption" role="status">갱신에 실패했습니다. 마지막으로 받은 시세를 표시합니다.</p>}
      </> : <p className="market-caption" role={currentSeries?.error ? 'alert' : 'status'}>{currentSeries?.error
        ? 'KIS 시세를 불러오지 못했습니다. 서버의 인증 설정을 확인한 뒤 다시 조회해 주세요.'
        : actual?.status === 'empty' ? daily ? '조회된 일봉이 없습니다.' : '오늘 조회된 1분봉이 없습니다.'
        : actual?.status === 'ready' ? '5분봉을 만들 수 있는 1분봉이 없습니다.'
        : daily ? '일봉을 불러오는 중입니다…' : '당일 ' + period + '봉을 불러오는 중입니다…'}</p>}
    </div>
    <StockThemes stock={selected}/>
  </section>
}

function focusChartHeading(heading: HTMLHeadingElement | null) {
  heading?.focus({preventScroll: true})
  heading?.scrollIntoView({block: 'start'})
}
