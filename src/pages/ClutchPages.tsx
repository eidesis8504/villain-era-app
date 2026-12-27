import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { Screen } from '../app/Screen'
import { useUI } from '../app/ui'
import { useToday } from '../app/useToday'
import { useKeeper, useRefresh, type Animal, type Clutch, type Keeper } from '../data/keeper'
import { useEggChecks, useMatings } from '../data/breeding'
import { breedTimeline, EGG_STATUS_LABEL, gravidOpen, hatchNote, incubationRange } from '../lib/breeding'
import { gap, today, yd } from '../lib/date'
import { dateErr } from '../lib/dateErr'
import { nm } from '../lib/format'
import { spInfo, spOf } from '../lib/species'
import { errMsg, publicUrl, supabase } from '../lib/supabase'
import { ErrorBox, Field, PairCard, Sheet, Spinner, Stepper } from '../ui/kit'
import { EggCheckSheet, GravidSheet, maleOptions, MatingSheet } from './BreedingSheets'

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
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <Field label="암컷">
            <select
              className="input"
              style={{ padding: '0 8px', fontSize: 13 }}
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
            <select className="input" style={{ padding: '0 8px', fontSize: 13 }} value={m} onChange={(e) => setM(e.target.value)}>
              <option value="">{female ? '미지정' : '나중에 지정'}</option>
              {maleOptions(k, k.A(f), m)}
            </select>
          </Field>
        </div>
        {pi && <PairCard pi={pi} showCommon={false} />}
        {(bl || (tried && !f)) && <div className="err">{bl ? `근친 페어링 차단 — COI ${pi!.txt}` : '암컷을 선택해 주세요'}</div>}
        <button type="button" data-test="breeder-save" className={`btn btn-primary${bl ? ' off' : ''}`} onClick={save} disabled={busy}>
          {busy ? '저장 중…' : female ? '저장' : '산란 암컷 등록'}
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
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <Field label="산란일" error={dErr}>
            <input type="date" className={`input mono${dErr ? ' bad' : ''}`} style={{ padding: '0 10px', fontSize: 14 }} value={date} max={today()} onChange={(e) => (setDate(e.target.value), setRange(null))} />
          </Field>
          <Field label="부 (수컷)" error={tried && !m && '부(수컷)를 골라 주세요'}>
            <select className="input" style={{ padding: '0 8px', fontSize: 13 }} value={m} onChange={(e) => setM(e.target.value)}>
              <option value="">수컷 선택</option>
              <option value={UNKNOWN}>미상</option>
              {maleOptions(k, dam, sire)}
            </select>
          </Field>
        </div>
        {pi && <PairCard pi={pi} />}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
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
        <div style={{ fontSize: 13, color: 'var(--sub)' }}>
          무정란 <b className="mono">{eggs - fert}</b>개는 폐기로 기록돼요 · 유정란은 인큐 중으로 등록
        </div>
        {fert > 0 && (
          <div className="card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 10, alignItems: 'end' }}>
              <Field label="인큐 온도 (°C)">
                <input
                  className="input mono"
                  inputMode="decimal"
                  data-test="incubation-temp"
                  value={temp}
                  onChange={(e) => (setTemp(e.target.value), setRange(null))}
                />
              </Field>
              <div style={{ fontSize: 13, color: 'var(--sub)', paddingBottom: 12 }}>
                {exp ? (
                  <>
                    부화 예정 <b className="mono">{yd(exp.from)} ~ {yd(exp.to)}</b>
                  </>
                ) : tempOk ? (
                  '산란일을 고르면 부화 예정을 계산해요'
                ) : (
                  '15~40°C 사이로 입력해 주세요'
                )}
              </div>
            </div>
            {exp && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <input type="date" aria-label="부화 예정 시작" className="input mono" value={exp.from} onChange={(e) => setRange({ from: e.target.value, to: exp.to })} />
                <input type="date" aria-label="부화 예정 끝" className="input mono" value={exp.to} min={exp.from} onChange={(e) => setRange({ from: exp.from, to: e.target.value })} />
              </div>
            )}
            <div className="hint">온도별 종 기본값으로 계산한 범위예요(감수 전 기본값) · 직접 고칠 수 있고, 7일 전과 당일에 알려 드려요</div>
          </div>
        )}
        {(err || rangeErr) && <div className="err">{err || rangeErr}</div>}
        <button type="button" data-test="clutch-save" className={`btn btn-primary${bl || dErr ? ' off' : ''}`} onClick={save} disabled={busy}>
          {bl ? '차단됨 — 등록 불가' : busy ? '저장 중…' : `${n}차 산란 등록`}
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
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ fontSize: 13, color: 'var(--sub)' }}>
          인큐 중인 알 <b className="mono">{inc}</b>개 · 산란 {yd(clutch.laid_on)} · {gap(clutch.laid_on, today())}일째
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <Field label="부화">
            <Stepper value={hatched} onDec={() => setHatched(Math.max(0, hatched - 1))} onInc={() => setHatched(Math.min(inc - dead, hatched + 1))} />
          </Field>
          <Field label="폐사·실패">
            <Stepper warn value={dead} onDec={() => setDead(Math.max(0, dead - 1))} onInc={() => setDead(Math.min(inc - hatched, dead + 1))} />
          </Field>
        </div>
        <input
          type="date"
          aria-label="부화 · 폐사 날짜"
          className={`input mono${dErr ? ' bad' : ''}`}
          style={{ fontSize: 14 }}
          value={date}
          min={clutch.laid_on}
          max={today()}
          onChange={(e) => setDate(e.target.value)}
        />
        {dErr && <div className="err">{dErr}</div>}
        {dead > 0 && <input className="input" aria-label="폐사 사유" value={note} maxLength={100} onChange={(e) => setNote(e.target.value)} placeholder="폐사 사유 (예: 곰팡이, 함몰)" />}
        {hatched > 0 && (
          <div style={{ background: 'var(--surface)', borderRadius: 10, padding: '12px 14px', fontSize: 13, lineHeight: 1.6, color: 'var(--sub)' }}>
            <b>자동 등록 예정</b>
            <br />
            <span className="mono">{hatched}마리 · VE- ID 자동 생성</span>
            <br />부 {sire ? `${nm(sire)} ${sire.code}` : '미상'} · 모 {nm(dam)} {dam?.code} 자동 연결
          </div>
        )}
        {(over || (tried && hatched + dead === 0)) && <div className="err">{over ? '인큐 중인 알보다 많아요' : '부화 또는 폐사 수를 입력해 주세요'}</div>}
        <button type="button" data-test="hatch-save" className="btn btn-primary" onClick={save} disabled={busy}>
          {busy ? '저장 중…' : '기록 저장'}
        </button>
      </div>
    </Sheet>
  )
}

export function ClutchPage() {
  const nav = useNavigate()
  const k = useKeeper()
  const [sheet, setSheet] = useState(false)
  const cl = k.clutches

  return (
    <Screen title="산란 관리" back="/" right={k.loading || k.error ? undefined : { label: '+ 암컷', onClick: () => setSheet(true) }} wide>
      {k.error ? (
        <ErrorBox error={k.error} onRetry={k.retry} />
      ) : k.loading ? (
        <Spinner center />
      ) : (
        <div className="page-grid" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(min(100%,340px),1fr))' }}>
          <div className="card span-all" style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 6, padding: '14px 8px', textAlign: 'center' }}>
            {(
              [
                [cl.length, '산란', ''],
                [cl.reduce((n, c) => n + c.eggs, 0), '총 알', ''],
                [cl.reduce((n, c) => n + k.incub(c), 0), '인큐 중', ''],
                [cl.reduce((n, c) => n + k.hatched(c).length, 0), '부화', ''],
              ] as const
            ).map(([v, l, col]) => (
              <div key={l}>
                <div className="mono" style={{ fontWeight: 600, fontSize: 20, color: col || undefined }}>
                  {v}
                </div>
                <div style={{ fontSize: 11, color: 'var(--muted)' }}>{l}</div>
              </div>
            ))}
          </div>
          <div className="span-all" style={{ fontSize: 15, fontWeight: 600, paddingTop: 4 }}>
            산란 암컷
          </div>
          {k.breeders.map((b) => {
            const f = k.A(b.female_id)
            const m = k.A(b.male_id)
            const cs = cl.filter((c) => c.dam_id === b.female_id)
            const inc = cs.reduce((n, c) => n + k.incub(c), 0)
            const last = cs.reduce((x, c) => (c.laid_on > x ? c.laid_on : x), '')
            return (
              <button
                type="button"
                key={b.female_id}
                data-test="breeder-row"
                className="card"
                onClick={() => nav(`/clutch/${b.female_id}`)}
                style={{ padding: 14, display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 10, width: '100%', textAlign: 'left', fontSize: 'inherit' }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                  <div style={{ minWidth: 0 }}>
                    <div>
                      <span style={{ fontSize: 16, fontWeight: 600 }}>{nm(f)}</span>{' '}
                      <span className="code" style={{ fontSize: 11, color: 'var(--muted)' }}>
                        {f?.code}
                      </span>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
                      {f?.morph} · {m ? `× ${nm(m)} ${m.code}` : '페어 미지정'}
                    </div>
                  </div>
                  {inc > 0 && (
                    <span className="tag pill" style={{ flex: 'none' }}>
                      인큐 {inc}
                    </span>
                  )}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 6, fontSize: 12, color: 'var(--sub)' }}>
                  <span>
                    <b className="mono">{cs.length}</b>차
                  </span>
                  <span>
                    알 <b className="mono">{cs.reduce((n, c) => n + c.eggs, 0)}</b>
                  </span>
                  <span>
                    부화 <b className="mono">{cs.reduce((n, c) => n + k.hatched(c).length, 0)}</b>
                  </span>
                  <span>
                    폐사{' '}
                    <b className="mono" style={{ color: 'var(--warn)' }}>
                      {cs.reduce((n, c) => n + c.dead, 0)}
                    </b>
                  </span>
                </div>
                <div style={{ fontSize: 12, color: 'var(--muted-2)' }}>
                  {last ? yd(last) + ' 최근 산란' : '산란 기록 없음'} · 후손 {k.animals.filter((x) => x.dam_id === b.female_id).length}마리
                </div>
              </button>
            )
          })}
          {!k.breeders.length && (
            <div className="span-all" style={{ padding: 24, textAlign: 'center', fontSize: 13, color: 'var(--muted)' }}>
              등록된 산란 암컷이 없어요 · 오른쪽 위 + 암컷
            </div>
          )}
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

  return (
    <Screen title={`산란 · ${nm(f)}`} back="/clutch">
      <div className="page" style={{ gap: 12 }}>
        <div className="card" style={{ padding: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <span style={{ fontSize: 20, fontWeight: 600 }}>{nm(f)}</span>
            <span className="code" style={{ fontSize: 12, color: 'var(--muted)' }}>
              {f.code}
            </span>
          </div>
          <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>{f.morph}</div>
          <button
            type="button"
            data-test="pair-open"
            onClick={() => setSheet({ type: 'pair' })}
            style={{ display: 'block', width: '100%', textAlign: 'left', fontSize: 13, padding: '13px 0', margin: '-3px 0 -13px' }}
          >
            페어 {m ? `${nm(m)} ${m.code}` : '미지정'} · <span className="mono">COI {pi ? pi.txt : '—'}</span>{' '}
            <span style={{ fontWeight: 600, color: 'var(--blue)' }}>{m ? '바꾸기' : '지정하기'}</span>
          </button>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 6, textAlign: 'center', marginTop: 14, background: '#fff', borderRadius: 10, padding: '10px 4px' }}>
            {(
              [
                [sum((c) => c.eggs), '총 알'],
                [sum((c) => c.fertile), '유정'],
                [sum((c) => k.hatched(c).length), '부화'],
                [sum((c) => c.dead), '폐사'],
              ] as const
            ).map(([v, l]) => (
              <div key={l}>
                <div className="mono" style={{ fontWeight: 600, fontSize: 18 }}>
                  {v}
                </div>
                <div style={{ fontSize: 11, color: 'var(--muted)' }}>{l}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="card" style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5,1fr)', gap: 4 }} aria-label="번식 단계">
            {STEPS.map((t, i) => (
              <div key={t} style={{ textAlign: 'center' }}>
                <div style={{ height: 4, borderRadius: 2, background: i <= stage ? 'var(--blue)' : 'var(--surface2)' }} />
                <div style={{ fontSize: 11, marginTop: 4, fontWeight: i === stage ? 600 : 500, color: i === stage ? 'var(--ink)' : 'var(--muted)' }}>{t}</div>
              </div>
            ))}
          </div>
          {gravid && b?.lay_expected_on && (
            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--warn)' }}>
              산란 예정 {yd(b.lay_expected_on)} (D{(() => {
                const d = gap(T, b.lay_expected_on!)
                return d >= 0 ? '-' + d : '+' + -d
              })()}) · 산란통을 준비해 주세요
            </div>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <button type="button" data-test="mating-open" className="btn btn-outline btn-sm" onClick={() => setSheet({ type: 'mating' })}>
              메이팅 기록
            </button>
            <button type="button" data-test="gravid-open" className="btn btn-outline btn-sm" onClick={() => setSheet({ type: 'gravid' })} disabled={!b}>
              그라비드 체크
            </button>
          </div>
        </div>

        <button type="button" className="btn btn-primary" style={{ height: 48 }} onClick={() => setSheet({ type: 'clutch' })}>
          + {(cs[0]?.seq ?? 0) + 1}차 산란 등록
        </button>

        {cs.map((c) => {
          const inc = k.incub(c)
          const kids = k.hatched(c)
          return (
            <div key={c.id} className="card" style={{ borderRadius: 10, padding: '13px 14px', display: 'flex', flexDirection: 'column', gap: 7 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <span className="ellipsis" style={{ minWidth: 0 }}>
                  <span className="mono" style={{ fontWeight: 600, fontSize: 17 }}>
                    {c.seq}차
                  </span>
                  <span className="mono" style={{ fontSize: 13, color: 'var(--muted)' }}>
                    {' '}
                    {yd(c.laid_on)}
                  </span>
                  <span style={{ fontSize: 12, color: 'var(--muted)' }}> × {c.sire_id ? nm(k.A(c.sire_id)) : '미상'}</span>
                </span>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 600,
                    padding: '2px 7px',
                    borderRadius: 4,
                    background: inc ? 'var(--blue-soft)' : c.dead ? 'var(--warn-soft)' : 'var(--surface2)',
                    color: inc ? 'var(--blue)' : c.dead ? 'var(--warn)' : 'var(--sub)',
                  }}
                >
                  {inc ? `인큐 중 ${inc}` : '완료'}
                </span>
              </div>
              <div style={{ fontSize: 13, color: 'var(--sub)' }}>
                알 {c.eggs} · 유정 {c.fertile} · 무정 {c.eggs - c.fertile} · 폐사 {c.dead}
                {inc > 0 && <span style={{ color: 'var(--blue)', fontWeight: 600 }}> · 인큐 {gap(c.laid_on, T)}일째</span>}
              </div>
              {c.dead > 0 && (
                <div style={{ fontSize: 12, color: 'var(--warn)' }}>
                  폐사 {c.dead}개{c.dead_note ? ' · ' + c.dead_note : ''}
                </div>
              )}
              {kids.length > 0 && (
                <div style={{ display: 'flex', columnGap: 6, flexWrap: 'wrap', margin: '-12px 0' }}>
                  {kids.map((x) => (
                    <button
                      type="button"
                      key={x.id}
                      className="mono"
                      onClick={() => nav(`/animals/${x.id}`)}
                      style={{ padding: '12px 0' }}
                    >
                      <span style={{ display: 'block', fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--sub)', background: '#fff', padding: '3px 8px', borderRadius: 4 }}>{x.code}</span>
                    </button>
                  ))}
                </div>
              )}
              {inc > 0 && c.expected_from && (
                <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--sub)' }}>
                  부화 예정 {yd(c.expected_from)}~{yd(c.expected_to ?? c.expected_from)}
                  {hatchNote(c.expected_from, c.expected_to, T)}
                  {c.incubation_temp != null && <span style={{ color: 'var(--muted)' }}> · {Number(c.incubation_temp).toFixed(1)}°C</span>}
                </div>
              )}
              {(() => {
                const last = myEggs.filter((e) => e.clutch_id === c.id).slice(-3)
                return last.length ? (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {last.map((e) => (
                      <span key={e.id} className={`tag${e.status === 'normal' || e.status === 'pipping' ? '' : ' warn'}`}>
                        {yd(e.checked_on).slice(3)} {EGG_STATUS_LABEL[e.status]} {e.count}
                      </span>
                    ))}
                  </div>
                ) : null
              })()}
              {inc > 0 && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <button type="button" className="btn btn-outline btn-xs" onClick={() => setSheet({ type: 'egg', clutch: c })}>
                    알 상태 기록
                  </button>
                  <button type="button" className="btn btn-outline btn-xs" onClick={() => setSheet({ type: 'hatch', clutch: c })}>
                    부화 · 폐사 기록
                  </button>
                </div>
              )}
            </div>
          )
        })}

        {timeline.length > 0 && (
          <>
            <div style={{ fontSize: 15, fontWeight: 600, paddingTop: 6 }}>번식 기록</div>
            <div className="list-card" style={{ padding: '0 16px' }}>
              {(allLog ? timeline : timeline.slice(0, LOG_MAX)).map((e, i) => (
                <div key={i} className="list-row" style={{ padding: '10px 0', alignItems: 'flex-start' }}>
                  <span className="mono" style={{ fontSize: 12, color: 'var(--muted)', width: 58, flex: 'none' }}>
                    {yd(e.date)}
                  </span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: 'block', fontSize: 14, fontWeight: 600 }}>{e.title}</span>
                    {e.sub && <span style={{ display: 'block', fontSize: 12, color: 'var(--muted)' }}>{e.sub}</span>}
                  </span>
                  {e.photo && (
                    <a href={publicUrl('animal-photos', e.photo)} target="_blank" rel="noreferrer" aria-label={`${e.title} 사진 크게 보기`} style={{ flex: 'none' }}>
                      <img src={publicUrl('animal-photos', e.photo)} alt="" loading="lazy" style={{ display: 'block', width: 52, height: 52, borderRadius: 6, objectFit: 'cover', background: 'var(--surface2)' }} />
                    </a>
                  )}
                </div>
              ))}
            </div>
            {timeline.length > LOG_MAX && (
              <button type="button" data-test="breed-log-all" className="btn btn-outline btn-sm" onClick={() => setAllLog(!allLog)}>
                {allLog ? '접기' : `번식 기록 모두 보기 · ${timeline.length}건`}
              </button>
            )}
          </>
        )}

        <div style={{ fontSize: 15, fontWeight: 600, paddingTop: 6 }}>
          후손{' '}
          <span className="mono" style={{ fontWeight: 500, fontSize: 12, color: 'var(--muted)' }}>
            {desc.length}마리
          </span>
        </div>
        <div className="list-card">
          {desc.map((x) => (
            <button
              type="button"
              key={x.id}
              className="list-row"
              onClick={() => nav(`/animals/${x.id}`)}
              style={{ padding: '11px 0' }}
            >
              <span className="tag">{x.dam_id === id ? '자' : '손'}</span>
              <span className="code" style={{ fontSize: 12, color: 'var(--muted)' }}>
                {x.code}
              </span>
              <span style={{ fontSize: 14, flex: 1 }}>{nm(x)}</span>
              <span className="mono" style={{ fontSize: 12, color: 'var(--muted-2)' }}>
                {yd(x.hatch_date)}
              </span>
            </button>
          ))}
          {!desc.length && <div style={{ padding: '16px 0', fontSize: 13, color: 'var(--muted)', textAlign: 'center' }}>아직 후손이 없어요</div>}
        </div>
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
