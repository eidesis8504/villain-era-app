// 건강 기록 목록(증상·진료)과 상담 카드 화면
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { Check, ChevronRight, FileText } from 'lucide-react'
import { Screen } from '../app/Screen'
import { useUI } from '../app/ui'
import { useToday } from '../app/useToday'
import { useHealthLogs, useHealthPhotoUrls, useVetVisits } from '../data/health'
import { useKeeper } from '../data/keeper'
import { addD, gap, yd } from '../lib/date'
import { nm } from '../lib/format'
import { dDay } from '../lib/home'
import { buildConsult, HEALTH_NOTICE, LEVEL_LABEL, type HealthLog, type VetVisit } from '../lib/health'
import { downloadBlob } from '../lib/qr'
import { ErrorBox, Spinner } from '../ui/kit'
import { consultPng, HealthCardView } from './ConsultCard'
import { SymptomSheet, VetSheet } from './HealthSheets'

type SheetState = null | { type: 'symptom'; edit: HealthLog | null } | { type: 'vet'; edit: VetVisit | null }

// 받아 둔 기록이 없는데 실패한 것만 오류로 본다 (뒤에서 다시 받다가 실패하면 보던 화면과 쓰던 창을 그대로 둔다)
function useHealthData() {
  const k = useKeeper()
  const logsQ = useHealthLogs()
  const visitsQ = useVetVisits()
  const failed = [logsQ, visitsQ].filter((q) => q.error && !q.data)
  return {
    k,
    allLogs: logsQ.data ?? [],
    allVisits: visitsQ.data ?? [],
    err: k.error ?? failed[0]?.error,
    loading: k.loading || logsQ.isPending || visitsQ.isPending,
    retry: () => {
      k.retry()
      failed.forEach((q) => void q.refetch())
    },
  }
}

export function HealthPage() {
  const { id = '' } = useParams()
  const nav = useNavigate()
  const { k, allLogs, allVisits, err, loading, retry } = useHealthData()
  const [sheet, setSheet] = useState<SheetState>(null)
  const a = k.A(id)
  const logs = allLogs.filter((x) => x.animal_id === id).reverse()
  const visits = allVisits.filter((x) => x.animal_id === id).reverse()
  const T = useToday()
  const urls = useHealthPhotoUrls(logs.flatMap((x) => x.photos)).data ?? {}

  if (err) return <Screen title="건강" back={`/animals/${id}`}><ErrorBox error={err} onRetry={retry} /></Screen>
  if (loading) return <Screen title="건강" back={`/animals/${id}`}><Spinner center /></Screen>
  if (!a) return <Screen title="건강" back="/animals"><div className="empty">개체를 찾을 수 없어요</div></Screen>

  const open = logs.filter((x) => !x.resolved_on)
  const done = logs.filter((x) => x.resolved_on)

  const logRow = (x: HealthLog) => (
    <button type="button" key={x.id} data-test="symptom-row" className="row top" onClick={() => setSheet({ type: 'symptom', edit: x })}>
      <span className="log-d full">{yd(x.logged_on)}</span>
      <span className="grow">
        <span className="row-t">
          {x.area} · <span className={x.level === 3 ? 'warn' : 'muted'}>{LEVEL_LABEL[x.level]}</span>
        </span>
        {x.note && <span className="row-x">{x.note}</span>}
        {x.resolved_on && <span className="meta">{yd(x.resolved_on)} 해결</span>}
        {x.photos.length > 0 && (
          <span className="pics">
            {x.photos.map((p) => (
              <img key={p} src={urls[p]} alt="" className="pic" />
            ))}
          </span>
        )}
      </span>
      <ChevronRight size={18} className="chev" />
    </button>
  )

  return (
    <Screen title={`건강 · ${nm(a)}`} back={`/animals/${a.id}`}>
      <div className="page">
        <div className="btn-row">
          <button type="button" className="btn btn-primary" onClick={() => setSheet({ type: 'symptom', edit: null })}>
            증상 기록
          </button>
          <button type="button" className="btn btn-plain" onClick={() => setSheet({ type: 'vet', edit: null })}>
            진료 기록
          </button>
        </div>
        <button type="button" className="notice" onClick={() => nav(`/animals/${a.id}/consult`)}>
          <FileText size={20} />
          <span className="grow">
            <b>상담 카드</b> 최근 기록을 한 장으로 모아요
          </span>
          <ChevronRight size={18} className="chev" />
        </button>

        <section className="sec">
          <h2 className="h-title">진행 중인 증상 {open.length > 0 && <span className="sec-n">{open.length}</span>}</h2>
          <div className="rows">
            {open.map(logRow)}
            {!open.length && <div className="row-none">진행 중인 증상이 없어요</div>}
          </div>
        </section>

        <section className="sec">
          <h2 className="h-title">진료 기록</h2>
          <div className="rows">
            {visits.map((v) => (
              <button type="button" key={v.id} data-test="vet-row" className="row top" onClick={() => setSheet({ type: 'vet', edit: v })}>
                <span className="log-d full">{yd(v.visited_on)}</span>
                <span className="grow">
                  <span className="row-t">{[v.clinic || '병원', v.diagnosis].filter(Boolean).join(' · ')}</span>
                  {v.treatment && <span className="row-x">{v.treatment}</span>}
                  {(v.cost != null || v.next_visit) && (
                    <span className="meta">
                      {v.cost != null && `${v.cost.toLocaleString()}원`}
                      {v.cost != null && v.next_visit && ' · '}
                      {v.next_visit && (v.next_visit >= T ? <b>재진 {yd(v.next_visit)} ({dDay(gap(T, v.next_visit))})</b> : `재진 ${yd(v.next_visit)}`)}
                    </span>
                  )}
                </span>
                <ChevronRight size={18} className="chev" />
              </button>
            ))}
            {!visits.length && <div className="row-none">진료 기록이 없어요</div>}
          </div>
        </section>

        {done.length > 0 && (
          <section className="sec">
            <h2 className="h-title">
              해결된 증상 <span className="sec-n off">{done.length}</span>
            </h2>
            <div className="rows">{done.map(logRow)}</div>
          </section>
        )}
        <div className="hint">{HEALTH_NOTICE}</div>
      </div>
      {sheet?.type === 'symptom' && <SymptomSheet animal={a} edit={sheet.edit} onClose={() => setSheet(null)} />}
      {sheet?.type === 'vet' && <VetSheet animal={a} edit={sheet.edit} onClose={() => setSheet(null)} />}
    </Screen>
  )
}

export function ConsultPage() {
  const { id = '' } = useParams()
  const nav = useNavigate()
  const ui = useUI()
  const { k, allLogs, allVisits, err, loading, retry } = useHealthData()
  const [pick, setPick] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const a = k.A(id)
  const logs = allLogs.filter((x) => x.animal_id === id)
  const visits = allVisits.filter((x) => x.animal_id === id)
  const T = useToday()
  const recentPhotos = logs.filter((x) => x.logged_on >= addD(T, -30) || !x.resolved_on).flatMap((x) => x.photos).slice(-9)
  const urls = useHealthPhotoUrls(recentPhotos).data ?? {}

  if (err) return <Screen title="상담 카드" back={`/animals/${id}`}><ErrorBox error={err} onRetry={retry} /></Screen>
  if (loading) return <Screen title="상담 카드" back={`/animals/${id}`}><Spinner center /></Screen>
  if (!a) return <Screen title="상담 카드" back="/animals"><div className="empty">개체를 찾을 수 없어요</div></Screen>

  const data = buildConsult({ label: `${nm(a)} ${a.code}`, weights: k.ws(a.id), feeds: k.fs(a.id), logs, visits, today: T })

  const save = async () => {
    if (busy) return
    setBusy(true)
    try {
      const blob = await consultPng(data)
      const file = new File([blob], `상담카드_${a.code}.png`, { type: 'image/png' })
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: '상담 카드' })
      else downloadBlob(blob, file.name)
    } catch (e) {
      if ((e as Error).name !== 'AbortError') ui.toast('이미지를 만들지 못했어요', 'warn')
    }
    setBusy(false)
  }

  return (
    <Screen title={`상담 카드 · ${nm(a)}`} back={`/animals/${a.id}/health`}>
      <div className="page">
        <div className="hint">최근 체중·급여·증상·진료를 한 장으로 모았어요. 병원에 보여 주거나 커뮤니티 Q&A에 첨부해 조언을 구해 보세요.</div>
        <HealthCardView data={data} photoUrls={pick.map((p) => urls[p]).filter(Boolean)} />
        {recentPhotos.length > 0 && (
          <div role="group" aria-labelledby="consult-pics">
            <div className="label" id="consult-pics">
              Q&A에 함께 올릴 증상 사진 (고른 사진만 공개돼요)
            </div>
            <div className="pics">
              {recentPhotos.map((p, i) => {
                const on = pick.includes(p)
                return (
                  <button
                    type="button"
                    key={p}
                    aria-label={`증상 사진 ${i + 1}`}
                    aria-pressed={on}
                    className={`pic l pick${on ? ' on' : ''}`}
                    onClick={() => setPick((s) => (on ? s.filter((x) => x !== p) : s.length < 3 ? [...s, p] : s))}
                  >
                    <img src={urls[p]} alt="" className="cover" />
                    <span className={`check${on ? ' on' : ''}`}>{on && <Check size={16} />}</span>
                  </button>
                )
              })}
            </div>
          </div>
        )}
        <div className="btn-row">
          <button type="button" className="btn btn-plain" onClick={save} disabled={busy}>
            {busy ? '만드는 중…' : '이미지로 저장'}
          </button>
          <button
            type="button"
            data-test="consult-ask"
            className="btn btn-primary"
            onClick={() => nav('/community/new', { state: { attach: 'health', animal: a.id, photos: pick } })}
          >
            Q&A에 질문하기
          </button>
        </div>
      </div>
    </Screen>
  )
}
