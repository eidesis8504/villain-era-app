// 급여 기록 시트: 결과(먹음·일부·거부·확인 못함) + 먹이 + 양 + 메모. 기본값만으로 '저장' 한 번이면 끝난다.
import { useState } from 'react'
import { useUI } from '../app/ui'
import { useRefresh, type Animal, type Keeper } from '../data/keeper'
import { addD, today, yd } from '../lib/date'
import { dateErr } from '../lib/dateErr'
import { FEED_RESULT_LABEL, FEED_RESULTS, feedSummary, REFUSE_ALERT, type Feeding, type FeedResult } from '../lib/feeding'
import { nm } from '../lib/format'
import { defaultFood, foodChoices, getFoodPreset, presetFor } from '../lib/products'
import { spInfo, spOf } from '../lib/species'
import { errMsg, supabase } from '../lib/supabase'
import { Chips, Field, Seg, Sheet } from '../ui/kit'

export function FeedingSheet({ k, animal, edit, onClose }: { k: Keeper; animal: Animal; edit?: Feeding | null; onClose: () => void }) {
  const ui = useUI()
  const refresh = useRefresh()
  const sp = spInfo(animal)
  const history = k.fs(animal.id)
  const lastFood = [...history].reverse().find((x) => x.food)?.food ?? ''
  // 내 사료: 제품 QR로 시작한 기기가 기억하는 먹이 (급여 대상 종이고, 그 개체가 먹던 먹이가 없을 때의 기본값)
  const preset = presetFor(spOf(animal), getFoodPreset())
  const [date, setDate] = useState(edit?.fed_on ?? today())
  const [result, setResult] = useState<FeedResult>(edit?.result ?? sp.feed.defaultResult)
  const [food, setFood] = useState(edit?.food ?? defaultFood(lastFood, preset))
  const [amount, setAmount] = useState(edit?.amount ?? '')
  const [note, setNote] = useState(edit?.note ?? '')
  const [busy, setBusy] = useState(false)
  const [cfmDel, setCfmDel] = useState(false)
  // 1년보다 오래된 기록도 날짜를 그대로 두면 고칠 수 있다
  const min = addD(today(), -365)
  const dErr = dateErr(date, today(), date === edit?.fed_on ? undefined : min)
  const foods = foodChoices(spOf(animal), sp.feed.foods, preset, lastFood)

  const save = async () => {
    if (busy) return
    if (dErr) return ui.toast(dErr, 'warn')
    setBusy(true)
    const rec = { fed_on: date, result, food: food.trim().slice(0, 30), amount: amount.trim().slice(0, 20), note: note.trim().slice(0, 100) }
    const { error } = edit
      ? await supabase.from('feedings').update(rec).eq('id', edit.id)
      : await supabase.from('feedings').insert({ ...rec, animal_id: animal.id })
    if (error) {
      setBusy(false)
      return ui.toast(errMsg(error, '급여 기록을 저장하지 못했어요'), 'warn')
    }
    await refresh('feedings', 'notifications')
    if (!edit && result === 'refused') {
      // 지난 날짜로 적었으면 그 뒤에 먹은 기록이 있는지까지 보고 센다
      const added: Feeding = { ...rec, id: Number.MAX_SAFE_INTEGER, animal_id: animal.id }
      const streak = feedSummary([...history, added], null, today()).refuseStreak
      if (streak >= REFUSE_ALERT - 1) {
        ui.toast(`${nm(animal)} 연속 ${streak}회 거부 · 체중과 건강 상태를 함께 확인해 보세요`, 'warn')
        return onClose()
      }
    }
    ui.toast(`${edit ? '급여 기록을 수정했어요' : '급여 기록'} · ${FEED_RESULT_LABEL[result]}${rec.food ? ' · ' + rec.food : ''}`)
    onClose()
  }

  const del = async () => {
    if (!edit) return
    if (!cfmDel) return setCfmDel(true)
    setBusy(true)
    const { error } = await supabase.from('feedings').delete().eq('id', edit.id)
    if (error) {
      setBusy(false)
      return ui.toast(errMsg(error, '삭제하지 못했어요'), 'warn')
    }
    await refresh('feedings')
    ui.toast(`${yd(edit.fed_on)} 급여 기록을 삭제했어요`)
    onClose()
  }

  return (
    <Sheet title={`${edit ? '급여 수정' : '급여 기록'} · ${nm(animal)}`} onClose={onClose}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <Field label="결과">
          <Seg testId="feed-result" height={46} items={FEED_RESULTS.map((r) => [r, FEED_RESULT_LABEL[r]] as const)} value={result} onChange={setResult} />
          {sp.feed.defaultResult === 'unknown' && (
            <div className="hint" style={{ marginTop: 6 }}>
              사료형 먹이는 먹었는지 바로 알기 어려워 ‘확인 못함’이 기본이에요
            </div>
          )}
        </Field>
        <Field label="먹이">
          <Chips wrap small items={foods.map((x) => [x, x] as const)} value={food} onChange={(x) => setFood(food === x ? '' : x)} />
          <input className="input" aria-label="먹이 직접 입력" style={{ marginTop: 8 }} value={food} maxLength={30} onChange={(e) => setFood(e.target.value)} placeholder="직접 입력 · 선택" />
        </Field>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <Field label="날짜" error={dErr}>
            <input
              type="date"
              className={`input mono${dErr ? ' bad' : ''}`}
              style={{ padding: '0 10px', fontSize: 14 }}
              value={date}
              min={min}
              max={today()}
              onChange={(e) => setDate(e.target.value)}
            />
          </Field>
          <Field label="양 · 선택">
            <input className="input" value={amount} maxLength={20} onChange={(e) => setAmount(e.target.value)} placeholder="예: 3마리, 1스푼" />
          </Field>
        </div>
        <Field label="메모 · 선택">
          <input className="input" value={note} maxLength={100} onChange={(e) => setNote(e.target.value)} placeholder="예: 탈피 직후" />
        </Field>
        <div style={{ display: 'flex', gap: 8 }}>
          {edit && (
            <button
              type="button"
              className={`btn btn-danger${cfmDel ? ' on' : ''}`}
              style={{ flex: 'none', minWidth: 80, padding: '0 14px', fontSize: 14 }}
              onClick={del}
              disabled={busy}
            >
              {cfmDel ? '한 번 더 누르면 삭제' : '삭제'}
            </button>
          )}
          <button type="button" data-test="feed-save" className="btn btn-primary" style={{ flex: 1 }} onClick={save} disabled={busy}>
            {busy ? '저장 중…' : edit ? '수정 저장' : '저장'}
          </button>
        </div>
      </div>
    </Sheet>
  )
}
