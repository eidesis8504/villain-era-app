// 화면이 열리지 않거나 깨졌을 때 보여 주는 안내 (영어 오류 화면 대신)
import { useEffect } from 'react'
import { useRouteError } from 'react-router'
import { reportError } from '../lib/errors'

export function CrashPage({ full }: { full?: boolean }) {
  const error = useRouteError()
  useEffect(() => reportError(error), [error])
  // 화면 파일을 받지 못한 경우 (인터넷이 끊김 · 새 버전으로 바뀜)
  const load = /dynamically imported module|module script|Load failed|Failed to fetch|preload/i.test(String((error as Error)?.message ?? error))
  return (
    <div className="center-fill" style={full ? { height: '100dvh', background: 'var(--cream)' } : undefined}>
      <div className="crash" data-test="crash">
        <h1 className="h-title">{load ? '화면을 불러오지 못했어요' : '화면에 문제가 생겼어요'}</h1>
        <p className="hint">
          {load ? '인터넷 연결을 확인하고 다시 불러와 주세요.' : '저장한 기록은 그대로 있어요. 다시 불러오면 대부분 해결돼요.'}
        </p>
        <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
          다시 불러오기
        </button>
        <a className="btn btn-outline" href="/">
          홈으로 가기
        </a>
      </div>
    </div>
  )
}
