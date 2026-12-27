// 번식 사이클 시트: 메이팅 기록, 그라비드 체크, 알 상태 기록
import { useState } from 'react'
import { useMe } from '../app/auth'
import { useUI } from '../app/ui'
import { useRefresh, type Animal, type Breeder, type Clutch, type Keeper } from '../data/keeper'
import { EGG_STATUS_LABEL, EGG_STATUSES, gravidOpen, layExpected, type EggStatus } from '../lib/breeding'
import { addD, gap, today, yd } from '../lib/date'
import { dateErr } from '../lib/dateErr'
import { nm, STATUS_LABEL, type AnimalStatus } from '../lib/format'
import { resizeImage, upload } from '../lib/media'
import { spOf } from '../lib/species'
import { errMsg, supabase } from '../lib/supabase'
import { Chips, Field, PairCard, Sheet, Stepper, Toggle } from '../ui/kit'

// 수컷 고르기 칸의 보기. 메이팅 뒤에 보낸 수컷이나 빌려 온 외부 수컷도 아비가 되므로, 사육 중인 수컷 뒤에 상태를 붙여 함께 보여 준다.
// 지금 골라져 있는 수컷(cur)은 조건에 맞지 않아도 꼭 넣는다 (칸에는 안 보이는데 그대로 저장되는 일을 막는다)
export function maleOptions(k: Keeper, female: Animal | null, cur: string) {
  const males = k.animals.filter((a) => a.id === cur || (a.sex === 'M' && (!female || spOf(a) === spOf(female))))
  const kept = (a: Animal) => a.status === 'keeping'
  return [...males.filter(kept), ...males.filter((a) => !kept(a))].map((a) => (
    <option key={a.id} value={a.id}>
      {nm(a)} · {a.code}
      {kept(a) ? '' : ` · ${STATUS_LABEL[a.status as AnimalStatus]}`}
    </option>
  ))
}

export function MatingSheet({ k, female, onClose }: { k: Keeper; female: Animal; onClose: () => void }) {
  const ui = useUI()
  const refresh = useRefresh()
  const breeder = k.breeders.find((b) => b.female_id === female.id)
  const [m, setM] = useState(breeder?.male_id ?? '')
  const [date, setDate] = useState(today())
  const [locked, setLocked] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const pi = m ? k.lineage.pairInfo(m, female.id, k.coiLimit) : null
  const bl = !!pi?.blocked
  const dErr = dateErr(date, today())

  const save = async () => {
    if (busy) return
    if (bl) return ui.toast(`차단: COI ${pi!.txt}가 기준 ${k.coiLimit}%를 넘어요`, 'warn')
    if (dErr) return ui.toast(dErr, 'warn')
    setBusy(true)
    const { error } = await supabase
      .from('matings')
      .insert({ female_id: female.id, male_id: m || null, paired_on: date, locked, note: note.trim().slice(0, 100) })
    if (error) {
      setBusy(false)
      return ui.toast(errMsg(error, '메이팅을 기록하지 못했어요'), 'warn')
    }
    await refresh('matings')
    ui.toast(`메이팅 기록 · ${m ? nm(k.A(m)) : '수컷 미상'} × ${nm(female)}`)
    onClose()
  }

  return (
    <Sheet title={`메이팅 기록 · ${nm(female)}`} onClose={onClose}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <Field label="날짜" error={dErr}>
            <input type="date" className={`input mono${dErr ? ' bad' : ''}`} value={date} max={today()} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="수컷">
            <select className="input" style={{ padding: '0 8px', fontSize: 13 }} value={m} onChange={(e) => setM(e.target.value)}>
              <option value="">미상</option>
              {maleOptions(k, female, m)}
            </select>
          </Field>
        </div>
        {pi && <PairCard pi={pi} />}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: 14, fontWeight: 600 }}>락(교미) 확인</span>
          <Toggle label="락 확인" on={locked} onClick={() => setLocked(!locked)} />
        </div>
        <input className="input" aria-label="메모" value={note} maxLength={100} onChange={(e) => setNote(e.target.value)} placeholder="메모 · 선택" />
        <button type="button" data-test="mating-save" className={`btn btn-primary${bl ? ' off' : ''}`} onClick={save} disabled={busy}>
          {bl ? '차단됨 — 기록 불가' : busy ? '저장 중…' : '메이팅 기록'}
        </button>
      </div>
    </Sheet>
  )
}

export function GravidSheet({ k, female, breeder, onClose }: { k: Keeper; female: Animal; breeder: Breeder; onClose: () => void }) {
  const ui = useUI()
  const refresh = useRefresh()
  // 이미 산란한 그라비드 기록은 끝난 것이므로 오늘부터 새로 적는다
  const [open] = useState(() => (gravidOpen(breeder, k.clutches) ? breeder : null))
  const [date, setDate] = useState(open?.gravid_on ?? today())
  const [lay, setLay] = useState(open?.lay_expected_on ?? layExpected(female.species, open?.gravid_on ?? today()))
  const [touched, setTouched] = useState(false)
  const [busy, setBusy] = useState(false)
  const [cfmClear, setCfmClear] = useState(false)
  const dErr = dateErr(date, today())
  const layErr = lay && lay < date ? '확인한 날 이후로 골라 주세요' : ''

  const onDate = (d: string) => {
    setDate(d)
    if (!touched && d) setLay(layExpected(female.species, d))
  }

  const save = async (clear = false) => {
    if (busy) return
    if (clear && !cfmClear) return setCfmClear(true)
    if (!clear && (dErr || layErr)) return ui.toast(dErr || layErr, 'warn')
    setBusy(true)
    const { error } = await supabase
      .from('breeders')
      .update(clear ? { gravid_on: null, lay_expected_on: null } : { gravid_on: date, lay_expected_on: lay || null })
      .eq('female_id', female.id)
    if (error) {
      setBusy(false)
      return ui.toast(errMsg(error, '저장하지 못했어요'), 'warn')
    }
    await refresh('breeders')
    // 알림은 3일 전 아침에 한 번 나가므로, 그 아침이 아직 남았을 때만 약속한다
    const remind = lay && gap(today(), lay) > 3 ? ' (3일 전에 알려 드려요)' : ''
    ui.toast(clear ? '그라비드 표시를 지웠어요' : `그라비드 확인${lay ? ` · 산란 예정 ${yd(lay)}` : ''}${remind}`)
    onClose()
  }

  return (
    <Sheet title={`그라비드 체크 · ${nm(female)}`} onClose={onClose}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="hint" style={{ fontSize: 13 }}>
          배 쪽으로 알이 비쳐 보이면 기록해 주세요. 산란 예정일은 종별 기본값으로 계산하고, 직접 고칠 수 있어요. (감수 전 기본값)
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <Field label="확인한 날" error={dErr}>
            <input type="date" className={`input mono${dErr ? ' bad' : ''}`} value={date} max={today()} onChange={(e) => onDate(e.target.value)} />
          </Field>
          <Field label="산란 예정일" error={layErr}>
            <input
              type="date"
              className={`input mono${layErr ? ' bad' : ''}`}
              value={lay}
              min={date}
              max={date ? addD(date, 120) : undefined}
              onChange={(e) => (setTouched(true), setLay(e.target.value))}
            />
          </Field>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {open && (
            <button type="button" data-test="gravid-clear" className="btn btn-plain" style={{ flex: 'none', padding: '0 14px' }} onClick={() => save(true)} disabled={busy}>
              {cfmClear ? '한 번 더 누르면 지우기' : '지우기'}
            </button>
          )}
          <button type="button" data-test="gravid-save" className="btn btn-primary" style={{ flex: 1 }} onClick={() => save()} disabled={busy}>
            저장
          </button>
        </div>
      </div>
    </Sheet>
  )
}

export function EggCheckSheet({ clutch, onClose }: { clutch: Clutch; onClose: () => void }) {
  const { uid } = useMe()
  const ui = useUI()
  const refresh = useRefresh()
  const [status, setStatus] = useState<EggStatus>('normal')
  const [count, setCount] = useState(1)
  const [date, setDate] = useState(today())
  const [note, setNote] = useState('')
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null)
  const [photoBusy, setPhotoBusy] = useState(false)
  const [busy, setBusy] = useState(false)
  const max = Math.max(1, clutch.fertile)
  const dErr = dateErr(date, today(), clutch.laid_on)

  const save = async () => {
    if (busy || photoBusy) return
    if (dErr) return ui.toast(dErr, 'warn')
    setBusy(true)
    try {
      const photo_path = photo ? await upload('animal-photos', uid, photo.blob, 'jpg') : null
      const { error } = await supabase
        .from('egg_checks')
        .insert({ clutch_id: clutch.id, checked_on: date, status, count, note: note.trim().slice(0, 100), photo_path })
      if (error) throw error
      await refresh('egg_checks')
      ui.toast(`${clutch.seq}차 알 ${EGG_STATUS_LABEL[status]} ${count}개 기록`)
      onClose()
    } catch (e) {
      setBusy(false)
      ui.toast(errMsg(e, '알 상태를 기록하지 못했어요'), 'warn')
    }
  }

  return (
    <Sheet title={`${clutch.seq}차 알 상태`} onClose={onClose}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <Chips label="알 상태" wrap items={EGG_STATUSES.map((s) => [s, EGG_STATUS_LABEL[s]] as const)} value={status} onChange={setStatus} />
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <Field label="개수">
            <Stepper value={count} onDec={() => setCount(Math.max(1, count - 1))} onInc={() => setCount(Math.min(max, count + 1))} />
          </Field>
          <Field label="날짜" error={dErr}>
            <input type="date" className={`input mono${dErr ? ' bad' : ''}`} value={date} min={clutch.laid_on} max={today()} onChange={(e) => setDate(e.target.value)} />
          </Field>
        </div>
        <input className="input" aria-label="메모" value={note} maxLength={100} onChange={(e) => setNote(e.target.value)} placeholder="메모 · 선택 (예: 곰팡이 닦음)" />
        <label className="btn btn-plain" style={{ cursor: 'pointer' }}>
          {photo ? '사진 바꾸기' : '+ 사진 · 선택'}
          <input
            type="file"
            accept="image/*"
            disabled={photoBusy}
            style={{ display: 'none' }}
            onChange={async (e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (!f) return
              setPhotoBusy(true)
              try {
                const blob = await resizeImage(f, 1280)
                setPhoto({ blob, url: URL.createObjectURL(blob) })
              } catch (err) {
                ui.toast(errMsg(err, '사진을 읽을 수 없어요'), 'warn')
              }
              setPhotoBusy(false)
            }}
          />
        </label>
        {photo && <img src={photo.url} alt="" style={{ width: 96, height: 96, objectFit: 'cover', borderRadius: 10 }} />}
        <button type="button" data-test="egg-save" className="btn btn-primary" onClick={save} disabled={busy || photoBusy}>
          {photoBusy ? '사진 준비 중…' : busy ? '저장 중…' : '기록'}
        </button>
      </div>
    </Sheet>
  )
}
