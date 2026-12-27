import { describe, expect, it, vi } from 'vitest'
import { avatarPath } from './account'

vi.mock('./supabase', () => ({ supabase: {} }))

describe('avatarPath (예전 프로필 사진의 저장 경로)', () => {
  const base = 'https://x.supabase.co/storage/v1/object/public/avatars/'
  it('내 폴더의 파일만 경로로 바꾼다', () => {
    expect(avatarPath(`${base}u1/abc.jpg`, 'u1')).toBe('u1/abc.jpg')
    expect(avatarPath(`${base}u2/abc.jpg`, 'u1')).toBeNull()
  })
  it('사진이 없거나 다른 주소면 null', () => {
    expect(avatarPath(null, 'u1')).toBeNull()
    expect(avatarPath('https://example.com/u1/a.jpg', 'u1')).toBeNull()
  })
})
