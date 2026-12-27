import { useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { Camera } from 'lucide-react'
import { useMe } from '../app/auth'
import { Screen, useBack } from '../app/Screen'
import { useUI } from '../app/ui'
import { useLeaveGuard } from '../app/useLeaveGuard'
import { newAnimalCode, useKeeper, useRefresh, useTransfers, type Animal, type Keeper } from '../data/keeper'
import { today } from '../lib/date'
import { nm, STATUS_LABEL, type AnimalStatus } from '../lib/format'
import { prepareAnimalPhoto, removeAnimalPhoto, uploadAnimalPhoto, type AnimalPhoto } from '../lib/media'
import { thumbPath } from '../lib/photo'
import { firstFeedPath, getFoodPreset } from '../lib/products'
import { DEFAULT_SPECIES, SPECIES, SPECIES_NAMES, spOf } from '../lib/species'
import { errMsg, publicUrl, supabase } from '../lib/supabase'
import { openTransfer } from '../lib/transfer'
import { Chips, ErrorBox, Field, Seg, Spinner } from '../ui/kit'

type Form = {
  code: string
  species: string
  name: string
  sex: string
  morph: string
  hatch: string
  sire: string
  dam: string
  status: AnimalStatus
  // 새로 고른 사진 (저장할 때 올린다). url은 미리 보기용
  photo: (AnimalPhoto & { url: string }) | null
  photoPath: string | null
  feedEvery: string
}

const LAST_SP = 've-last-species'

function initialForm(k: Keeper, editing: Animal | null): Form {
  if (editing) {
    return {
      code: editing.code,
      species: spOf(editing),
      name: editing.name,
      sex: editing.sex,
      morph: editing.morph,
      hatch: editing.hatch_date ?? '',
      sire: editing.sire_id ?? '',
      dam: editing.dam_id ?? '',
      status: editing.status as AnimalStatus,
      photo: null,
      photoPath: editing.photo_path,
      feedEvery: editing.feed_every_days ? String(editing.feed_every_days) : '',
    }
  }
  let sp = DEFAULT_SPECIES
  try {
    sp = localStorage.getItem(LAST_SP) || DEFAULT_SPECIES
  } catch {
    /* 저장소를 못 쓰는 브라우저 */
  }
  return {
    code: newAnimalCode(new Set(k.animals.map((a) => a.code))),
    species: SPECIES[sp] ? sp : DEFAULT_SPECIES,
    name: '',
    sex: 'U',
    morph: '',
    hatch: '',
    sire: '',
    dam: '',
    status: 'keeping',
    photo: null,
    photoPath: null,
    feedEvery: '',
  }
}

// 바뀐 대표 사진의 옛 파일을 지운다. 분양 글의 카드가 아직 그 사진을 보여 주고 있으면 남긴다
async function dropOldPhoto(uid: string, path: string) {
  const { data, error } = await supabase
    .from('posts')
    .select('id')
    .eq('author_id', uid)
    .filter('attach->animal->>photo_path', 'eq', path)
    .limit(1)
  if (!error && !data.length) await removeAnimalPhoto(path)
}

export default function AnimalFormPage() {
  const { id } = useParams()
  const k = useKeeper()
  const editing = id ? k.A(id) : null
  const title = id ? '개체 정보 수정' : '개체 등록'
  if (k.error) return <Screen title={title} back="/animals"><ErrorBox error={k.error} onRetry={k.retry} /></Screen>
  if (k.loading || (k.fetching && id && !editing)) return <Screen title={title} back="/animals"><Spinner center /></Screen>
  if (id && !editing) return <Screen title={title} back="/animals"><div className="empty">개체를 찾을 수 없어요</div></Screen>
  // 데이터가 준비된 뒤에 폼을 만든다 (수정 화면은 기존 값으로 시작)
  return <AnimalForm key={id ?? 'new'} k={k} editing={editing} />
}

function AnimalForm({ k, editing }: { k: Keeper; editing: Animal | null }) {
  const id = editing?.id
  const nav = useNavigate()
  const goBack = useBack(id ? `/animals/${id}` : '/animals')
  const ui = useUI()
  const refresh = useRefresh()
  const { uid } = useMe()
  const transfers = useTransfers().data ?? []
  const [first] = useState<Form>(() => initialForm(k, editing))
  const [f, setF] = useState<Form>(first)
  const leave = useLeaveGuard(!!f.photo || JSON.stringify({ ...f, code: '' }) !== JSON.stringify({ ...first, code: '' }))
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const [photoBusy, setPhotoBusy] = useState(false)
  const saving = useRef(false)
  // 응답을 받지 못한 저장: 서버에는 들어갔을 수 있어, 다시 저장할 때 같은 개체와 사진에 이어서 쓴다
  const unsure = useRef('')
  const uploads = useRef<{ photo: AnimalPhoto; path: string }[]>([])

  const excluded = useMemo(() => {
    const ex = id ? k.lineage.desc(id) : new Set<string>()
    if (id) ex.add(id)
    return ex
  }, [id, k.lineage])

  const set = (p: Partial<Form>) => setF((s) => ({ ...s, ...p }))
  const spi = SPECIES[f.species] ?? SPECIES[DEFAULT_SPECIES]
  const spLock =
    !!editing &&
    (!!editing.sire_id ||
      !!editing.dam_id ||
      k.animals.some((x) => x.sire_id === editing.id || x.dam_id === editing.id) ||
      k.breeders.some((b) => b.female_id === editing.id || b.male_id === editing.id) ||
      k.clutches.some((c) => c.dam_id === editing.id || c.sire_id === editing.id))
  const pickSp = (s: string) => {
    if (s === f.species) return
    const keep = (pid: string) => (pid && spOf(k.A(pid)) === s ? pid : '')
    const allMorphs = Object.values(SPECIES).flatMap((x) => x.morphs)
    set({ species: s, sire: keep(f.sire), dam: keep(f.dam), morph: allMorphs.includes(f.morph) ? '' : f.morph })
  }
  const parentOpts = (sex: 'M' | 'F') =>
    k.animals.filter((a) => a.sex === sex && !excluded.has(a.id) && spOf(a) === f.species)
  const pi = f.sire && f.dam ? k.lineage.pairInfo(f.sire, f.dam, k.coiLimit) : null
  const photoUrl = f.photo?.url ?? (f.photoPath ? publicUrl('animal-photos', thumbPath(f.photoPath)) : '')

  const pickPhoto = async (file?: File) => {
    if (!file) return
    setPhotoBusy(true)
    try {
      const p = await prepareAnimalPhoto(file)
      set({ photo: { ...p, url: URL.createObjectURL(p.thumb) } })
    } catch (e) {
      ui.toast(errMsg(e, '사진을 읽지 못했어요'), 'warn')
    } finally {
      setPhotoBusy(false)
    }
  }

  const feedN = f.feedEvery.trim() ? Number(f.feedEvery) : null
  const feedBad = feedN !== null && !(Number.isInteger(feedN) && feedN >= 1 && feedN <= 60)

  const hatchBad = f.hatch > today()
  // 분양 상태를 벗어나면 아직 받지 않은 분양 코드도 함께 취소한다
  const statusChanged = f.status !== first.status
  const unsell = statusChanged && editing?.status === 'sold' && f.status !== 'sold'
  const hasCode = !!editing && !!openTransfer(transfers.filter((t) => t.animal_id === editing.id && t.owner_id === uid))

  const save = async () => {
    if (saving.current) return
    if (feedBad) {
      setTried(true)
      return ui.toast('급여 주기는 1–60일 사이로 입력해 주세요', 'warn')
    }
    if (hatchBad) {
      setTried(true)
      return ui.toast('해칭일은 오늘까지의 날짜로 골라 주세요', 'warn')
    }
    saving.current = true
    setBusy(true)
    let newPath = f.photoPath
    try {
      if (f.photo) {
        newPath = uploads.current.find((u) => u.photo === f.photo)?.path ?? null
        if (!newPath) {
          newPath = await uploadAnimalPhoto(uid, f.photo)
          uploads.current.push({ photo: f.photo, path: newPath })
        }
      }
      const rec = {
        species: f.species,
        name: f.name.trim(),
        sex: f.sex,
        morph: f.morph.trim() || spi.morphDef,
        hatch_date: f.hatch || null,
        sire_id: f.sire || null,
        dam_id: f.dam || null,
        photo_path: newPath,
        feed_every_days: feedN,
      }
      // 저장이 끝난 뒤: 다시 고르기 전에 올려 둔 사진은 지운다
      const clean = () => Promise.all(uploads.current.filter((u) => u.path !== newPath).map((u) => removeAnimalPhoto(u.path)))
      if (editing) {
        if (unsell) {
          const { data, error } = await supabase
            .from('transfers')
            .select('id')
            .eq('animal_id', editing.id)
            .eq('owner_id', uid)
            .is('claimed_at', null)
            .is('canceled_at', null)
          if (error) throw error
          for (const t of data) {
            const r = await supabase.rpc('cancel_transfer', { p_id: t.id })
            if (r.error) throw r.error
          }
        }
        // 이 화면에서 바꾼 칸만 보낸다. 다른 기기에서 그사이 바꾼 값과 사진을 되돌리지 않는다
        const photoChanged = !!f.photo || f.photoPath !== first.photoPath
        const patch = {
          ...(f.species !== first.species && { species: rec.species }),
          ...(f.name !== first.name && { name: rec.name }),
          ...(f.sex !== first.sex && { sex: rec.sex }),
          ...(f.morph !== first.morph && { morph: rec.morph }),
          ...(f.hatch !== first.hatch && { hatch_date: rec.hatch_date }),
          ...(f.sire !== first.sire && { sire_id: rec.sire_id }),
          ...(f.dam !== first.dam && { dam_id: rec.dam_id }),
          ...(f.feedEvery !== first.feedEvery && { feed_every_days: rec.feed_every_days }),
          ...(photoChanged && { photo_path: rec.photo_path }),
          ...(statusChanged && { status: f.status }),
        }
        if (Object.keys(patch).length) {
          const { error } = await supabase.from('animals').update(patch).eq('id', editing.id)
          if (error) throw error
        }
        if (photoChanged && editing.photo_path && editing.photo_path !== newPath) await dropOldPhoto(uid, editing.photo_path)
        await clean()
        await refresh('animals', 'transfers')
        ui.toast('개체 정보를 수정했어요')
        leave.allow()
        goBack()
      } else {
        const again = unsure.current
          ? await supabase.from('animals').update(rec).eq('owner_id', uid).eq('code', unsure.current).select('id, code').maybeSingle()
          : null
        if (again?.error) throw again.error
        const { data, error } = again?.data
          ? { data: again.data, error: null }
          : await supabase.from('animals').insert({ ...rec, code: f.code, status: 'keeping' }).select('id, code').single()
        if (error) {
          if (!error.code) unsure.current = f.code
          if (error.code === '23505') {
            set({ code: newAnimalCode(new Set(k.animals.map((a) => a.code).concat(f.code))) })
            throw new Error('이미 쓰이는 ID라 새 ID를 만들었어요 — 다시 저장해 주세요')
          }
          throw error
        }
        try {
          localStorage.setItem(LAST_SP, f.species)
        } catch {
          /* ignore */
        }
        // 제품 QR로 시작한 사람의 첫 개체면 급여 기록을 바로 연다
        const next = firstFeedPath(data.id, k.owned.length, getFoodPreset())
        await clean()
        await refresh('animals')
        ui.toast(`${data.code} 등록 완료`)
        leave.allow()
        nav(next, { replace: true })
      }
    } catch (e) {
      ui.toast(errMsg(e, '저장하지 못했어요'), 'warn')
      saving.current = false
      setBusy(false)
    }
  }

  return (
    <Screen
      title={editing ? '개체 정보 수정' : '개체 등록'}
      back={id ? `/animals/${id}` : '/animals'}
      footer={
        <div className="foot">
          <button type="button" className="btn btn-primary" onClick={save} disabled={busy || photoBusy}>
            {busy ? '저장 중…' : editing ? '수정 완료' : '개체 등록'}
          </button>
        </div>
      }
    >
      <div className="page">
        <Field label="대표 사진" hint={<div className="hint">{photoBusy ? '사진을 준비하는 중…' : '자르지 않고 원래 비율로 저장해요'}</div>}>
          <div className="by">
            <label className="pic xl pic-add">
              {photoUrl ? (
                <img src={photoUrl} alt="" className="cover" />
              ) : (
                <>
                  <Camera size={22} />
                  사진
                </>
              )}
              <input
                type="file"
                accept="image/*"
                aria-label={photoUrl ? '대표 사진 바꾸기' : '대표 사진 고르기'}
                onChange={(e) => {
                  pickPhoto(e.target.files?.[0])
                  e.target.value = ''
                }}
              />
            </label>
            {photoUrl && (
              <button type="button" className="btn btn-danger btn-xs" onClick={() => set({ photo: null, photoPath: null })}>
                사진 삭제
              </button>
            )}
          </div>
        </Field>

        <Field label="이름">
          <input className="input" value={f.name} maxLength={30} onChange={(e) => set({ name: e.target.value })} placeholder="비워두면 '이름 없음'" />
        </Field>

        <Field label="종" req hint={spLock && <div className="hint">혈통·산란 기록이 연결된 개체는 종을 바꿀 수 없어요</div>}>
          {spLock ? (
            <div className="input locked">{f.species}</div>
          ) : (
            <Chips wrap items={SPECIES_NAMES.map((s) => [s, s] as const)} value={f.species} onChange={pickSp} testId="animal-species" />
          )}
        </Field>

        <Field label="성별">
          <Seg
            items={[
              ['F', '암컷'],
              ['M', '수컷'],
              ['U', '미구분'],
            ]}
            value={f.sex}
            onChange={(sex) => set({ sex })}
          />
        </Field>

        <div>
          <Field label={spi.morphLbl}>
            <input className="input" value={f.morph} maxLength={60} onChange={(e) => set({ morph: e.target.value })} placeholder={spi.morphPh} />
          </Field>
          <Chips label={`${spi.morphLbl} 고르기`} wrap small style={{ marginTop: 8 }} items={spi.morphs.map((m) => [m, m] as const)} value={f.morph} onChange={(morph) => set({ morph })} />
        </div>

        <Field label="해칭일 · 선택" error={tried && hatchBad && '오늘까지의 날짜로 골라 주세요'} hint={<div className="hint">모르면 비워 두세요</div>}>
          <input type="date" data-test="animal-hatch" className={`input${tried && hatchBad ? ' bad' : ''}`} value={f.hatch} max={today()} onChange={(e) => set({ hatch: e.target.value })} />
        </Field>

        <Field
          label="급여 주기 · 선택 · 일"
          error={tried && feedBad && '1일에서 60일 사이의 숫자로 적어 주세요'}
          hint={<div className="hint">정해 두면 주기를 넘긴 개체를 홈에서 알려 주고, 주기의 2배가 지나면 알림을 보내요. 비워 두면 알리지 않아요.</div>}
        >
          <input
            type="number"
            inputMode="numeric"
            data-test="feed-every"
            className={`input${tried && feedBad ? ' bad' : ''}`}
            value={f.feedEvery}
            min={1}
            max={60}
            onChange={(e) => set({ feedEvery: e.target.value })}
            placeholder={`예: ${spi.feed.everyDays}`}
          />
        </Field>

        <section className="sec">
          <h2 className="h-title">부모</h2>
          <div className="stack">
            <div className="duo">
              <Field label="부 (수컷)">
                <select className="input" value={f.sire} onChange={(e) => set({ sire: e.target.value })}>
                  <option value="">미상</option>
                  {parentOpts('M').map((a) => (
                    <option key={a.id} value={a.id}>
                      {nm(a)} · {a.code}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="모 (암컷)">
                <select className="input" value={f.dam} onChange={(e) => set({ dam: e.target.value })}>
                  <option value="">미상</option>
                  {parentOpts('F').map((a) => (
                    <option key={a.id} value={a.id}>
                      {nm(a)} · {a.code}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            {pi && (
              <div className={`note${pi.blocked ? ' warn' : ''}`}>
                <span>
                  <b>근친계수 {pi.txt}</b> · 부모 관계: {pi.rel}
                  {pi.blocked && <br />}
                  {pi.blocked && '근친 기준을 넘는 부모 조합이에요. 저장은 되지만 이 개체는 근친 개체로 남아요.'}
                </span>
              </div>
            )}
            <div className="hint">목록에 없는 부모는 먼저 개체로 등록하고 상태를 ‘외부’로 바꿔 두세요</div>
          </div>
        </section>

        <section className="sec">
          <h2 className="h-title">{editing ? '상태와 ID' : '개체 ID'}</h2>
          <div className="stack">
            {editing && (
              <Field label="상태" hint={unsell && hasCode && <div className="hint">저장하면 아직 받지 않은 분양 코드도 취소돼요</div>}>
                <Seg
                  items={(['keeping', 'sold', 'dead', 'external'] as const).map((s) => [s, STATUS_LABEL[s]] as const)}
                  value={f.status}
                  onChange={(status) => set({ status })}
                />
              </Field>
            )}
            <Field
              label={editing ? '개체 ID' : '자동으로 만든 ID'}
              hint={<div className="hint">{editing ? '혈통 연결 때문에 바꿀 수 없어요' : '라벨과 분양에 쓰여요. 등록한 뒤에는 바꿀 수 없어요.'}</div>}
            >
              {editing ? (
                <div className="input locked code">{f.code}</div>
              ) : (
                <div className="send">
                  <div data-test="animal-id" className="input locked code">
                    {f.code}
                  </div>
                  <button
                    type="button"
                    data-test="animal-id-regen"
                    className="btn btn-outline"
                    onClick={() => set({ code: newAnimalCode(new Set(k.animals.map((a) => a.code).concat(f.code))) })}
                  >
                    새로 만들기
                  </button>
                </div>
              )}
            </Field>
          </div>
        </section>
      </div>
      {leave.sheet}
    </Screen>
  )
}
