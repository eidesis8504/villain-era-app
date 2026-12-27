// 커뮤니티 · 공지 · 알림 조회
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useAuth } from '../app/auth'
import type { AdoptAttach } from '../lib/adopt'
import type { Tables, TablesInsert } from '../lib/database.types'
import type { HealthAttach } from '../lib/health'
import { cleanPost, samePost } from '../lib/post'
import { supabase } from '../lib/supabase'

export type Author = { id: string; nickname: string | null; role: string; badge: string | null; avatar_url: string | null; hz: number }
export type MediaItem = { t: 'img' | 'vid'; path: string; thumb?: string; dur?: number }
export type Attach =
  | { kind: 'weight'; label: string; last: string; diff: string; pts: number[]; count: number }
  | { kind: 'clutch'; label: string; n: number; eggs: number; fert: number; hatched: number; dead: number }
  | { kind: 'line'; label: string; sire: string; dam: string; coi: string }
  | HealthAttach
  | AdoptAttach
// 내 개체 기록 첨부 (분양 카드 제외)
export type RecordAttach = Exclude<Attach, AdoptAttach>
export type Post = Omit<Tables<'posts'>, 'media' | 'attach'> & {
  media: MediaItem[]
  attach: Attach | null
  author: Author | null
}
export type Comment = Tables<'comments'> & { author: Author | null }
export type Notice = Tables<'notices'>
export type Notification = Tables<'notifications'>

const AUTHOR = 'author:profiles!posts_author_id_fkey(id, nickname, role, badge, avatar_url, hz)'
export const CATS = ['자유', 'Q&A', '정보', '사육일지', '분양·홍보'] as const

// 알림 종류 이름 (알림함·배너)
export const KIND_LABEL: Record<string, string> = {
  todo: '할 일',
  weight: '체중',
  feeding: '급여',
  health: '건강',
  hatch: '번식',
  comment: '커뮤니티',
  notice: '공지',
  transfer: '분양',
  chat: '채팅',
  system: '운영',
}

// 새 글부터 30개씩. 다음 쪽은 마지막으로 본 글 뒤에서 이어 받아, 그 사이 새 글이 올라와도 빠지거나 겹치지 않는다
const POSTS_PAGE = 30
type Cursor = { created_at: string; id: string } | null

export function usePosts(cat: string) {
  const { uid } = useAuth()
  return useInfiniteQuery({
    queryKey: ['posts', uid, 'list', cat],
    enabled: !!uid,
    initialPageParam: null as Cursor,
    queryFn: async ({ pageParam: c }) => {
      let q = supabase.from('posts').select(`*, ${AUTHOR}`).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(POSTS_PAGE)
      if (cat !== '전체') q = q.eq('cat', cat)
      if (c) q = q.or(`created_at.lt."${c.created_at}",and(created_at.eq."${c.created_at}",id.lt.${c.id})`)
      const { data, error } = await q
      if (error) throw error
      return data.map(cleanPost)
    },
    getNextPageParam: (last): Cursor => (last.length < POSTS_PAGE ? null : last[last.length - 1]),
  })
}

// 글을 올리고 글 ID를 돌려준다. 서버가 거절하면 그 오류를, 저장됐는지 알 수 없으면 PostUnsure를 던진다
type NewPost = { cat: string; title: string; body: string; attach: unknown; media: MediaItem[] }
export class PostUnsure extends Error {}

export async function createPost(uid: string, post: NewPost): Promise<string> {
  const { data, error } = await supabase.from('posts').insert(post as TablesInsert<'posts'>).select('id').single()
  if (!error) return data.id
  // 서버가 답한 오류에는 코드가 있다. 코드가 없으면 연결이 끊겨 답을 못 받은 것이라 저장됐는지 찾아본다
  if (error.code) throw error
  const id = await findSentPost(uid, post)
  if (id) return id
  throw error
}

export async function findSentPost(uid: string, post: NewPost): Promise<string | null> {
  const { data, error } = await supabase.from('posts').select('*').eq('author_id', uid).order('created_at', { ascending: false }).limit(1)
  if (error) throw new PostUnsure('글이 등록됐는지 확인하지 못했어요 · 연결을 확인하고 다시 눌러 주세요')
  const last = data[0] && cleanPost(data[0])
  return last && samePost(last, post) ? last.id : null
}

export function usePopularPosts() {
  const { uid } = useAuth()
  return useQuery({
    queryKey: ['posts', uid, 'popular'],
    enabled: !!uid,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('posts')
        .select(`*, ${AUTHOR}`)
        .order('like_count', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(3)
      if (error) throw error
      return data.map(cleanPost)
    },
  })
}

export function usePost(id: string | undefined) {
  const { uid } = useAuth()
  return useQuery({
    queryKey: ['post', id],
    enabled: !!uid && !!id,
    queryFn: async () => {
      const { data, error } = await supabase.from('posts').select(`*, ${AUTHOR}`).eq('id', id!).maybeSingle()
      if (error) throw error
      return data && cleanPost(data)
    },
  })
}

export function useComments(postId: string | undefined) {
  return useQuery({
    queryKey: ['comments', postId],
    enabled: !!postId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('comments')
        .select('*, author:profiles!comments_author_id_fkey(id, nickname, role, badge, avatar_url, hz)')
        .eq('post_id', postId!)
        .order('created_at')
      if (error) throw error
      return data as unknown as Comment[]
    },
  })
}

export function useLiked(postId: string | undefined) {
  const { uid } = useAuth()
  return useQuery({
    queryKey: ['liked', postId, uid],
    enabled: !!postId && !!uid,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('likes')
        .select('post_id')
        .eq('post_id', postId!)
        .eq('user_id', uid!)
        .maybeSingle()
      if (error) throw error
      return !!data
    },
  })
}

export function useMyPostCount() {
  const { uid } = useAuth()
  return useQuery({
    queryKey: ['posts', uid, 'mine-count'],
    enabled: !!uid,
    queryFn: async () => {
      const { count, error } = await supabase
        .from('posts')
        .select('id', { count: 'exact', head: true })
        .eq('author_id', uid!)
      if (error) throw error
      return count ?? 0
    },
  })
}

export function useNotices() {
  const { uid } = useAuth()
  return useQuery({
    queryKey: ['notices', uid],
    enabled: !!uid,
    queryFn: async () => {
      const { data, error } = await supabase.from('notices').select('*').order('created_at', { ascending: false }).limit(30)
      if (error) throw error
      return data
    },
  })
}

export function useNotifications() {
  const { uid } = useAuth()
  return useQuery({
    queryKey: ['notifications', uid],
    enabled: !!uid,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('notifications')
        .select('*')
        .order('id', { ascending: false })
        .limit(60)
      if (error) throw error
      return data
    },
  })
}

export function badgeColor(badge: string | null | undefined) {
  return badge === '전문가' || badge === '운영자' ? 'var(--ink)' : 'var(--blue)'
}
