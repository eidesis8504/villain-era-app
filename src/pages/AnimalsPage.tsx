import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { LayoutGrid, List, Plus, Search } from 'lucide-react'
import { Screen } from '../app/Screen'
import { useUrlState } from '../app/useUrlState'
import { useKeeper, type Animal } from '../data/keeper'
import { fd, fw, nm, sexLbl, sexMark, STATUS_LABEL, type AnimalStatus } from '../lib/format'
import { SPECIES_NAMES, spOf } from '../lib/species'
import { Chips, ErrorBox, Spinner } from '../ui/kit'
import { REFUSE_ALERT } from '../lib/feeding'
import { feedReason } from '../lib/home'
import { sortAnimals, SORTS, type Sort } from '../lib/animalSort'
import { thumbPath } from '../lib/photo'
import { publicUrl } from '../lib/supabase'
import { AnimalThumb } from './shared'

type Filter = 'all' | 'F' | 'M' | 'U' | 'out'
type View = 'grid' | 'list'

// 보기 방식은 이 기기에 기억한다. 고른 적이 없으면 사진이 절반 넘게 있을 때 사진 보기로 연다
const VIEW_KEY = 've-animals-view'
function savedView(): View | null {
  try {
    const v = localStorage.getItem(VIEW_KEY)
    return v === 'grid' || v === 'list' ? v : null
  } catch {
    return null
  }
}

export default function AnimalsPage() {
  const nav = useNavigate()
  const k = useKeeper()
  // 주소는 조금 늦게 바뀌므로 입력 칸은 따로 들고 있는다 (한글이 깨지지 않게)
  const [urlQ, setUrlQ] = useUrlState<string>('q', '')
  const [q, setQ] = useState(urlQ)
  // 개체 탭을 다시 누르면 주소의 검색어가 비므로 입력 칸도 함께 비운다 (쓰는 중에 바뀐 주소는 따라가지 않는다)
  const loc = useLocation()
  useEffect(() => {
    if (!(loc.state as { own?: boolean } | null)?.own) setQ(urlQ)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loc.key])
  const [filter, setFilter] = useUrlState<Filter>('f', 'all')
  const [spF, setSpF] = useUrlState<string>('sp', 'all')
  const [sort, setSort] = useUrlState<Sort>('sort', 'name')
  const [picked, setPicked] = useState(savedView)

  const sps = SPECIES_NAMES.filter((s) => k.animals.some((a) => spOf(a) === s))
  const sp = sps.includes(spF) ? spF : 'all'
  const qq = q.trim().toLowerCase()
  const list = k.animals
    .filter((a) => (filter === 'out' ? a.status !== 'keeping' : a.status === 'keeping' && (filter === 'all' || a.sex === filter)))
    .filter((a) => sp === 'all' || spOf(a) === sp)
    .filter((a) => !qq || `${a.code} ${a.name} ${a.morph} ${spOf(a)}`.toLowerCase().includes(qq))
  const shown = k.loading ? [] : sortAnimals(list, sort, (id) => k.feedSum(id).last?.fed_on ?? null)
  const view: View = picked ?? (k.owned.filter((a) => a.photo_path).length * 2 > k.owned.length ? 'grid' : 'list')
  const setView = (v: View) => {
    setPicked(v)
    try {
      localStorage.setItem(VIEW_KEY, v)
    } catch {
      /* 저장 불가 */
    }
  }
  // 챙길 까닭: 이어서 거부했거나 급여 주기가 지난 아이만
  const alert = (a: Animal) => {
    const s = k.feedSum(a.id)
    return a.status === 'keeping' && (s.overdue || s.refuseStreak >= REFUSE_ALERT) ? feedReason(s) : ''
  }
  // 사진으로 보는 칸은 좁아서 종을 빼고 적는다 (줄로 보기와 상세에는 있다)
  const what = (a: Animal, species = sp === 'all' && sps.length > 1) =>
    [a.status !== 'keeping' && STATUS_LABEL[a.status as AnimalStatus], species && spOf(a), a.morph || '모프 미정'].filter(Boolean).join(' · ')

  return (
    <Screen title="개체" right={{ label: '등록', icon: <Plus size={18} />, onClick: () => nav('/animals/new'), test: 'animal-add' }} wide>
      {k.error ? (
        <ErrorBox error={k.error} onRetry={k.retry} />
      ) : (
        <div className="page" style={{ gap: 0 }}>
          {/* 한 마리도 없으면 찾기와 거르기는 쓸 데가 없다 */}
          {(k.loading || k.animals.length > 0) && (
            <>
              <div className="find">
                <label className="field grow">
                  <Search size={20} />
                  <input
                    value={q}
                    onChange={(e) => {
                      setQ(e.target.value)
                      setUrlQ(e.target.value)
                    }}
                    placeholder="이름, ID, 모프 검색"
                    aria-label="개체 검색"
                    data-test="animal-search"
                  />
                </label>
                <button type="button" className="find-view" data-test="animal-view" aria-label={view === 'grid' ? '목록으로 보기' : '사진으로 보기'} onClick={() => setView(view === 'grid' ? 'list' : 'grid')}>
                  {view === 'grid' ? <List size={22} /> : <LayoutGrid size={22} />}
                </button>
              </div>
              <Chips
                label="개체 거르기"
                style={{ marginTop: 8 }}
                items={[
                  ['all', '전체'],
                  ['F', '암컷'],
                  ['M', '수컷'],
                  ['U', '미구분'],
                  ['out', '분양·외부'],
                ]}
                value={filter}
                onChange={setFilter}
              />
              <div className="sortbar">
                <span className="grow">{k.loading ? '불러오는 중' : `${list.length}마리`}</span>
                {sps.length > 1 && (
                  <select aria-label="종" value={sp} onChange={(e) => setSpF(e.target.value)}>
                    <option value="all">모든 종</option>
                    {sps.map((x) => (
                      <option key={x} value={x}>
                        {x}
                      </option>
                    ))}
                  </select>
                )}
                <select aria-label="정렬" data-test="animal-sort" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                  {SORTS.map(([v, t]) => (
                    <option key={v} value={v}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}
          {k.loading && <Spinner center />}
          {view === 'grid' && shown.length > 0 && (
            <div className="gal">
              {shown.map((a) => {
                const l = k.lastW(a.id)
                const why = alert(a)
                return (
                  <button type="button" key={a.id} className="gal-i" data-test="animal-row" onClick={() => nav(`/animals/${a.id}`)}>
                    <span className="gal-ph ph-stripes">{a.photo_path ? <img src={publicUrl('animal-photos', thumbPath(a.photo_path))} alt="" loading="lazy" /> : <span>{sexMark(a.sex)}</span>}</span>
                    <span className="gal-n">
                      <b className="ellipsis">{a.name ? nm(a) : a.code}</b>
                      <span>{l ? fw(l.g) : ''}</span>
                    </span>
                    <span className="meta ellipsis">
                      {sexLbl(a.sex)} · {what(a, false)}
                    </span>
                    {why && <span className="gal-w">{why}</span>}
                  </button>
                )
              })}
            </div>
          )}
          {view === 'list' && shown.length > 0 && (
            <div className="rows cols">
              {shown.map((a) => {
                const l = k.lastW(a.id)
                const why = alert(a)
                return (
                  <button type="button" key={a.id} className="row" data-test="animal-row" onClick={() => nav(`/animals/${a.id}`)}>
                    <AnimalThumb path={a.photo_path} mark={sexMark(a.sex)} size={56} radius={12} />
                    <span className="grow">
                      <span className="row-t ellipsis">{a.name ? nm(a) : a.code}</span>
                      <span className="meta ellipsis">
                        {sexLbl(a.sex)} · {what(a)}
                      </span>
                      {why && <span className="meta warn">{why}</span>}
                    </span>
                    <span className="num">
                      <b>{l ? fw(l.g) : '-'}</b>
                      <span className={l && l.diff !== null && l.diff < 0 ? 'warn' : undefined}>{l ? (l.diff === null ? '첫 측정' : fd(l.diff)) : '체중 없음'}</span>
                    </span>
                  </button>
                )
              })}
            </div>
          )}
          {!k.loading && !list.length && (k.animals.length ? (
            <div className="empty">조건에 맞는 개체가 없어요</div>
          ) : (
            <div className="empty-card">
              <b>아직 등록한 개체가 없어요</b>
              <span className="hint">이름과 종만 적어도 등록할 수 있어요</span>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => nav('/animals/new')}>
                개체 등록
              </button>
            </div>
          ))}
        </div>
      )}
    </Screen>
  )
}
