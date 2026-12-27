// 분양 이력서 공개 화면 (/r/<토큰>): 계정 없이 열린다 (앱 화면 밖 라우트).
// 분양자가 링크를 끄면 더 이상 보이지 않는다.
import { Link, useNavigate, useParams } from 'react-router'
import { ChevronLeft } from 'lucide-react'
import { useToday } from '../app/useToday'
import { useResume } from '../data/adopt'
import { cleanToken } from '../lib/resume'
import { publicUrl } from '../lib/supabase'
import { ErrorBox, Spinner } from '../ui/kit'
import { ResumeView } from './ResumeView'

export default function ResumePage() {
  const token = cleanToken(useParams().token)
  const q = useResume(token)
  const T = useToday()
  const gone = !token || (q.isSuccess && !q.data)
  // 앱 안의 글에서 들어온 사람이 돌아갈 수 있게 (홈 화면 앱에는 브라우저의 뒤로 버튼이 없다)
  const nav = useNavigate()
  const back = () => (window.history.length > 1 ? nav(-1) : nav('/', { replace: true }))
  return (
    <div className="legal-wrap">
      <header className="legal-hdr">
        <button type="button" className="hdr-back" aria-label="뒤로" data-test="resume-back" onClick={back}>
          <ChevronLeft size={24} />
        </button>
        <Link to="/" className="legal-brand">
          VILLAIN ERA
        </Link>
        <span className="meta">분양 이력서</span>
      </header>
      <main className="resume-main">
        {gone ? (
          <div className="empty-card" data-test="resume-gone">
            <div className="row-t">꺼졌거나 없는 이력서예요</div>
            <div className="hint">분양자가 링크를 껐거나 주소가 잘못됐을 수 있어요. 분양자에게 새 링크를 받아 주세요.</div>
          </div>
        ) : q.error && !q.data ? (
          <ErrorBox error={q.error} onRetry={() => q.refetch()} />
        ) : !q.data ? (
          <Spinner center />
        ) : (
          <ResumeView r={q.data} today={T} photoUrl={publicUrl('animal-photos', q.data.animal.photo_path)} />
        )}
        <div className="card card-pad stack">
          <div>
            <div className="row-t">내 개체도 이렇게 기록해 보세요</div>
            <div className="hint">체중·급여·혈통을 남기고, 분양할 때 링크 하나로 보여 줄 수 있어요</div>
          </div>
          {/* 새로 열어야 유입 경로(src)가 잡힌다 */}
          <a className="btn btn-primary" href="/?src=resume">
            VILLAIN ERA 시작하기
          </a>
        </div>
      </main>
    </div>
  )
}
