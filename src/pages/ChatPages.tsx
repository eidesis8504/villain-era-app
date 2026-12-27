// 채팅 화면: 대화 목록(/chat), 1:1 대화(/chat/:id), 운영자 문의(/inquiry),
// 운영자용 문의 답변(/admin/inquiry/:id)·신고된 대화 보기(/admin/chat/:id)와 함께 쓰는 대화 틀(ChatThread)
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { ChevronRight } from 'lucide-react'
import { badgeOf, displayName, useAuth, useMe } from '../app/auth'
import { useViewport } from '../app/layout'
import { Screen } from '../app/Screen'
import { useUI } from '../app/ui'
import { markRoomRead, peerOf, readMessages, sendMessage, useMessages, useRoom, useRooms, useSupportRoomId } from '../data/chat'
import { badgeColor } from '../data/community'
import { useRefresh } from '../data/keeper'
import { NOT_A_PARTY } from '../lib/adopt'
import { canSend, CHAT_MAX, CHAT_SAFETY, isUnread, mergeMessage, MESSAGE_PAGE, previewText, restAfter, type ChatMessage } from '../lib/chat'
import { relTime } from '../lib/date'
import { errMsg } from '../lib/supabase'
import { ErrorBox, Spinner } from '../ui/kit'
import { MessageList, RoomItem } from './ChatViews'
import { NotFound } from './InfoPages'
import { ContentMenu } from './ReportSheet'

const NONE: ChatMessage[] = []

// 대화 하나의 화면 틀: 위쪽 안내, 메시지, 입력 칸.
// 방이 바뀌면 쓰던 글과 읽음 표시가 섞이지 않게 key={roomId}로 쓴다.
export function ChatThread({
  roomId,
  title,
  back,
  right,
  top,
  isMine,
  label,
  readOnly,
  placeholder = '메시지를 입력하세요',
}: {
  roomId: string
  title: string
  back: string
  right?: { label: string; onClick: () => void; test?: string }
  top?: ReactNode
  isMine: (senderId: string) => boolean
  label?: (senderId: string) => string
  // 읽기만 (운영자가 신고된 대화를 볼 때)
  readOnly?: boolean
  placeholder?: string
}) {
  const nav = useNavigate()
  const ui = useUI()
  const qc = useQueryClient()
  const refresh = useRefresh()
  const { uid } = useAuth()
  const { desk } = useViewport()
  const q = useMessages(roomId)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const endRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const marked = useRef(0)
  const list = q.data ?? NONE
  const firstId = list[0]?.id ?? 0
  const last = list[list.length - 1]
  const lastId = last?.id ?? 0
  // 상대가 보낸 마지막 메시지의 번호
  const lastOther = list.findLast((m) => !isMine(m.sender_id))?.id ?? 0

  // 맨 아래를 보고 있는지. 예전 메시지를 읽는 중이면 새 메시지가 와도 끌어내리지 않고 버튼(fresh)으로 알린다
  const atEnd = useRef(true)
  const [fresh, setFresh] = useState(false)
  const scroller = () => endRef.current?.closest<HTMLElement>('.scroller') ?? null
  const toEnd = () => {
    atEnd.current = true
    setFresh(false)
    endRef.current?.scrollIntoView({ block: 'end' })
  }
  useEffect(() => {
    const el = endRef.current?.closest<HTMLElement>('.scroller')
    if (!el) return
    const onScroll = () => {
      atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
      if (atEnd.current) setFresh(false)
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => el.removeEventListener('scroll', onScroll)
  }, [])
  const opened = useRef(false)
  const onLast = useEffectEvent(() => {
    if (!last) return
    const first = !opened.current
    opened.current = true
    if (first || atEnd.current || (!readOnly && isMine(last.sender_id))) toEnd()
    else setFresh(true)
  })
  useEffect(() => onLast(), [lastId])

  // 이전 메시지 이어 읽기. 위에 붙어도 보던 자리가 그대로 있게 아래쪽부터의 거리를 맞춘다
  const [older, setOlder] = useState(false)
  // 대화의 첫 메시지 번호 (끝까지 읽었을 때만 안다)
  const [startId, setStartId] = useState(0)
  const fromEnd = useRef<number | null>(null)
  const loadOlder = async () => {
    if (older) return
    setOlder(true)
    try {
      const page = await readMessages(roomId, firstId)
      if (page.length < MESSAGE_PAGE) setStartId(page[0]?.id ?? firstId)
      if (page.length) {
        const el = scroller()
        fromEnd.current = el && el.scrollHeight - el.scrollTop
        qc.setQueryData<ChatMessage[]>(['chat-messages', roomId], (old) => (old?.[0]?.id === firstId ? [...page, ...old] : old))
      }
    } catch (e) {
      ui.toast(errMsg(e, '이전 메시지를 불러오지 못했어요'), 'warn')
    }
    setOlder(false)
  }
  useLayoutEffect(() => {
    const el = endRef.current?.closest<HTMLElement>('.scroller')
    if (el && fromEnd.current !== null) el.scrollTop = el.scrollHeight - fromEnd.current
    fromEnd.current = null
  }, [firstId])

  // 상대의 새 메시지를 화면에서 봤으면 읽음 처리 (화면이 가려져 있었거나 위쪽을 읽고 있었으면 다시 보일 때)
  useEffect(() => {
    if (readOnly || !lastOther) return
    const mark = () => {
      if (document.visibilityState !== 'visible' || !atEnd.current || marked.current >= lastOther) return
      marked.current = lastOther
      markRoomRead(roomId).then(
        () => refresh('chat-rooms', 'chat-support-rooms', 'chat-support-mine', 'chat-room'),
        () => {
          marked.current = 0
        },
      )
    }
    mark()
    document.addEventListener('visibilitychange', mark)
    return () => document.removeEventListener('visibilitychange', mark)
  }, [readOnly, lastOther, roomId, refresh, fresh])

  // 실패로 끝났지만 서버에는 들어갔을 수 있는 글(응답만 끊긴 경우). 목록에서 보이면 보낸 것으로 친다
  const lost = useRef<{ text: string; after: number } | null>(null)
  const landed = (ms: ChatMessage[] | undefined) => {
    const l = lost.current
    if (!l || !ms?.some((m) => m.id > l.after && m.sender_id === uid && m.body.trim() === l.text.trim())) return false
    lost.current = null
    setText((t) => restAfter(t, l.text))
    return true
  }
  const onList = useEffectEvent(() => landed(list))
  useEffect(() => void onList(), [list])

  // 내용에 맞춰 높이를 늘린다 (가장 큰 높이는 CSS가 정한다)
  useLayoutEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = text ? `${el.scrollHeight + 2}px` : ''
  }, [text])

  const send = async () => {
    if (busy || !canSend(text)) return
    setBusy(true)
    const sent = text
    try {
      // 같은 글을 다시 보낼 때는 앞서 보낸 것이 이미 들어갔는지 먼저 본다
      if (lost.current?.text === sent && landed((await q.refetch()).data)) return
      const m = await sendMessage(roomId, sent)
      lost.current = null
      if (q.data) qc.setQueryData<ChatMessage[]>(['chat-messages', roomId], (old) => old && mergeMessage(old, m))
      else void q.refetch()
      // 보내는 동안 이어 쓴 글은 남긴다
      setText((t) => restAfter(t, sent))
      void refresh('chat-rooms', 'chat-support-rooms')
    } catch (e) {
      if (q.data) {
        lost.current = { text: sent, after: lastId }
        void q.refetch().then((r) => landed(r.data))
      }
      ui.toast(errMsg(e, '메시지를 보내지 못했어요'), 'warn')
    } finally {
      setBusy(false)
    }
  }

  const composer = (
    <div className="chat-compose">
      <textarea
        ref={inputRef}
        className="input chat-input"
        data-test="chat-input"
        rows={1}
        value={text}
        maxLength={CHAT_MAX}
        placeholder={placeholder}
        aria-label="메시지"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          // PC에서는 Enter로 보내고 Shift+Enter로 줄을 바꾼다 (휴대폰에서는 보내기 버튼)
          if (desk && e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            void send()
          }
        }}
      />
      <button
        type="button"
        data-test="chat-send"
        className={`btn btn-primary${canSend(text) ? '' : ' off'}`}
        style={{ width: 64, height: 46, padding: 0, fontSize: 14, flex: 'none' }}
        onClick={send}
        disabled={busy}
      >
        보내기
      </button>
    </div>
  )

  const footer = (
    <>
      {fresh && (
        <button type="button" data-test="chat-fresh" className="btn btn-plain btn-sm" style={{ width: '100%' }} onClick={toEnd}>
          새 메시지 보기
        </button>
      )}
      {!readOnly && composer}
    </>
  )

  return (
    <Screen title={title} back={back} right={right} footer={readOnly && !fresh ? undefined : footer}>
      <div className="chat-page">
        {top}
        {list.length >= MESSAGE_PAGE && firstId !== startId && (
          <button type="button" data-test="chat-older" className="btn btn-plain btn-sm" onClick={loadOlder} disabled={older}>
            {older ? '불러오는 중…' : '이전 메시지 보기'}
          </button>
        )}
        {q.isPending && <Spinner center />}
        {q.error && !q.data && <ErrorBox error={q.error} onRetry={() => q.refetch()} />}
        {q.data && <MessageList messages={list} isMine={isMine} origin={window.location.origin} onPath={(p) => nav(p)} label={label} />}
        <div ref={endRef} />
      </div>
    </Screen>
  )
}

export function ChatListPage() {
  const { uid } = useMe()
  const nav = useNavigate()
  const q = useRooms()
  const rooms = q.data ?? []
  return (
    <Screen title="채팅">
      <div className="page" style={{ gap: 0 }}>
        {q.isPending && <Spinner center />}
        {q.error && !q.data && <ErrorBox error={q.error} onRetry={() => q.refetch()} />}
        {q.data && !rooms.length && (
          <div className="empty" data-test="chat-none" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, paddingTop: 56 }}>
            <div style={{ fontSize: 17, fontWeight: 600, color: 'var(--ink)' }}>아직 대화가 없어요</div>
            <div style={{ lineHeight: 1.6, maxWidth: 280 }}>분양·홍보 글의 ‘채팅으로 문의’나 글·댓글의 메뉴에서 대화를 시작할 수 있어요</div>
            <button type="button" className="btn btn-primary btn-sm" style={{ marginTop: 10 }} onClick={() => nav('/community')}>
              커뮤니티 보기
            </button>
          </div>
        )}
        {rooms.length > 0 && (
          <div className="rows" data-test="chat-rooms">
            {rooms.map((r) => {
              const p = peerOf(r, uid)
              const badge = badgeOf(p)
              return (
                <RoomItem
                  key={r.id}
                  name={displayName(p)}
                  badge={badge}
                  badgeBg={badgeColor(badge)}
                  hz={p && p.role !== 'admin' ? p.hz : null}
                  avatarUrl={p?.avatar_url}
                  note={r.post?.title}
                  preview={previewText(r)}
                  time={r.last_message_at ? relTime(r.last_message_at) : ''}
                  unread={isUnread(r, uid)}
                  onClick={() => nav(`/chat/${r.id}`)}
                />
              )
            })}
          </div>
        )}
        <div className="hint" style={{ marginTop: 16 }}>
          운영자에게 문의하려면 전체 › 도움말·문의
        </div>
      </div>
    </Screen>
  )
}

export function ChatRoomPage() {
  const { id = '' } = useParams()
  const { uid } = useMe()
  const nav = useNavigate()
  const q = useRoom(id)
  const [menu, setMenu] = useState(false)

  // 불러오지 못한 것(오류)과 없는 대화(null)를 나누고, 뒤에서 다시 읽다 실패한 것은 쓰던 글이 남게 그대로 둔다
  if (q.isPending) return <Screen title="채팅" back="/chat"><Spinner center /></Screen>
  if (q.error && !q.data) return <Screen title="채팅" back="/chat"><ErrorBox error={q.error} onRetry={() => q.refetch()} /></Screen>
  const r = q.data
  const peer = r ? peerOf(r, uid) : null
  // 내 1:1 대화만 여기서 연다 (운영자 문의와 신고된 대화는 각자의 화면에서)
  if (!r || !peer || r.kind !== 'dm' || (r.user_a !== uid && r.user_b !== uid)) {
    return (
      <Screen title="채팅" back="/chat">
        <div className="empty" data-test="chat-missing" style={{ padding: '30px 18px', lineHeight: 1.6 }}>
          없는 대화예요 · 상대가 계정을 지웠거나 내가 차단한 회원일 수 있어요
        </div>
      </Screen>
    )
  }
  const name = displayName(peer)
  return (
    <>
      <ChatThread
        key={r.id}
        roomId={r.id}
        title={name}
        back="/chat"
        right={{ label: '메뉴', onClick: () => setMenu(true), test: 'chat-menu' }}
        isMine={(s) => s === uid}
        top={
          <>
            {r.post && (
              <Link to={`/community/${r.post.id}`} className="chat-post" data-test="chat-post">
                <span className="tag">글</span>
                <span className="ellipsis" style={{ flex: 1, minWidth: 0 }}>
                  {r.post.title}
                </span>
                <ChevronRight size={16} className="chev" />
              </Link>
            )}
            <div className="hint chat-safety" data-test="chat-safety">
              {CHAT_SAFETY} {NOT_A_PARTY}
            </div>
          </>
        }
      />
      {menu && (
        <ContentMenu
          target={{ kind: 'chat', id: r.id, authorId: peer.id, authorName: name }}
          mine={false}
          canDelete={false}
          onBlocked={() => nav('/chat', { replace: true })}
          onClose={() => setMenu(false)}
        />
      )}
    </>
  )
}

// 운영자 문의: 전체 › 도움말·문의. 회원마다 운영자와의 대화가 하나 있다
export function InquiryPage() {
  const { uid } = useMe()
  const q = useSupportRoomId()
  if (q.isPending) return <Screen title="도움말·문의" back="/more"><Spinner center /></Screen>
  if (!q.data) return <Screen title="도움말·문의" back="/more"><ErrorBox error={q.error} onRetry={() => q.refetch()} /></Screen>
  return (
    <ChatThread
      key={q.data}
      roomId={q.data}
      title="도움말·문의"
      back="/more"
      isMine={(s) => s === uid}
      label={(s) => (s === uid ? '' : '운영자')}
      placeholder="운영자에게 문의할 내용을 적어 주세요"
      top={
        <>
          <Link to="/support" className="chat-post" data-test="inquiry-help">
            <span className="tag">도움말</span>
            <span style={{ flex: 1 }}>자주 묻는 질문 먼저 보기</span>
            <ChevronRight size={16} className="chev" />
          </Link>
          <div className="hint chat-safety" data-test="inquiry-note">
            운영자에게 보내는 1:1 문의예요. 답변이 오면 알림으로 알려 드려요.
          </div>
        </>
      }
    />
  )
}

// 운영자: 문의에 답하기
export function AdminInquiryPage() {
  const { id = '' } = useParams()
  const { isAdmin } = useAuth()
  const q = useRoom(isAdmin ? id : undefined)
  const back = '/admin?tab=inquiry'
  if (!isAdmin) return <NotFound />
  if (q.isPending) return <Screen title="문의" back={back}><Spinner center /></Screen>
  if (q.error && !q.data) return <Screen title="문의" back={back}><ErrorBox error={q.error} onRetry={() => q.refetch()} /></Screen>
  const r = q.data
  if (!r || r.kind !== 'support') return <Screen title="문의" back={back}><div className="empty">없는 문의예요</div></Screen>
  const member = displayName(r.a)
  return (
    <ChatThread
      key={r.id}
      roomId={r.id}
      title={`문의 · ${member}`}
      back={back}
      // 회원의 글은 왼쪽, 운영자(누구든)의 답은 오른쪽
      isMine={(s) => s !== r.user_a}
      label={(s) => (s === r.user_a ? member : '')}
      placeholder="답변을 적어 주세요"
    />
  )
}

// 운영자: 신고된 1:1 대화 보기 (읽기만. 신고가 열려 있는 동안만 서버가 보여 준다)
export function AdminChatPage() {
  const { id = '' } = useParams()
  const [params] = useSearchParams()
  const { isAdmin } = useAuth()
  const q = useRoom(isAdmin ? id : undefined)
  const back = '/admin?tab=reports'
  if (!isAdmin) return <NotFound />
  if (q.isPending) return <Screen title="신고된 대화" back={back}><Spinner center /></Screen>
  if (q.error && !q.data) return <Screen title="신고된 대화" back={back}><ErrorBox error={q.error} onRetry={() => q.refetch()} /></Screen>
  const r = q.data
  if (!r || r.kind !== 'dm') {
    return (
      <Screen title="신고된 대화" back={back}>
        <div className="empty" style={{ padding: '30px 18px', lineHeight: 1.6 }}>
          볼 수 없는 대화예요 · 신고가 이미 처리됐거나 없는 대화예요
        </div>
      </Screen>
    )
  }
  // 신고된 회원의 글은 왼쪽, 신고한 회원의 글은 오른쪽
  const reported = params.get('user')
  const name = (s: string) => `${displayName(s === r.user_a ? r.a : r.b)}${s === reported ? ' · 신고된 회원' : ''}`
  return (
    <ChatThread
      key={r.id}
      roomId={r.id}
      title="신고된 대화"
      back={back}
      readOnly
      isMine={(s) => !!reported && s !== reported}
      label={name}
      top={
        <div className="hint chat-safety" data-test="admin-chat-note">
          신고가 열려 있는 동안만 볼 수 있어요. 검증 현황 › 신고에서 기각하거나 이용 제한으로 처리하면 다시 볼 수 없어요.
        </div>
      }
    />
  )
}
