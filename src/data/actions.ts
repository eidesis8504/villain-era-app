// 화면에서 바로 반영되어야 하는 저장 동작 (낙관적 업데이트)
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../app/auth'
import { useUI } from '../app/ui'
import { errMsg, supabase } from '../lib/supabase'
import type { Check } from './keeper'

const withCheck = (old: Check[] | undefined, todoId: string, day: string, on: boolean) => {
  const rest = old?.filter((c) => !(c.todo_id === todoId && c.day === day))
  return on ? rest && [...rest, { todo_id: todoId, day }] : rest
}

export function useToggleCheck() {
  const qc = useQueryClient()
  const { uid } = useAuth()
  const ui = useUI()
  return useMutation({
    mutationFn: async ({ todoId, day, on }: { todoId: string; day: string; on: boolean }) => {
      if (on) {
        const { error } = await supabase.from('todo_checks').insert({ todo_id: todoId, day })
        if (error && error.code !== '23505') throw error
      } else {
        const { error } = await supabase.from('todo_checks').delete().eq('todo_id', todoId).eq('day', day)
        if (error) throw error
      }
    },
    onMutate: async ({ todoId, day, on }) => {
      const keys = qc.getQueryCache().findAll({ queryKey: ['checks', uid] }).map((q) => q.queryKey)
      await Promise.all(keys.map((key) => qc.cancelQueries({ queryKey: key })))
      for (const key of keys) qc.setQueryData<Check[]>(key, (old) => withCheck(old, todoId, day, on))
      return { keys }
    },
    // 여러 개를 이어서 누르다 실패해도 서로 덮어쓰지 않게, 실패한 것 하나만 되돌린다
    onError: (e, { todoId, day, on }, ctx) => {
      ctx?.keys.forEach((key) => qc.setQueryData<Check[]>(key, (old) => withCheck(old, todoId, day, !on)))
      ui.toast(errMsg(e, '체크를 저장하지 못했어요'), 'warn')
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['checks'] }),
  })
}

export function useToggleLike(postId: string) {
  const qc = useQueryClient()
  const { uid } = useAuth()
  const ui = useUI()
  return useMutation({
    mutationFn: async (liked: boolean) => {
      if (liked) {
        const { error } = await supabase.from('likes').delete().eq('post_id', postId).eq('user_id', uid!)
        if (error) throw error
      } else {
        const { error } = await supabase.from('likes').insert({ post_id: postId })
        if (error && error.code !== '23505') throw error
      }
    },
    onMutate: async (liked) => {
      const key = ['liked', postId, uid]
      await Promise.all([qc.cancelQueries({ queryKey: key }), qc.cancelQueries({ queryKey: ['post', postId] })])
      const count = qc.getQueryData<{ like_count: number }>(['post', postId])?.like_count
      qc.setQueryData(key, !liked)
      qc.setQueryData(['post', postId], (p: { like_count: number } | undefined) =>
        p ? { ...p, like_count: Math.max(0, p.like_count + (liked ? -1 : 1)) } : p,
      )
      return { liked, count }
    },
    onError: (e, _v, ctx) => {
      if (ctx) {
        qc.setQueryData(['liked', postId, uid], ctx.liked)
        qc.setQueryData(['post', postId], (p: { like_count: number } | undefined) => (p ? { ...p, like_count: ctx.count ?? p.like_count } : p))
      }
      ui.toast(errMsg(e, '좋아요를 저장하지 못했어요'), 'warn')
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['post', postId] })
      qc.invalidateQueries({ queryKey: ['liked', postId] })
      qc.invalidateQueries({ queryKey: ['posts'] })
    },
  })
}
