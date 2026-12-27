import { useSearchParams } from 'react-router'

// 목록의 검색어·필터를 주소에 담는다. 하나를 열어 보고 돌아와도 그대로 남는다.
// 주소는 조금 늦게 바뀌므로 글자를 쓰는 칸의 value로 바로 쓰지 않는다 (한글이 깨진다). 칸의 값은 따로 들고 함께 적는다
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
      // own: 화면이 스스로 바꾼 주소라는 표시 (탭을 다시 눌러 비운 것과 가린다)
      { replace: true, state: { own: true } },
    )
  return [value, set] as const
}
