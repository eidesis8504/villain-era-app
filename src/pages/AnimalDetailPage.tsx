import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { ArrowLeftRight, Camera, ChevronRight, Egg, FileText, Heart, HeartPulse, Network, QrCode, Stethoscope, Utensils, Weight } from 'lucide-react'
import { Screen } from '../app/Screen'
import { useUI } from '../app/ui'
import { useToday } from '../app/useToday'
import { useKeeper, useRefresh, useTransfers, type Animal, type Keeper, type Origin, type Transfer } from '../data/keeper'
import { ageParts } from '../lib/age'
import { gap, isoDay, yd } from '../lib/date'
import { fd, fw, nm, sexLbl, STATUS_LABEL, type AnimalStatus } from '../lib/format'
import { spOf } from '../lib/species'
import { errMsg, publicUrl, supabase } from '../lib/supabase'
import { openTransfer } from '../lib/transfer'
import { ErrorBox, Sparkline, Spinner } from '../ui/kit'
import { useMyShares } from '../data/adopt'
import { useMatings } from '../data/breeding'
import { useHealthLogs, useVetVisits } from '../data/health'
import type { Mating } from '../lib/breeding'
import { FEED_RESULT_LABEL, REFUSE_ALERT } from '../lib/feeding'
import { LEVEL_LABEL, type HealthLog, type VetVisit } from '../lib/health'
import { FeedingSheet } from './FeedingSheet'
import { feedLine } from './FeedingPages'
import { FeedStrip } from './FeedStrip'
import { ResumeSheet } from './ResumeSheet'
import { TransferSheet, WeightSheet } from './sheets'

// k: 정렬 값 (앞 10자가 날짜), kind: 아이콘과 이름, warn: 살펴볼 것
type Ev = { k: string; kind: string; warn?: boolean; title: string; sub: string }

const ITEMS = (t: Transfer) =>
  [t.include_weights && '체중 기록', t.include_lineage && '혈통 정보', t.include_clutches && '산란 기록'].filter(Boolean).join(', ') ||
  '기본 정보만'

function feed(k: Keeper, a: Animal, sent: Transfer[], logs: HealthLog[], visits: VetVisit[], matings: Mating[]): Ev[] {
  const ev: Ev[] = []
  matings
    .filter((m) => m.female_id === a.id || m.male_id === a.id)
    .slice(-5)
    .forEach((m) => {
      const partner = k.A(m.female_id === a.id ? m.male_id : m.female_id)
      ev.push({ k: m.paired_on + '.m', kind: '메이팅', title: partner ? nm(partner) : '상대 미상', sub: m.locked ? '락 확인' : m.note })
    })
  const br = k.breeders.find((b) => b.female_id === a.id)
  if (br?.gravid_on) {
    ev.push({ k: br.gravid_on + '.g', kind: '그라비드', title: '확인', sub: br.lay_expected_on ? `산란 예정 ${yd(br.lay_expected_on)}` : '' })
  }
  logs.slice(-10).forEach((x) =>
    ev.push({
      k: x.logged_on + '.h' + x.id,
      kind: '증상',
      warn: !x.resolved_on,
      title: `${x.area} · ${LEVEL_LABEL[x.level]}` + (x.resolved_on ? ' (해결)' : ''),
      sub: x.note,
    }),
  )
  visits.slice(-5).forEach((v) =>
    ev.push({
      k: v.visited_on + '.v' + v.id,
      kind: '진료',
      title: `${v.clinic || '병원'}${v.diagnosis ? ' · ' + v.diagnosis : ''}`,
      sub: v.next_visit ? `재진 ${yd(v.next_visit)}` : v.treatment,
    }),
  )
  const w = k.ws(a.id)
  w.forEach((x, i) => {
    const p = w[i - 1]
    const df = p ? Math.round((x.grams - p.grams) * 10) / 10 : null
    ev.push({
      k: x.measured_on,
      kind: '체중',
      warn: df !== null && df < 0,
      title: fw(x.grams) + (df === null ? '' : ` (${fd(df)})`),
      sub: p ? '' : '첫 측정',
    })
  })
  k.fs(a.id)
    .slice(-10)
    .forEach((x) => {
      ev.push({
        k: x.fed_on + '.' + String(x.id).padStart(9, '0'),
        kind: '급여',
        warn: x.result === 'refused',
        title: FEED_RESULT_LABEL[x.result] + (x.food ? ` · ${x.food}` : '') + (x.amount ? ` ${x.amount}` : ''),
        sub: x.note,
      })
    })
  k.clutches
    .filter((c) => c.dam_id === a.id || c.sire_id === a.id)
    .forEach((c) => {
      const partner = k.A(c.dam_id === a.id ? c.sire_id : c.dam_id)
      const inc = k.incub(c)
      ev.push({
        k: c.laid_on,
        kind: '산란',
        title: `${c.seq}차 · 알 ${c.eggs} (유정 ${c.fertile})`,
        sub: `페어 ${nm(partner)} · ` + (inc ? `인큐 중 ${inc}개` : '완료'),
      })
      const by = new Map<string, string[]>()
      for (const kid of k.hatched(c)) {
        const d = kid.hatch_date ?? c.laid_on
        by.set(d, [...(by.get(d) ?? []), kid.code])
      }
      for (const [d, codes] of by) {
        ev.push({ k: d + '~', kind: '부화', title: `${c.seq}차 · ${codes.length}마리`, sub: codes.join(', ') })
      }
      if (c.dead) {
        const d = c.dead_on ?? c.laid_on
        ev.push({
          k: d + '~',
          kind: '폐사',
          warn: true,
          title: `${c.seq}차 알 ${c.dead}개`,
          sub: c.dead_note ?? '',
        })
      }
    })
  for (const t of sent) {
    const d = isoDay(t.created_at)
    ev.push({
      k: d + '~~',
      kind: '분양',
      title: t.claimed_at
        ? `${t.claimer?.nickname ?? '회원'}님이 인수 완료`
        : t.canceled_at
          ? `분양 취소 (코드 ${t.code})`
          : `${t.recipient_label || '분양'} · 코드 ${t.code} 발급`,
      sub: '전달: ' + ITEMS(t),
    })
  }
  const o = a.origin as Origin | null
  if (o?.from || o?.received_on) {
    ev.push({
      k: (o.received_on ?? '') + '~~',
      kind: '분양',
      title: `${o.from ?? '회원'}님에게서 분양받음`,
      sub: '전달: ' + (o.items || '기본 정보만'),
    })
  }
  if (a.status !== 'external' && a.hatch_date) {
    const s = k.A(a.sire_id)
    const d = k.A(a.dam_id)
    ev.push({
      k: a.hatch_date,
      kind: '해칭',
      title: '태어난 날',
      sub: a.sire_id || a.dam_id ? `부 ${s ? nm(s) : '미상'} · 모 ${d ? nm(d) : '미상'}` : '부모 미상',
    })
  }
  return ev.sort((x, y) => (x.k < y.k ? 1 : -1)).slice(0, 20)
}

const EV_ICON: Record<string, ReactNode> = {
  급여: <Utensils size={18} />,
  체중: <Weight size={18} />,
  증상: <HeartPulse size={18} />,
  진료: <Stethoscope size={18} />,
  메이팅: <Heart size={18} />,
  그라비드: <Egg size={18} />,
  산란: <Egg size={18} />,
  부화: <Egg size={18} />,
  폐사: <Egg size={18} />,
  해칭: <Egg size={18} />,
  분양: <ArrowLeftRight size={18} />,
}

// 활동 기록: 달마다 묶고, 같은 날은 날짜를 한 번만 적는다
function Timeline({ evs }: { evs: Ev[] }) {
  const months = new Map<string, Ev[]>()
  for (const e of evs) {
    const m = /^\d{4}-\d\d/.test(e.k) ? `${e.k.slice(0, 4)}년 ${Number(e.k.slice(5, 7))}월` : '날짜 모름'
    months.set(m, [...(months.get(m) ?? []), e])
  }
  return (
    <>
      {[...months].map(([m, list]) => (
        <Fragment key={m}>
          <h3 className="grp">{m}</h3>
          <div className="rows log">
            {list.map((e, i) => {
              const day = e.k.slice(8, 10)
              const same = i > 0 && list[i - 1].k.slice(0, 10) === e.k.slice(0, 10)
              return (
                <div key={i} className="row">
                  <span className="log-d">{!same && day && !day.startsWith('~') ? `${Number(day)}일` : ''}</span>
                  <span className={`log-i${e.warn ? ' warn' : ''}`}>{EV_ICON[e.kind]}</span>
                  <span className="grow">
                    <span className="row-t">
                      {e.kind} <span className={e.warn ? 'warn' : undefined}>{e.title}</span>
                    </span>
                    {e.sub && <span className="meta">{e.sub}</span>}
                  </span>
                </div>
              )
            })}
          </div>
        </Fragment>
      ))}
    </>
  )
}

// 알림을 눌러 다른 개체로 넘어가면 열어 둔 창과 쓰던 값을 새로 시작한다 (다른 개체에 저장되지 않게)
export default function AnimalDetailPage() {
  const { id = '' } = useParams()
  return <AnimalDetail key={id} id={id} />
}

function AnimalDetail({ id }: { id: string }) {
  const nav = useNavigate()
  const ui = useUI()
  const refresh = useRefresh()
  const k = useKeeper()
  const T = useToday()
  const transfersQ = useTransfers()
  // ?feed=1 (제품 QR로 시작해 첫 개체를 등록한 직후): 급여 기록을 한 번 열고 주소에서 표시를 지운다
  const [params, setParams] = useSearchParams()
  const [sheet, setSheet] = useState<null | 'weight' | 'transfer' | 'feeding' | 'resume'>(() =>
    params.get('feed') === '1' ? 'feeding' : null,
  )
  // 분양 이력서 링크가 살아 있는 개체
  const sharesQ = useMyShares()
  const shares = sharesQ.data
  useEffect(() => {
    if (params.has('feed')) setParams({}, { replace: true })
  }, [params, setParams])
  const logsQ = useHealthLogs()
  const visitsQ = useVetVisits()
  const matingsQ = useMatings()
  const [showCode, setShowCode] = useState<Transfer | null>(null)
  const [cancelling, setCancelling] = useState(false)
  const busy = useRef(false)
  const a = k.A(id)

  if (k.error) return <Screen title="개체 상세" back="/animals"><ErrorBox error={k.error} onRetry={k.retry} /></Screen>
  if (k.loading || (k.fetching && !a)) return <Screen title="개체 상세" back="/animals"><Spinner center /></Screen>
  if (!a) return <Screen title="개체 상세" back="/animals"><div className="empty">개체를 찾을 수 없어요</div></Screen>

  const l = k.lastW(a.id)
  const fsum = k.feedSum(a.id)
  const myLogs = (logsQ.data ?? []).filter((x) => x.animal_id === a.id)
  const myVisits = (visitsQ.data ?? []).filter((x) => x.animal_id === a.id)
  const openLogs = myLogs.filter((x) => !x.resolved_on)
  const nextVisit = myVisits.map((v) => v.next_visit).filter((d): d is string => !!d && d >= T).sort()[0]
  const sire = k.A(a.sire_id)
  const dam = k.A(a.dam_id)
  const cs = k.clutches.filter((c) => (a.sex === 'F' ? c.dam_id === a.id : c.sire_id === a.id))
  const kids = k.animals.filter((x) => x.dam_id === a.id || x.sire_id === a.id)
  // 못 받은 목록은 '없음'이 아니라 '불러오는 중'이나 '불러오지 못했어요'로 보인다
  const missing = (q: { data: unknown; error: unknown }) => (q.data !== undefined ? '' : q.error ? '불러오지 못했어요' : '불러오는 중…')
  const extra = [logsQ, visitsQ, matingsQ, transfersQ]
  const extraFailed = extra.filter((q) => q.error && q.data === undefined)
  const extraLoading = extra.some((q) => q.data === undefined && !q.error)
  const sent = (transfersQ.data ?? []).filter((t) => t.animal_id === a.id && t.owner_id === a.owner_id)
  const evs = feed(k, a, sent, myLogs, myVisits, matingsQ.data ?? [])
  const open = openTransfer(sent)
  const pending = open?.t
  const claimed = sent.find((t) => t.claimed_at)
  const photo = a.photo_path ? publicUrl('animal-photos', a.photo_path) : ''

  // 열린 코드는 개체 상태가 무엇이든 보여 준다 (취소할 수 있어야 한다)
  const statusTxt = open
    ? open.expired
      ? '분양 코드가 만료됐어요 · 취소한 뒤 새 코드를 만들어 주세요'
      : `${a.status === 'sold' ? '분양 진행 중' : '아직 쓸 수 있는 분양 코드가 있어요'} · 코드 ${open.t.code.slice(0, 4)}-${open.t.code.slice(4)} · 받는 사람이 코드를 입력하면 기록이 전달돼요`
    : a.status === 'sold'
      ? claimed
        ? `분양 완료 · ${claimed.claimer?.nickname ?? '회원'} · ${yd(isoDay(claimed.claimed_at!))}`
        : missing(transfersQ)
          ? `분양 기록 · ${missing(transfersQ)}`
          : '분양 완료'
      : a.status === 'external'
        ? '외부 개체 · 혈통 추적용으로 등록됨'
        : a.status === 'dead'
          ? '폐사 처리된 개체'
          : ''

  const cancelTransfer = async () => {
    if (!pending || busy.current) return
    if (!cancelling) return setCancelling(true)
    busy.current = true
    const { error } = await supabase.rpc('cancel_transfer', { p_id: pending.id })
    if (!error) await refresh('animals', 'transfers')
    busy.current = false
    setCancelling(false)
    if (error) return ui.toast(errMsg(error, '분양을 취소하지 못했어요'), 'warn')
    ui.toast(a.status === 'sold' ? '분양을 취소했어요 · 다시 사육 중으로 바뀌었어요' : '분양 코드를 취소했어요')
  }

  const age = ageParts(a.hatch_date, T)
  const feedWarn = fsum.refuseStreak >= REFUSE_ALERT || fsum.overdue
  const lastOpen = openLogs[openLogs.length - 1]
  const parent = (x: Animal | null, pid: string | null) => (x ? nm(x) : pid ? '미등록' : '미상')

  // 기록 한 줄: 왼쪽에 이름, 오른쪽에 최근 상태. 누르면 그 기록 화면으로 간다
  const line = (test: string, icon: ReactNode, label: string, value: ReactNode, onClick: () => void, warn = false, viz?: ReactNode) => (
    <button type="button" className={`row${viz ? ' has-viz' : ''}`} data-test={test} onClick={onClick}>
      <span className="row-ic">{icon}</span>
      <span className="row-t grow">{label}</span>
      <span className={`row-v${warn ? ' warn' : ''}`}>{value}</span>
      <ChevronRight size={18} className="chev" />
      {viz && <span className="viz">{viz}</span>}
    </button>
  )

  return (
    <Screen title="" back="/animals" right={{ label: '편집', onClick: () => nav(`/animals/${a.id}/edit`) }} wide>
      <div className="detail">
        <div style={{ minWidth: 0 }}>
          <button type="button" className={`hero${photo ? ' photo' : ''}`} data-test="animal-photo" aria-label={photo ? '사진 바꾸기' : undefined} onClick={() => nav(`/animals/${a.id}/edit`)}>
            {photo ? (
              <img src={photo} alt={`${nm(a)} 사진`} />
            ) : (
              <>
                <Camera size={24} />
                <span>사진 추가</span>
              </>
            )}
          </button>

          <div className="detail-pad">
            <div className="who">
              <h1 className="h-display">{nm(a)}</h1>
              {a.status !== 'keeping' && <span className="tag">{STATUS_LABEL[a.status as AnimalStatus]}</span>}
            </div>
            <div className="who-x">
              {sexLbl(a.sex)} · {a.morph || '모프 미정'}
            </div>
            <div className="meta">
              {spOf(a)} · <span className="code">{a.code}</span>
            </div>

            {statusTxt && (
              <div className="card card-pad" style={{ marginTop: 16, fontSize: 14, lineHeight: '21px', color: 'var(--sub)', display: 'flex', flexDirection: 'column', gap: 12 }}>
                <span>{statusTxt}</span>
                {pending && (
                  <div style={{ display: 'flex', gap: 8 }}>
                    {!open.expired && (
                      <button type="button" className="btn btn-outline btn-xs" style={{ flex: 1 }} onClick={() => setShowCode(pending)}>
                        코드 · QR 보기
                      </button>
                    )}
                    <button type="button" data-test="transfer-cancel" className={`btn btn-danger btn-xs${cancelling ? ' on' : ''}`} style={{ flex: 1 }} onClick={cancelTransfer}>
                      {cancelling ? '한 번 더 누르면 취소' : '분양 취소'}
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="card specs" data-test="animal-specs">
              <div className="spec">
                <span>체중</span>
                <b>
                  {l ? (
                    <>
                      {fw(l.g).split(' ')[0]}
                      <small>{fw(l.g).split(' ')[1]}</small>
                    </>
                  ) : (
                    '-'
                  )}
                </b>
                <span className={l && l.diff !== null && l.diff < 0 ? 'warn' : undefined}>{l ? (l.diff === null ? '첫 측정' : fd(l.diff)) : '기록 없음'}</span>
              </div>
              <div className="spec">
                <span>나이</span>
                <b>
                  {age.length
                    ? age.map((x, i) => (
                        <Fragment key={x.u}>
                          {i > 0 && ' '}
                          {x.n}
                          <small>{x.u}</small>
                        </Fragment>
                      ))
                    : '-'}
                </b>
                <span>{a.hatch_date ? yd(a.hatch_date) : '해칭일 미상'}</span>
              </div>
              <div className="spec">
                <span>마지막 급여</span>
                <b>
                  {!fsum.last ? (
                    '-'
                  ) : fsum.daysSince === 0 ? (
                    '오늘'
                  ) : (
                    <>
                      {fsum.daysSince}
                      <small>일 전</small>
                    </>
                  )}
                </b>
                <span className={feedWarn ? 'warn' : undefined}>{fsum.last ? FEED_RESULT_LABEL[fsum.last.result] : '기록 없음'}</span>
              </div>
            </div>

            <div className="cta">
              <button type="button" data-test="feed-open" className="btn btn-primary" onClick={() => setSheet('feeding')}>
                급여 기록
              </button>
              <button type="button" data-test="weight-open" className="btn btn-outline" onClick={() => setSheet('weight')}>
                체중 기록
              </button>
            </div>

            <section className="sec">
            <h2 className="h-title">기록</h2>
            <div className="rows">
              {line('row-feeding', <Utensils size={20} />, '급여', fsum.last ? feedLine(fsum) : '기록 없음', () => nav(`/animals/${a.id}/feeding`), feedWarn, fsum.last && <FeedStrip list={k.fs(a.id)} days={14} bare />)}
              {line('row-weight', <Weight size={20} />, '체중', l ? `${fw(l.g)} · ${yd(l.date)}` : '기록 없음', () => nav(`/animals/${a.id}/weight`), false, k.ws(a.id).length > 1 && <Sparkline pts={k.ws(a.id).slice(-12).map((x) => x.grams)} height={44} />)}
              {line(
                'health-section',
                <HeartPulse size={20} />,
                '건강',
                lastOpen
                  ? `${lastOpen.area} · ${LEVEL_LABEL[lastOpen.level]}${openLogs.length > 1 ? ` 외 ${openLogs.length - 1}건` : ''}`
                  : missing(logsQ) ||
                      (nextVisit ? `다음 재진 ${yd(nextVisit)} (D-${gap(T, nextVisit)})` : missing(visitsQ) || '진행 중인 증상 없음'),
                () => nav(`/animals/${a.id}/health`),
                !!lastOpen,
              )}
              {line(
                'row-clutch',
                <Egg size={20} />,
                a.sex === 'F' ? '산란' : '페어 산란',
                `${cs.length}${a.sex === 'F' ? '차' : '회'} · 알 ${cs.reduce((n, c) => n + c.eggs, 0)} · 자손 ${kids.length}`,
                () => nav(a.sex === 'F' && k.breeders.some((b) => b.female_id === a.id) ? `/clutch/${a.id}` : '/clutch'),
              )}
              {line(
                'row-lineage',
                <Network size={20} />,
                '혈통',
                `부 ${parent(sire, a.sire_id)} · 모 ${parent(dam, a.dam_id)} · COI ${(k.lineage.F(a.id) * 100).toFixed(2)}%`,
                () => nav(`/animals/${a.id}/lineage`),
              )}
            </div>

            </section>
            <section className="sec">
            <h2 className="h-title">분양과 라벨</h2>
            <div className="rows">
              {line('resume-open', <FileText size={20} />, '분양 이력서', missing(sharesQ) || (shares?.has(a.id) ? '링크 켜짐' : '링크 만들기'), () => setSheet('resume'))}
              {line('transfer-open', <ArrowLeftRight size={20} />, '분양 이전', '코드로 넘기기', () => {
                if (open?.expired) return ui.toast('만료된 분양 코드를 먼저 취소해 주세요', 'warn')
                if (open) return setShowCode(open.t)
                if (a.status !== 'keeping') return ui.toast('사육 중인 개체만 분양 이전할 수 있어요', 'warn')
                setSheet('transfer')
              })}
              {line('row-qr', <QrCode size={20} />, 'QR 라벨', '', () => nav(`/animals/${a.id}/qr`))}
            </div>
            </section>
          </div>
        </div>

        <section className="detail-pad sec" style={{ minWidth: 0, paddingBottom: 32 }}>
          <h2 className="h-title">활동 기록</h2>
          {extraFailed.length > 0 ? (
            <div className="hint" data-test="log-missing" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              일부 기록을 불러오지 못했어요
              <button type="button" className="btn btn-outline btn-xs" onClick={() => extraFailed.forEach((q) => void q.refetch())}>
                다시 시도
              </button>
            </div>
          ) : (
            extraLoading && <div className="hint">기록을 불러오는 중…</div>
          )}
          {evs.length > 0 ? (
            <Timeline evs={evs} />
          ) : (
            !extraLoading &&
            !extraFailed.length && (
              <div className="card card-pad hint">아직 기록이 없어요{a.status === 'keeping' && ' · 급여나 체중을 기록하면 여기에 모여요'}</div>
            )
          )}
        </section>
      </div>
      {sheet === 'weight' && <WeightSheet k={k} animal={a} onClose={() => setSheet(null)} />}
      {sheet === 'feeding' && <FeedingSheet k={k} animal={a} onClose={() => setSheet(null)} />}
      {sheet === 'transfer' && <TransferSheet animal={a} onClose={() => setSheet(null)} />}
      {sheet === 'resume' && <ResumeSheet animal={a} token={shares?.get(a.id) ?? null} onClose={() => setSheet(null)} />}
      {showCode && <TransferSheet animal={a} existing={showCode} onClose={() => setShowCode(null)} />}
    </Screen>
  )
}
