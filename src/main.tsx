import '@fontsource/ibm-plex-sans-kr/400.css'
import '@fontsource/ibm-plex-sans-kr/500.css'
import '@fontsource/ibm-plex-sans-kr/600.css'
import '@fontsource/ibm-plex-sans-kr/700.css'
import '@fontsource/ibm-plex-mono/400.css'
import '@fontsource/ibm-plex-mono/500.css'
import '@fontsource/ibm-plex-mono/600.css'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router/dom'
import { sheetHolds } from './app/guard'
import { installErrorReporter } from './lib/errors'
import { initNative, isNative } from './lib/native'
import { registerSW } from './lib/push'
import { router } from './router'
import './styles.css'

const queryClient = new QueryClient({
  defaultOptions: {
    // networkMode 'always': 오프라인일 때 멈춰 기다리지 않고 바로 실패로 끝낸다.
    // 기다리는 동안 '기록이 없어요'처럼 보이지 않고 '불러오지 못했어요'와 다시 시도가 나온다
    queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: true, refetchOnReconnect: true, networkMode: 'always' },
    mutations: { networkMode: 'always' },
  },
})

// 스토어 앱에서는 서비스워커·웹 푸시를 쓰지 않는다 (앱 푸시는 다음 단계)
if (isNative()) initNative()
else registerSW()
installErrorReporter()

// 푸시 알림을 눌렀을 때 서비스워커가 보내는 이동 요청 (약관·이력서처럼 앱 화면 밖에서도 받는다)
navigator.serviceWorker?.addEventListener('message', (e: MessageEvent) => {
  if (e.data?.type !== 'navigate' || typeof e.data.url !== 'string') return
  const u = new URL(e.data.url)
  if (u.origin === location.origin && !sheetHolds()) void router.navigate(u.pathname + u.search)
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
)
