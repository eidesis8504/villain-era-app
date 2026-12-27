import { useEffect, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { useLocation, useNavigate, useNavigationType } from 'react-router'
import { ChevronLeft } from 'lucide-react'
import { useViewport } from './layout'

// 뒤로가기: 앱 안에서 이동해 온 경우 이전 화면, 직접 들어온 경우 상위 화면으로
export function useBack(fallback: string) {
  const nav = useNavigate()
  const loc = useLocation()
  return () => {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0
    if (loc.key !== 'default' && idx > 0) nav(-1)
    else nav(fallback, { replace: true })
  }
}

// 방문한 화면마다 스크롤 자리를 기억한다. 뒤로 오면 보던 자리로, 새로 들어가면 맨 위로 간다
const tops = new Map<string, number>()
function useScrollMemory() {
  const ref = useRef<HTMLDivElement>(null)
  const { key } = useLocation()
  const pop = useNavigationType() === 'POP'
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const want = (pop && tops.get(key)) || 0
    el.scrollTop = want
    // 목록이 늦게 그려지면 내용이 차는 대로 맞추고, 사용자가 먼저 움직이면 그만둔다
    const late = want > el.scrollTop + 1 ? new MutationObserver(() => {
      el.scrollTop = want
      if (el.scrollTop + 1 >= want) late?.disconnect()
    }) : null
    late?.observe(el, { childList: true, subtree: true })
    const stop = () => late?.disconnect()
    const save = () => tops.set(key, el.scrollTop)
    el.addEventListener('scroll', save, { passive: true })
    el.addEventListener('pointerdown', stop)
    el.addEventListener('wheel', stop, { passive: true })
    return () => {
      stop()
      el.removeEventListener('scroll', save)
      el.removeEventListener('pointerdown', stop)
      el.removeEventListener('wheel', stop)
    }
  }, [key, pop])
  return ref
}

type Right = { label: string; onClick: () => void; test?: string; icon?: ReactNode }

export function Screen({
  title,
  back,
  right,
  wide,
  children,
  hideHeader,
  footer,
}: {
  title?: string
  back?: string
  right?: Right
  wide?: boolean
  children: ReactNode
  hideHeader?: boolean
  // 스크롤되지 않고 화면 아래에 붙는 영역 (채팅 입력 칸)
  footer?: ReactNode
}) {
  const { desk, tablet } = useViewport()
  const goBack = useBack(back ?? '/')
  const scroller = useScrollMemory()
  const width = wide ? 1120 : 720
  const side = desk ? `max(32px, calc((100% - ${width}px) / 2))` : tablet ? 'max(0px, calc((100% - 760px) / 2))' : '0px'
  const pad = desk ? `20px ${side} 40px` : `0 ${side}`
  const showHeader = !hideHeader && !!(title || right)
  // 뒤로 가기가 없는 화면(탭의 첫 화면)은 왼쪽에 큰 제목을 둔다
  const root = !back
  // 브라우저 탭과 화면 읽기 기능이 어느 화면인지 알 수 있게 한다
  useEffect(() => {
    document.title = title ? `${title} · VILLAIN ERA` : 'VILLAIN ERA'
    return () => {
      document.title = 'VILLAIN ERA'
    }
  }, [title])
  return (
    <>
      {showHeader && (
        <div className={`hdr${root ? ' root' : ''}`} style={{ '--side': side } as CSSProperties}>
          {!root && (
            <button type="button" className="hdr-back" aria-label="뒤로" onClick={goBack}>
              <ChevronLeft size={24} />
            </button>
          )}
          <h1 className="hdr-title ellipsis">{title}</h1>
          {right ? (
            <button type="button" className="hdr-right" data-test={right.test} onClick={right.onClick}>
              {right.icon}
              {right.label}
            </button>
          ) : (
            <span />
          )}
        </div>
      )}
      <div ref={scroller} className="scroller" style={{ padding: pad }}>
        {children}
      </div>
      {footer && (
        <div className="screen-foot" style={{ padding: `0 ${side}` }}>
          {footer}
        </div>
      )}
    </>
  )
}
