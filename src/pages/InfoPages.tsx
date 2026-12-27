import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { ArrowLeftRight, Bell, ChevronRight, Egg, HeartPulse, ListChecks, Megaphone, MessageCircle, MessageSquare, SquarePen, Utensils, Weight, type LucideIcon } from 'lucide-react'
import { useAuth } from '../app/auth'
import { Screen } from '../app/Screen'
import { useUI } from '../app/ui'
import { useNotices, useNotifications, KIND_LABEL } from '../data/community'
import { useRefresh } from '../data/keeper'
import { isoDay, relTime, yd } from '../lib/date'
import { seeNotice } from '../lib/notice'
import { errMsg, supabase } from '../lib/supabase'
import { ErrorBox, Field, Sheet, Spinner } from '../ui/kit'

function NoticeSheet({ onClose }: { onClose: () => void }) {
  const ui = useUI()
  const refresh = useRefresh()
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async () => {
    if (busy) return
    if ([...title.trim()].length < 2) return ui.toast('제목을 2자 이상 입력해 주세요', 'warn')
    setBusy(true)
    const { error } = await supabase.from('notices').insert({ title: title.trim(), body: body.trim() })
    setBusy(false)
    if (error) return ui.toast(errMsg(error, '공지를 등록하지 못했어요'), 'warn')
    await refresh('notices')
    ui.toast('공지를 등록했어요 · 회원 알림함에 전달돼요')
    onClose()
  }
  return (
    <Sheet title="공지 작성" onClose={onClose}>
      <div className="stack">
        <Field label="제목">
          <input className="input" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} aria-label="공지 제목" placeholder="2자 이상" />
        </Field>
        <Field label="내용">
          <textarea className="input" rows={7} value={body} maxLength={5000} onChange={(e) => setBody(e.target.value)} aria-label="공지 내용" />
        </Field>
        <button type="button" className="btn btn-primary" onClick={save} disabled={busy}>
          {busy ? '등록 중…' : '공지 등록'}
        </button>
      </div>
    </Sheet>
  )
}

export function NoticesPage() {
  const { isAdmin } = useAuth()
  const ui = useUI()
  const refresh = useRefresh()
  const q = useNotices()
  const [sheet, setSheet] = useState(false)
  const [cfm, setCfm] = useState('')

  const del = async (id: string) => {
    if (cfm !== id) return setCfm(id)
    const { error } = await supabase.from('notices').delete().eq('id', id)
    setCfm('')
    if (error) return ui.toast(errMsg(error, '삭제하지 못했어요'), 'warn')
    await refresh('notices')
    ui.toast('공지를 삭제했어요')
  }

  // 여기서 본 공지는 홈에 다시 띄우지 않는다
  const newest = q.data?.[0]?.id
  useEffect(() => {
    if (newest) seeNotice(newest)
  }, [newest])

  return (
    <Screen title="공지사항" back="/more" right={isAdmin ? { label: '작성', icon: <SquarePen size={18} />, onClick: () => setSheet(true) } : undefined}>
      <div className="page">
        {q.isPending && <Spinner center />}
        {q.error && !q.data && <ErrorBox error={q.error} onRetry={() => q.refetch()} />}
        {q.data && !q.data.length && <div className="empty">아직 공지가 없어요</div>}
        {(q.data ?? []).map((n) => (
          <article key={n.id} className="card card-pad">
            <div className="sec-h">
              <span className="meta">{yd(isoDay(n.created_at))}</span>
              {isAdmin && (
                <button type="button" className="lnk warn" onClick={() => del(n.id)}>
                  {cfm === n.id ? '한 번 더 누르면 삭제' : '삭제'}
                </button>
              )}
            </div>
            <h2 className="post-t">{n.title}</h2>
            {n.body && <div className="pd-b">{n.body}</div>}
          </article>
        ))}
      </div>
      {sheet && <NoticeSheet onClose={() => setSheet(false)} />}
    </Screen>
  )
}

export function AlertsPage() {
  const nav = useNavigate()
  const { uid } = useAuth()
  const refresh = useRefresh()
  const q = useNotifications()
  const marked = useRef(0)

  // 알림 화면에 보인 알림은 모두 읽음 처리한다. 열어 둔 동안 새로 온 것도, 실패했으면 다음에 다시 읽을 때 한 번 더
  const top = q.data?.find((n) => !n.read_at)?.id ?? 0
  useEffect(() => {
    if (top <= marked.current) return
    marked.current = top
    supabase
      .from('notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('user_id', uid!)
      .is('read_at', null)
      .lte('id', top)
      .then(({ error }) => {
        if (error) marked.current = 0
        else void refresh('notifications')
      })
  }, [top, q.dataUpdatedAt, uid, refresh])

  return (
    <Screen title="알림" back="/">
      <div className="page">
        {q.isPending && <Spinner center />}
        {q.error && !q.data && <ErrorBox error={q.error} onRetry={() => q.refetch()} />}
        {q.data && !q.data.length && (
          <div className="empty-card">
            <div className="row-t">아직 알림이 없어요</div>
            <div className="hint">할 일, 댓글, 채팅, 공지 소식이 여기에 모여요</div>
          </div>
        )}
        {!!q.data?.length && (
          <div className="rows">
            {q.data.map((n) => {
              const Icon = ICON[n.kind] ?? Bell
              const care = n.kind === 'feeding' || n.kind === 'health'
              const label = KIND_LABEL[n.kind] ?? '알림'
              const inside = (
                <>
                  <span className={`log-i${care ? ' warn' : ''}`}>
                    <Icon size={18} />
                  </span>
                  <span className="grow">
                    <span className="al-h">
                      <span>{label}</span>
                      <span>{relTime(n.created_at)}</span>
                      {!n.read_at && <span className="chat-dot" role="img" aria-label="새 알림" />}
                    </span>
                    {/* 제목이 종류와 같은 알림('공지')은 내용을 제목으로 쓴다 */}
                    <span className="row-t">{n.title === label && n.body ? n.body : n.title}</span>
                    {n.title !== label && n.body && <span className="row-x">{n.body}</span>}
                  </span>
                  {n.link && <ChevronRight size={18} className="chev" />}
                </>
              )
              return n.link ? (
                <button type="button" key={n.id} className="row top" onClick={() => nav(n.link!)}>
                  {inside}
                </button>
              ) : (
                <div key={n.id} className="row top">
                  {inside}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </Screen>
  )
}

const ICON: Record<string, LucideIcon> = {
  todo: ListChecks,
  weight: Weight,
  feeding: Utensils,
  health: HeartPulse,
  hatch: Egg,
  comment: MessageSquare,
  notice: Megaphone,
  transfer: ArrowLeftRight,
  chat: MessageCircle,
}

export function NotFound() {
  const nav = useNavigate()
  return (
    <Screen title="페이지 없음" back="/">
      <div className="page">
        <div className="empty-card">
          <div className="row-t">없는 화면이에요</div>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => nav('/', { replace: true })}>
            홈으로
          </button>
        </div>
      </div>
    </Screen>
  )
}
