import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Activity, ArrowUpRight, BarChart3, Search } from 'lucide-react'
import { request } from './api'
import type { Stock } from './api'

const featured = [
  { code: '005930', name: '삼성전자', market: 'KOSPI', base: 71200, move: 1.52 },
  { code: '000660', name: 'SK하이닉스', market: 'KOSPI', base: 182500, move: -0.86 },
  { code: '005380', name: '현대차', market: 'KOSPI', base: 216500, move: 0.72 },
  { code: '035420', name: 'NAVER', market: 'KOSPI', base: 204000, move: -0.34 },
]
const periods = ['1분', '5분', '일봉'] as const
type Period = typeof periods[number]
type Featured = typeof featured[number]
const won = new Intl.NumberFormat('ko-KR')
const movement = (move: number) => (move >= 0 ? '+' : '') + move.toFixed(2) + '%'
const price = (amount: number) => won.format(Math.round(amount)) + '원'

function makeCandles(stock: Featured, period: Period, tick: number) {
  const count = 45
  const amplitude = periods.indexOf(period) + 1
  const unit = Math.round(stock.base * .0012 * amplitude)
  const previousClose = stock.base / (1 + stock.move / 100)
  return Array.from({ length: count }, (_, i) => {
    const walk = (n: number) => previousClose + (stock.base - previousClose) * n / (count - 1)
      + unit * (Math.sin(n * .46) * 1.65 + Math.sin(n * 1.74) * .65) * (1 - n / count)
    const open = Math.round(walk(i - 1))
    const close = i === count - 1 ? stock.base + Math.round(Math.sin(tick * 1.18) * unit) : Math.round(walk(i))
    return { open, close, high: Math.max(open, close) + Math.round(unit * (.22 + (i % 5) * .13)),
      low: Math.min(open, close) - Math.round(unit * (.23 + (i % 3) * .16)),
      volume: 7 + Math.abs(close - open) / unit * 12 + (i * 19) % 16 }
  })
}

function Candles({ stock, period, tick }: { stock: Featured; period: Period; tick: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current!
    const data = makeCandles(stock, period, tick)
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
      const max = Math.max(...data.map(c => c.high))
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
        ctx.fillRect(x - bar / 2, height - 26 - c.volume, bar, c.volume)
        ctx.globalAlpha = 1
      })
      const ticks = period === '일봉' ? ['45거래일 전', '30거래일 전', '15거래일 전', '최근'] : period === '5분'
        ? ['09:00','10:15','11:30','12:40'] : ['09:00','09:15','09:30','09:44']
      ctx.fillStyle = '#52655d'
      ticks.forEach((label, i) => {
        if (width >= 350 || i === 0 || i === ticks.length - 1) {
          ctx.fillText(label, left + (right - left - 54) * i / 3, height - 9)
        }
      })
    }
    draw()
    const observer = new ResizeObserver(draw)
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [stock, period, tick])
  const latest = makeCandles(stock, period, tick).at(-1)!
  return <canvas ref={ref} role="img" aria-label={stock.name + ' ' + period + ' 가상 캔들 차트. 시가 ' + price(latest.open) + ', 종가 ' + price(latest.close)}/>
}

export function Market() {
  const [selected, select] = useState(featured[0])
  const [period, setPeriod] = useState<Period>('1분')
  const [tick, advance] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [input, setInput] = useState('')
  const [query, setQuery] = useState('')
  const [lookup, setLookup] = useState<{query: string; items?: Stock[]; error?: boolean}>({query:''})

  useEffect(() => {
    if (!playing) return
    const timer = window.setInterval(() => advance(n => n + 1), 5000)
    return () => window.clearInterval(timer)
  }, [playing])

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
    advance(0)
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
  const latest = makeCandles(selected, period, tick).at(-1)!
  const delta = (latest.close / (selected.base / (1 + selected.move / 100)) - 1) * 100

  return <section className="market" aria-labelledby="market-title">
    <div className="market-intro">
      <div><div className="market-kicker"><Activity size={15}/> THEMEMAP MARKET</div><h1 id="market-title">시장 탐색</h1><p>대표 종목의 흐름을 보고, 테마의 연결 근거를 찾아보세요.</p></div>
      <form className="market-search" onSubmit={submit}>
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
    <div className="market-layout">
      <div className="panel market-chart">
        <div className="market-heading"><div><span className="market-tag">가상 시세</span><h2>{selected.name}</h2><small>{selected.code} · {selected.market}</small></div><BarChart3 size={21} aria-hidden="true"/></div>
        <div className="market-price"><strong>{price(latest.close)}</strong><span className={delta >= 0 ? 'market-up' : 'market-down'}>{movement(delta)}</span></div>
        <div className="market-heading market-controls"><div className="segmented" aria-label="봉 간격">{periods.map(value => <button key={value} className="secondary" aria-pressed={period === value} onClick={() => {setPeriod(value); advance(0)}}>{value}</button>)}</div>
          <button className="secondary" aria-pressed={playing} onClick={() => setPlaying(!playing)}>{playing ? '자동 재생 정지' : '가상 시세 재생'}</button>
        </div>
        <Candles stock={selected} period={period} tick={tick}/>
        <div className="market-ohlc"><span>시가 <b>{price(latest.open)}</b></span><span>고가 <b>{price(latest.high)}</b></span><span>저가 <b>{price(latest.low)}</b></span><span>종가 <b>{price(latest.close)}</b></span></div>
      </div>
      <aside className="panel market-list">
        <div className="market-heading"><h2>대표 종목</h2><span className="market-tag">국내</span></div>
        <div className="market-list-label"><span>종목</span><span>예시 가격 · 등락률</span></div>
        {featured.map((stock, index) => {
          const active = stock === selected
          return <button key={stock.code} className="market-stock" aria-pressed={active} onClick={() => choose(stock)}>
            <span className="market-rank">{String(index + 1).padStart(2, '0')}</span>
            <span><strong>{stock.name}</strong><small>{stock.code}</small></span>
            <span className="market-stock-price"><strong>{price(active ? latest.close : stock.base)}</strong><small className={(active ? delta : stock.move) >= 0 ? 'market-up' : 'market-down'}>{movement(active ? delta : stock.move)}</small></span>
          </button>
        })}
        <p className="market-caption">차트와 가격은 화면 검토용 예시입니다.</p>
        <a className="market-theme-link" href="#theme-list" onClick={event => {event.preventDefault(); document.getElementById('theme-list')?.scrollIntoView()}}>테마 탐색 <ArrowUpRight size={15}/></a>
      </aside>
    </div>
  </section>
}
