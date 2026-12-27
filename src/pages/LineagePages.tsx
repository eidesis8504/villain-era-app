import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { ChevronRight } from 'lucide-react'
import { Screen } from '../app/Screen'
import { useKeeper } from '../data/keeper'
import { nm, sexMark } from '../lib/format'
import { ErrorBox, Field, PairCard, Spinner } from '../ui/kit'
import { AnimalThumb } from './shared'

export function LineagePage() {
  const { id = '' } = useParams()
  const nav = useNavigate()
  const k = useKeeper()
  const [partner, setPartner] = useState('')
  const a = k.A(id)

  if (k.error) return <Screen title="혈통" back="/lineage"><ErrorBox error={k.error} onRetry={k.retry} /></Screen>
  if (k.loading || (k.fetching && !a)) return <Screen title="혈통" back="/lineage"><Spinner center /></Screen>
  if (!a) return <Screen title="혈통" back="/lineage"><div className="empty">개체를 찾을 수 없어요</div></Screen>

  const s1 = k.A(a.sire_id)
  const d1 = k.A(a.dam_id)
  const node = (pid: string | null | undefined, role: string, mid?: boolean) => {
    const x = k.A(pid)
    const size = mid ? 60 : 48
    return (
      <button type="button" key={role} disabled={!x} data-test="lineage-node" className={`ped-n${mid ? ' mid' : ''}`} onClick={() => x && nav(`/animals/${x.id}/lineage`)}>
        {x ? (
          <AnimalThumb path={x.photo_path} mark={sexMark(x.sex)} size={size} radius={12} />
        ) : (
          <span className="ph-stripes none" style={{ width: size, height: size, borderRadius: 12 }}>
            ?
          </span>
        )}
        <span className="ped-r">{role}</span>
        <span className={`ped-t${x && !x.name ? ' code' : ''}`}>{x ? x.name || x.code : pid ? '미등록' : '미상'}</span>
      </button>
    )
  }
  const opp = a.sex === 'F' ? 'M' : a.sex === 'M' ? 'F' : null
  const parts = k.animals.filter((x) => x.id !== a.id && (!opp || x.sex === opp) && x.sex !== 'U')
  const pid = parts.some((x) => x.id === partner) ? partner : ''
  const pi = pid ? k.lineage.pairInfo(a.sex === 'F' ? pid : a.id, a.sex === 'F' ? a.id : pid, k.coiLimit) : null
  const kids = k.animals.filter((x) => x.sire_id === a.id || x.dam_id === a.id)

  return (
    <Screen title={`혈통 · ${nm(a)}`} back={`/animals/${a.id}`}>
      <div className="page">
        <div className="card ped">
          {node(s1?.sire_id, '부의 부')}
          {node(s1?.dam_id, '부의 모')}
          {node(d1?.sire_id, '모의 부')}
          {node(d1?.dam_id, '모의 모')}
          <span className="ped-j" />
          <span className="ped-j" />
          {node(a.sire_id, '부', true)}
          {node(a.dam_id, '모', true)}
          <span className="ped-j wide" />
          <div className="ped-n me">
            <AnimalThumb path={a.photo_path} mark={sexMark(a.sex)} size={76} radius={12} />
            <span className="ped-t">{nm(a)}</span>
            <span className="meta">
              <span className="code">{a.code}</span> · 근친계수 {(k.lineage.F(a.id) * 100).toFixed(2)}%
            </span>
          </div>
        </div>
        <div className="hint">사진을 누르면 그 개체의 혈통을 볼 수 있어요. 근친계수는 6대까지 거슬러 계산해요.</div>

        <section className="sec">
          <h2 className="h-title">후손 {kids.length > 0 && <span className="sec-n off">{kids.length}</span>}</h2>
          <div className="rows">
            {kids.map((x) => (
              <button type="button" key={x.id} className="row" onClick={() => nav(`/animals/${x.id}`)}>
                <AnimalThumb path={x.photo_path} mark={sexMark(x.sex)} size={44} />
                <span className="grow">
                  <span className="row-t">{x.name || x.code}</span>
                  <span className="meta">{[x.morph || '모프 미정', x.name && x.code].filter(Boolean).join(' · ')}</span>
                </span>
                <ChevronRight size={18} className="chev" />
              </button>
            ))}
            {!kids.length && <div className="row-none">등록된 후손이 없어요</div>}
          </div>
        </section>

        <section className="sec">
          <h2 className="h-title">페어링 검사</h2>
          <div className="card card-pad stack">
            <Field label="상대 개체" hint={<div className="hint">근친계수(COI)가 {k.coiLimit}%를 넘으면 페어링을 막아요</div>}>
              <select className="input" value={pid} onChange={(e) => setPartner(e.target.value)} disabled={a.sex === 'U'}>
                <option value="">{a.sex === 'U' ? '성별을 먼저 정해 주세요' : '상대 개체 고르기'}</option>
                {parts.map((x) => (
                  <option key={x.id} value={x.id}>
                    {nm(x)} · {x.code}
                  </option>
                ))}
              </select>
            </Field>
            {pi && <PairCard pi={pi} />}
          </div>
        </section>
      </div>
    </Screen>
  )
}

export function LineageHubPage() {
  const nav = useNavigate()
  const k = useKeeper()
  const [m, setM] = useState('')
  const [f, setF] = useState('')
  const pi = m && f ? k.lineage.pairInfo(m, f, k.coiLimit) : null
  const options = (sex: 'M' | 'F') =>
    k.animals
      .filter((x) => x.sex === sex)
      .map((x) => (
        <option key={x.id} value={x.id}>
          {nm(x)} · {x.code}
        </option>
      ))
  const list = k.animals.filter((x) => x.status !== 'external')

  return (
    <Screen title="혈통 관리" back="/">
      {k.error ? (
        <ErrorBox error={k.error} onRetry={k.retry} />
      ) : (
        <div className="page">
          <section className="sec">
            <h2 className="h-title">페어링 검사</h2>
            <div className="card card-pad stack">
              <div className="duo">
                <Field label="수컷">
                  <select className="input" value={m} onChange={(e) => setM(e.target.value)}>
                    <option value="">수컷 고르기</option>
                    {options('M')}
                  </select>
                </Field>
                <Field label="암컷">
                  <select className="input" value={f} onChange={(e) => setF(e.target.value)}>
                    <option value="">암컷 고르기</option>
                    {options('F')}
                  </select>
                </Field>
              </div>
              {pi && <PairCard pi={pi} />}
              <div className="hint">근친계수(COI)가 {k.coiLimit}%를 넘으면 페어링과 산란 등록을 막아요. 기준은 전체 › 설정에서 바꿀 수 있어요.</div>
            </div>
          </section>

          <section className="sec">
            <h2 className="h-title">개체별 근친계수</h2>
            {k.loading ? (
              <Spinner center />
            ) : (
              <div className="rows">
                {list.map((x) => {
                  const v = k.lineage.F(x.id) * 100
                  return (
                    <button type="button" key={x.id} className="row" onClick={() => nav(`/animals/${x.id}/lineage`)}>
                      <AnimalThumb path={x.photo_path} mark={sexMark(x.sex)} size={44} />
                      <span className="grow">
                        <span className="row-t">{x.name || x.code}</span>
                        <span className="meta">
                          부모 {[x.sire_id, x.dam_id].filter(Boolean).length}/2 · 조상 {k.lineage.knownAnc(x.id)}/6 등록
                        </span>
                      </span>
                      <span className={`row-v${v > k.coiLimit ? ' warn' : ''}`}>{v.toFixed(2)}%</span>
                      <ChevronRight size={18} className="chev" />
                    </button>
                  )
                })}
                {!list.length && <div className="row-none">등록된 개체가 없어요</div>}
              </div>
            )}
          </section>
        </div>
      )}
    </Screen>
  )
}
