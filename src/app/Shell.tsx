import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import { ArrowDownToLine, Bell, ChartNoAxesColumn, Egg, House, LayoutGrid, ListChecks, Megaphone, MessageCircle, MessagesSquare, Network, PawPrint, Plus, ScanLine, Utensils, Weight } from 'lucide-react'
import { useChatUnread } from '../data/chat'
import { useNotifications } from '../data/community'
import { useChecks, useKeeper, useRefresh, useTodos } from '../data/keeper'
import { gap } from '../lib/date'
import { supabase } from '../lib/supabase'
import { todosOn } from '../lib/todo'
import { trackOpen, trackView } from '../lib/track'
import { Avatar } from '../ui/kit'
import { displayName, useAuth } from './auth'
import { useViewport } from './layout'
import { isThread, navRoot, type NavRoot } from './nav'
import { QuickAddSheet } from './QuickAdd'
import { useToday } from './useToday'
import { useUI } from './ui'

const NONE: never[] = []

function useSideCounts() {
  const k = useKeeper()
  const todos = useTodos().data ?? NONE
  const checks = useChecks().data ?? NONE
  const notifs = useNotifications().data ?? NONE
  const T = useToday()
  return useMemo(() => {
    const done = new Set(checks.filter((c) => c.day === T).map((c) => c.todo_id))
    return {
      owned: k.owned.length,
      incub: k.clutches.reduce((n, c) => n + k.incub(c), 0),
      feed: k.owned.filter((a) => {
        const f = k.feedSum(a.id)
        return f.overdue || f.refuseStreak >= 3
      }).length,
      stale: k.owned.filter((a) => {
        const l = k.lastW(a.id)
        return !l || gap(l.date, T) >= 14
      }).length,
      remain: todosOn(todos, T).filter((t) => !done.has(t.id)).length,
      unread: notifs.filter((n) => !n.read_at).length,
    }
  }, [k, todos, checks, notifs, T])
}

function Sidebar() {
  const { profile, isAdmin } = useAuth()
  const c = useSideCounts()
  const chatUnread = useChatUnread()
  const nav = useNavigate()
  const loc = useLocation()
  // 숫자 색: 파랑은 안 읽은 것, 주황은 챙길 것, 나머지는 회색
  const item = (to: string, label: string, icon: ReactNode, badge = 0, tone = '', test?: string) => {
    const on = to === '/' ? loc.pathname === '/' : loc.pathname.startsWith(to)
    return (
      <Link key={to} to={to} className={`side-item${on ? ' on' : ''}`} aria-current={on ? 'page' : undefined} data-test={test}>
        {icon}
        <span style={{ flex: 1 }}>{label}</span>
        {badge > 0 && <span className={`count-badge ${tone}`}>{badge}</span>}
      </Link>
    )
  }
  const name = displayName(profile)
  return (
    <nav className="sidebar" data-test="nav">
      <Link to="/" className="sidebar-brand">
        VILLAIN ERA
      </Link>
      <div className="side-group">
        <div className="side-group-title">사육 관리</div>
        {item('/', '홈', <House size={20} />)}
        {item('/animals', '개체', <PawPrint size={20} />, c.owned, '', 'nav-animals')}
        {item('/todo', '오늘의 할 일', <ListChecks size={20} />, c.remain)}
        {item('/feedings', '급여', <Utensils size={20} />, c.feed, 'warn')}
        {item('/weights', '체중', <Weight size={20} />, c.stale, 'warn')}
        {item('/clutch', '산란', <Egg size={20} />, c.incub)}
        {item('/lineage', '혈통', <Network size={20} />)}
      </div>
      <div className="side-group">
        <div className="side-group-title">커뮤니티</div>
        {item('/community', '커뮤니티', <MessagesSquare size={20} />)}
        {item('/chat', '채팅', <MessageCircle size={20} />, chatUnread, 'blue', 'nav-chat')}
        {item('/notices', '공지사항', <Megaphone size={20} />)}
      </div>
      <div className="side-group">
        <div className="side-group-title">도구</div>
        {item('/scan', 'QR 스캔', <ScanLine size={20} />)}
        {item('/transfer', '분양 받기', <ArrowDownToLine size={20} />)}
        {item('/more', '전체', <LayoutGrid size={20} />)}
        {isAdmin && item('/admin', '검증 현황', <ChartNoAxesColumn size={20} />)}
      </div>
      <div className="side-foot">
        <Avatar name={name} url={profile?.avatar_url} size={36} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="ellipsis" style={{ fontSize: 14, fontWeight: 600 }}>
            {name}
          </div>
          <div className="ellipsis" style={{ fontSize: 13, color: 'var(--muted)' }}>
            {isAdmin ? '운영자' : '게스트 계정'}
          </div>
        </div>
        <button type="button" className="bell" aria-label={c.unread ? `알림 ${c.unread}개` : '알림'} onClick={() => nav('/alerts')}>
          <Bell size={20} />
          {c.unread > 0 && (
            <span className="dot-badge" style={{ top: 2, right: 0 }}>
              {c.unread}
            </span>
          )}
        </button>
      </div>
    </nav>
  )
}

function BottomNav() {
  const loc = useLocation()
  const root = navRoot(loc.pathname)
  const chatUnread = useChatUnread()
  // 연 화면의 주소를 들고 있다가, 다른 화면으로 옮겨 가면 기록 창을 닫는다
  const [add, setAdd] = useState<string | null>(null)
  if (add !== null && add !== loc.pathname) setAdd(null)
  const it = (key: NavRoot, to: string, label: string, icon: ReactNode, badge = 0) => (
    <NavLink to={to} className={`nav-item${root === key ? ' on' : ''}`} data-test={`nav-${key}`} replace={root === key}>
      <span className="nav-glyph">
        {icon}
        {badge > 0 && (
          <span className="dot-badge" data-test={`nav-${key}-badge`}>
            {badge}
          </span>
        )}
      </span>
      <span>{label}</span>
    </NavLink>
  )
  return (
    <>
      <nav className="bottom-nav" data-test="nav">
        {it('home', '/', '홈', <House size={24} />)}
        {it('animals', '/animals', '개체', <PawPrint size={24} />)}
        {/* 가운데 버튼은 화면 이동이 아니라 기록 시트를 연다 */}
        <button type="button" className="nav-item nav-add" data-test="nav-add" aria-haspopup="dialog" onClick={() => setAdd(loc.pathname)}>
          <span className="nav-plus">
            <Plus size={22} />
          </span>
          <span>기록</span>
        </button>
        {it('community', '/community', '커뮤니티', <MessagesSquare size={24} />)}
        {it('chat', '/chat', '채팅', <MessageCircle size={24} />, chatUnread)}
      </nav>
      {add !== null && <QuickAddSheet onClose={() => setAdd(null)} />}
    </>
  )
}

// 새 알림이 오면 상단 배너로 알려준다 (앱이 열려 있을 때)
function NotificationWatcher() {
  const { data } = useNotifications()
  const ui = useUI()
  const refresh = useRefresh()
  const { pathname } = useLocation()
  const seen = useRef<number | null>(null)
  const cleared = useRef(new Set<number>())
  useEffect(() => {
    if (!data) return
    // 지금 보고 있는 대화의 채팅 알림은 배너를 띄우지 않고 읽은 것으로 한다 (같은 알림은 한 번만 시도한다)
    const here = document.visibilityState === 'visible' ? data.filter((n) => n.kind === 'chat' && !n.read_at && n.link === pathname) : []
    const todo = here.filter((n) => !cleared.current.has(n.id))
    if (todo.length) {
      todo.forEach((n) => cleared.current.add(n.id))
      supabase
        .from('notifications')
        .update({ read_at: new Date().toISOString() })
        .in('id', todo.map((n) => n.id))
        .then(({ error }) => {
          if (!error) void refresh('notifications')
        })
    }
    const maxId = data[0]?.id ?? 0
    if (seen.current === null) {
      seen.current = maxId
      return
    }
    const fresh = data.filter(
      (n) =>
        n.id > seen.current! &&
        !n.read_at &&
        !here.includes(n) &&
        ['todo', 'comment', 'notice', 'transfer', 'feeding', 'hatch', 'health', 'chat'].includes(n.kind),
    )
    if (fresh.length) {
      const n = fresh[0]
      ui.banner({ title: n.title.replace(/^할 일 알림 · /, ''), body: n.body, link: n.link, kind: n.kind })
    }
    seen.current = Math.max(seen.current, maxId)
  }, [data, ui, pathname, refresh])
  return null
}

export function AppShell() {
  const { desk } = useViewport()
  const loc = useLocation()

  // 사용 흔적: 앱 열기(하루 1번, 다시 보일 때 날짜가 바뀌었으면 또) + 기록이 남지 않는 화면 보기
  useEffect(() => {
    trackOpen()
    const onVis = () => {
      if (document.visibilityState === 'visible') trackOpen()
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])
  useEffect(() => {
    trackView(loc.pathname)
  }, [loc.pathname])

  return (
    <div className={`frame${desk ? ' desk' : ''}`}>
      {desk && <Sidebar />}
      <div className="frame-main">
        {/* 같은 화면에서 개체만 바뀌어도(알림을 눌렀을 때 등) 열어 둔 창과 쓰던 값이 따라가지 않게 새로 시작한다 */}
        <Outlet key={loc.pathname} />
        {!desk && !isThread(loc.pathname) && <BottomNav />}
      </div>
      <NotificationWatcher />
    </div>
  )
}
