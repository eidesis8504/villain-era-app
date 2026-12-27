import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router'
import { KIND_LABEL } from '../data/community'
import { sheetHolds } from './guard'
import { useViewport } from './layout'

type Tone = 'ok' | 'warn'
type BannerData = { title: string; body: string; link?: string | null; kind?: string }

type UI = {
  toast: (msg: string, tone?: Tone) => void
  banner: (b: BannerData) => void
}

const Ctx = createContext<UI | null>(null)

export function UIProvider({ children }: { children: ReactNode }) {
  const { desk } = useViewport()
  const navigate = useNavigate()
  const [toast, setToast] = useState<{ msg: string; tone: Tone } | null>(null)
  const [banner, setBanner] = useState<(BannerData & { on: boolean }) | null>(null)
  const tt = useRef<number | undefined>(undefined)
  const bt = useRef<number | undefined>(undefined)

  const showToast = useCallback((msg: string, tone: Tone = 'ok') => {
    window.clearTimeout(tt.current)
    setToast({ msg, tone })
    // 주의 안내는 끝까지 읽을 수 있게 더 오래 둔다
    tt.current = window.setTimeout(() => setToast(null), tone === 'warn' ? 5200 : 2800)
  }, [])

  const showBanner = useCallback((b: BannerData) => {
    window.clearTimeout(bt.current)
    setBanner({ ...b, on: false })
    window.setTimeout(() => setBanner((s) => (s ? { ...s, on: true } : null)), 40)
    bt.current = window.setTimeout(() => {
      setBanner((s) => (s ? { ...s, on: false } : null))
      window.setTimeout(() => setBanner(null), 400)
    }, 4600)
  }, [])

  useEffect(() => () => {
    window.clearTimeout(tt.current)
    window.clearTimeout(bt.current)
  }, [])

  const value = useMemo(() => ({ toast: showToast, banner: showBanner }), [showToast, showBanner])

  return (
    <Ctx.Provider value={value}>
      {children}
      {/* 창(Sheet)이 열려 있어도 보이고 읽히도록 앱 화면 밖에 그린다 */}
      {createPortal(
        <>
          {banner && (
            <button
              type="button"
              className={`banner${banner.on ? ' on' : ''}${desk ? ' desk' : ''}`}
              onClick={() => {
                setBanner(null)
                if (banner.link && !sheetHolds()) navigate(banner.link)
              }}
            >
              <span className="ve-mark">VE</span>
              <span className="banner-body" role="status">
                <span className="banner-top">
                  <span>VILLAIN ERA · {banner.kind && KIND_LABEL[banner.kind] ? `${KIND_LABEL[banner.kind]} 알림` : '알림'}</span>
                  <span>지금</span>
                </span>
                <span className="banner-t ellipsis">{banner.title}</span>
                <span className="banner-b">{banner.body}</span>
              </span>
            </button>
          )}
          <div className={`toast-wrap${desk ? ' desk' : ''}`} role={toast?.tone === 'warn' ? 'alert' : 'status'}>
            {toast && <div className={`toast${toast.tone === 'warn' ? ' warn' : ''}`}>{toast.msg}</div>}
          </div>
        </>,
        document.body,
      )}
    </Ctx.Provider>
  )
}

export function useUI() {
  const v = useContext(Ctx)
  if (!v) throw new Error('UIProvider missing')
  return v
}
