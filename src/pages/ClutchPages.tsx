import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { ChevronRight } from 'lucide-react'
import { Screen } from '../app/Screen'
import { useUI } from '../app/ui'
import { useToday } from '../app/useToday'
import { useKeeper, useRefresh, type Animal, type Breeder, type Clutch, type Keeper } from '../data/keeper'
import { useEggChecks, useMatings } from '../data/breeding'
import { breedTimeline, EGG_STATUS_LABEL, gravidOpen, hatchNote, hatchShort, incubationRange } from '../lib/breeding'
import { gap, today, yd } from '../lib/date'
import { dateErr } from '../lib/dateErr'
import { nm, sexMark } from '../lib/format'
import { dDay } from '../lib/home'
import { spInfo, spOf } from '../lib/species'
import { errMsg, publicUrl, supabase } from '../lib/supabase'
import { ErrorBox, Field, PairCard, Sheet, Spinner, Stepper } from '../ui/kit'
import { EggCheckSheet, GravidSheet, maleOptions, MatingSheet } from './BreedingSheets'
import { AnimalThumb } from './shared'

// 산란 암컷 등록. female을 주면 그 암컷의 페어 수컷만 정하거나 바꾼다
function BreederSheet({ k, female, onClose }: { k: Keeper; female?: Animal; onClose: () => void }) {
  const ui = useUI()
  const refresh = useRefresh()
  const row = female && k.breeders.find((b) => b.female_id === female.id)
  const [f, setF] = useState(female?.id ?? '')
  const [m, setM] = useState(row?.male_id ?? '')
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const fems = female ? [female] : k.animals.filter((a) => a.sex === 'F' && a.status === 'keeping' && !k.breeders.some((b) => b.female_id === a.id))
  const pi = f && m ? k.lineage.pairInfo(m, f, k.coiLimit) : null
  const bl = !!pi?.blocked

  const save = async () => {
    if (busy) return
    if (bl) return ui.toast('기준을 넘는 페어라 등록할 수 없어요', 'warn')
    if (!f) return setTried(true)
    setBusy(true)
    const { error } = row
      ? await supabase.from('breeders').update({ male_id: m || null }).eq('female_id', f)
      : await supabase.from('breeders').insert({ female_id: f, male_id: m || null })
    if (error) {
      setBusy(false)
      return ui.toast(errMsg(error, female ? '저장하지 못했어요' : '등록하지 못했어요'), 'warn')
    }
    await refresh('breeders')
    ui.toast(female ? `페어 수컷 · ${m ? nm(k.A(m)) : '미지정'}` : `${nm(k.A(f))} 산란 암컷 등록`)
    onClose()
  }

  return (
    <Sheet title={female ? `페어 수컷 · ${nm(female)}` : '산란 암컷 등록'} onClose={onClose}>
      <div className="stack">
        <div className="duo">
          <Field label="암컷">
            <select
              className="input"
              value={f}
              disabled={!!female}
              onChange={(e) => {
                setF(e.target.value)
                if (m && spOf(k.A(m)) !== spOf(k.A(e.target.value))) setM('')
              }}
            >
              <option value="">{fems.length ? '암컷 선택' : '등록 가능한 암컷 없음'}</option>
              {fems.map((a) => (
                <option key={a.id} value={a.id}>
                  {nm(a)} · {a.code}
                </option>
              ))}
            </select>
          </Field>
          <Field label="페어 수컷">
            <select className="input" value={m} onChange={(e) => setM(e.target.value)}>
              <option value="">{female ? '미지정' : '나중에 지정'}</option>
              {maleOptions(k, k.A(f), m)}
            </select>
          </Field>
        </div>
        {pi && <PairCard pi={pi} showCommon={false} />}
        {(bl || (tried && !f)) && <div className="err" role="alert">{bl ? `근친 페어링 차단 — COI ${pi!.txt}` : '암컷을 선택해 주세요'}</div>}
        <button type="button" data-test="breeder-save" className={`btn btn-primary${bl ? ' off' : ''}`} onClick={save} disabled={busy}>
          {busy ? '저장 중…' : '저장'}
        </button>
      </div>
    </Sheet>
  )
}

// 아비를 모르는 산란도 등록할 수 있다. 고르는 것을 잊은 경우와 구분하려고 값을 따로 둔다
const UNKNOWN = '-'

function ClutchSheet({ k, damId, onClose }: { k: Keeper; damId: string; onClose: () => void }) {
  const ui = useUI()
  const refresh = useRefresh()
  const dam = k.A(damId)!
  const spi = spInfo(dam)
  const breeder = k.breeders.find((b) => b.female_id === damId)
  const [date, setDate] = useState(today())
  const [m, setM] = useState(breeder?.male_id ?? '')
  const [eggs, setEggs] = useState(spi.eggsDef)
  const [fert, setFert] = useState(spi.eggsDef)
  const [temp, setTemp] = useState('23.0')
  const [range, setRange] = useState<{ from: string; to: string } | null>(null)
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const n = k.clutches.filter((c) => c.dam_id === damId).reduce((x, c) => Math.max(x, c.seq), 0) + 1
  const sire = m === UNKNOWN ? '' : m
  const pi = sire ? k.lineage.pairInfo(sire, damId, k.coiLimit) : null
  const bl = !!pi?.blocked
  const dErr = dateErr(date, today())
  const tempN = Number(temp)
  const tempOk = temp.trim() !== '' && tempN >= 15 && tempN <= 40
  const auto = tempOk && date ? incubationRange(dam.species, tempN, date) : null
  const exp = range ?? auto
  const err = bl ? `근친 페어링 차단 — COI ${pi!.txt}가 기준 ${k.coiLimit}%를 넘어요` : ''
  const rangeErr = fert > 0 && exp && (!exp.from || !exp.to) ? '부화 예정일을 골라 주세요' : ''

  const save = async () => {
    if (busy) return
    if (bl) return ui.toast(`차단: ${nm(k.A(m))} × ${nm(dam)} COI ${pi!.txt}`, 'warn')
    if (!m) setTried(true)
    const no = dErr || (!m && '부(수컷)를 골라 주세요. 모르면 미상을 고르면 돼요') || rangeErr
    if (no) return ui.toast(no, 'warn')
    setBusy(true)
    const { error } = await supabase.from('clutches').insert({
      dam_id: damId,
      sire_id: sire || null,
      seq: n,
      laid_on: date,
      eggs,
      fertile: fert,
      incubation_temp: tempOk ? Math.round(tempN * 10) / 10 : null,
      expected_from: exp?.from || null,
      expected_to: exp && exp.to >= exp.from ? exp.to || null : exp?.from || null,
    })
    if (error) {
      setBusy(false)
      return ui.toast(errMsg(error, '산란을 등록하지 못했어요'), 'warn')
    }
    await refresh('clutches')
    ui.toast(`${n}차 산란 등록 · 유정 ${fert}개 인큐 시작`)
    onClose()
  }

  return (
    <Sheet title={`${n}차 산란 등록 · ${nm(dam)}`} onClose={onClose}>
      <div className="stack">
        <div className="duo">
          <Field label="산란일" error={dErr}>
            <input type="date" className={`input mono${dErr ? ' bad' : ''}`} value={date} max={today()} onChange={(e) => (setDate(e.target.value), setRange(null))} />
          </Field>
          <Field label="부 (수컷)" error={tried && !m && '부(수컷)를 골라 주세요'}>
            <select className="input" value={m} onChange={(e) => setM(e.target.value)}>
              <option value="">수컷 선택</option>
              <option value={UNKNOWN}>미상</option>
              {maleOptions(k, dam, sire)}
            </select>
          </Field>
        </div>
        {pi && <PairCard pi={pi} />}
        <div className="duo">
          <Field label="알 수">
            <Stepper
              value={eggs}
              onDec={() => {
                const e = Math.max(1, eggs - 1)
                setEggs(e)
                setFert(Math.min(fert, e))
              }}
              onInc={() => setEggs(Math.min(spi.eggsMax, eggs + 1))}
            />
          </Field>
          <Field label="유정란">
            <Stepper value={fert} onDec={() => setFert(Math.max(0, fert - 1))} onInc={() => setFert(Math.min(eggs, fert + 1))} />
          </Field>
        </div>
        <div className="hint">무정란 {eggs - fert}개는 폐기로, 유정란은 인큐 중으로 기록돼요</div>
        {fert > 0 && (
          <>
            <Field label="인큐 온도 (°C)" error={!tempOk && '15~40°C 사이로 입력해 주세요'}>
              <input
                className={`input${tempOk ? '' : ' bad'}`}
                inputMode="decimal"
                data-test="incubation-temp"
                value={temp}
                onChange={(e) => (setTemp(e.target.value), setRange(null))}
              />
            </Field>
            {exp && (
              <Field label="부화 예정" hint={<div className="hint">온도와 종에 맞춘 기본값이에요(감수 전). 7일 전과 당일에 알려 드려요.</div>}>
                <div className="duo">
                  <input type="date" aria-label="부화 예정 시작" className="input" value={exp.from} onChange={(e) => setRange({ from: e.target.value, to: exp.to })} />
                  <input type="date" aria-label="부화 예정 끝" className="input" value={exp.to} min={exp.from} onChange={(e) => setRange({ from: exp.from, to: e.target.value })} />
                </div>
              </Field>
            )}
          </>
        )}
        {(err || rangeErr) && <div className="err" role="alert">{err || rangeErr}</div>}
        <button type="button" data-test="clutch-save" className={`btn btn-primary${bl || dErr ? ' off' : ''}`} onClick={save} disabled={busy}>
          {bl ? '차단됨 — 등록 불가' : busy ? '저장 중…' : '저장'}
        </button>
      </div>
    </Sheet>
  )
}

function HatchSheet({ k, clutch, onClose }: { k: Keeper; clutch: Clutch; onClose: () => void }) {
  const ui = useUI()
  const refresh = useRefresh()
  // 저장 뒤 목록이 먼저 바뀌어도 창이 닫히기 전에 '알보다 많아요'가 뜨지 않게, 연 때의 수를 쓴다
  const [inc] = useState(() => k.incub(clutch))
  const [hatched, setHatched] = useState(inc)
  const [dead, setDead] = useState(0)
  const [date, setDate] = useState(today())
  const [note, setNote] = useState('')
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const over = hatched + dead > inc
  const dErr = dateErr(date, today(), clutch.laid_on)
  const sire = k.A(clutch.sire_id)
  const dam = k.A(clutch.dam_id)

  const save = async () => {
    if (busy) return
    if (over || hatched + dead === 0) return setTried(true)
    if (dErr) return ui.toast(dErr, 'warn')
    setBusy(true)
    const { data, error } = await supabase.rpc('record_hatch', {
      p_clutch: clutch.id,
      p_hatched: hatched,
      p_dead: dead,
      p_date: date,
      p_note: note,
    })
    if (error) {
      setBusy(false)
      return ui.toast(errMsg(error, '기록하지 못했어요'), 'warn')
    }
    await refresh('animals', 'clutches', 'notifications')
    const ids = (data ?? []).map((x) => x.code)
    ui.toast(ids.length ? `${ids[0]}${ids.length > 1 ? ` 외 ${ids.length - 1}마리` : ''} 자동 등록 · 부모 연결됨` : `폐사 ${dead}개 기록`)
    onClose()
  }

  return (
    <Sheet title={`${clutch.seq}차 부화 · 폐사 기록`} onClose={onClose}>
      <div className="stack">
        <div className="hint">
          인큐 중인 알 {inc}개 · 산란 {yd(clutch.laid_on)} · {gap(clutch.laid_on, today())}일째
        </div>
        <div className="duo">
          <Field label="부화">
            <Stepper value={hatched} onDec={() => setHatched(Math.max(0, hatched - 1))} onInc={() => setHatched(Math.min(inc - dead, hatched + 1))} />
          </Field>
          <Field label="폐사·실패">
            <Stepper warn value={dead} onDec={() => setDead(Math.max(0, dead - 1))} onInc={() => setDead(Math.min(inc - hatched, dead + 1))} />
          </Field>
        </div>
        <Field label="날짜" error={dErr}>
          <input type="date" className={`input${dErr ? ' bad' : ''}`} value={date} min={clutch.laid_on} max={today()} onChange={(e) => setDate(e.target.value)} />
        </Field>
        {dead > 0 && (
          <Field label="폐사 사유 · 선택">
            <input className="input" value={note} maxLength={100} onChange={(e) => setNote(e.target.value)} placeholder="예: 곰팡이, 함몰" />
          </Field>
        )}
        {hatched > 0 && (
          <div className="note" style={{ background: 'var(--fill)' }}>
            <span>
              <b>{hatched}마리가 새 개체로 등록돼요.</b> VE- ID를 자동으로 만들고 부모(부 {sire ? nm(sire) : '미상'} · 모 {nm(dam)})를 이어 드려요.
            </span>
          </div>
        )}
        {(over || (tried && hatched + dead === 0)) && <div className="err" role="alert">{over ? '인큐 중인 알보다 많아요' : '부화 또는 폐사 수를 입력해 주세요'}</div>}
        <button type="button" data-test="hatch-save" className="btn btn-primary" onClick={save} disabled={busy}>
          {busy ? '저장 중…' : '저장'}
        </button>
      </div>
    </Sheet>
  )
}

export function ClutchPage() {
  const nav = useNavigate()
  const k = useKeeper()
  const T = useToday()
  const [sheet, setSheet] = useState(false)
  const cl = k.clutches
  const sum = (list: Clutch[], fn: (c: Clutch) => number) => list.reduce((n, c) => n + fn(c), 0)

  // 줄 오른쪽에 적는 지금 상태: 인큐 중 → 산란 예정
  const now = (b: Breeder, cs: Clutch[]) => {
    const inc = sum(cs, k.incub)
    if (inc) {
      const next = cs.filter((c) => k.incub(c) && c.expected_from).sort((x, y) => (x.expected_from! < y.expected_from! ? -1 : 1))[0]
      return { v: `인큐 ${inc}`, sub: next ? hatchShort(next.expected_from!, next.expected_to, T) : '' }
    }
    if (gravidOpen(b, k.clutches) && b.lay_expected_on) return { v: dDay(gap(T, b.lay_expected_on)), sub: '산란 예정' }
    return null
  }

  return (
    <Screen title="산란 관리" back="/" right={k.loading || k.error ? undefined : { label: '암컷 등록', onClick: () => setSheet(true) }} wide>
      {k.error ? (
        <ErrorBox error={k.error} onRetry={k.retry} />
      ) : k.loading ? (
        <Spinner center />
      ) : !k.breeders.length ? (
        <div className="page">
          <div className="empty-card">
            <div className="row-t">등록된 산란 암컷이 없어요</div>
            <div className="hint">암컷을 등록하면 메이팅부터 부화까지 이어서 기록할 수 있어요</div>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setSheet(true)}>
              산란 암컷 등록
            </button>
          </div>
        </div>
      ) : (
        <div className="page">
          <div className="card specs four">
            {(
              [
                ['산란', cl.length],
                ['알', sum(cl, (c) => c.eggs)],
                ['인큐 중', sum(cl, k.incub)],
                ['부화', sum(cl, (c) => k.hatched(c).length)],
              ] as const
            ).map(([l, v]) => (
              <div key={l} className="spec">
                <span>{l}</span>
                <b>{v}</b>
              </div>
            ))}
          </div>
          <section className="sec">
            <h2 className="h-title">
              산란 암컷 <span className="sec-n off">{k.breeders.length}</span>
            </h2>
            <div className="rows cols">
              {k.breeders.map((b) => {
                const f = k.A(b.female_id)
                const m = k.A(b.male_id)
                const cs = cl.filter((c) => c.dam_id === b.female_id)
                const st = now(b, cs)
                const dead = sum(cs, (c) => c.dead)
                const last = cs.reduce((x, c) => (c.laid_on > x ? c.laid_on : x), '')
                return (
                  <button type="button" key={b.female_id} data-test="breeder-row" className="row" onClick={() => nav(`/clutch/${b.female_id}`)}>
                    <AnimalThumb path={f?.photo_path ?? null} mark={sexMark(f?.sex ?? 'F')} size={52} />
                    <span className="grow">
                      <span className="row-t">{f?.name || f?.code}</span>
                      <span className="meta">
                        {m ? `× ${nm(m)}` : '페어 미지정'}
                        {last && ` · 최근 산란 ${yd(last)}`}
                      </span>
                      <span className="meta">
                        {cs.length ? `${cs.length}차 · 알 ${sum(cs, (c) => c.eggs)} · 부화 ${sum(cs, (c) => k.hatched(c).length)}${dead ? ` · 폐사 ${dead}` : ''}` : '산란 기록 없음'}
                      </span>
                    </span>
                    {st && (
                      <span className="num">
                        <b>{st.v}</b>
                        <span>{st.sub}</span>
                      </span>
                    )}
                    <ChevronRight size={18} className="chev" />
                  </button>
                )
              })}
            </div>
          </section>
        </div>
      )}
      {sheet && <BreederSheet k={k} onClose={() => setSheet(false)} />}
    </Screen>
  )
}

// 번식 기록은 최근 것부터 이만큼만 펼쳐 둔다
const LOG_MAX = 12

export function ClutchFemalePage() {
  const { id = '' } = useParams()
  const nav = useNavigate()
  const k = useKeeper()
  const [sheet, setSheet] = useState<
    null | { type: 'clutch' } | { type: 'pair' } | { type: 'hatch'; clutch: Clutch } | { type: 'mating' } | { type: 'gravid' } | { type: 'egg'; clutch: Clutch }
  >(null)
  const [allLog, setAllLog] = useState(false)
  const matingsQ = useMatings()
  const eggQ = useEggChecks()
  const T = useToday()
  const f = k.A(id)

  // 받아 둔 기록이 없는데 실패한 것만 오류로 본다
  const failed = [matingsQ, eggQ].filter((q) => q.error && !q.data)
  const err = k.error ?? failed[0]?.error
  const retry = () => {
    k.retry()
    failed.forEach((q) => void q.refetch())
  }
  if (err) return <Screen title="산란" back="/clutch"><ErrorBox error={err} onRetry={retry} /></Screen>
  if (k.loading || matingsQ.isPending || eggQ.isPending || (k.fetching && !f)) return <Screen title="산란" back="/clutch"><Spinner center /></Screen>
  if (!f) return <Screen title="산란" back="/clutch"><div className="empty">개체를 찾을 수 없어요</div></Screen>

  const b = k.breeders.find((x) => x.female_id === id)
  const m = k.A(b?.male_id)
  const cs = k.clutches.filter((c) => c.dam_id === id).sort((x, y) => y.seq - x.seq)
  const pi = m ? k.lineage.pairInfo(m.id, id, k.coiLimit) : null
  const desc = [...k.lineage.desc(id)].map((x) => k.A(x)!).filter(Boolean)
  desc.sort((x, y) => ((x.hatch_date ?? '') < (y.hatch_date ?? '') ? 1 : -1))
  const sum = (fn: (c: Clutch) => number) => cs.reduce((n, c) => n + fn(c), 0)
  const myMatings = (matingsQ.data ?? []).filter((x) => x.female_id === id)
  const csIds = new Set(cs.map((c) => c.id))
  const myEggs = (eggQ.data ?? []).filter((x) => csIds.has(x.clutch_id))
  const timeline = breedTimeline({ matings: myMatings, breeder: b ?? null, clutches: cs, eggChecks: myEggs, hatched: (c) => k.hatched(c as Clutch) })
  // 지금 단계: 인큐 중 알 > 산란 예정(그라비드) > 메이팅 > 대기
  const incubating = cs.some((c) => k.incub(c) > 0)
  // 지난 산란을 나중에 등록하면 차수가 더 커지므로, 차수가 아니라 산란일로 가장 최근 산란을 찾는다
  const latest = cs.reduce<Clutch | null>((x, c) => (x && x.laid_on >= c.laid_on ? x : c), null)
  const lastLay = latest?.laid_on ?? ''
  const gravid = gravidOpen(b, k.clutches)
  const stage = incubating ? 3 : gravid ? 1 : myMatings.some((x) => x.paired_on > lastLay) ? 0 : latest && k.hatched(latest).length ? 4 : -1
  const STEPS = ['메이팅', '그라비드', '산란', '인큐', '부화']

  const layIn = gravid && b?.lay_expected_on ? gap(T, b.lay_expected_on) : null
  // 앞 차수 알이 인큐 중이어도 다음 산란 예정이 있으면 그것부터 알린다 (아래 단계 막대는 그대로 '인큐')
  const now =
    layIn !== null
      ? layIn > 0
        ? `산란까지 ${layIn}일 남았어요`
        : layIn === 0
          ? '오늘이 산란 예정일이에요'
          : `산란 예정일이 ${-layIn}일 지났어요`
      : stage === 3
        ? '알을 인큐베이팅하고 있어요'
        : ['메이팅을 했어요', '그라비드를 확인했어요', '', '', '부화까지 마쳤어요'][stage] || (latest ? `${latest.seq}차 산란이 끝났어요` : '아직 시작하지 않았어요')

  return (
    <Screen title={`산란 · ${nm(f)}`} back="/clutch">
      <div className="page">
        <div className="card card-pad">
          <div className={`h-title${layIn !== null && layIn <= 0 ? ' warn' : ''}`}>{now}</div>
          {layIn !== null && (
            <div className="meta">
              산란 예정 {yd(b!.lay_expected_on)} · 산란통을 준비해 주세요
            </div>
          )}
          <ol className="stages" aria-label="번식 단계">
            {STEPS.map((t, i) => (
              <li key={t} className={`${i <= stage ? 'past' : ''}${i === stage ? ' now' : ''}`} aria-current={i === stage ? 'step' : undefined}>
                {t}
              </li>
            ))}
          </ol>
          <div className="btn-row">
            <button type="button" data-test="mating-open" className="btn btn-outline btn-sm" onClick={() => setSheet({ type: 'mating' })}>
              메이팅 기록
            </button>
            <button type="button" data-test="gravid-open" className="btn btn-outline btn-sm" onClick={() => setSheet({ type: 'gravid' })} disabled={!b}>
              그라비드 체크
            </button>
          </div>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setSheet({ type: 'clutch' })}>
          {(cs[0]?.seq ?? 0) + 1}차 산란 등록
        </button>
        <div className="rows">
          <button type="button" className="row" onClick={() => nav(`/animals/${f.id}`)}>
            <AnimalThumb path={f.photo_path} mark={sexMark(f.sex)} size={44} />
            <span className="grow">
              <span className="row-t">{nm(f)}</span>
              <span className="meta">
                {f.morph || '모프 미정'} · <span className="code">{f.code}</span>
              </span>
            </span>
            <ChevronRight size={18} className="chev" />
          </button>
          <button type="button" data-test="pair-open" className="row" onClick={() => setSheet({ type: 'pair' })}>
            {m ? (
              <AnimalThumb path={m.photo_path} mark={sexMark(m.sex)} size={44} />
            ) : (
              <span className="ph-stripes" style={{ width: 44, height: 44, borderRadius: 10 }}>
                ♂
              </span>
            )}
            <span className="grow">
              <span className="row-t">{m ? nm(m) : '페어 미지정'}</span>
              <span className="meta">{pi ? `페어 수컷 · COI ${pi.txt}` : '함께 번식할 수컷을 정해 주세요'}</span>
            </span>
            <span className="lnk blue">{m ? '바꾸기' : '지정하기'}</span>
          </button>
        </div>

        {cs.length > 0 && (
          <section className="sec">
            <h2 className="h-title">산란 기록</h2>
            <div className="card specs four" style={{ margin: '0 0 12px' }}>
              {(
                [
                  ['알', sum((c) => c.eggs)],
                  ['유정', sum((c) => c.fertile)],
                  ['부화', sum((c) => k.hatched(c).length)],
                  ['폐사', sum((c) => c.dead)],
                ] as const
              ).map(([l, v]) => (
                <div key={l} className="spec">
                  <span>{l}</span>
                  <b>{v}</b>
                </div>
              ))}
            </div>
            <div className="rows">
              {cs.map((c) => {
                const inc = k.incub(c)
                const kids = k.hatched(c)
                const eggs = myEggs.filter((e) => e.clutch_id === c.id).slice(-3)
                return (
                  <div key={c.id} className="clu">
                    <div className="clu-h">
                      <span className="grow">
                        <b className="row-t">{c.seq}차</b>{' '}
                        <span className="meta">
                          {yd(c.laid_on)} · × {c.sire_id ? nm(k.A(c.sire_id)) : '미상'}
                        </span>
                      </span>
                      <span className={`tag${inc ? ' blue' : ''}`}>{inc ? `인큐 중 ${inc}` : '완료'}</span>
                    </div>
                    <div className="row-x">
                      알 {c.eggs} · 유정 {c.fertile} · 무정 {c.eggs - c.fertile}
                      {inc > 0 && ` · 인큐 ${gap(c.laid_on, T)}일째`}
                      {c.dead > 0 && (
                        <span className="warn">
                          {' '}
                          · 폐사 {c.dead}
                          {c.dead_note && ` (${c.dead_note})`}
                        </span>
                      )}
                    </div>
                    {inc > 0 && c.expected_from && (
                      <div className="row-x">
                        부화 예정 {yd(c.expected_from)}~{yd(c.expected_to ?? c.expected_from)}
                        <b>{hatchNote(c.expected_from, c.expected_to, T)}</b>
                        {c.incubation_temp != null && ` · ${Number(c.incubation_temp).toFixed(1)}°C`}
                      </div>
                    )}
                    {eggs.length > 0 && (
                      <div className="chips wrap">
                        {eggs.map((e) => (
                          <span key={e.id} className={`tag${e.status === 'normal' || e.status === 'pipping' ? '' : ' warn'}`}>
                            {yd(e.checked_on).slice(3)} {EGG_STATUS_LABEL[e.status]} {e.count}
                          </span>
                        ))}
                      </div>
                    )}
                    {kids.length > 0 && (
                      <div className="chips wrap">
                        {kids.map((x) => (
                          <button type="button" key={x.id} className="chip sm" onClick={() => nav(`/animals/${x.id}`)}>
                            {x.name || <span className="code">{x.code}</span>}
                          </button>
                        ))}
                      </div>
                    )}
                    {inc > 0 && (
                      <div className="btn-row">
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => setSheet({ type: 'egg', clutch: c })}>
                          알 상태 기록
                        </button>
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => setSheet({ type: 'hatch', clutch: c })}>
                          부화·폐사 기록
                        </button>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </section>
        )}

        {timeline.length > 0 && (
          <section className="sec">
            <h2 className="h-title">번식 기록</h2>
            <div className="rows log">
              {(allLog ? timeline : timeline.slice(0, LOG_MAX)).map((e, i) => (
                <div key={i} className={`row${e.sub ? ' top' : ''}`}>
                  <span className="log-d full">{yd(e.date)}</span>
                  <span className="grow">
                    <span className="row-t">{e.title}</span>
                    {e.sub && <span className="meta">{e.sub}</span>}
                  </span>
                  {e.photo && (
                    <a href={publicUrl('animal-photos', e.photo)} target="_blank" rel="noreferrer" aria-label={`${e.title} 사진 크게 보기`}>
                      <img src={publicUrl('animal-photos', e.photo)} alt="" loading="lazy" className="pic" style={{ display: 'block' }} />
                    </a>
                  )}
                </div>
              ))}
              {timeline.length > LOG_MAX && (
                <button type="button" data-test="breed-log-all" className="row more" onClick={() => setAllLog(!allLog)}>
                  {allLog ? '접기' : `${timeline.length}건 모두 보기`}
                </button>
              )}
            </div>
          </section>
        )}

        {desc.length > 0 && (
          <section className="sec">
            <h2 className="h-title">
              후손 <span className="sec-n off">{desc.length}</span>
            </h2>
            <div className="rows">
              {desc.map((x) => (
                <button type="button" key={x.id} className="row" onClick={() => nav(`/animals/${x.id}`)}>
                  <AnimalThumb path={x.photo_path} mark={sexMark(x.sex)} size={44} />
                  <span className="grow">
                    <span className="row-t">{x.name || x.code}</span>
                    <span className="meta">
                      {x.dam_id === id ? '자녀' : '손주 이하'}
                      {x.hatch_date && ` · ${yd(x.hatch_date)} 부화`}
                    </span>
                  </span>
                  <ChevronRight size={18} className="chev" />
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
      {sheet?.type === 'clutch' && <ClutchSheet k={k} damId={id} onClose={() => setSheet(null)} />}
      {sheet?.type === 'hatch' && <HatchSheet k={k} clutch={sheet.clutch} onClose={() => setSheet(null)} />}
      {sheet?.type === 'pair' && <BreederSheet k={k} female={f} onClose={() => setSheet(null)} />}
      {sheet?.type === 'mating' && <MatingSheet k={k} female={f} onClose={() => setSheet(null)} />}
      {sheet?.type === 'gravid' && b && <GravidSheet k={k} female={f} breeder={b} onClose={() => setSheet(null)} />}
      {sheet?.type === 'egg' && <EggCheckSheet clutch={sheet.clutch} onClose={() => setSheet(null)} />}
    </Screen>
  )
}
