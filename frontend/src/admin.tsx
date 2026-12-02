import { useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowDownToLine, Save, Shield } from 'lucide-react'
import { request } from './api'
import type { StockDetail, ThemeDetail } from './api'

type Entity = 'theme' | 'stock' | 'evidence'
type Action = 'create' | 'edit'
const labels = { theme: '테마', stock: '종목', evidence: '연관 근거' }
const empty = { name: '', description: '', market: '', reason: '', source_title: '', source_url: '', is_sample: true }

export function Admin() {
  const [entity, setEntity] = useState<Entity>('theme')
  const [action, setAction] = useState<Action>('create')
  const [key, setKey] = useState('')
  return <>
    <div className="detail-head admin-heading"><span className="icon-tile"><Shield size={24}/></span><h1>데이터 관리</h1><p>테마, 종목과 연관 근거를 등록하거나 수정합니다.</p></div>
    <div className="admin-layout">
      <aside className="panel admin-options">
        <h2>관리 항목</h2>
        {(['theme', 'stock', 'evidence'] as const).map((value) => <button key={value} type="button" className="secondary" aria-pressed={entity === value} onClick={() => setEntity(value)}>{labels[value]}</button>)}
        <label>관리자 키<input type="password" autoComplete="off" spellCheck={false} value={key} onChange={event => setKey(event.target.value)}/></label>
        <small>서버에 설정한 관리자 키입니다. 페이지를 벗어나면 입력값이 지워집니다.</small>
      </aside>
      <section className="panel">
        <div className="actions"><h2>{labels[entity]} {action === 'create' ? '등록' : '수정'}</h2><div className="segmented">
          <button className="secondary" aria-pressed={action === 'create'} onClick={() => setAction('create')}>등록</button>
          <button className="secondary" aria-pressed={action === 'edit'} onClick={() => setAction('edit')}>수정</button>
        </div></div>
        <Editor key={entity + action} {...{entity, action, adminKey: key}}/>
      </section>
    </div>
  </>
}

function Editor({ entity, action, adminKey }: { entity: Entity; action: Action; adminKey: string }) {
  const [fields, setFields] = useState(empty)
  const [themeId, setThemeId] = useState('')
  const [stockCode, setStockCode] = useState('')
  const [loaded, setLoaded] = useState('')
  const [notice, setNotice] = useState<{ text: string; error: boolean }>()
  const [busy, setBusy] = useState(false)
  const editing = action === 'edit'
  const needTheme = entity === 'evidence' || (entity === 'theme' && editing)
  const needStock = entity !== 'theme'
  const identity = themeId + '/' + stockCode
  const update = <K extends keyof typeof fields>(name: K, value: typeof fields[K]) => setFields(prev => ({ ...prev, [name]: value }))
  function checkTarget() {
    if (needTheme && (!/^[0-9]+$/.test(themeId) || Number(themeId) < 1)) throw new Error('양의 정수 테마 ID를 입력해 주세요.')
    if (needStock && !/^[0-9A-Z]{6}$/.test(stockCode)) throw new Error('종목 코드를 영문 또는 숫자 6자리로 입력해 주세요.')
  }
  async function load() {
    setLoaded('')
    setBusy(true)
    setNotice(undefined)
    try {
      checkTarget()
      if (entity === 'stock') {
        const stock = await request<StockDetail>('/api/stocks/' + stockCode)
        setFields({ ...empty, name: stock.name, market: stock.market, description: stock.description })
      } else {
        const data = await request<ThemeDetail>('/api/themes/' + themeId + '/stocks')
        if (entity === 'theme') setFields({ ...empty, name: data.theme.name, description: data.theme.description })
        else {
          const item = data.items.find(stock => stock.code === stockCode)
          if (!item) throw new Error('이 테마와 종목에 연결된 근거가 없습니다.')
          setFields({ ...empty, reason: item.reason, source_title: item.source_title, source_url: item.source_url ?? '', is_sample: item.is_sample })
        }
      }
      setLoaded(identity)
    } catch (error) { setNotice({ text: (error as Error).message, error: true }) }
    finally { setBusy(false) }
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    setNotice(undefined)
    if (!adminKey.trim()) { setNotice({ text: '관리자 키를 입력해 주세요.', error: true }); return }
    setBusy(true)
    try {
      checkTarget()
      if (editing && loaded !== identity) throw new Error('수정할 항목을 먼저 불러와 주세요.')
      const { name, description, market, reason, source_title, source_url, is_sample } = fields
      const path = entity === 'theme' ? '/themes' + (editing ? '/' + themeId : '')
        : entity === 'stock' ? '/stocks' + (editing ? '/' + stockCode : '')
        : '/themes/' + themeId + '/stocks/' + stockCode
      const payload = entity === 'theme' ? { name, description }
        : entity === 'stock' ? { name, description, market, ...(!editing && { code: stockCode }) }
        : { reason, source_title, source_url: source_url.trim() || null, is_sample }
      const data = await request<{ id?: number }>('/api/admin' + path, {
        method: editing ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json', 'X-Admin-Key': adminKey },
        body: JSON.stringify(payload),
      })
      setNotice({ text: editing ? '수정 내용을 저장했습니다.' : '등록했습니다.' + (data.id ? ' 테마 ID: ' + data.id : ''), error: false })
      if (!editing) { setFields(empty); setThemeId(''); setStockCode('') }
    } catch (error) { setNotice({ text: (error as Error).message, error: true }) }
    finally { setBusy(false) }
  }
  return <form onSubmit={submit}>
    <fieldset disabled={busy}>
      <div className="target-fields">
        {needTheme && <label>테마 ID<input type="text" required inputMode="numeric" pattern="[0-9]+" value={themeId} onChange={event => { setThemeId(event.target.value); setLoaded('') }}/></label>}
        {needStock && <label>종목 코드<input required maxLength={6} pattern="[A-Z0-9]{6}" value={stockCode} onChange={event => { setStockCode(event.target.value.toUpperCase()); setLoaded('') }}/></label>}
        {editing && <button className="secondary" type="button" onClick={load}><ArrowDownToLine size={16}/> 기존 정보 불러오기</button>}
      </div>
      {(!editing || loaded === identity) && <>
        {entity !== 'evidence' ? <>
          <label>이름<input required maxLength={100} value={fields.name} onChange={e => update('name', e.target.value)}/></label>
          {entity === 'stock' && <label>시장<input required maxLength={20} placeholder="예: KOSPI" value={fields.market} onChange={e => update('market', e.target.value)}/></label>}
          <label>설명<textarea maxLength={10000} rows={4} value={fields.description} onChange={e => update('description', e.target.value)}/></label>
        </> : <>
          <label>연관 근거<textarea required maxLength={10000} rows={4} value={fields.reason} onChange={e => update('reason', e.target.value)}/></label>
          <label>출처 이름<input required maxLength={200} value={fields.source_title} onChange={e => update('source_title', e.target.value)}/></label>
          <label className="checkbox"><input type="checkbox" checked={fields.is_sample} onChange={e => update('is_sample', e.target.checked)}/> 가상 샘플</label>
          <label>출처 URL<input type="url" required={!fields.is_sample} placeholder="https://" value={fields.source_url} onChange={e => update('source_url', e.target.value)}/></label>
        </>}
        <button className="primary" type="submit"><Save size={16}/> {editing ? '수정 저장' : '등록하기'}</button>
      </>}
    </fieldset>
    {busy && <p role="status">처리 중입니다…</p>}
    {notice && <p className={notice.error ? 'form-error' : 'form-success'} role={notice.error ? 'alert' : 'status'}>{notice.text}</p>}
  </form>
}
