import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { Check, Ellipsis, Heart, SquarePen } from 'lucide-react'
import { badgeOf, displayName, useAuth, useMe } from '../app/auth'
import { Screen } from '../app/Screen'
import { useUI } from '../app/ui'
import { useLeaveGuard } from '../app/useLeaveGuard'
import { useUrlState } from '../app/useUrlState'
import { useToggleLike } from '../data/actions'
import { setAdoptStatus, shareAnimal } from '../data/adopt'
import { openDm } from '../data/chat'
import {
  badgeColor,
  CATS,
  createPost,
  findSentPost,
  PostUnsure,
  useComments,
  useLiked,
  usePost,
  usePosts,
  type MediaItem,
  type RecordAttach,
} from '../data/community'
import { useHealthLogs, useVetVisits } from '../data/health'
import { useKeeper, useRefresh, type Keeper } from '../data/keeper'
import {
  ADOPT_CAT,
  ADOPT_STATUS_LABEL,
  ADOPT_STATUSES,
  adoptErrors,
  adoptPayload,
  EMPTY_ADOPT_FORM,
  NOT_A_PARTY,
  tradeGate,
  tradeGateText,
  type AdoptForm,
  type AdoptStatus,
} from '../lib/adopt'
import { isoDay, today, yd } from '../lib/date'
import { fd, fw, nm } from '../lib/format'
import { fmtDur, prepareImage, prepareVideo, removeFiles, upload, videoExt, type MediaDraft } from '../lib/media'
import { buildConsult } from '../lib/health'
import { thumbPath } from '../lib/photo'
import { postFiles } from '../lib/post'
import { resumePath } from '../lib/resume'
import { errMsg, publicUrl, signedUrls, supabase } from '../lib/supabase'
import { Chips, ErrorBox, Seg, Sheet, Sparkline, Spinner, Toggle } from '../ui/kit'
import { AdoptCard } from './AdoptCard'
import { AdoptFields } from './AdoptFields'
import { HealthCardView } from './ConsultCard'
import { ContentMenu } from './ReportSheet'
import { PostCard } from './shared'
import { TierBadge } from './TierViews'

// 화면을 떠난 뒤에 끝난 일이 지금 보고 있는 화면을 바꾸지 않게 한다
function useAlive() {
  const alive = useRef(false)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  return alive
}

const LIST_CATS: readonly string[] = ['전체', ...CATS]

export function CommunityPage() {
  const nav = useNavigate()
  const [picked, setCat] = useUrlState<string>('cat', '전체')
  const cat = LIST_CATS.includes(picked) ? picked : '전체'
  const q = usePosts(cat)
  const posts = q.data?.pages.flat() ?? []
  return (
    <Screen title="커뮤니티" right={{ label: '글쓰기', icon: <SquarePen size={18} />, onClick: () => nav('/community/new'), test: 'write' }} wide>
      <div className="page">
        <Chips label="분류" items={LIST_CATS.map((c) => [c, c] as const)} value={cat} onChange={setCat} />
        {cat === ADOPT_CAT && (
          <div className="note" data-test="adopt-notice">
            <div>
              {NOT_A_PARTY} 글을 쓰기 전에 <Link to="/policy">운영정책</Link>의 분양·홍보 규칙을 확인해 주세요.
            </div>
          </div>
        )}
        {q.isPending && <Spinner center />}
        {q.error && !q.data && <ErrorBox error={q.error} onRetry={() => q.refetch()} />}
        {q.data && !posts.length && (
          <div className="empty" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, paddingTop: 56 }}>
            <div style={{ fontSize: 17, fontWeight: 600, color: 'var(--ink)' }}>아직 글이 없어요</div>
            <div>사육 경험이나 궁금한 점을 첫 글로 남겨보세요</div>
            <button type="button" className="btn btn-primary btn-sm" style={{ marginTop: 10 }} onClick={() => nav('/community/new')}>
              글쓰기
            </button>
          </div>
        )}
        <div className="posts">
          {posts.map((p) => (
            <PostCard key={p.id} p={p} />
          ))}
        </div>
        {q.hasNextPage && (
          <button type="button" data-test="posts-more" className="btn btn-plain" onClick={() => q.fetchNextPage()} disabled={q.isFetchingNextPage}>
            {q.isFetchingNextPage ? '불러오는 중…' : q.isFetchNextPageError ? '불러오지 못했어요 · 다시 시도' : '더 보기'}
          </button>
        )}
      </div>
    </Screen>
  )
}

function AttachView({ at }: { at: RecordAttach }) {
  if (at.kind === 'health') return <HealthCardView data={at} photoUrls={(at.photos ?? []).map((p) => publicUrl('post-media', p))} />
  const kindLbl = { weight: '체중 기록', clutch: '산란 기록', line: '혈통 정보' }[at.kind]
  return (
    <div className="card" style={{ borderRadius: 10, padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
        <span style={{ fontWeight: 600 }}>{kindLbl}</span>
        <span className="mono" style={{ color: 'var(--muted)' }}>
          {at.label}
        </span>
      </div>
      {at.kind === 'weight' && (
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <div style={{ flex: 'none' }}>
            <div className="mono" style={{ fontWeight: 600, fontSize: 20 }}>
              {at.last}
            </div>
            <div className="mono" style={{ fontWeight: 600, fontSize: 12, color: at.diff.startsWith('−') ? 'var(--warn)' : 'var(--sub)' }}>
              {at.diff} · {at.count}회
            </div>
          </div>
          <Sparkline pts={at.pts} />
        </div>
      )}
      {at.kind === 'clutch' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', textAlign: 'center', fontSize: 11, color: 'var(--muted)' }}>
          {(
            [
              [at.n, '산란', 'var(--ink)'],
              [at.eggs, '알', 'var(--ink)'],
              [at.hatched, '부화', 'var(--ink)'],
              [at.dead, '폐사', 'var(--warn)'],
            ] as const
          ).map(([v, l, c]) => (
            <div key={l}>
              <div className="mono" style={{ fontWeight: 600, fontSize: 17, color: c }}>
                {v}
              </div>
              {l}
            </div>
          ))}
        </div>
      )}
      {at.kind === 'line' && (
        <div style={{ fontSize: 13, lineHeight: 1.6 }}>
          부 {at.sire}
          <br />모 {at.dam}
          <br />
          <span className="mono">COI {at.coi}</span>
        </div>
      )}
    </div>
  )
}

export function PostPage() {
  const { id = '' } = useParams()
  const nav = useNavigate()
  const ui = useUI()
  const refresh = useRefresh()
  const { uid, isAdmin } = useAuth()
  const q = usePost(id)
  const comments = useComments(id)
  const liked = useLiked(id).data ?? false
  const like = useToggleLike(id)
  const [comment, setComment] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)
  // 채택은 되돌릴 수 없어 한 번 더 눌러야 한다 (물어보는 중인 댓글 ID)
  const [adoptAsk, setAdoptAsk] = useState<string | null>(null)
  const lock = useRef(false)
  const alive = useAlive()
  const [menu, setMenu] = useState<null | { kind: 'post' | 'comment'; id: string; authorId: string; authorName: string; postId: string }>(null)

  if (q.isPending) return <Screen title="게시글" back="/community"><Spinner center /></Screen>
  if (q.error && q.data === undefined) return <Screen title="게시글" back="/community"><ErrorBox error={q.error} onRetry={() => q.refetch()} /></Screen>
  const p = q.data
  if (!p) return <Screen title="게시글" back="/community"><div className="empty">삭제됐거나 없는 글이에요</div></Screen>

  const mine = p.author_id === uid
  const qa = p.cat === 'Q&A'
  const ad = p.attach?.kind === 'adopt' ? p.attach : null
  const list = comments.data ?? []
  // 차단했거나 숨겨진 댓글은 목록에 없으므로, 받은 뒤에는 보이는 수를 쓴다
  const nComments = comments.data ? list.length : p.comment_count
  const files = postFiles(p)
  const nFiles = p.media.length + (p.attach?.kind === 'health' ? p.attach.photos.length : 0)
  const badge = badgeOf(p.author)

  const send = async () => {
    if (lock.current) return
    const t = comment.trim()
    if (!t) return ui.toast('내용을 입력해 주세요', 'warn')
    lock.current = true
    setBusy(true)
    const { error } = await supabase.from('comments').insert({ post_id: p.id, body: t })
    lock.current = false
    setBusy(false)
    if (error) return ui.toast(errMsg(error, '댓글을 등록하지 못했어요'), 'warn')
    // 보내는 동안 이어 쓴 글은 지우지 않는다
    setComment((s) => (s.trim() === t ? '' : s))
    await refresh('comments', 'post', 'posts')
  }

  const delComment = async (cid: string) => {
    const { error, count } = await supabase.from('comments').delete({ count: 'exact' }).eq('id', cid)
    if (error) return ui.toast(errMsg(error, '댓글을 삭제하지 못했어요'), 'warn')
    await refresh('comments', 'post', 'posts')
    // 그 사이 채택됐으면 서버가 지우지 않는다
    if (count === 0) return ui.toast('채택된 답변은 삭제할 수 없어요', 'warn')
    ui.toast('댓글을 삭제했어요')
  }

  const adopt = async (cid: string) => {
    if (adoptAsk !== cid) return setAdoptAsk(cid)
    if (lock.current) return
    lock.current = true
    const { error } = await supabase.rpc('adopt_comment', { p_comment: cid })
    lock.current = false
    setAdoptAsk(null)
    if (error) return ui.toast(errMsg(error, '채택하지 못했어요'), 'warn')
    await refresh('comments', 'post', 'posts')
    ui.toast('답변을 채택했어요 · 채택은 변경할 수 없어요')
  }

  // 글쓴이와 1:1 대화를 연다 (대화 위에 이 글이 붙는다)
  const startChat = async () => {
    if (busy) return
    setBusy(true)
    try {
      const room = await openDm(p.author_id, p.id)
      if (alive.current) nav(`/chat/${room}`)
    } catch (e) {
      ui.toast(errMsg(e, '대화를 시작하지 못했어요'), 'warn')
    } finally {
      setBusy(false)
    }
  }

  const changeStatus = async (s: AdoptStatus) => {
    try {
      await setAdoptStatus(p.id, s)
      await refresh('post', 'posts')
      ui.toast(`분양 상태 · ${ADOPT_STATUS_LABEL[s]}`)
    } catch (e) {
      ui.toast(errMsg(e, '분양 상태를 바꾸지 못했어요'), 'warn')
    }
  }

  const del = async () => {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    // 글부터 지운다. 파일을 먼저 지우면 글 삭제가 실패했을 때 깨진 사진만 남는다
    const { error } = await supabase.from('posts').delete().eq('id', p.id)
    if (!error) await removeFiles('post-media', files)
    lock.current = false
    setBusy(false)
    if (error) return ui.toast(errMsg(error, '삭제하지 못했어요'), 'warn')
    await refresh('posts')
    ui.toast('게시물을 삭제했어요')
    if (alive.current) nav('/community', { replace: true })
  }

  return (
    <Screen title="게시글" back="/community">
      <div className="page">
        <div className="post-k" style={{ marginTop: 8 }}>
          <span>{p.cat}</span>
          {p.has_adopted && <span className="st solid">채택 완료</span>}
        </div>
        <h1 className="h-display" style={{ marginTop: -10, overflowWrap: 'anywhere' }}>
          {p.title}
        </h1>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13, color: 'var(--muted)' }}>
          <span style={{ fontWeight: 600, color: 'var(--ink)' }}>{displayName(p.author)}</span>
          {badge && (
            <span className="tag dark" style={{ background: badgeColor(badge) }}>
              {badge}
            </span>
          )}
          {p.author && p.author.role !== 'admin' && <TierBadge hz={p.author.hz} />}
          <span>· {yd(isoDay(p.created_at))}</span>
          {!mine && (
            <button
              type="button"
              aria-label="글 메뉴"
              data-test="post-menu"
              onClick={() => setMenu({ kind: 'post', id: p.id, authorId: p.author_id, authorName: displayName(p.author), postId: p.id })}
              className="icon-btn"
              style={{ marginLeft: 'auto', marginRight: -10 }}
            >
              <Ellipsis size={20} />
            </button>
          )}
        </div>
        {p.hidden && (
          <div className="welcome-card warn" style={{ fontSize: 12 }}>
            신고가 많아 숨겨진 글이에요 · 작성자와 운영자에게만 보여요
          </div>
        )}
        {p.body.trim() && <div style={{ fontSize: 15, lineHeight: 1.7, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{p.body}</div>}

        {p.media.length > 0 && (
          <div data-test="post-media" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {p.media.map((m, i) => (
              <div key={i} style={{ borderRadius: 10, overflow: 'hidden', background: m.t === 'vid' ? 'var(--ink)' : 'var(--seg)' }}>
                {m.t === 'img' ? (
                  <img src={publicUrl('post-media', m.path)} alt="" loading="lazy" style={{ width: '100%', maxHeight: 560, objectFit: 'contain', display: 'block' }} />
                ) : (
                  <video
                    src={publicUrl('post-media', m.path)}
                    poster={m.thumb ? publicUrl('post-media', m.thumb) : undefined}
                    controls
                    playsInline
                    preload="metadata"
                    style={{ width: '100%', maxHeight: 560, display: 'block', background: 'var(--ink)' }}
                  />
                )}
              </div>
            ))}
          </div>
        )}

        {ad ? (
          <AdoptCard
            at={ad}
            photoUrl={publicUrl('animal-photos', thumbPath(ad.animal?.photo_path))}
            onResume={ad.resume ? () => nav(resumePath(ad.resume!)) : undefined}
          >
            {mine && ad.mode === 'sale' && ad.status && (
              <div>
                <div className="label">분양 상태 바꾸기</div>
                <Seg
                  testId="adopt-status"
                  height={34}
                  items={ADOPT_STATUSES.map((s) => [s, ADOPT_STATUS_LABEL[s]] as const)}
                  value={ad.status}
                  onChange={changeStatus}
                />
              </div>
            )}
            {!mine && (
              <button type="button" data-test="adopt-chat" className="btn btn-primary btn-sm" onClick={startChat} disabled={busy}>
                {ad.mode === 'sale' ? '채팅으로 문의' : '채팅 보내기'}
              </button>
            )}
          </AdoptCard>
        ) : (
          p.attach && p.attach.kind !== 'adopt' && <AttachView at={p.attach} />
        )}

        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            className="btn btn-outline btn-xs"
            data-test="post-like"
            aria-pressed={liked}
            onClick={() => like.mutate(liked)}
            style={liked ? { color: 'var(--blue)', fontWeight: 600 } : undefined}
          >
            <Heart size={16} fill={liked ? 'currentColor' : 'none'} /> {p.like_count}
          </button>
          {(mine || isAdmin) && (
            <button
              type="button"
              data-test="post-delete"
              onClick={() => setConfirm(true)}
              className="btn btn-danger btn-xs"
              style={{ marginLeft: 'auto' }}
            >
              삭제
            </button>
          )}
        </div>

        {mine && qa && !p.has_adopted && list.length > 0 && (
          <div className="notice" style={{ cursor: 'default', padding: '10px 12px' }}>
            도움이 된 답변을 채택해 주세요 · 채택 후에는 바꿀 수 없어요
          </div>
        )}

        <h2 className="h-title" style={{ borderTop: '1px solid var(--line)', paddingTop: 20, marginBottom: -12 }}>
          {qa ? '답변' : '댓글'} {nComments}
        </h2>
        {comments.isPending && <Spinner center />}
        {comments.error && !comments.data && <ErrorBox error={comments.error} onRetry={() => comments.refetch()} />}

        {list.map((c) => {
          const cb = badgeOf(c.author)
          return (
            <div key={c.id} className={`cmt${c.adopted ? ' adopted' : ''}`} data-test="comment">
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <span style={{ fontSize: 13, fontWeight: 600 }}>{displayName(c.author)}</span>
                {cb && (
                  <span className="tag dark" style={{ background: badgeColor(cb) }}>
                    {cb}
                  </span>
                )}
                {c.author && c.author.role !== 'admin' && <TierBadge hz={c.author.hz} />}
                {c.hidden && <span className="tag warn">숨김</span>}
                {c.adopted && (
                  <span style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 12, fontWeight: 600, color: 'var(--blue)' }}>
                    <Check size={14} /> 채택된 답변
                  </span>
                )}
                {(c.author_id !== uid || !c.adopted) && (
                  <button
                    type="button"
                    aria-label="댓글 메뉴"
                    data-test="comment-menu"
                    onClick={() => setMenu({ kind: 'comment', id: c.id, authorId: c.author_id, authorName: displayName(c.author), postId: p.id })}
                    className="icon-btn"
                    style={{ marginLeft: c.adopted ? 0 : 'auto', margin: c.adopted ? '-10px -10px -10px 0' : '-10px -10px -10px auto' }}
                  >
                    <Ellipsis size={18} />
                  </button>
                )}
              </div>
              <div style={{ fontSize: 14, lineHeight: 1.6, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{c.body}</div>
              {mine && qa && !p.has_adopted && c.author_id !== uid && (
                <button
                  type="button"
                  onClick={() => adopt(c.id)}
                  data-test="comment-adopt"
                  className="btn btn-outline btn-xs"
                  style={{ alignSelf: 'flex-start' }}
                >
                  {adoptAsk === c.id ? '한 번 더 누르면 채택돼요 · 바꿀 수 없어요' : '이 답변 채택'}
                </button>
              )}
            </div>
          )
        })}
        {comments.data && !list.length && <div style={{ fontSize: 13, color: 'var(--muted)' }}>첫 {qa ? '답변' : '댓글'}을 남겨보세요</div>}

        <div style={{ display: 'flex', gap: 8 }}>
          <input
            className="input"
            style={{ flex: 1, minWidth: 0, fontSize: 14 }}
            value={comment}
            maxLength={2000}
            onChange={(e) => setComment(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && send()}
            aria-label={qa ? '답변' : '댓글'}
            placeholder={qa ? '답변을 입력하세요' : '댓글을 입력하세요'}
          />
          <button
            type="button"
            className={`btn btn-primary${comment.trim() ? '' : ' off'}`}
            style={{ width: 64, height: 46, fontSize: 14, flex: 'none' }}
            onClick={send}
            disabled={busy}
          >
            등록
          </button>
        </div>
      </div>
      {menu && (
        <ContentMenu
          target={menu}
          mine={menu.authorId === uid}
          canDelete={menu.kind === 'comment' && menu.authorId === uid}
          onDelete={() => delComment(menu.id)}
          onBlocked={menu.kind === 'post' ? () => nav('/community', { replace: true }) : undefined}
          onClose={() => setMenu(null)}
        />
      )}
      {confirm && (
        <Sheet title="게시물 삭제" onClose={() => setConfirm(false)}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ fontSize: 14, lineHeight: 1.6, color: 'var(--sub)', overflowWrap: 'anywhere' }}>
              ‘{p.title}’ 글을 삭제할까요? 댓글 {nComments}개{nFiles ? `와 첨부한 사진·동영상 ${nFiles}개` : ''}도 함께 지워지고 되돌릴 수 없어요.
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn btn-plain" style={{ flex: 1 }} onClick={() => setConfirm(false)}>
                취소
              </button>
              <button type="button" data-test="post-delete-confirm" className="btn" style={{ flex: 1, background: 'var(--warn)', color: '#fff' }} onClick={del} disabled={busy}>
                삭제
              </button>
            </div>
          </div>
        </Sheet>
      )}
    </Screen>
  )
}

function snap(k: Keeper, aid: string, type: 'weight' | 'clutch' | 'line'): RecordAttach | null {
  const a = k.A(aid)
  if (!a) return null
  const label = `${nm(a)} ${a.code}`
  if (type === 'weight') {
    const w = k.ws(aid)
    const l = k.lastW(aid)
    if (!l) return null
    return { kind: 'weight', label, last: fw(l.g), diff: fd(l.diff), pts: w.slice(-8).map((x) => x.grams), count: w.length }
  }
  if (type === 'clutch') {
    const cs = k.clutches.filter((c) => c.dam_id === aid || c.sire_id === aid)
    if (!cs.length) return null
    return {
      kind: 'clutch',
      label,
      n: cs.length,
      eggs: cs.reduce((n, c) => n + c.eggs, 0),
      fert: cs.reduce((n, c) => n + c.fertile, 0),
      hatched: cs.reduce((n, c) => n + k.hatched(c).length, 0),
      dead: cs.reduce((n, c) => n + c.dead, 0),
    }
  }
  const s = k.A(a.sire_id)
  const d = k.A(a.dam_id)
  return {
    kind: 'line',
    label,
    sire: `${nm(s)} ${s?.code ?? '미상'}`,
    dam: `${nm(d)} ${d?.code ?? '미상'}`,
    coi: (k.lineage.F(aid) * 100).toFixed(2) + '%',
  }
}

export function WritePage() {
  const nav = useNavigate()
  const ui = useUI()
  const refresh = useRefresh()
  const { uid, profile } = useMe()
  const { isAdmin } = useAuth()
  const k = useKeeper()
  const loc = useLocation()
  const init = loc.state as { attach?: 'health'; animal?: string; photos?: string[] } | null
  const logsQ = useHealthLogs()
  const visitsQ = useVetVisits()
  const [cat, setCat] = useState<string>(init?.attach === 'health' ? 'Q&A' : '자유')
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [media, setMedia] = useState<MediaDraft[]>([])
  const [mBusy, setMBusy] = useState(false)
  const [att, setAtt] = useState(!!init?.attach)
  const [aid, setAid] = useState(init?.animal ?? '')
  const [attType, setAttType] = useState<'weight' | 'clutch' | 'line' | 'health'>(init?.attach === 'health' ? 'health' : 'weight')
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState<string>('')
  const lock = useRef(false)
  const alive = useAlive()
  // 보냈지만 저장됐는지 확인하지 못한 글. 다시 누르면 이것부터 찾아본다
  const unsure = useRef<{ post: Parameters<typeof createPost>[1]; files: string[]; form: string; media: MediaDraft[] } | null>(null)
  // 분양·홍보 글: 분양 카드 칸과 새 계정 제한 (서버도 같은 규칙으로 확인한다)
  const isAdopt = cat === ADOPT_CAT
  const [adopt, setAdopt] = useState<AdoptForm>(EMPTY_ADOPT_FORM)
  const [openedAt] = useState(() => Date.now())
  const gate = tradeGate(profile.created_at, k.animals.length, isAdmin, openedAt)
  const adoptErrs = isAdopt ? adoptErrors(adopt) : {}
  const leave = useLeaveGuard(!!title.trim() || !!body.trim() || media.length > 0 || adopt !== EMPTY_ADOPT_FORM)

  const nImg = media.filter((m) => m.t === 'img').length
  const nVid = media.filter((m) => m.t === 'vid').length
  const healthSnap = (): RecordAttach | null => {
    const a = k.A(aid)
    if (!a || !logsQ.data || !visitsQ.data) return null
    return {
      ...buildConsult({
        label: `${nm(a)} ${a.code}`,
        weights: k.ws(aid),
        feeds: k.fs(aid),
        logs: logsQ.data.filter((x) => x.animal_id === aid),
        visits: visitsQ.data.filter((x) => x.animal_id === aid),
        today: today(),
      }),
      photos: [],
    }
  }
  const sn = att && aid ? (attType === 'health' ? healthSnap() : snap(k, aid, attType)) : null
  // 기록을 다 받지 못했으면 '없음'이 아니라 그 까닭을 적는다
  const health = attType === 'health' ? [logsQ, visitsQ] : []
  const snWhy = k.error || health.some((q) => q.error && !q.data)
    ? '기록을 불러오지 못했어요'
    : k.loading || health.some((q) => q.isPending)
      ? '기록을 불러오는 중이에요'
      : ''
  // 상담 카드 화면에서 고른 증상 사진 (같은 개체일 때만)
  const healthPhotos = attType === 'health' && init?.animal === aid ? (init?.photos ?? []) : []
  // 서버와 같이 글자 수로 센다 (그림 글자 하나는 한 글자)
  const shortTitle = [...title.trim()].length < 2
  const titleErr = tried && shortTitle
  const bodyErr = tried && !body.trim() && !media.length

  const addFiles = async (files: FileList | null, kind: 'img' | 'vid') => {
    let list = Array.from(files ?? [])
    if (!list.length) return
    if (kind === 'vid') {
      if (nVid) return ui.toast('동영상은 1개만 첨부할 수 있어요', 'warn')
      list = list.slice(0, 1)
    } else {
      const room = 10 - nImg
      if (room <= 0) return ui.toast('사진은 최대 10장까지예요', 'warn')
      if (list.length > room) ui.toast(`사진은 최대 10장 — ${room}장만 추가해요`, 'warn')
      list = list.slice(0, room)
    }
    setMBusy(true)
    for (const f of list) {
      try {
        const d = kind === 'vid' ? await prepareVideo(f) : await prepareImage(f)
        setMedia((s) => [...s, d])
      } catch (e) {
        ui.toast(errMsg(e, '파일을 처리하지 못했어요'), 'warn')
      }
    }
    setMBusy(false)
  }

  const submit = async () => {
    if (lock.current || mBusy) return
    if (shortTitle || (!body.trim() && !media.length)) {
      setTried(true)
      return ui.toast('제목과 내용을 확인해 주세요', 'warn')
    }
    if (isAdopt && (k.loading || k.error)) return ui.toast('개체를 불러온 뒤에 등록할 수 있어요', 'warn')
    if (isAdopt && !gate.ok) return ui.toast(tradeGateText(gate), 'warn')
    if (isAdopt && Object.keys(adoptErrs).length) {
      setTried(true)
      return ui.toast('분양·홍보 글의 칸을 확인해 주세요', 'warn')
    }
    if (!isAdopt && att && !sn) return ui.toast(snWhy || '첨부할 기록이 없어요 · 다른 항목을 골라 주세요', 'warn')
    lock.current = true
    const uploaded: string[] = []
    const folder = crypto.randomUUID()
    // 올리는 중에 화면을 나갔으면 글을 올리지 않는다
    const stopIfLeft = () => {
      if (!alive.current) throw new Error('left')
    }
    // 확인하지 못한 글을 다시 누를 때, 그사이 고친 것이 있는지 견준다
    const form = JSON.stringify([cat, title.trim(), body.trim(), isAdopt ? adopt : att && [aid, attType]])
    const done = async (id: string, warn?: string) => {
      media.forEach((m) => m.preview && URL.revokeObjectURL(m.preview))
      await refresh('posts', 'shares')
      ui.toast(warn ?? '게시글을 등록했어요', warn ? 'warn' : 'ok')
      if (!alive.current) return
      leave.allow()
      nav(`/community/${id}`, { replace: true })
    }
    try {
      if (unsure.current) {
        setBusy('등록됐는지 확인 중…')
        const sent = await findSentPost(uid, unsure.current.post)
        const same = unsure.current.form === form && unsure.current.media === media
        if (sent) return await done(sent, same ? undefined : '앞서 보낸 글이 이미 등록돼 있어요 · 고친 내용은 반영되지 않았어요')
        await removeFiles('post-media', unsure.current.files)
        unsure.current = null
        stopIfLeft()
      }
      const items: MediaItem[] = []
      for (let i = 0; i < media.length; i++) {
        setBusy(`업로드 중… ${i + 1}/${media.length}`)
        const m = media[i]
        const path = await upload('post-media', uid, m.file, m.t === 'img' ? 'jpg' : videoExt(m.file), folder)
        uploaded.push(path)
        stopIfLeft()
        let thumb: string | undefined
        if (m.thumb.size) {
          thumb = await upload('post-media', uid, m.thumb, 'jpg', folder)
          uploaded.push(thumb)
          stopIfLeft()
        }
        items.push({ t: m.t, path, thumb, dur: m.dur })
      }
      let attach: RecordAttach | ReturnType<typeof adoptPayload> | null = isAdopt ? null : sn
      if (!isAdopt && sn?.kind === 'health' && healthPhotos.length) {
        setBusy('사진 올리는 중…')
        const signed = await signedUrls('health-photos', healthPhotos, 600)
        const copied: string[] = []
        for (const p of healthPhotos) {
          if (!signed[p]) continue
          const blob = await (await fetch(signed[p])).blob()
          const path = await upload('post-media', uid, blob, 'jpg', folder)
          uploaded.push(path)
          copied.push(path)
          stopIfLeft()
        }
        attach = { ...sn, photos: copied }
      }
      if (isAdopt) {
        // 개체를 골랐으면 이력서 링크를 만들어 붙인다 (개체 카드는 서버가 이 링크로 채운다)
        setBusy('이력서 링크 준비 중…')
        const token = adopt.animalId ? await shareAnimal(adopt.animalId) : null
        attach = adoptPayload(adopt, token)
      }
      stopIfLeft()
      setBusy('등록 중…')
      const post = { cat, title: title.trim(), body: body.trim(), attach, media: items }
      const id = await createPost(uid, post).catch((e: unknown) => {
        // 저장됐을 수도 있는 글의 파일은 지우지 않는다
        if (e instanceof PostUnsure) unsure.current = { post, files: uploaded.splice(0), form, media }
        throw e
      })
      uploaded.length = 0
      await done(id)
    } catch (e) {
      await removeFiles('post-media', uploaded)
      setBusy('')
      if (alive.current) ui.toast(errMsg(e, '게시글을 등록하지 못했어요 · 네트워크를 확인해 주세요'), 'warn')
    } finally {
      lock.current = false
    }
  }

  return (
    <Screen title="글쓰기" back="/community">
      {/* 보내는 동안에는 고쳐도 담기지 않으므로 칸을 잠근다 */}
      <div inert={!!busy} style={{ padding: '8px 18px 28px', display: 'flex', flexDirection: 'column', gap: 14 }}>
        <Seg label="분류" items={CATS.map((c) => [c, c] as const)} value={cat} onChange={setCat} />
        {cat === 'Q&A' && <div className="hint" style={{ marginTop: -6 }}>Q&amp;A 글은 받은 답변 중 하나를 채택할 수 있어요</div>}
        <div>
          <input
            className={`input${titleErr ? ' bad' : ''}`}
            style={{ height: 48, fontSize: 16, fontWeight: 600, border: titleErr ? undefined : '1.5px solid var(--input)' }}
            value={title}
            maxLength={120}
            onChange={(e) => setTitle(e.target.value)}
            aria-label="제목"
            aria-invalid={titleErr}
            placeholder="제목 (2자 이상)"
          />
          {titleErr && (
            <div className="err" style={{ marginTop: 6 }}>
              제목을 2자 이상 입력해 주세요
            </div>
          )}
        </div>
        <div>
          <textarea
            className={`input${bodyErr ? ' bad' : ''}`}
            style={{ height: 170, fontSize: 15, border: bodyErr ? undefined : '1.5px solid var(--input)' }}
            value={body}
            maxLength={5000}
            onChange={(e) => setBody(e.target.value)}
            aria-label="내용"
            aria-invalid={bodyErr}
            placeholder={isAdopt ? '개체 소개, 분양 조건, 전달 방법 등을 적어 주세요' : '사육 경험이나 궁금한 점을 적어주세요'}
          />
          {bodyErr && (
            <div className="err" style={{ marginTop: 6 }}>
              내용을 입력해 주세요
            </div>
          )}
        </div>

        <div data-test="write-media" className="card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
            <span style={{ fontSize: 14, fontWeight: 600 }}>사진 · 동영상</span>
            <span className="mono" style={{ fontWeight: 500, fontSize: 12, color: 'var(--muted)' }}>
              사진 {nImg}/10 · 동영상 {nVid}/1
            </span>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {media.map((m, i) => (
              <div key={i} style={{ position: 'relative', width: 76, height: 76, borderRadius: 10, overflow: 'hidden', background: 'var(--seg)', flex: 'none' }}>
                {m.preview && <img src={m.preview} alt="" className="cover" />}
                {m.t === 'vid' && (
                  <span className="mono" style={{ position: 'absolute', left: 5, bottom: 5, fontSize: 10, fontWeight: 600, color: '#fff', background: 'rgba(22,24,29,.75)', padding: '2px 5px', borderRadius: 4 }}>
                    ▶ {fmtDur(m.dur)}
                  </span>
                )}
                <button
                  type="button"
                  aria-label={m.t === 'vid' ? '동영상 빼기' : '사진 빼기'}
                  onClick={() => setMedia((s) => s.filter((_, j) => j !== i))}
                  style={{ position: 'absolute', top: 0, right: 0, width: 44, height: 44, padding: 3, display: 'flex', justifyContent: 'flex-end', alignItems: 'flex-start' }}
                >
                  <span style={{ width: 28, height: 28, borderRadius: 10, background: 'rgba(22,24,29,.75)', color: '#fff', fontSize: 16, lineHeight: '28px', textAlign: 'center' }}>×</span>
                </button>
              </div>
            ))}
            {nImg < 10 && !mBusy && (
              <label data-test="write-add-photo" style={pickBox}>
                <span style={{ fontSize: 20, lineHeight: 1 }}>+</span>
                <span style={{ fontSize: 12, fontWeight: 600 }}>사진</span>
                <input type="file" accept="image/*" multiple onChange={(e) => (addFiles(e.target.files, 'img'), (e.target.value = ''))} style={hiddenInput} />
              </label>
            )}
            {!nVid && !mBusy && (
              <label data-test="write-add-video" style={pickBox}>
                <span style={{ fontSize: 20, lineHeight: 1 }}>+</span>
                <span style={{ fontSize: 12, fontWeight: 600 }}>동영상</span>
                <input type="file" accept="video/*" onChange={(e) => (addFiles(e.target.files, 'vid'), (e.target.value = ''))} style={hiddenInput} />
              </label>
            )}
          </div>
          <div style={{ fontSize: 12, lineHeight: 1.6, color: mBusy ? 'var(--blue)' : 'var(--muted)' }}>
            {mBusy ? '파일을 처리하는 중이에요…' : '사진은 긴 변 1600px로 줄여 올려요 · 동영상은 3분 · 50MB 이하'}
          </div>
        </div>

        {isAdopt && k.error && <ErrorBox error={k.error} onRetry={k.retry} />}
        {isAdopt && k.loading && <Spinner center />}
        {isAdopt && !k.loading && !k.error && !gate.ok && (
          <div className="welcome-card warn" data-test="adopt-gate">
            {tradeGateText(gate)}
          </div>
        )}
        {isAdopt && !k.loading && !k.error && gate.ok && (
          <AdoptFields f={adopt} set={(patch) => setAdopt((s) => ({ ...s, ...patch }))} animals={k.owned} errors={tried ? adoptErrs : {}} />
        )}

        <div className="card" style={{ padding: 14, display: isAdopt ? 'none' : 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 14, fontWeight: 600 }}>내 개체 기록 첨부</span>
            <Toggle
              label="기록 첨부"
              on={att}
              onClick={() => {
                setAtt(!att)
                if (!aid && k.owned[0]) setAid(k.owned[0].id)
              }}
            />
          </div>
          {att && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <select className="input" aria-label="첨부할 개체" value={aid} onChange={(e) => setAid(e.target.value)}>
                <option value="">개체 선택</option>
                {k.owned.map((a) => (
                  <option key={a.id} value={a.id}>
                    {nm(a)} · {a.code}
                  </option>
                ))}
              </select>
              <Seg
                label="첨부할 기록"
                height={34}
                items={[
                  ['weight', '체중'],
                  ['clutch', '산란'],
                  ['line', '혈통'],
                  ['health', '건강'],
                ]}
                value={attType}
                onChange={setAttType}
              />
              <div style={{ fontSize: 12, fontWeight: 600, color: sn ? 'var(--blue)' : 'var(--warn)' }}>
                {!aid && !snWhy ? '첨부할 개체를 선택해 주세요' : sn ? `첨부됨 · ${sn.label} ${{ weight: '체중 기록', clutch: '산란 기록', line: '혈통 정보', health: '상담 카드' }[sn.kind]}${healthPhotos.length ? ` · 증상 사진 ${healthPhotos.length}장` : ''}` : snWhy || '이 개체에는 해당 기록이 없어요'}
              </div>
            </div>
          )}
        </div>

        <button type="button" data-test="write-submit" className={`btn btn-primary${busy || mBusy || (isAdopt && !gate.ok) ? ' off' : ''}`} onClick={submit}>
          {busy || (mBusy ? '파일 처리 중…' : '등록')}
        </button>
      </div>
      {leave.sheet}
    </Screen>
  )
}

const pickBox = {
  position: 'relative',
  width: 76,
  height: 76,
  borderRadius: 10,
  background: '#fff',
  color: 'var(--ink)',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 2,
  cursor: 'pointer',
  flex: 'none',
} as const

const hiddenInput = { position: 'absolute', width: 1, height: 1, opacity: 0, pointerEvents: 'none' } as const
