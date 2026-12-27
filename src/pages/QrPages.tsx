import { Navigate, useNavigate, useParams } from 'react-router'
import { ChevronRight } from 'lucide-react'
import { Screen } from '../app/Screen'
import { useUI } from '../app/ui'
import { useKeeper } from '../data/keeper'
import { nm, sexLbl } from '../lib/format'
import { animalQrText, downloadBlob, labelCanvas, labelPrintHtml, qrMatrix } from '../lib/qr'
import { ErrorBox, QrGrid, Spinner } from '../ui/kit'

export function QrPage() {
  const { id = '' } = useParams()
  const nav = useNavigate()
  const ui = useUI()
  const k = useKeeper()
  const a = k.A(id)

  if (!a && k.error) return <Screen title="QR 라벨" back="/animals"><ErrorBox error={k.error} onRetry={k.retry} /></Screen>
  if (!a && (k.loading || k.fetching)) return <Screen title="QR 라벨" back="/animals"><Spinner center /></Screen>
  if (!a) return <Screen title="QR 라벨" back="/animals"><div className="empty">개체를 찾을 수 없어요</div></Screen>

  const { n, cells } = qrMatrix(animalQrText(a.code))
  const parents = { sire: k.A(a.sire_id)?.code ?? '미상', dam: k.A(a.dam_id)?.code ?? '미상' }

  const save = () => {
    labelCanvas(a, parents).toBlob((b) => {
      if (!b) return
      downloadBlob(b, `${a.code}-label.png`)
      ui.toast('라벨 이미지를 저장했어요')
    }, 'image/png')
  }

  const print = () => {
    const url = labelCanvas(a, parents).toDataURL('image/png')
    const w = window.open('', '_blank')
    if (!w) return ui.toast('팝업이 차단됐어요 — 이미지 저장 후 인쇄해 주세요', 'warn')
    w.document.write(labelPrintHtml(`${a.code} 라벨`, url))
    w.document.close()
  }

  return (
    <Screen title="QR 라벨" back={`/animals/${a.id}`}>
      <div className="page">
        <div className="card qr-label">
          <QrGrid n={n} cells={cells} size={132} />
          <div className="grow">
            <div className="qr-brand">VILLAIN ERA</div>
            <div className="qr-code code">{a.code}</div>
            <div className="row-t">{nm(a)}</div>
            <div className="meta">
              {sexLbl(a.sex)} · {a.morph}
            </div>
            <div className="meta">해칭 {a.hatch_date ?? '미상'}</div>
            <div className="meta">
              부 <span className="code">{parents.sire}</span>
            </div>
            <div className="meta">
              모 <span className="code">{parents.dam}</span>
            </div>
          </div>
        </div>
        <div className="hint">50 × 30 mm 라벨이에요. 사육장 앞에 붙여 두면 휴대폰 카메라로 찍어도 바로 열려요.</div>
        <div className="btn-row">
          <button type="button" className="btn btn-outline" onClick={save}>
            이미지 저장
          </button>
          <button type="button" className="btn btn-primary" onClick={print}>
            라벨 인쇄
          </button>
        </div>
        <button type="button" className="notice" onClick={() => nav('/scan')}>
          <span className="grow">QR 스캔으로 인식해 보기</span>
          <ChevronRight size={18} className="chev" />
        </button>
      </div>
    </Screen>
  )
}

// QR 라벨 주소(/a/<ID>)로 들어오면 내 개체 상세로 연결한다
export function AnimalByCode() {
  const { code = '' } = useParams()
  const k = useKeeper()
  const c = decodeURIComponent(code).toUpperCase()
  const a = k.byCode.get(c)
  if (a) return <Navigate to={`/animals/${a.id}`} replace />
  if (k.error) return <Screen title="개체 찾기" back="/animals"><ErrorBox error={k.error} onRetry={k.retry} /></Screen>
  if (k.loading || k.fetching) return <Screen title="개체 찾기" back="/animals"><Spinner center /></Screen>
  return (
    <Screen title="개체 찾기" back="/animals">
      <div className="page">
        <div className="empty-card">
          <div className="row-t">
            <span className="code">{c}</span> 개체가 내 목록에 없어요
          </div>
          <div className="hint">다른 사육자의 라벨이거나 아직 분양받지 않은 개체예요</div>
        </div>
      </div>
    </Screen>
  )
}
