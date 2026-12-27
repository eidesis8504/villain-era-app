// 분양·홍보 글쓰기 칸: 글 종류, 개체, 분양가, 지역, 판매자 구분, 법 안내 확인
// 규칙(확인·서버로 보낼 모양)은 lib/adopt.ts에 있다.
import type { Animal } from '../data/keeper'
import {
  ADOPT_MODE_LABEL,
  formatBrn,
  LAW_NOTES,
  NOT_A_PARTY,
  WIMS_URL,
  type AdoptErrors,
  type AdoptForm,
  type AdoptMode,
} from '../lib/adopt'
import { nm } from '../lib/format'
import { Field, Seg } from '../ui/kit'

export function AdoptFields({
  f,
  set,
  animals,
  errors,
}: {
  f: AdoptForm
  set: (patch: Partial<AdoptForm>) => void
  animals: Animal[]
  errors: AdoptErrors
}) {
  const text = (key: 'name' | 'rep' | 'tel' | 'permit' | 'price' | 'region', label: string, max: number, placeholder: string) => {
    const error = errors[key as keyof AdoptErrors]
    return (
      <Field label={label} error={error}>
        <input className={`input${error ? ' bad' : ''}`} data-test={`adopt-${key}`} value={f[key]} maxLength={max} onChange={(e) => set({ [key]: e.target.value })} placeholder={placeholder} />
      </Field>
    )
  }

  return (
    <div data-test="adopt-fields" className="card card-pad stack">
      <Field
        label="글 종류"
        hint={
          <div className="hint">
            {f.mode === 'sale' ? '분양할 개체를 소개해요. 분양 상태(분양 중·예약 중·분양 완료)는 글을 쓴 뒤에 바꿀 수 있어요.' : '내 개체나 브리딩을 소개해요.'}
          </div>
        }
      >
        <Seg testId="adopt-mode" items={(['sale', 'show'] as const).map((m) => [m, ADOPT_MODE_LABEL[m]] as const)} value={f.mode} onChange={(mode: AdoptMode) => set({ mode })} />
      </Field>

      <Field
        label={`개체 · ${f.mode === 'sale' ? '권장' : '선택'}`}
        hint={<div className="hint">개체를 고르면 개체 카드와 분양 이력서 링크가 글에 붙어요. 이력서는 계정이 없는 사람도 볼 수 있고, 개체 상세에서 언제든 끌 수 있어요.</div>}
      >
        <select className="input" data-test="adopt-animal" value={f.animalId} onChange={(e) => set({ animalId: e.target.value })}>
          <option value="">개체 없이 쓰기</option>
          {animals.map((a) => (
            <option key={a.id} value={a.id}>
              {nm(a)} · {a.code}
            </option>
          ))}
        </select>
      </Field>

      <div className={f.mode === 'sale' ? 'duo' : undefined}>
        {f.mode === 'sale' && text('price', '희망 분양가 · 선택', 20, '예: 30만 원')}
        {text('region', '지역 · 선택', 20, '예: 서울 강서구')}
      </div>

      <Field label="판매자 구분" hint={f.biz && <div className="hint">사업자 정보는 글에 그대로 보여요.</div>}>
        <Seg
          testId="adopt-seller"
          items={[
            ['person', '개인'],
            ['biz', '사업자'],
          ]}
          value={f.biz ? 'biz' : 'person'}
          onChange={(v) => set({ biz: v === 'biz' })}
        />
      </Field>
      {f.biz && (
        <>
          <div className="duo">
            {text('name', '상호', 40, '사업자등록증의 상호')}
            {text('rep', '대표자', 20, '대표자 이름')}
          </div>
          <Field label="사업자등록번호" error={errors.brn}>
            <input
              className={`input${errors.brn ? ' bad' : ''}`}
              data-test="adopt-brn"
              inputMode="numeric"
              value={f.brn}
              maxLength={12}
              onChange={(e) => set({ brn: formatBrn(e.target.value) })}
              placeholder="숫자 10자리"
            />
          </Field>
          {text('tel', '연락처', 20, '구매자가 연락할 번호')}
          {text('permit', '야생동물 영업허가번호 · 있으면', 40, '예: 제2026-1호')}
        </>
      )}

      <div className="note">
        <div>
          <b>분양할 때 알아 두세요</b>
          <ul className="ul">
            {LAW_NOTES.map((t) => (
              <li key={t}>{t}</li>
            ))}
            <li>{NOT_A_PARTY}</li>
          </ul>
          <a className="lnk blue" href={WIMS_URL} target="_blank" rel="noreferrer">
            야생동물종합관리시스템 열기
          </a>
        </div>
      </div>
      <div>
        <label className="agree">
          <input type="checkbox" data-test="adopt-agree" checked={f.agreed} onChange={(e) => set({ agreed: e.target.checked })} />
          <span>안내를 읽었고, 법과 운영정책을 지켜서 글을 써요</span>
        </label>
        {errors.agreed && (
          <div className="field-err" role="alert">
            {errors.agreed}
          </div>
        )}
      </div>
    </div>
  )
}
