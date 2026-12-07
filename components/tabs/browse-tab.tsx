'use client'

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ExamType, Question, Subject, WrongNote } from '@/lib/types'
import { FilterChips, SmallPill } from '@/components/filter-chips'
import { NoteQuestionView } from '@/components/note-question-view'
import { UnitFilter, useUnitFilter, unitRank, NO_UNIT } from '@/components/note-unit-filter'
import { getAppMode } from '@/lib/appMode'
import { makeSourceLabeler } from '@/lib/questionSource'
import { loadHighlights, renderHighlighted } from '@/lib/highlights'

const SUBJECTS: Subject[] = ['민법', '민사소송법', '상법', '형법', '형사소송법', '헌법', '행정법']
const EXAM_TYPES: ExamType[] = ['변호사시험', '모의고사']
// 한 번에 펼쳐 보여 줄 문제 수. 넘으면 단원 묶음을 접어 둔 채로 시작한다(눌러서 펼친다)
const OPEN_ALL_LIMIT = 60
// 이어서 읽기에서 한 번에 이어 붙이는 문제 수(스크롤이 끝에 가까워지면 다음 묶음을 붙인다)
const FEED_PAGE = 8

// 오답노트 상세와 같은 읽기 화면(NoteQuestionView)을 그대로 쓰려고 문제를 노트 모양으로 감싼다.
// 내 답·헷갈림·분석이 없는 '열람 전용' 노트이고, 저장하지 않는다 — 표시·선지 메모는 문제 id 로 따로 저장돼 선학습과 공유된다
function asNote(q: Question): WrongNote {
  return {
    id: `browse_${q.id}`,
    questionId: q.id,
    question: q,
    userAnswer: '',
    status: null,
    isStudyMode: false,
    analysis: null,
    analysisHistory: [],
    dominantCause: null,
    createdAt: q.addedAt,
    wrongCount: 0,
    totalCount: 0,
    isBookmarked: false,
  }
}

const unitName = (q: Question) => q.unit?.trim() || NO_UNIT

/**
 * 문제·해설 — 세션·퀴즈와 무관하게 전체 문제의 정답과 해설을 자유롭게 열람한다.
 * 사례형 '답안·목차'처럼 목록(과목 → 단원)에서 문제를 누르면 그 자리에서 펼쳐지고(여러 개 동시 가능),
 * 펼친 문제에서 '이어 읽기'를 누르면 그 문제부터 아래로 스크롤하며 쭉 이어 읽는다.
 * 필터는 오답노트와 같은 칩이고, 문제 화면은 오답노트 상세·선학습과 같다
 */
export function BrowseTab({ questions }: { questions: Question[] }) {
  const [isGeneral] = useState(() => getAppMode() === 'general')
  const [subjects, setSubjects] = useState<Subject[]>([])
  const [generalSubjects, setGeneralSubjects] = useState<string[]>([])
  const [examTypes, setExamTypes] = useState<ExamType[]>([])
  const [years, setYears] = useState<string[]>([])
  // 이어서 읽는 중이면 order 에서 보이는 구간 [start, end). 목록 화면이면 null
  const [range, setRange] = useState<{ start: number; end: number } | null>(null)
  // 기본(열림/닫힘)에서 뒤집은 단원 묶음
  const [toggled, setToggled] = useState<Set<string>>(new Set())
  const listScroll = useRef(0)
  // 목록에서 그 자리에 펼쳐 둔 문제 id(여러 개를 동시에 펼쳐 둘 수 있다)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  function toggleQuestion(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  const activeSubjects: string[] = isGeneral ? generalSubjects : subjects

  // 같은 id 가 겹쳐 오면 하나만 둔다(내 문제 + 공유·관리자 문제)
  const all = useMemo(() => {
    const seen = new Set<string>()
    return questions.filter((q) => (seen.has(q.id) ? false : (seen.add(q.id), true)))
  }, [questions])

  const notes = useMemo(() => all.map(asNote), [all])
  const unitFilter = useUnitFilter(notes, activeSubjects)
  const sourceOf = useMemo(() => makeSourceLabeler(all), [all])

  const availableSubjects = useMemo(
    () => Array.from(new Set(all.map((q) => q.subject as string))).sort((a, b) => a.localeCompare(b)),
    [all]
  )
  const availableExamTypes = useMemo(() => EXAM_TYPES.filter((t) => all.some((q) => q.examType === t)), [all])
  const availableYears = useMemo(
    () =>
      Array.from(new Set(all.map((q) => q.year).filter((y) => y > 0)))
        .sort((a, b) => b - a)
        .map(String),
    [all]
  )

  const filtered = useMemo(() => {
    let list = all
    if (activeSubjects.length) list = list.filter((q) => activeSubjects.includes(q.subject))
    if (examTypes.length) list = list.filter((q) => examTypes.includes(q.examType))
    if (years.length) list = list.filter((q) => years.includes(String(q.year)))
    return list.filter((q) => unitFilter.match(asNote(q)))
  }, [all, activeSubjects, examTypes, years, unitFilter.match])

  // 과목 → 단원(교재 순서) 묶음. 묶음 안은 최신 연도부터, 같은 연도는 문제 번호순이다
  const groups = useMemo(() => {
    const bySubject = new Map<string, Map<string, Question[]>>()
    for (const q of filtered) {
      const units = bySubject.get(q.subject) ?? new Map<string, Question[]>()
      const u = unitName(q)
      units.set(u, [...(units.get(u) ?? []), q])
      bySubject.set(q.subject, units)
    }
    const subjectRank = (s: string) => {
      const i = (SUBJECTS as string[]).indexOf(s)
      return i < 0 ? SUBJECTS.length : i
    }
    return Array.from(bySubject.entries())
      .sort(([a], [b]) => subjectRank(a) - subjectRank(b) || a.localeCompare(b, 'ko'))
      .map(([subject, units]) => ({
        subject,
        units: Array.from(units.entries())
          .sort(([a], [b]) => unitRank(subject, a) - unitRank(subject, b) || a.localeCompare(b, 'ko'))
          .map(([unit, qs]) => ({
            key: `${subject}|${unit}`,
            unit,
            questions: [...qs].sort((a, b) => b.year - a.year || a.no - b.no),
          })),
      }))
  }, [filtered])

  // 이어 읽는 순서는 화면에 보이는 순서(과목 → 단원 → 연도) 그대로다
  const order = useMemo(() => groups.flatMap((g) => g.units.flatMap((u) => u.questions)), [groups])
  const noteById = useMemo(() => new Map(notes.map((n) => [n.questionId, n])), [notes])

  const defaultOpen = filtered.length <= OPEN_ALL_LIMIT
  const isOpen = (key: string) => defaultOpen !== toggled.has(key)
  function toggleGroup(key: string) {
    setToggled((prev) => {
      const next = new Set(prev)
      next.has(key) ? next.delete(key) : next.add(key)
      return next
    })
  }

  function openQuestion(id: string) {
    const idx = order.findIndex((q) => q.id === id)
    if (idx < 0) return
    if (!range) listScroll.current = window.scrollY
    setRange({ start: idx, end: Math.min(idx + FEED_PAGE, order.length) })
  }

  // 앞 문제 더 보기: 위에 붙이면 보던 자리가 밀리므로, 늘어난 높이만큼 스크롤을 보정한다
  const anchor = useRef<{ h: number; y: number } | null>(null)
  function showPrev() {
    anchor.current = { h: document.documentElement.scrollHeight, y: window.scrollY }
    setRange((r) => (r ? { ...r, start: Math.max(0, r.start - FEED_PAGE) } : r))
  }
  useLayoutEffect(() => {
    if (!anchor.current) return
    const { h, y } = anchor.current
    anchor.current = null
    window.scrollTo(0, y + document.documentElement.scrollHeight - h)
  }, [range?.start])

  // 끝이 화면 근처에 오면 다음 문제들을 이어 붙인다(한꺼번에 다 그리면 문제 화면이 무거워서 나눠 붙인다)
  const endRef = useRef<HTMLDivElement>(null)
  const feedOpen = range !== null
  useEffect(() => {
    const el = endRef.current
    if (!el || !feedOpen || (range && range.end >= order.length)) return
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting))
          setRange((r) => (r ? { ...r, end: Math.min(r.end + FEED_PAGE, order.length) } : r))
      },
      { rootMargin: '1200px 0px' }
    )
    io.observe(el)
    return () => io.disconnect()
  }, [feedOpen, range?.end, order.length])

  // 이어 읽기를 열면 맨 위에서, 목록으로 돌아오면 보던 자리에서 시작한다
  const wasOpen = useRef(false)
  useEffect(() => {
    if (feedOpen && !wasOpen.current) window.scrollTo(0, 0)
    if (!feedOpen && wasOpen.current) window.scrollTo(0, listScroll.current)
    wasOpen.current = feedOpen
  }, [feedOpen])

  // 이어 읽는 범위 요약 — 지금 고른 필터 그대로다(order 가 이미 이 필터로 걸러져 있다)
  const scopeParts: [string, string][] = (() => {
    const pickedUnits = activeSubjects
      .map((sj) => {
        const us = unitFilter.picked.filter((k) => k.startsWith(`${sj}|`)).map((k) => k.slice(sj.length + 1))
        return us.length ? `${activeSubjects.length > 1 ? `${sj} ` : ''}${us.join('·')}` : null
      })
      .filter(Boolean) as string[]
    const yrs = [...years].sort((a, b) => Number(b) - Number(a))
    return [
      ['과목', activeSubjects.length ? activeSubjects.join('·') : '전체'],
      ['범위', pickedUnits.length ? pickedUnits.join(' / ') : '전체'],
      ['시험유형', examTypes.length ? examTypes.join('·') : '전체'],
      ['연도', yrs.length === 0 ? '전체' : yrs.length <= 6 ? yrs.join('·') : `${yrs[0]}~${yrs[yrs.length - 1]} 중 ${yrs.length}개`],
    ]
  })()

  if (range) {
    const back = (
      <button onClick={() => setRange(null)} className="text-xs text-primary hover:underline">
        ← 목록으로
      </button>
    )
    return (
      <div className="space-y-4 max-w-2xl mx-auto">
        {back}
        <div className="bg-card border border-border rounded-xl px-4 py-3 space-y-1">
          <p className="text-xs font-medium text-foreground">
            읽는 범위 <span className="text-muted-foreground font-normal">· 필터로 고른 {order.length}문제</span>
          </p>
          <p className="text-xs text-muted-foreground leading-relaxed">
            {scopeParts.map(([k, v], i) => (
              <span key={k}>
                {i > 0 && <span className="mx-1.5 text-border">|</span>}
                {k} <span className="text-foreground">{v}</span>
              </span>
            ))}
          </p>
        </div>
        {range.start > 0 && (
          <button
            onClick={showPrev}
            className="w-full py-2 rounded-lg border border-border text-xs text-muted-foreground hover:text-foreground transition-colors"
          >
            ↑ 앞 문제 {Math.min(FEED_PAGE, range.start)}개 더 보기
          </button>
        )}
        {order.slice(range.start, range.end).map((q, i) => {
          const meta = [q.subject, unitName(q) !== NO_UNIT ? unitName(q) : null, sourceOf(q), `${q.no}번`]
            .filter(Boolean)
            .join(' · ')
          return (
            <div key={q.id} className="bg-card border border-border rounded-xl p-4 space-y-3">
              <p className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
                <span>{meta}</span>
                <span className="tabular-nums shrink-0">
                  {range.start + i + 1} / {order.length}
                </span>
              </p>
              <NoteQuestionView note={noteById.get(q.id) ?? asNote(q)} />
            </div>
          )
        })}
        {range.end < order.length ? (
          <div ref={endRef} className="py-6 text-center text-xs text-muted-foreground">
            불러오는 중…
          </div>
        ) : (
          <div className="py-4 text-center space-y-2">
            <p className="text-xs text-muted-foreground">마지막 문제입니다</p>
            {back}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-4 max-w-2xl mx-auto">
      <div className="bg-card border border-border rounded-xl p-4 space-y-3">
        {isGeneral ? (
          availableSubjects.length > 0 && (
            <FilterChips options={availableSubjects} selected={generalSubjects} onChange={setGeneralSubjects} />
          )
        ) : (
          <FilterChips options={SUBJECTS} selected={subjects} onChange={setSubjects} />
        )}
        <UnitFilter filter={unitFilter} allImplied />
        {availableExamTypes.length > 0 && (
          <div className="pt-3 border-t border-border">
            <FilterChips
              options={EXAM_TYPES}
              selected={examTypes}
              onChange={setExamTypes}
              available={availableExamTypes}
              allImplied={examTypes.length === 0}
            />
          </div>
        )}
        {availableYears.length > 0 && (
          <div className="pt-3 border-t border-border space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-medium text-muted-foreground">연도 (복수 선택)</label>
              <div className="flex gap-1.5">
                {[1, 3, 5].map((n) => (
                  <SmallPill key={n} onClick={() => setYears(availableYears.slice(0, n))}>
                    최근 {n}개년
                  </SmallPill>
                ))}
                <SmallPill
                  active={years.length === 0 || years.length === availableYears.length}
                  onClick={() => setYears([])}
                >
                  전체
                </SmallPill>
              </div>
            </div>
            <FilterChips options={availableYears} selected={years} onChange={setYears} allImplied={years.length === 0} />
          </div>
        )}
      </div>

      <p className="text-xs text-muted-foreground px-1">
        {filtered.length}문제 표시 (전체 {all.length}문제)
      </p>

      {all.length === 0 ? (
        <div className="text-center py-16 text-muted-foreground text-sm">아직 문제가 없습니다.</div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-16 text-muted-foreground text-sm">필터 조건에 맞는 문제가 없습니다.</div>
      ) : (
        <div className="space-y-4">
          {groups.map((g) => (
            <section key={g.subject} className="space-y-2">
              <h3 className="text-sm font-bold text-foreground px-1">
                {g.subject}
                <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                  {g.units.reduce((n, u) => n + u.questions.length, 0)}
                </span>
              </h3>
              {g.units.map((u) => {
                const open = isOpen(u.key)
                return (
                  <div key={u.key} className="bg-card border border-border rounded-xl overflow-hidden">
                    <button
                      onClick={() => toggleGroup(u.key)}
                      aria-expanded={open}
                      className="w-full flex items-center justify-between gap-2 px-4 py-2.5 text-left hover:bg-muted/40 transition-colors"
                    >
                      <span className="text-xs font-medium text-foreground">
                        {u.unit}
                        <span className="ml-1.5 text-muted-foreground font-normal">{u.questions.length}</span>
                      </span>
                      <span className="text-xs text-muted-foreground">{open ? '▾' : '▸'}</span>
                    </button>
                    {open && (
                      <div className="divide-y divide-border border-t border-border">
                        {u.questions.map((q) => {
                          const isExpanded = expanded.has(q.id)
                          return (
                            <div key={q.id}>
                              <button
                                onClick={() => toggleQuestion(q.id)}
                                aria-expanded={isExpanded}
                                className="w-full text-left px-4 py-2.5 hover:bg-muted/40 transition-colors space-y-0.5"
                              >
                                <p className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                                  <span>
                                    {sourceOf(q)} · {q.no}번
                                  </span>
                                  <span>{isExpanded ? '▾' : '▸'}</span>
                                </p>
                                {!isExpanded && (
                                  <p className="text-xs text-foreground line-clamp-1">
                                    {renderHighlighted(q.passage.slice(0, 70), 'passage', loadHighlights(q.id))}
                                  </p>
                                )}
                              </button>
                              {isExpanded && (
                                <div className="px-4 pb-4 space-y-3">
                                  <NoteQuestionView note={noteById.get(q.id) ?? asNote(q)} />
                                  <div className="flex items-center justify-between gap-2">
                                    <button
                                      onClick={() => toggleQuestion(q.id)}
                                      className="text-xs text-muted-foreground hover:text-foreground"
                                    >
                                      ▴ 접기
                                    </button>
                                    <button
                                      onClick={() => openQuestion(q.id)}
                                      className="text-xs text-primary hover:underline"
                                    >
                                      여기서부터 이어 읽기 →
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )
              })}
            </section>
          ))}
        </div>
      )}
    </div>
  )
}
