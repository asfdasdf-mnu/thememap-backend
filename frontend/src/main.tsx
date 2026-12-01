import { Component, useEffect, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowDownRight, ArrowLeft, ArrowRight, Braces, ChevronRight, CircleAlert, ExternalLink, Layers, Network, Search, Shield, Tag } from 'lucide-react'
import { request } from './api'
import type { Evidence, StockDetail, Theme, ThemeDetail, ThemePage } from './api'
import { Admin } from './admin'
import './style.css'

const number = new Intl.NumberFormat('ko-KR')
const routes = { home: '#/', admin: '#/admin' }
const themeUrl = (id: number) => '#/themes/' + id
const stockUrl = (code: string) => '#/stocks/' + code
const pageSize = 9

function useData<T>(path: string) {
  const [result, setResult] = useState<{ path: string; data?: T; error?: string }>({ path: '' })
  const [attempt, retry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    request<T>(path, { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setResult({ path, data })
    }).catch(error => {
      if (!controller.signal.aborted) setResult({ path, error: error.message })
    })
    return () => controller.abort()
  }, [path, attempt])
  return { ...(result.path === path ? result : {}), retry: () => { setResult({ path: '' }); retry(n => n + 1) } }
}

function Status({ children }: { children: ReactNode }) {
  return <div className="status" role="status">{children}</div>
}

function Failure({ error, retry }: { error: string; retry: () => void }) {
  return <div className="status" role="alert"><CircleAlert size={20} /><span>{error}</span><button className="secondary" onClick={retry}>다시 시도</button></div>
}

function Art() {
  return <div className="hero-art" aria-hidden="true"><div className="map-orbits"><i/><i/><i/></div><span/><span/></div>
}

const themeIcons = [Network, Layers, Tag]
function ThemeCard({ theme, index }: { theme: Theme; index: number }) {
  const Icon = themeIcons[index % themeIcons.length]
  return <a className="theme-card" href={themeUrl(theme.id)}>
    <div className="card-top"><span className={'icon-tile tile-' + index % 3}><Icon size={22}/></span><ArrowDownRight className="card-arrow" size={21}/></div>
    <h3>{theme.name}</h3><p>{theme.description || '연결된 종목과 근거를 확인하세요.'}</p>
    <div className="card-foot"><span>연결 종목 <b>{number.format(theme.stock_count)}</b>개</span><ChevronRight size={15}/></div>
  </a>
}

function Explore() {
  const [mode, setMode] = useState<'theme' | 'stock'>('theme')
  const [value, setValue] = useState('')
  const [query, setQuery] = useState('')
  const [offset, setOffset] = useState(0)
  const [validation, setValidation] = useState('')
  const { data, error, retry } = useData<ThemePage>('/api/themes?' + new URLSearchParams({ q: query, limit: String(pageSize), offset: String(offset) }))
  function submit(event: FormEvent) {
    event.preventDefault()
    const search = value.trim()
    if (mode === 'stock') {
      if (!/^[A-Z0-9]{6}$/i.test(search)) return setValidation('종목 코드를 영문 또는 숫자 6자리로 입력해 주세요.')
      window.location.hash = stockUrl(search.toUpperCase())
    } else { setQuery(search); setOffset(0) }
  }
  return <>
    <section className="hero">
      <Art />
      <div className="hero-content">
        <span className="eyebrow"><Network size={15}/> 테마 리서치</span>
        <h1>테마를 탐색하고,<br/><em>연결의 근거</em>를 찾다.</h1>
        <p>어떤 종목이 테마에 속하는지, 그 이유와 출처까지 확인하세요.</p>
        <form className="search" onSubmit={submit}>
          <select aria-label="검색 유형" value={mode} onChange={event => {setMode(event.target.value as typeof mode); setValue(''); setValidation('')}}>
            <option value="theme">테마</option><option value="stock">종목 코드</option>
          </select>
          <Search size={18}/>
          <input aria-label={mode === 'theme' ? '테마 검색어' : '종목 코드'} placeholder={mode === 'theme' ? '테마 이름을 입력하세요' : '예: 900001'} maxLength={mode === 'theme' ? 100 : 6} value={value} onChange={event => {setValue(event.target.value); setValidation('')}}/>
          <button type="submit">검색 <ArrowRight size={16}/></button>
        </form>
        {validation && <p className="hero-error" role="alert">{validation}</p>}
      </div>
    </section>
    <section className="explore" aria-labelledby="explore-title">
      <div className="section-head">
        <div><h2 id="explore-title">{query ? '테마 검색 결과' : '테마 목록'}</h2><p>{query ? '‘' + query + '’ 검색 결과입니다.' : '테마를 선택하면 관련 종목과 연관 근거를 볼 수 있습니다.'}</p></div>
        {data && <span className="count-tag">{number.format(data.total)}개 테마</span>}
      </div>
      {error ? <Failure {...{error, retry}}/> : !data ? <Status>테마를 불러오는 중입니다…</Status> : !data.items.length ? <Status>검색 결과가 없습니다. 다른 테마 이름을 입력해 보세요.</Status> : <>
        <div className="theme-grid">{data.items.map((theme, index) => <ThemeCard key={theme.id} {...{theme, index}}/>)}</div>
        {data.total > pageSize && <div className="pagination"><button className="secondary" disabled={!offset} onClick={() => setOffset(offset - pageSize)}>이전</button><span>{Math.floor(offset / pageSize) + 1} / {Math.ceil(data.total / pageSize)}</span><button className="secondary" disabled={offset + pageSize >= data.total} onClick={() => setOffset(offset + pageSize)}>다음</button></div>}
      </>}
    </section>
  </>
}

function Source({ item }: { item: Evidence }) {
  let link: URL | undefined
  try { const url = new URL(item.source_url ?? ''); if (url.protocol === 'http:' || url.protocol === 'https:') link = url } catch { /* Missing source URL. */ }
  return <div className="evidence"><span className={item.is_sample ? 'badge sample' : 'badge'}>{item.is_sample ? '가상 샘플' : '실데이터'}</span><p>{item.reason}</p>
    {link ? <a href={link.href} target="_blank" rel="noreferrer">{item.source_title || '출처 원문'} <ExternalLink size={14}/></a> : <small>{item.source_title || '등록된 출처 없음'}</small>}
  </div>
}

function ThemeView({ id }: { id: string }) {
  const { data, error, retry } = useData<ThemeDetail>('/api/themes/' + id + '/stocks')
  return <><Back/>{error ? <Failure {...{error, retry}}/> : !data ? <Status>테마를 불러오는 중입니다…</Status> : <>
    <div className="detail-head"><span className="icon-tile"><Network size={24}/></span><h1>{data.theme.name}</h1><small>테마 ID {data.theme.id}</small><p>{data.theme.description}</p></div>
    <div className="section-head"><h2>관련 종목</h2><span className="count-tag">{data.items.length}개 종목</span></div>
    {data.items.length ? <div className="detail-grid">{data.items.map(item => <article className="panel" key={item.code}><a className="entity-link" href={stockUrl(item.code)}><h3>{item.name}</h3><ArrowRight size={18}/></a><small>{item.code} · {item.market}</small><Source item={item}/></article>)}</div> : <Status>등록된 관련 종목이 없습니다.</Status>}
  </>}</>
}

function StockView({ code }: { code: string }) {
  const { data, error, retry } = useData<StockDetail>('/api/stocks/' + code)
  return <><Back/>{error ? <Failure {...{error, retry}}/> : !data ? <Status>종목을 불러오는 중입니다…</Status> : <>
    <div className="detail-head"><span className="eyebrow">{data.code} · {data.market}</span><h1>{data.name}</h1><p>{data.description}</p></div>
    <div className="section-head"><h2>연결 테마</h2><span className="count-tag">{data.themes.length}개 테마</span></div>
    {data.themes.length ? <div className="detail-grid">{data.themes.map(item => <article className="panel" key={item.id}><a className="entity-link" href={themeUrl(item.id)}><h3>{item.name}</h3><ArrowRight size={18}/></a><Source item={item}/></article>)}</div> : <Status>등록된 연결 테마가 없습니다.</Status>}
  </>}</>
}
function Back() { return <a className="back" href={routes.home}><ArrowLeft size={16}/> 테마 목록</a> }

function App() {
  const [path, setPath] = useState(window.location.hash || routes.home)
  useEffect(() => {
    const update = () => { setPath(window.location.hash || routes.home); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', update)
    return () => window.removeEventListener('hashchange', update)
  }, [])
  const theme = path.match(/^#\/themes\/(\d+)$/)
  const stock = path.match(/^#\/stocks\/([A-Z0-9]{6})$/)
  return <div className="shell">
    <a className="skip" href="#main" onClick={event => { event.preventDefault(); document.getElementById('main')?.focus() }}>본문으로 이동</a>
    <header><div className="frame topbar">
      <a className="brand" href={routes.home}><span><Network size={22}/></span>ThemeMap</a>
      <nav aria-label="주 메뉴">
        <a href={routes.home} aria-current={path !== routes.admin ? 'page' : undefined}><Layers size={16}/> 테마 탐색</a>
        <a href={routes.admin} aria-current={path === routes.admin ? 'page' : undefined}><Shield size={16}/> 관리자</a>
      </nav>
    </div></header>
    <main className="frame" id="main" tabIndex={-1}>
      {path === routes.home ? <Explore/> : path === routes.admin ? <Admin/> : theme ? <ThemeView id={theme[1]}/> : stock ? <StockView code={stock[1]}/> : <><Back/><Status>페이지를 찾을 수 없습니다.</Status></>}
    </main>
    <footer><div className="frame footer"><div><strong>ThemeMap</strong><p>테마 연결은 사업 근거를 바탕으로 한 프로젝트 분류이며 투자 추천이 아닙니다.</p></div><a href="/docs"><Braces size={16}/> API 문서 <ExternalLink size={12}/></a></div></footer>
  </div>
}

class ScreenBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    return <main className="frame">
      <h1>ThemeMap</h1>
      <div className="status" role="alert">
        <span>화면을 표시하지 못했습니다.</span>
        <button className="secondary" onClick={() => window.location.reload()}>다시 불러오기</button>
      </div>
    </main>
  }
}

createRoot(document.getElementById('root')!).render(<ScreenBoundary><App /></ScreenBoundary>)
