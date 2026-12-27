// 분양 이력서 본문 (순수 표시): 공개 화면(/r/<토큰>)이 쓴다. 사진 주소는 바깥에서 만들어 넘긴다.
import { LAW_NOTES, NOT_A_PARTY, WIMS_URL } from '../lib/adopt'
import { yd } from '../lib/date'
import { fd, fw, nm, sexLbl, sexMark } from '../lib/format'
import { resumeFeeding, resumeWeight, type Resume, type ResumeNode } from '../lib/resume'
import { Sparkline } from '../ui/kit'
import { FeedStrip } from './FeedStrip'
import { TierBadge } from './TierViews'

function Parent({ label, n }: { label: string; n: ResumeNode | null }) {
  return (
    <>
      <dt>{label}</dt>
      {n ? (
        <dd>
          {n.name || '이름 없음'}
          {n.morph ? ` · ${n.morph}` : ''} <span className="code">{n.code}</span>
        </dd>
      ) : (
        <dd className="muted">미상</dd>
      )}
    </>
  )
}

export function ResumeView({ r, today, photoUrl }: { r: Resume; today: string; photoUrl: string }) {
  const a = r.animal
  const w = resumeWeight(r.weights, r.weight_count, r.weight_first)
  const f = resumeFeeding(r.feedings, today)
  return (
    <div data-test="resume">
      <div className={`resume-ph${photoUrl ? ' photo' : ''}`}>{photoUrl ? <img src={photoUrl} alt={`${nm(a)} 사진`} /> : <span>{sexMark(a.sex)}</span>}</div>
      <div className="who">
        <h1 className="h-display">{nm(a)}</h1>
        {a.status === 'sold' && <span className="tag solid">분양 완료</span>}
      </div>
      <div className="who-x">
        {a.species} · {sexLbl(a.sex)} · {a.morph || '모프 미정'}
      </div>
      <div className="meta">
        해칭 {a.hatch_date ? yd(a.hatch_date) : '미상'} · <span className="code">{a.code}</span>
      </div>

      <section className="sec">
        <h2 className="h-title">체중</h2>
        <div className="card card-pad">
          {w.count === 0 ? (
            <div className="hint">체중 기록이 없어요</div>
          ) : (
            <div className="consult-w">
              <div>
                <b>{fw(w.last)}</b>
                <div className="meta">
                  {yd(w.lastDay)} · 측정 {w.count}회
                </div>
                {w.gain !== null && <div className="meta">첫 측정 대비 {fd(w.gain)}</div>}
              </div>
              <Sparkline pts={w.pts} />
            </div>
          )}
        </div>
      </section>

      <section className="sec">
        <h2 className="h-title">최근 30일 급여</h2>
        <div className="card card-pad">
          {r.feedings.length === 0 ? (
            <div className="hint">급여 기록이 없어요</div>
          ) : (
            <>
              <FeedStrip list={r.feedings.map((x) => ({ fed_on: x.d, result: x.r }))} now={today} />
              <div className="row-x" style={{ marginTop: 12 }}>
                {f.days === 0 ? `최근 30일 기록이 없어요 · 마지막 기록 ${yd(f.lastDay)}` : `기록한 날 ${f.days}일 · 먹음 ${f.ate}회 · 거부 ${f.refused}회`}
              </div>
              {f.foods.length > 0 && <div className="row-x">주로 먹은 먹이: {f.foods.join(', ')}</div>}
            </>
          )}
        </div>
      </section>

      <section className="sec">
        <h2 className="h-title">혈통</h2>
        <div className="card card-pad">
          {!r.sire && !r.dam ? (
            <div className="hint">부모 정보가 없어요</div>
          ) : (
            <dl className="kv">
              <Parent label="부" n={r.sire} />
              <Parent label="모" n={r.dam} />
            </dl>
          )}
        </div>
      </section>

      <section className="sec">
        <h2 className="h-title">분양자</h2>
        <div className="card card-pad">
          <div className="post-who">
            <b>{r.owner.nickname || '사육자'}</b>
            {r.owner.badge && <span className="tag dark">{r.owner.badge}</span>}
            {r.owner.badge !== '운영자' && typeof r.owner.hz === 'number' && <TierBadge hz={r.owner.hz} />}
          </div>
          <div className="meta">VILLAIN ERA 시작 {yd(r.owner.since)}</div>
        </div>
      </section>

      <section className="sec hint">
        <p>이 이력서는 분양자가 VILLAIN ERA에 남긴 기록을 그대로 보여 줘요. 건강 기록은 들어 있지 않아요.</p>
        <p>{NOT_A_PARTY}</p>
        <ul className="ul">
          {LAW_NOTES.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
        <a className="lnk blue" href={WIMS_URL} target="_blank" rel="noreferrer">
          야생동물종합관리시스템 열기
        </a>
        <p>이 링크를 만든 날 {yd(r.shared_at)}</p>
      </section>
    </div>
  )
}
