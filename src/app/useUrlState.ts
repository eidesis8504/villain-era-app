import { useSearchParams } from 'react-router'

// 목록의 검색어·필터를 주소에 담는다. 하나를 열어 보고 돌아와도 그대로 남는다
export function useUrlState<T extends string>(key: string, initial: T) {
  const [params, setParams] = useSearchParams()
  const value = (params.get(key) as T | null) ?? initial
  const set = (v: T) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p)
        if (v === initial) next.delete(key)
        else next.set(key, v)
        return next
      },
      { replace: true },
    )
  return [value, set] as const
}
