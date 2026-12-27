// 프로토타입의 반복 UI 조각 (세그먼트·칩·토글·스테퍼·시트·페어링 카드 등)
import { cloneElement, isValidElement, useEffect, useEffectEvent, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Minus, Plus, X } from 'lucide-react'
import { holds, useGuard } from '../app/guard'
import { useViewport } from '../app/layout'
import type { PairInfo } from '../lib/lineage'
import { errMsg } from '../lib/supabase'

export function Seg<T extends string | number>({
  items,
  value,
  onChange,
  height,
  testId,
  label,
}: {
  items: readonly (readonly [T, string])[]
  value: T
  onChange: (v: T) => void
  height?: number
  testId?: string
  // 화면 읽기 기능이 읽는 묶음 이름
  label?: string
}) {
  return (
    <div className="seg" data-test={testId} role="group" aria-label={label}>
      {items.map(([k, label]) => (
        <button
          type="button"
          key={String(k)}
          className={`seg-item${value === k ? ' on' : ''}`}
          aria-pressed={value === k}
          style={{ height }}
          onClick={() => onChange(k)}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

export function Chips<T extends string | number>({
  items,
  value,
  onChange,
  wrap,
  small,
  style,
  label,
  testId,
}: {
  items: readonly (readonly [T, string])[]
  value: T | T[]
  onChange: (v: T) => void
  wrap?: boolean
  small?: boolean
  style?: CSSProperties
  label?: string
  testId?: string
}) {
  const on = (k: T) => (Array.isArray(value) ? value.includes(k) : value === k)
  return (
    <div className={`chips no-scrollbar${wrap ? ' wrap' : ''}`} style={style} data-test={testId} role="group" aria-label={label}>
      {items.map(([k, label]) => (
        <button
          type="button"
          key={String(k)}
          className={`chip${small ? ' sm' : ''}${on(k) ? ' on' : ''}`}
          aria-pressed={on(k)}
          onClick={() => onChange(k)}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

export function Toggle({ on, onClick, busy, label }: { on: boolean; onClick: () => void; busy?: boolean; label?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      className={`toggle${on ? ' on' : ''}${busy ? ' busy' : ''}`}
      onClick={busy ? undefined : onClick}
    />
  )
}

export function Stepper({
  value,
  onDec,
  onInc,
  warn,
}: {
  value: number
  onDec: () => void
  onInc: () => void
  warn?: boolean
}) {
  return (
    <div className={`stepper${warn ? ' warn' : ''}`}>
      <button type="button" onClick={onDec} aria-label="줄이기">
        <Minus size={18} />
      </button>
      <output className="val">{value}</output>
      <button type="button" onClick={onInc} aria-label="늘리기">
        <Plus size={18} />
      </button>
    </div>
  )
}

// 입력 칸과 이름표. 칸이 하나면 이름표를 눌러도 그 칸으로 가고, 여러 개를 묶은 칸이면 묶음 이름으로 읽힌다
export function Field({
  label,
  req,
  children,
  hint,
  error,
}: {
  label: ReactNode
  req?: boolean
  children: ReactNode
  hint?: ReactNode
  // 저장을 눌렀을 때 이 칸에 적을 까닭 (칸 아래에 보인다)
  error?: ReactNode
}) {
  const id = useId()
  const one =
    isValidElement<{ id?: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string }>(children) &&
    ['input', 'select', 'textarea'].includes(String(children.type))
  const text = (
    <>
      {label}
      {req && <span className="req"> *</span>}
    </>
  )
  const note = error ? (
    <div className="field-err" id={`${id}-e`} role="alert">
      {error}
    </div>
  ) : (
    hint
  )
  if (!one) {
    return (
      <div role="group" aria-labelledby={id} aria-describedby={error ? `${id}-e` : undefined}>
        <div className="label" id={id}>
          {text}
        </div>
        {children}
        {note}
      </div>
    )
  }
  return (
    <div>
      <label className="label" htmlFor={children.props.id ?? id}>
        {text}
      </label>
      {cloneElement(children, {
        id: children.props.id ?? id,
        ...(error ? { 'aria-invalid': true, 'aria-describedby': `${id}-e` } : null),
      })}
      {note}
    </div>
  )
}

// 페어링 판정: 근친계수와 까닭
export function PairCard({ pi, showCommon = true }: { pi: PairInfo; showCommon?: boolean }) {
  const tone = { 차단: 'no', 주의: 'warn', 가능: 'blue' }[pi.verdict]
  return (
    <div className={`pair-card ${tone}`}>
      <div className="pair-h">
        <b>COI {pi.txt}</b>
        <span className={`tag ${tone}`}>{pi.verdict}</span>
      </div>
      <div className="pair-m">{pi.msg}</div>
      <div className="meta">
        {pi.rel}
        {showCommon && ` · 가까운 공통 조상: ${pi.common}`}
      </div>
    </div>
  )
}

// 고른 사진 한 칸 (오른쪽 위에 빼기 버튼)
export function PicItem({ src, label, onRemove, children }: { src?: string; label: string; onRemove: () => void; children?: ReactNode }) {
  return (
    <span className="pic l">
      {src && <img src={src} alt="" className="cover" />}
      {children}
      <button type="button" className="pic-x" aria-label={label} onClick={onRemove}>
        <span>
          <X size={16} />
        </span>
      </button>
    </span>
  )
}

// 사진·동영상 더하기 칸
export function PicAdd({
  label,
  icon,
  accept = 'image/*',
  multiple,
  disabled,
  onPick,
  testId,
}: {
  label: string
  icon: ReactNode
  accept?: string
  multiple?: boolean
  disabled?: boolean
  onPick: (files: FileList | null) => void
  testId?: string
}) {
  return (
    <label className="pic l pic-add" data-test={testId}>
      {icon}
      {label}
      <input type="file" accept={accept} multiple={multiple} disabled={disabled} onChange={(e) => (onPick(e.target.files), (e.target.value = ''))} />
    </label>
  )
}

export function Avatar({ name, url, size }: { name: string; url?: string | null; size: number }) {
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}>
      {url ? <img src={url} alt="" className="cover" /> : name.slice(0, 1)}
    </span>
  )
}

// 창이 열려 있는 동안 뒤 화면과 아래 창은 누르거나 읽을 수 없게 한다
const sheets: HTMLElement[] = []
function syncInert() {
  const root = document.getElementById('root')
  if (root) root.inert = sheets.length > 0
  sheets.forEach((el, i) => {
    el.inert = i < sheets.length - 1
  })
}

// 안드로이드 뒤로 버튼 (아직 타입 정의에 없는 브라우저 기능)
type Watcher = { onclose: (() => void) | null; destroy: () => void }
const newWatcher = (): Watcher | null => {
  const C = (window as unknown as { CloseWatcher?: new () => Watcher }).CloseWatcher
  return C && /Android/.test(navigator.userAgent) ? new C() : null
}

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const { desk } = useViewport()
  const box = useRef<HTMLDivElement>(null)
  // 무언가 적었으면 창 밖을 건드리거나 뒤로 가도 바로 닫지 않고 한 번 묻는다 (X 버튼은 바로 닫는다)
  const typed = useRef(false)
  const [ask, setAsk] = useState(false)
  // 묻기를 닫으면 쓰던 칸으로 돌아간다
  const field = useRef<HTMLElement | null>(null)
  useEffect(() => {
    if (!ask) field.current?.focus({ preventScroll: true })
  }, [ask])
  const tryClose = () => {
    if (ask) setAsk(false)
    else if (typed.current) setAsk(true)
    else onClose()
  }
  const onTryClose = useEffectEvent(tryClose)
  const onHold = useEffectEvent(() => {
    if (typed.current) setAsk(true)
    return typed.current
  })
  useGuard(
    (action) => action === 'POP',
    (_go, stay) => {
      stay()
      tryClose()
    },
  )
  useEffect(() => {
    const el = box.current!
    const before = document.activeElement as HTMLElement | null
    sheets.push(el)
    syncInert()
    el.focus({ preventScroll: true })
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && sheets[sheets.length - 1] === el) onTryClose()
    }
    window.addEventListener('keydown', onKey)
    const hold = () => onHold()
    holds.push(hold)
    return () => {
      holds.splice(holds.indexOf(hold), 1)
      window.removeEventListener('keydown', onKey)
      sheets.splice(sheets.indexOf(el), 1)
      syncInert()
      before?.focus({ preventScroll: true })
    }
  }, [])
  // 묻는 동안에도 뒤로 버튼이 먹도록, 묻기가 켜지고 꺼질 때마다 새로 건다
  useEffect(() => {
    const w = newWatcher()
    if (w) w.onclose = () => onTryClose()
    return () => w?.destroy()
  }, [ask])
  return createPortal(
    <>
      <div className="sheet-backdrop" onClick={() => (typed.current ? setAsk(true) : onClose())} />
      <div
        ref={box}
        className={`sheet${desk ? ' desk' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        data-test="sheet"
        onInput={() => {
          typed.current = true
        }}
        onFocus={(e) => {
          if (!e.target.closest('.sheet-ask')) field.current = e.target
        }}
      >
        <div className="sheet-handle" />
        <div className="sheet-head">
          <span className="h-title">{title}</span>
          <button type="button" className="icon-btn" aria-label="닫기" data-test="sheet-close" onClick={onClose}>
            <X size={22} />
          </button>
        </div>
        {children}
        {ask && (
          <div className="sheet-ask" role="alertdialog" aria-label="쓰던 내용이 저장되지 않았어요" data-test="sheet-ask">
            <div className="sheet-ask-t">쓰던 내용이 저장되지 않았어요</div>
            <div className="btn-row">
              <button type="button" className="btn btn-outline" autoFocus onClick={() => setAsk(false)}>
                계속 쓰기
              </button>
              <button type="button" className="btn btn-danger on" onClick={onClose}>
                저장 안 하고 닫기
              </button>
            </div>
          </div>
        )}
      </div>
    </>,
    document.body,
  )
}

export function Spinner({ center }: { center?: boolean }) {
  return center ? (
    <div style={{ display: 'flex', justifyContent: 'center', padding: 40 }}>
      <div className="spinner" />
    </div>
  ) : (
    <div className="spinner" />
  )
}

export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div className="empty-card err-box">
      <div className="row-t">불러오지 못했어요</div>
      <div className="hint">{errMsg(error, '잠시 후 다시 시도해 주세요')}</div>
      {onRetry && (
        <button type="button" className="btn btn-outline btn-sm" onClick={onRetry}>
          다시 시도
        </button>
      )}
    </div>
  )
}

// 추이만 보는 작은 그래프: 옅은 면과 선, 끝점
export function Sparkline({ pts, height = 48 }: { pts: number[]; height?: number }) {
  if (!pts.length) return null
  const mx = Math.max(...pts)
  const mn = Math.min(...pts)
  const r = mx - mn || 1
  const y = (g: number) => 90 - ((g - mn) / r) * 78
  const line = pts.map((g, i) => `${(pts.length > 1 ? (i / (pts.length - 1)) * 100 : 100).toFixed(1)},${y(g).toFixed(1)}`).join(' ')
  return (
    <span className="spark" style={{ height }}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {pts.length > 1 && <polygon points={`0,100 ${line} 100,100`} fill="var(--blue-soft)" />}
        <polyline points={line} fill="none" stroke="var(--blue)" strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      </svg>
      <i style={{ top: `${y(pts[pts.length - 1])}%` }} />
    </span>
  )
}

export function QrGrid({ cells, n, size }: { cells: boolean[]; n: number; size: number }) {
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: `repeat(${n}, 1fr)`,
        width: size,
        height: size,
        flex: 'none',
      }}
    >
      {cells.map((on, i) => (
        <span key={i} style={{ background: on ? '#16181D' : 'transparent' }} />
      ))}
    </div>
  )
}
