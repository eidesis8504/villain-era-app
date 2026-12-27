// 2주 차 설문 (홈의 한 줄 → 창): 추천 의향 0~10, 가장 쓸모 있는 기능, 아쉬운 점
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { useMe } from '../app/auth'
import { useViewport } from '../app/layout'
import { useUI } from '../app/ui'
import { errMsg, supabase } from '../lib/supabase'
import { SURVEY_SNOOZE_DAYS, SURVEY_SNOOZE_KEY, surveyDue } from '../lib/survey'
import { Chips, Field, Sheet } from '../ui/kit'

const FEATURES = ['개체', '체중', '급여', '건강', '번식', '할 일', '커뮤니티', 'QR', '분양'] as const

function snoozeUntil(): number | null {
  try {
    const v = Number(localStorage.getItem(SURVEY_SNOOZE_KEY))
    return v > 0 ? v : null
  } catch {
    return null
  }
}

export function SurveyCard() {
  const { profile, uid } = useMe()
  const ui = useUI()
  const { desk, tablet } = useViewport()
  const qc = useQueryClient()
  const [nps, setNps] = useState<number | null>(null)
  const [best, setBest] = useState<string>('')
  const [wish, setWish] = useState('')
  const [busy, setBusy] = useState(false)
  const [later, setLater] = useState(false)
  const [open, setOpen] = useState(false)
  const answered = useQuery({
    queryKey: ['survey', uid],
    queryFn: async () => {
      const { data, error } = await supabase.from('survey_responses').select('survey').eq('survey', 'd14').maybeSingle()
      if (error) throw error
      return !!data
    },
  })

  if (later || answered.isLoading || answered.isError) return null
  if (!surveyDue(profile.created_at, new Date(), answered.data ?? false, snoozeUntil())) return null

  const snooze = () => {
    try {
      localStorage.setItem(SURVEY_SNOOZE_KEY, String(Date.now() + SURVEY_SNOOZE_DAYS * 864e5))
    } catch {
      /* 저장 불가 */
    }
    setLater(true)
  }

  const send = async () => {
    if (nps === null || busy) return
    setBusy(true)
    const { error } = await supabase.from('survey_responses').insert({ nps, best_feature: best, wish: wish.trim().slice(0, 1000) })
    setBusy(false)
    if (error) return ui.toast(errMsg(error, '설문을 보내지 못했어요'), 'warn')
    ui.toast('답해 주셔서 고마워요!')
    qc.setQueryData(['survey', uid], true)
  }

  return (
    <>
      <button type="button" className="notice" data-test="survey-card" onClick={() => setOpen(true)}>
        <b>30초 설문</b>
        <span className="grow ellipsis">2주 써 보니 어떠세요?</span>
        <ChevronRight size={18} className="chev" />
      </button>
      {open && (
        <Sheet title="2주 써 보니 어떠세요?" onClose={() => setOpen(false)}>
          <Field label="친구에게 추천하고 싶은 정도" hint={<div className="nps-l"><span>0 전혀 없음</span><span>매우 높음 10</span></div>}>
            <div className="nps" style={{ gridTemplateColumns: `repeat(${desk || tablet ? 11 : 6}, 1fr)` }}>
              {Array.from({ length: 11 }, (_, i) => (
                <button type="button" key={i} className={`chip${nps === i ? ' on' : ''}`} aria-pressed={nps === i} onClick={() => setNps(i)}>
                  {i}
                </button>
              ))}
            </div>
          </Field>
          <Field label="가장 쓸모 있는 기능 · 선택">
            <Chips wrap small items={FEATURES.map((f) => [f as string, f] as const)} value={best} onChange={(f) => setBest(best === f ? '' : f)} />
          </Field>
          <Field label="아쉬운 점이나 바라는 점 · 선택">
            <textarea className="input" rows={3} value={wish} maxLength={1000} onChange={(e) => setWish(e.target.value.slice(0, 1000))} />
          </Field>
          <div className="hint">답은 앱을 다듬는 데만 써요</div>
          <div className="btn-row">
            <button type="button" className="btn btn-plain" onClick={snooze}>
              나중에
            </button>
            <button type="button" className="btn btn-primary" onClick={send} disabled={nps === null || busy}>
              {busy ? '보내는 중…' : '보내기'}
            </button>
          </div>
        </Sheet>
      )}
    </>
  )
}
