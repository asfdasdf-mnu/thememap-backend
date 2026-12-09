export interface Theme {
  id: number
  name: string
  description: string
  stock_count: number
}
export interface Stock {
  code: string
  name: string
  description: string
  market: string
}
export interface Evidence {
  reason: string
  source_title: string
  source_url: string | null
  is_sample: boolean
}
export type ThemePage = { items: Theme[]; total: number; offset: number; limit: number }
export type StockCatalogPage = { items: (Stock & {theme_count: number})[]; total: number; offset: number; limit: number }
export type ThemeDetail = { theme: Theme; items: (Stock & Evidence)[] }
export type ThemeOverlap = Pick<Theme, 'id' | 'name'> & {
  shared_count: number
  shared_stocks: {code: string; name: string; is_sample: boolean}[]
}
export type StockDetail = Stock & { themes: (Pick<Theme, 'id' | 'name'> & Evidence)[] }

export class HttpError extends Error {
  constructor(readonly status: number, message: string, readonly detail?: string) {
    super(message)
  }
}

export async function request<T>(path: string, options?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(path, options)
  } catch (error) {
    if (options?.signal?.aborted) throw error
    throw new Error('서버에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.')
  }
  if (!response.ok) {
    const messages: Record<number, string> = {
      401: '관리자 키가 올바르지 않습니다.',
      404: '요청한 항목을 찾을 수 없습니다.',
      409: '이미 등록된 항목이거나 기존 내용과 충돌합니다.',
      422: '입력한 값의 형식이나 필수 항목을 확인해 주세요.',
      503: '서비스를 사용할 수 없습니다. 관리자 기능이라면 서버의 관리자 키 설정을 확인해 주세요.',
    }
    const body = path.startsWith('/api/analysis/') ? await response.json().catch(() => null) : null
    const detail = typeof body?.detail === 'string' ? body.detail : undefined
    throw new HttpError(response.status, messages[response.status] ?? '요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.', detail)
  }
  return response.json() as Promise<T>
}
import { useEffect, useState } from 'react'


export function useData<T>(path: string) {
  const [result, setResult] = useState<{ path: string; data?: T; error?: string; status?: number }>({ path: '' })
  const [attempt, retry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    request<T>(path, { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setResult({ path, data })
    }).catch(error => {
      if (!controller.signal.aborted) {
        setResult({ path, error: error.message, status: error instanceof HttpError ? error.status : undefined })
      }
    })
    return () => controller.abort()
  }, [path, attempt])
  return { ...(result.path === path ? result : {}), retry: () => { setResult({ path: '' }); retry(n => n + 1) } }
}
