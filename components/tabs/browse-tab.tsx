'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ExamType, Question, Subject, WrongNote } from '@/lib/types'
import { FilterChips } from '@/components/filter-chips'
import { NoteQuestionView } from '@/components/note-question-view'
import { UnitFilter, useUnitFilter, unitRank, NO_UNIT } from '@/components/note-unit-filter'
import { getAppMode } from '@/lib/appMode'
import { makeSourceLabeler } from '@/lib/questionSource'
import { loadHighlights, renderHighlighted } from '@/lib/highlights'

const SUBJECTS: Subject[] = ['민법', '민사소송법', '상법', '형법', '형사소송법', '헌법', '행정법']
const EXAM_TYPES: ExamType[] = ['변호사시험', '모의고사']
// 한 번에 펼쳐 보여 줄 문제 수. 넘으면 단원 묶음을 접어 둔 채로 시작한다(눌러서 펼친다)
const OPEN_ALL_LIMIT = 60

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
 * 사례형 '답안·목차'처럼 목록(과목 → 단원)에서 문제를 골라 들어가고, 상세에서 이전·다음으로 넘긴다.
 * 필터는 오답노트와 같은 칩이고, 문제 화면은 오답노트 상세·선학습과 같다
 */
export function BrowseTab({ questions }: { questions: Question[] }) {
  const [isGeneral] = useState(() => getAppMode() === 'general')
  const [subjects, setSubjects] = useState<Subject[]>([])
  const [generalSubjects, setGeneralSubjects] = useState<string[]>([])
  const [examTypes, setExamTypes] = useState<ExamType[]>([])
  const [years, setYears] = useState<string[]>([])
  // 상세로 열린 문제 id. 목록이 바뀌어도 같은 문제를 가리킨다
  const [openId, setOpenId] = useState<string | null>(null)
  // 기본(열림/닫힘)에서 뒤집은 단원 묶음
  const [toggled, setToggled] = useState<Set<string>>(new Set())
  const listScroll = useRef(0)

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

  // 상세의 이전·다음은 화면에 보이는 순서(과목 → 단원 → 연도) 그대로 넘긴다
  const order = useMemo(() => groups.flatMap((g) => g.units.flatMap((u) => u.questions)), [groups])
  const openIndex = openId ? order.findIndex((q) => q.id === openId) : -1
  const openQ = openIndex >= 0 ? order[openIndex] : null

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
    if (!openId) listScroll.current = window.scrollY
    setOpenId(id)
  }

  const move = useCallback(
    (delta: number) => {
      const next = order[openIndex + delta]
      if (next) setOpenId(next.id)
    },
    [order, openIndex]
  )

  // 상세를 열거나 넘기면 맨 위에서, 목록으로 돌아오면 보던 자리에서 시작한다
  useEffect(() => {
    if (openQ) window.scrollTo(0, 0)
  }, [openQ?.id])
  const wasOpen = useRef(false)
  useEffect(() => {
    if (wasOpen.current && !openQ) window.scrollTo(0, listScroll.current)
    wasOpen.current = !!openQ
  }, [openQ])

  if (openQ) {
    const meta = [openQ.subject, unitName(openQ) !== NO_UNIT ? unitName(openQ) : null, sourceOf(openQ), `${openQ.no}번`]
      .filter(Boolean)
      .join(' · ')
    const nav = (
      <div className="flex items-center justify-between gap-2">
        <button
          onClick={() => move(-1)}
          disabled={openIndex <= 0}
          className="px-3 py-1.5 rounded-lg border border-border text-xs text-muted-foreground hover:text-foreground disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          ◀ 이전
        </button>
        <span className="text-xs text-muted-foreground tabular-nums">
          {openIndex + 1} / {order.length}
        </span>
        <button
          onClick={() => move(1)}
          disabled={openIndex >= order.length - 1}
          className="px-3 py-1.5 rounded-lg border border-border text-xs text-muted-foreground hover:text-foreground disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          다음 ▶
        </button>
      </div>
    )
    return (
      <div className="space-y-4 max-w-2xl mx-auto">
        <button onClick={() => setOpenId(null)} className="text-xs text-primary hover:underline">
          ← 목록으로
        </button>
        {nav}
        <div className="bg-card border border-border rounded-xl p-4 space-y-3">
          <p className="text-xs font-medium text-muted-foreground">{meta}</p>
          <NoteQuestionView key={openQ.id} note={asNote(openQ)} />
        </div>
        {nav}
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
        <UnitFilter filter={unitFilter} />
        {availableExamTypes.length > 0 && (
          <div className="pt-3 border-t border-border">
            <FilterChips options={EXAM_TYPES} selected={examTypes} onChange={setExamTypes} available={availableExamTypes} />
          </div>
        )}
        {availableYears.length > 0 && (
          <div className="pt-3 border-t border-border">
            <FilterChips options={availableYears} selected={years} onChange={setYears} />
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
                        {u.questions.map((q) => (
                          <button
                            key={q.id}
                            onClick={() => openQuestion(q.id)}
                            className="w-full text-left px-4 py-2.5 hover:bg-muted/40 transition-colors space-y-0.5"
                          >
                            <p className="text-[11px] text-muted-foreground">
                              {sourceOf(q)} · {q.no}번
                            </p>
                            <p className="text-xs text-foreground line-clamp-1">
                              {renderHighlighted(q.passage.slice(0, 70), 'passage', loadHighlights(q.id))}
                            </p>
                          </button>
                        ))}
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
