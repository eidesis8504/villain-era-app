import { useQuery } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { Screen } from '../app/Screen'
import { useUI } from '../app/ui'
import { useAnimals, useRefresh, type Origin } from '../data/keeper'
import { yd } from '../lib/date'
import { nm, sexLbl } from '../lib/format'
import { errMsg, supabase } from '../lib/supabase'
import { Field, Spinner } from '../ui/kit'

type Preview = {
  code: string
  animal: { code: string; species: string; name: string; sex: string; morph: string; hatch_date: string | null }
  from: string | null
  weights: number
  lineage: boolean
  clutches: { n: number; eggs: number; hatched: number; dead: number } | null
  mine: boolean
  state: 'open' | 'claimed' | 'canceled' | 'expired'
  expires_at: string
  // 이 코드로 내가 이미 받은 개체 (예전 서버 응답에는 없다)
  my_animal_id?: string | null
}

const STATE_MSG = {
  claimed: '이미 사용된 분양 코드예요',
  canceled: '보낸 사람이 취소한 분양 코드예요',
  expired: '만료된 분양 코드예요',
} as const

const clean = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, '')

export default function TransferClaimPage() {
  const [sp] = useSearchParams()
  const nav = useNavigate()
  const ui = useUI()
  const refresh = useRefresh()
  const [code, setCode] = useState(sp.get('code') ?? '')
  // 주소에 코드가 있으면 들어오자마자 확인한다
  const [submitted, setSubmitted] = useState(clean(sp.get('code') ?? ''))
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)

  const pq = useQuery({
    queryKey: ['transfer-preview', submitted],
    enabled: submitted.length === 8,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('preview_transfer', { p_code: submitted })
      if (error) throw new Error(errMsg(error, '분양 코드를 확인하지 못했어요'))
      return data as unknown as Preview
    },
  })
  const pv = submitted.length === 8 ? pq.data : undefined
  // 이 코드로 내가 이미 받은 개체
  const mine = useAnimals().data?.find((x) => pv && (x.origin as Origin | null)?.transfer_code === pv.code)
  const got = pv?.my_animal_id ?? mine?.id

  const check = () => {
    const v = clean(code)
    if (v.length !== 8) return setErr('분양 코드 8자리를 입력해 주세요')
    setErr('')
    if (v === submitted) pq.refetch()
    else setSubmitted(v)
  }

  const claim = async () => {
    if (!pv || lock.current) return
    lock.current = true
    setBusy(true)
    setErr('')
    const { data, error } = await supabase.rpc('claim_transfer', { p_code: pv.code })
    // 받기는 끝났는데 응답만 끊겼을 수 있다. 실패로 나오면 이 코드로 받은 개체가 있는지 먼저 본다
    const id = data ?? (await supabase.from('animals').select('id').eq('origin->>transfer_code', pv.code).maybeSingle()).data?.id
    if (!id) {
      lock.current = false
      setBusy(false)
      return setErr(errMsg(error, '개체를 받지 못했어요'))
    }
    await refresh('animals', 'weights', 'feedings', 'transfers', 'notifications')
    ui.toast(`${pv.animal.code} 개체를 받았어요`)
    nav(`/animals/${id}`, { replace: true })
  }

  const a = pv?.animal
  const shownErr = err || (pq.error as Error | null)?.message
  return (
    <Screen title="분양 받기" back="/more">
      <div className="page">
        <div className="lead">분양해 준 사육자에게 받은 코드를 입력하면 체중·급여·혈통·산란 기록이 내 계정에 같은 ID로 복사돼요. 분양 QR을 스캔해도 돼요.</div>
        <Field label="분양 코드 8자리" error={shownErr}>
          <div className="send">
            <input
              className={`input code${shownErr ? ' bad' : ''}`}
              aria-invalid={!!shownErr}
              value={code}
              maxLength={9}
              onChange={(e) => {
                setCode(e.target.value.toUpperCase())
                setErr('')
              }}
              onKeyDown={(e) => e.key === 'Enter' && check()}
              placeholder="ABCD-2345"
              aria-label="분양 코드"
            />
            <button type="button" className={`btn ${pv ? 'btn-outline' : 'btn-primary'}`} onClick={check}>
              코드 확인
            </button>
          </div>
        </Field>
        {pq.isFetching && !pv && <Spinner center />}

        {pv && a && (
          <div className="card card-pad stack">
            <div>
              <div className="meta">{pv.from ?? '회원'}님이 보낸 개체</div>
              <div className="pd-t">{nm(a)}</div>
              <div className="row-x">
                {a.species} · {sexLbl(a.sex)} · {a.morph || '모프 미정'}
              </div>
              <div className="meta">
                해칭 {a.hatch_date ? yd(a.hatch_date) : '미상'} · <span className="code">{a.code}</span>
              </div>
            </div>
            <dl className="kv">
              <dt>체중</dt>
              <dd>{pv.weights}회</dd>
              <dt>혈통</dt>
              <dd>{pv.lineage ? '부모 정보 포함' : '없음'}</dd>
              {pv.clutches && (
                <>
                  <dt>산란</dt>
                  <dd>{pv.clutches.n}차 기록</dd>
                </>
              )}
            </dl>
            {pv.mine ? (
              <div className="note">내가 만든 분양 코드예요. 받는 사람에게 코드를 전달해 주세요.</div>
            ) : pv.state === 'claimed' && got ? (
              <>
                <div className="hint">이미 내 개체로 받았어요</div>
                <button type="button" className="btn btn-primary" onClick={() => nav(`/animals/${got}`, { replace: true })}>
                  받은 개체 보기
                </button>
              </>
            ) : pv.state !== 'open' ? (
              <div className="note warn">{STATE_MSG[pv.state]}</div>
            ) : (
              <button type="button" className="btn btn-primary" onClick={claim} disabled={busy}>
                {busy ? '받는 중…' : '내 개체로 받기'}
              </button>
            )}
          </div>
        )}
      </div>
    </Screen>
  )
}
