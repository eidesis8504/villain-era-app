// 여러 화면에서 쓰는 조각: 할 일 행 표시값, 게시글 카드, 개체 썸네일
import { useNavigate } from 'react-router'
import { Heart, MessageSquare, Play } from 'lucide-react'
import type { Check, Todo } from '../data/keeper'
import type { Post } from '../data/community'
import { badgeOf, displayName } from '../app/auth'
import { ADOPT_MODE_LABEL, ADOPT_STATUS_LABEL, ADOPT_STATUS_TAG } from '../lib/adopt'
import { md, isoDay } from '../lib/date'
import { fmtDur } from '../lib/media'
import { thumbPath } from '../lib/photo'
import { publicUrl } from '../lib/supabase'
import { alarmLbl, hhmm, ruleLbl } from '../lib/todo'
import { Avatar } from '../ui/kit'
import { TierBadge } from './TierViews'

// 급여·체중처럼 개체를 골라 기록하는 화면에서 고를 개체가 없을 때
export function NoKept({ any }: { any: boolean }) {
  const nav = useNavigate()
  return (
    <div className="page">
      <div className="empty-card">
        <b>{any ? '사육 중인 개체가 없어요' : '아직 등록한 개체가 없어요'}</b>
        <span className="hint">개체를 등록하면 여기에서 바로 기록할 수 있어요</span>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => nav('/animals/new')}>
          개체 등록
        </button>
      </div>
    </div>
  )
}

export function todoRow(t: Todo, day: string, checks: Check[], T: string) {
  const on = checks.some((c) => c.todo_id === t.id && c.day === day)
  return {
    t,
    on,
    time: hhmm(t.time_of_day),
    rule: ruleLbl(t, T),
    alarm: alarmLbl(t.alarm_minutes),
  }
}

// 글 분류와 상태 (분류 · 상태를 가운뎃점으로 잇는다)
function PostKind({ p }: { p: Post }) {
  const ad = p.attach?.kind === 'adopt' ? p.attach : null
  return (
    <span className="post-k">
      <span>{p.cat}</span>
      {ad && ad.mode !== 'sale' && <span>{ADOPT_MODE_LABEL[ad.mode]}</span>}
      {ad?.mode === 'sale' && ad.status && <span className={`st ${ADOPT_STATUS_TAG[ad.status]}`}>{ADOPT_STATUS_LABEL[ad.status]}</span>}
      {p.has_adopted && <span className="st solid">채택 완료</span>}
      {p.cat === 'Q&A' && !p.has_adopted && <span className="st warn">답변 대기</span>}
      {p.hidden && <span className="st warn">숨김</span>}
    </span>
  )
}

function PostCounts({ p }: { p: Post }) {
  return (
    <>
      <span className="cnt" aria-label={`좋아요 ${p.like_count}`}>
        <Heart size={16} /> {p.like_count}
      </span>
      <span className="cnt" aria-label={`댓글 ${p.comment_count}`}>
        <MessageSquare size={16} /> {p.comment_count}
      </span>
    </>
  )
}

function MediaThumb({ m, more = 0 }: { m: Post['media'][number]; more?: number }) {
  return (
    <span className="mth">
      {m.thumb && <img src={publicUrl('post-media', m.thumb)} alt="" className="cover" loading="lazy" />}
      {m.t === 'vid' && (
        <span className="mth-dur">
          <Play size={10} fill="currentColor" /> {fmtDur(m.dur ?? 0)}
        </span>
      )}
      {more > 0 && <span className="mth-more">+{more}</span>}
    </span>
  )
}

// 커뮤니티 목록의 글 한 장: 쓴 사람 → 제목과 글 → 사진 → 반응
export function PostCard({ p }: { p: Post }) {
  const nav = useNavigate()
  const badge = badgeOf(p.author)
  const media = p.media ?? []
  // 분양·홍보 글: 개체·분양가·지역 한 줄
  const ad = p.attach?.kind === 'adopt' ? p.attach : null
  const adLine = ad ? [ad.animal && `${ad.animal.name || '이름 없음'} · ${ad.animal.morph || '모프 미정'}`, ad.region].filter(Boolean).join(' · ') : ''
  return (
    <button type="button" className="post" data-test="post-card" onClick={() => nav(`/community/${p.id}`)}>
      <span className="post-by">
        <Avatar name={displayName(p.author)} url={p.author?.avatar_url} size={36} />
        <span className="grow">
          <span className="post-who">
            <b className="ellipsis">{displayName(p.author)}</b>
            {badge && <span className="tag dark">{badge}</span>}
            {p.author && p.author.role !== 'admin' && <TierBadge hz={p.author.hz} />}
          </span>
          <span className="post-k">
            <span>{md(isoDay(p.created_at))}</span>
            <PostKind p={p} />
          </span>
        </span>
      </span>
      <span className="post-t">{p.title}</span>
      {ad?.mode === 'sale' && <span className="post-price">{ad.price || '분양가 문의'}</span>}
      {adLine && <span className="post-x">{adLine}</span>}
      {p.body && <span className="post-b">{p.body}</span>}
      {media.length > 0 && (
        <span className={`post-media n${Math.min(media.length, 3)}`}>
          {media.slice(0, 3).map((m, i) => (
            <MediaThumb key={i} m={m} more={i === 2 ? media.length - 3 : 0} />
          ))}
        </span>
      )}
      <span className="post-m">
        <PostCounts p={p} />
        {p.attach && !ad && <span className="post-att">기록 첨부</span>}
      </span>
    </button>
  )
}

// 홈의 인기글 한 줄: 제목과 반응, 사진이 있으면 오른쪽에 작게
export function PostRow({ p }: { p: Post }) {
  const nav = useNavigate()
  const m = p.media?.[0]
  return (
    <button type="button" className="row" data-test="post-card" onClick={() => nav(`/community/${p.id}`)}>
      <span className="grow">
        <PostKind p={p} />
        <span className="row-t two">{p.title}</span>
        <span className="post-m">
          <span className="ellipsis">{displayName(p.author)}</span>
          <PostCounts p={p} />
        </span>
      </span>
      {m && (
        <span style={{ width: 64, height: 64, flex: 'none' }}>
          <MediaThumb m={m} />
        </span>
      )}
    </button>
  )
}

export function AnimalThumb({ path, mark, size, radius = 10 }: { path: string | null; mark: string; size: number; radius?: number }) {
  return (
    <div className="ph-stripes" style={{ width: size, height: size, borderRadius: radius, flex: 'none' }}>
      {path ? <img src={publicUrl('animal-photos', thumbPath(path))} alt="" loading="lazy" /> : <span>{mark}</span>}
    </div>
  )
}
