'use client'

import { useState, useMemo, useEffect } from 'react'
import { FilterChips } from '@/components/filter-chips'
import { getAppMode } from '@/lib/appMode'
import { getSourceLabel } from '@/lib/sourceLabels'
import { getSolvedCounts } from '@/lib/store'
import { examMonthOf, examMonthLabel, examMonthValue, EXAM_MONTH_OPTIONS, orderAsPaper, type ExamMonthLabel } from '@/lib/questionSource'
import { composePaper } from '@/lib/composePaper'
import type { Question, Subject, ExamType } from '@/lib/types'

const SUBJECTS: Subject[] = ['민법', '민사소송법', '상법', '형법', '형사소송법', '헌법', '행정법']
const EXAM_TYPES: ExamType[] = ['변호사시험', '모의고사']
const COUNT_OPTIONS = [10, 20, 40, 70] as const

const DEFAULT_TIME: Record<number, number> = {
  10: 17,
  20: 34,
  40: 70,
  70: 120,
}

// 변호사시험 1회 시행연도
const FIRST_EXAM_YEAR = 2012

// 1회부터 "올라와 있는 문제 중 가장 최근 연도"까지(내림차순). 과목 미선택이어도 항상 전체가 보인다.
// 달력의 올해까지로 잡으면 해가 바뀌자마자 문제가 없는 연도 버튼이 생기고 "최근 N개년"도 한 칸 밀린다.
// 올해보다 큰 연도는 잘못 읽힌 값이라 세지 않는다
function examYearOptions(questions: Question[]): string[] {
  const thisYear = new Date().getFullYear()
  const latest = questions.reduce((max, q) => {
    const y = Number(q.year)
    return y > max && y <= thisYear ? y : max
  }, FIRST_EXAM_YEAR - 1)
  return Array.from({ length: latest - FIRST_EXAM_YEAR + 1 }, (_, i) => String(latest - i))
}

const SUBJECT_GROUPS = [
  { label: '민사법', subjects: ['민법', '민사소송법', '상법'] as Subject[] },
  { label: '형사법', subjects: ['형법', '형사소송법'] as Subject[] },
  { label: '공법', subjects: ['헌법', '행정법'] as Subject[] },
]

const UNITS: Record<Subject, string[]> = {
  '민법': ['민법총칙', '물권법', '채권총론', '채권각론', '가족법'],
  '민사소송법': ['소송요건', '소송절차', '증거', '상소', '강제집행'],
  '상법': ['총칙・상행위', '회사법', '어음수표법', '보험법', '해상법'],
  '형법': ['범죄론', '미수론・공범론', '죄수론・형벌론', '개인적 법익에 관한 죄', '사회적 법익에 관한 죄', '국가적 법익에 관한 죄', '특별형법'],
  '형사소송법': ['수사', '공소', '공판', '증거', '상소', '형사법 종합'],
  '헌법': ['헌법총론', '기본권총론', '자유권', '사회권・참정권・청구권', '통치구조'],
  '행정법': ['행정법통론', '행정작용법・절차법', '행정구제법', '각론'],
}

interface QuizFilterProps {
  questions: Question[]
  mode: 'cbt' | 'study'
  onStart: (selected: Question[], timeLimitSeconds: number | null) => void
}

export function QuizFilter({ questions: incomingQuestions, mode, onStart }: QuizFilterProps) {
  const [appMode] = useState(() => getAppMode())
  const isGeneral = appMode === 'general'

  // 출처: 'all' 전체 · 'mine' 내 문제만 · 그 밖에는 공유받은 문제집의 poolId
  const [source, setSource] = useState<string>('all')

  // 공유받은 문제집 후보. 이름은 문항에 적힌 sourceFile 을 쓴다 — 발행할 때 그 이름이 제목이 된다
  const poolOptions = useMemo(() => {
    const byPool = new Map<string, { label: string; count: number }>()
    for (const q of incomingQuestions) {
      if (!q.poolId) continue
      const found = byPool.get(q.poolId)
      if (found) found.count++
      else byPool.set(q.poolId, { label: getSourceLabel(appMode, q.sourceFile ?? '', q.sourceFile ?? '공유받은 문제집'), count: 1 })
    }
    return Array.from(byPool.entries()).map(([id, v]) => ({ id, ...v }))
  }, [incomingQuestions])

  const mineCount = useMemo(() => incomingQuestions.filter((q) => !q.poolId).length, [incomingQuestions])

  // 아래 모든 계산(과목·연도·단원 후보, 하이라이트, 최종 선별)이 이 배열 하나만 본다.
  // 출처를 여기서 한 번 좁혀 두면 나머지 로직은 출처를 몰라도 된다
  const questions = useMemo(() => {
    if (source === 'all') return incomingQuestions
    if (source === 'mine') return incomingQuestions.filter((q) => !q.poolId)
    return incomingQuestions.filter((q) => q.poolId === source)
  }, [incomingQuestions, source])

  const [subjects, setSubjects] = useState<Subject[]>([])
  const [generalSubjects, setGeneralSubjects] = useState<string[]>([])
  const [examTypes, setExamTypes] = useState<ExamType[]>([])
  const [examMonths, setExamMonths] = useState<ExamMonthLabel[]>([])
  const [years, setYears] = useState<string[]>([])
  const [units, setUnits] = useState<string[]>([])
  // CBT 는 고른 시험지의 문항 수가 기본이다(아래 paperSize). 과목을 고르기 전에는 민사법 한 부 70
  const [count, setCount] = useState<number>(mode === 'cbt' ? 70 : 20)
  const [useTimer, setUseTimer] = useState(mode === 'cbt')
  const [allQuestions, setAllQuestions] = useState(false)
  // 풀어 본 문제(채점된 적 있는 문제)를 빼고 안 푼 문제만 낸다. 회독이 풀어 본 문제에만 쌓이는 걸 막으려는 것이다
  const [onlyUnsolved, setOnlyUnsolved] = useState(false)

  const activeSubjects: string[] = isGeneral ? generalSubjects : subjects

  // CBT 에서 시험지(공법·민사법·형사법)의 모든 과목을 골랐으면 그 시험지 문항 수가 기본이다.
  // 민사법 70, 공법·형사법 40, 둘 이상이면 합. 일부 과목만 골랐으면 정하지 않는다
  const paperSize = useMemo(() => {
    if (mode !== 'cbt' || isGeneral) return null
    const full = SUBJECT_GROUPS.filter((g) => g.subjects.every((s) => subjects.includes(s)))
    if (full.length === 0 || SUBJECT_GROUPS.some((g) => g.subjects.some((s) => subjects.includes(s)) && !full.includes(g))) return null
    return full.reduce((sum, g) => sum + (g.label === '민사법' ? 70 : 40), 0)
  }, [mode, isGeneral, subjects])
  // 시험지가 바뀔 때만 맞춘다 — 그 뒤에 직접 고른 문항 수는 그대로 둔다
  useEffect(() => {
    if (paperSize !== null) setCount(paperSize)
  }, [paperSize])
  const countOptions: number[] =
    paperSize !== null && !(COUNT_OPTIONS as readonly number[]).includes(paperSize)
      ? [...COUNT_OPTIONS, paperSize].sort((a, b) => a - b)
      : [...COUNT_OPTIONS]
  const minutesFor = (n: number) => DEFAULT_TIME[n] ?? Math.ceil(n * 1.7)

  const generalSubjectOptions = useMemo(() => {
    return Array.from(new Set(questions.map((q) => q.subject as string))).sort((a, b) => a.localeCompare(b))
  }, [questions])

  // general 모드: 선택된 과목 기준으로 연도/범위 후보를 좁힘 (과목 미선택 시 전체 문제 기준)
  const generalScopedQuestions = useMemo(() => {
    return generalSubjects.length > 0 ? questions.filter((q) => generalSubjects.includes(q.subject)) : questions
  }, [questions, generalSubjects])

  const generalAvailableYears = useMemo(() => {
    return Array.from(new Set(generalScopedQuestions.map((q) => String(q.year))))
      .sort((a, b) => Number(b) - Number(a))
  }, [generalScopedQuestions])

  const generalAvailableUnits = useMemo(() => {
    return Array.from(
      new Set(generalScopedQuestions.map((q) => q.unit?.trim()).filter((u): u is string => !!u))
    ).sort((a, b) => a.localeCompare(b))
  }, [generalScopedQuestions])

  const availableYears = useMemo(() => {
    return Array.from(new Set(questions.map((q) => String(q.year))))
      .sort((a, b) => Number(b) - Number(a))
  }, [questions])

  const allExamYears = useMemo(() => examYearOptions(incomingQuestions), [incomingQuestions])

  const yearOptions = isGeneral ? generalAvailableYears : allExamYears

  // 하이라이트(연보라)는 "선택된 과목에 실제로 존재하는 데이터" 기준으로만 켠다.
  // 과목 미선택이면 빈 배열이므로 시험유형/연도/범위가 모두 회색으로 표시된다
  const scopedQuestions = useMemo(() => {
    if (activeSubjects.length === 0) return []
    return questions.filter((q) => activeSubjects.includes(q.subject))
  }, [questions, activeSubjects])

  // 표기 차이로 매칭이 어긋나지 않도록 정규화해서 비교한다.
  // 공백뿐 아니라 구분자(가운뎃점·중점·하이픈·슬래시)와 괄호도 제거한다
  // 예: "어음·수표법" / "어음 수표법" / "어음수표법" 을 같은 값으로 취급
  const normalizeUnit = (u: string) => u.replace(/[\s·・‧∙⋅/\-()［］\[\]]/g, '')

  // 상법 '총칙・상행위'는 예전 데이터에 '총칙' 또는 '상행위'로 따로 들어 있을 수 있어 같은 단원으로 본다
  // (다른 과목에는 '총칙'·'상행위'라는 단원이 없어 과목 구분 없이 써도 겹치지 않는다)
  const UNIT_ALIAS: Record<string, string> = { 총칙: '총칙상행위', 상행위: '총칙상행위' }
  const unitKey = (u: string) => {
    const k = normalizeUnit(u)
    return UNIT_ALIAS[k] ?? k
  }

  // 선택 가능한 값 = 현재 조건에서 실제로 문제가 존재하는 값.
  // 여기 없는 값은 회색으로 남고 클릭해도 선택되지 않는다 (결과 0문제 방지)
  const selectableExamTypes = useMemo(
    () => Array.from(new Set(scopedQuestions.map((q) => q.examType))),
    [scopedQuestions]
  )

  // 모의고사 회차(6/8/10모). 파일명에서 못 읽은 문제는 후보에서는 빠지지만, 필터링 때는
  // (다른 '미상' 값들과 같은 원칙으로) 걸러내지 않는다
  const selectableExamMonths = useMemo(() => {
    const found = new Set<6 | 8 | 10>()
    for (const q of scopedQuestions) {
      if (q.examType !== '모의고사') continue
      const month = examMonthOf(q.sourceFile)
      if (month) found.add(month)
    }
    return EXAM_MONTH_OPTIONS.filter((label) => found.has(examMonthValue(label)))
  }, [scopedQuestions])

  const allExamMonthsSelected =
    selectableExamMonths.length > 0 && selectableExamMonths.every((m) => examMonths.includes(m))

  const selectableYears = useMemo(
    () => Array.from(new Set(scopedQuestions.map((q) => String(q.year)))),
    [scopedQuestions]
  )

  // 단원은 과목뿐 아니라 선택된 연도까지 반영한다.
  // 데이터의 단원 표기가 정적 UNITS와 미세하게 다를 수 있어 정규화 후 대조하고,
  // 화면 옵션으로 쓰이는 정적 라벨과 데이터 원본 값을 모두 담는다
  const selectableUnits = useMemo(() => {
    const scoped = years.length > 0
      ? scopedQuestions.filter((q) => years.includes(String(q.year)))
      : scopedQuestions
    const dataUnits = Array.from(
      new Set(scoped.map((q) => q.unit?.trim()).filter((u): u is string => !!u))
    )
    const dataKeys = new Set(dataUnits.map(unitKey))
    const staticMatches = Object.values(UNITS)
      .flat()
      .filter((label) => dataKeys.has(unitKey(label)))
    return Array.from(new Set([...dataUnits, ...staticMatches]))
  }, [scopedQuestions, years])

  const allYearsSelected =
    selectableYears.length > 0 && selectableYears.every((y) => years.includes(y))

  // 화면에 표시되는 단원 목록 (과목 미선택이면 전체 과목의 단원)
  const availableUnits = useMemo(() => {
    return (subjects.length > 0 ? subjects : SUBJECTS).flatMap((s) => UNITS[s] ?? [])
  }, [subjects])

  const allGeneralUnitsSelected = generalAvailableUnits.length > 0 && generalAvailableUnits.every((u) => units.includes(u))
  const allLawUnitsSelected = availableUnits.length > 0 && availableUnits.every((u) => units.includes(u))

  const filteredAll = useMemo(() => {
    const unitKeys = new Set(units.map(unitKey))
    return questions.filter((q) => {
      if (activeSubjects.length && !activeSubjects.includes(q.subject)) return false
      if (examTypes.length && !examTypes.includes(q.examType)) return false
      // 회차 필터는 '모의고사'를 골랐을 때만 걸고, 파일명에서 월을 못 읽은 문제는
      // (연도·단원의 '미상' 처리와 같은 원칙으로) 거르지 않는다
      if (examTypes.includes('모의고사') && examMonths.length > 0 && q.examType === '모의고사') {
        const month = examMonthOf(q.sourceFile)
        if (month && !examMonths.includes(examMonthLabel(month))) return false
      }
      if (years.length > 0 && !years.includes(String(q.year))) return false
      if (units.length && q.unit && !unitKeys.has(unitKey(q.unit))) return false
      return true
    })
  }, [questions, activeSubjects, examTypes, examMonths, years, units])

  // 안 푼 문제 = 이 기기에서 채점된 기록(solvedCounts)이 없는 문제. 필터를 바꿔도 다시 읽는다
  const solvedCounts = useMemo(() => getSolvedCounts(), [filteredAll])
  const unsolvedCount = useMemo(
    () => filteredAll.filter((q) => !(solvedCounts[q.id] > 0)).length,
    [filteredAll, solvedCounts]
  )
  const filtered = useMemo(
    () => (onlyUnsolved ? filteredAll.filter((q) => !(solvedCounts[q.id] > 0)) : filteredAll),
    [filteredAll, onlyUnsolved, solvedCounts]
  )

  // 범위(단원)는 과목 선택 시 자동으로 채우지 않음: UNITS는 사람이 고른 후보 목록일 뿐이라
  // 실제 PDF에서 추출된 q.unit 값과 문자열이 정확히 일치하지 않는 경우가 있고, 자동으로
  // 전체 선택된 것처럼 보여도 filtered에서 조용히 대부분의 문제가 걸러지는 버그가 있었음.
  // units가 비어 있으면(필터 미적용) 모든 문제가 통과하므로, 과목만 고른 상태에서는
  // 단원 제한 없이 전부 보여주고 필요할 때 사용자가 직접 범위를 좁히도록 함.
  // 주어진 과목들에 실제로 존재하는 값 (자동 선택 시 데이터 없는 값이 켜지지 않도록)
  function yearsForSubjects(subjs: string[]) {
    return Array.from(
      new Set(questions.filter((q) => subjs.includes(q.subject)).map((q) => String(q.year)))
    )
  }

  function examTypesForSubjects(subjs: string[]) {
    return Array.from(
      new Set(questions.filter((q) => subjs.includes(q.subject)).map((q) => q.examType))
    )
  }

  function examMonthsForSubjects(subjs: string[]) {
    const found = new Set<6 | 8 | 10>()
    for (const q of questions) {
      if (!subjs.includes(q.subject) || q.examType !== '모의고사') continue
      const month = examMonthOf(q.sourceFile)
      if (month) found.add(month)
    }
    return EXAM_MONTH_OPTIONS.filter((label) => found.has(examMonthValue(label)))
  }

  // 해당 과목들에 실제로 존재하는 단원. 정적 UNITS 라벨과 데이터 값을 모두 반환한다
  function unitsForSubjects(subjs: string[]) {
    const dataUnits = Array.from(
      new Set(
        questions
          .filter((q) => subjs.includes(q.subject))
          .map((q) => q.unit?.trim())
          .filter((u): u is string => !!u)
      )
    )
    const dataKeys = new Set(dataUnits.map(unitKey))
    const staticMatches = subjs.flatMap((sub) => UNITS[sub as Subject] ?? [])
      .filter((label) => dataKeys.has(unitKey(label)))
    return Array.from(new Set([...dataUnits, ...staticMatches]))
  }

  // 과목이 새로 추가되면 그 과목의 데이터가 있는 값들을 기존 선택에 더한다.
  // (첫 과목일 때만 자동 선택되던 탓에, 두 번째 과목의 연도·단원이 회색으로 남던 문제)
  function mergeSelectionsFor(added: string[]) {
    if (added.length === 0) return
    setExamTypes((prev) => Array.from(new Set([...prev, ...examTypesForSubjects(added)])))
    setExamMonths((prev) => Array.from(new Set([...prev, ...examMonthsForSubjects(added)])))
    setYears((prev) => Array.from(new Set([...prev, ...yearsForSubjects(added)])))
    setUnits((prev) => Array.from(new Set([...prev, ...unitsForSubjects(added)])))
  }

  function toggleGroup(groupSubjects: Subject[]) {
    const allSelected = groupSubjects.every((s) => subjects.includes(s))
    if (allSelected) {
      const newSubjects = subjects.filter((s) => !groupSubjects.includes(s))
      setSubjects(newSubjects)
      const removedUnits = groupSubjects.flatMap((s) => UNITS[s] ?? [])
      setUnits((prev) => prev.filter((u) => !removedUnits.includes(u)))
      if (newSubjects.length === 0) {
        setExamTypes([])
        setExamMonths([])
        setYears([])
      }
    } else {
      const newSubjects = Array.from(new Set([...subjects, ...groupSubjects]))
      const added = groupSubjects.filter((sub) => !subjects.includes(sub))
      setSubjects(newSubjects)
      mergeSelectionsFor(added)
    }
  }

  function handleSubjectsChange(newSubjects: Subject[]) {
    const removed = subjects.filter((s) => !newSubjects.includes(s))
    const removedUnits = removed.flatMap((s) => UNITS[s] ?? [])
    const added = newSubjects.filter((sub) => !subjects.includes(sub))
    setSubjects(newSubjects)
    setUnits((prev) => prev.filter((u) => !removedUnits.includes(u)))
    mergeSelectionsFor(added)
    if (newSubjects.length === 0) {
      setExamTypes([])
      setExamMonths([])
      setYears([])
    }
  }

  function handleExamTypesChange(next: ExamType[]) {
    const turnedOnMock = next.includes('모의고사') && !examTypes.includes('모의고사')
    const turnedOffMock = !next.includes('모의고사') && examTypes.includes('모의고사')
    setExamTypes(next)
    if (turnedOnMock) setExamMonths(selectableExamMonths)
    else if (turnedOffMock) setExamMonths([])
  }

  // 최근 N개년 중에서도 실제로 데이터가 있는 연도만 선택한다
  function selectRecentYears(n: number) {
    setYears(yearOptions.slice(0, n).filter((y) => selectableYears.includes(y)))
  }

  // 선학습은 단원이 섞이지 않게 과목 → 단원(범위 칩 순서) → 연도(최신순) → 번호 순으로 늘어놓는다.
  // 단원 라벨은 데이터와 표기가 미세하게 다를 수 있어 normalizeUnit 으로 맞춰 본다. 모르는 단원은 그 과목의 맨 뒤
  function sortForStudy(list: Question[]): Question[] {
    const subjectRank = (s: string) => {
      const i = SUBJECTS.indexOf(s as Subject)
      return i < 0 ? SUBJECTS.length : i
    }
    const unitRank = (q: Question) => {
      const labels = UNITS[q.subject] ?? []
      const key = unitKey(q.unit ?? '')
      const i = labels.findIndex((u) => unitKey(u) === key)
      return i < 0 ? labels.length : i
    }
    const examTypeRank = (t: ExamType) => EXAM_TYPES.indexOf(t)
    return [...list].sort(
      (a, b) =>
        subjectRank(a.subject) - subjectRank(b.subject) ||
        unitRank(a) - unitRank(b) ||
        b.year - a.year ||
        examTypeRank(a.examType) - examTypeRank(b.examType) ||
        a.no - b.no
    )
  }

  // CBT 는 시험지 한 부를 구성한다. 문제 수만큼을 고른 범위의 과목·단원 출제 비율대로 뽑고
  // (한 회차만 고르면 그 회차의 실제 비율), 시험지 순서로 늘어놓는다. 선학습은 종전 그대로
  // 모의고사가 섞인 시험지는 변호사시험 전 회차의 출제 비율을 기준으로 구성한다(composePaper 설명 참고)
  const referencePool = useMemo(() => questions.filter((q) => q.examType === '변호사시험'), [questions])

  function handleStart() {
    if (filtered.length === 0) return
    if (allQuestions) {
      const minutes = Math.ceil(filtered.length * 1.7)
      onStart(mode === 'study' ? sortForStudy(filtered) : orderAsPaper(filtered), useTimer ? minutes * 60 : null)
    } else {
      const minutes = minutesFor(count)
      if (mode === 'cbt') {
        onStart(composePaper(filtered, count, Math.random, referencePool), useTimer ? minutes * 60 : null)
      } else {
        const shuffled = [...filtered].sort(() => Math.random() - 0.5)
        onStart(sortForStudy(shuffled.slice(0, count)), useTimer ? minutes * 60 : null)
      }
    }
  }

  return (
    <div className="space-y-5 max-w-2xl mx-auto">
      {/* 출처 — 공유받은 문제집이 하나도 없으면 고를 것이 없으므로 아예 보여주지 않는다 */}
      {poolOptions.length > 0 && (
        <div className="bg-card border border-border rounded-xl p-4 space-y-3">
          <label className="text-xs font-medium text-muted-foreground">출처</label>
          <div className="flex flex-wrap gap-2">
            {[
              { id: 'all', label: '전체', count: incomingQuestions.length },
              { id: 'mine', label: '내 문제', count: mineCount },
              ...poolOptions.map((p) => ({ id: p.id, label: `📥 ${p.label}`, count: p.count })),
            ].map((opt) => (
              <button
                key={opt.id}
                onClick={() => setSource(opt.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-all ${
                  source === opt.id
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-muted text-muted-foreground border-border hover:border-primary/40'
                }`}
              >
                {opt.label} <span className="tabular-nums opacity-70">{opt.count}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 과목 */}
      <div className="bg-card border border-border rounded-xl p-4 space-y-3">
        <label className="text-xs font-medium text-muted-foreground">과목</label>
        {isGeneral ? (
          generalSubjectOptions.length > 0 ? (
            <FilterChips options={generalSubjectOptions} selected={generalSubjects} onChange={setGeneralSubjects} />
          ) : (
            <p className="text-xs text-muted-foreground">PDF 탭에서 문제를 먼저 업로드해주세요.</p>
          )
        ) : (
          <>
            {/* 각 그룹 버튼 아래에 그 그룹의 과목만 오도록 3열로 배치한다 */}
            <div className="grid grid-cols-3 gap-2 items-start">
              {SUBJECT_GROUPS.map((g) => {
                const allSelected = g.subjects.every((s) => subjects.includes(s))
                const someSelected = g.subjects.some((s) => subjects.includes(s))
                return (
                  <div key={g.label} className="space-y-2">
                    <button
                      onClick={() => toggleGroup(g.subjects)}
                      className={`w-full py-1.5 rounded-lg text-xs font-medium border transition-all ${
                        allSelected
                          ? 'bg-primary text-primary-foreground border-primary'
                          : someSelected
                            ? 'bg-primary/20 text-primary border-primary/50'
                            : 'bg-muted text-muted-foreground border-border hover:border-primary/40'
                      }`}
                    >
                      {g.label}
                    </button>
                    <FilterChips
                      options={g.subjects}
                      selected={subjects}
                      onChange={handleSubjectsChange}
                      centered
                    />
                  </div>
                )
              })}
            </div>
          </>
        )}
      </div>

      {/* 시험 유형 */}
      {!isGeneral && (
        <div className="bg-card border border-border rounded-xl p-4 space-y-2">
          <label className="text-xs font-medium text-muted-foreground">시험 유형 (복수 선택)</label>
          <FilterChips options={EXAM_TYPES} selected={examTypes} onChange={handleExamTypesChange} available={selectableExamTypes} />
        </div>
      )}

      {/* 모의고사 회차 — '모의고사'를 고른 동안에만 보인다 */}
      {!isGeneral && examTypes.includes('모의고사') && (
        <div className="bg-card border border-border rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <label className="text-xs font-medium text-muted-foreground">모의고사 회차 (복수 선택)</label>
            <button
              onClick={() => setExamMonths(allExamMonthsSelected ? [] : selectableExamMonths)}
              className={`text-[10px] px-2 py-0.5 rounded-full border transition-colors ${
                allExamMonthsSelected
                  ? 'border-primary text-primary'
                  : 'border-border text-muted-foreground hover:text-foreground hover:border-primary/40'
              }`}
            >
              전체
            </button>
          </div>
          <FilterChips options={[...EXAM_MONTH_OPTIONS]} selected={examMonths} onChange={setExamMonths} available={selectableExamMonths} />
        </div>
      )}

      {/* 연도 */}
      {yearOptions.length > 0 && (
        <div className="bg-card border border-border rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <label className="text-xs font-medium text-muted-foreground">연도 (복수 선택)</label>
            <div className="flex gap-1.5">
              {[1, 3, 5].map((n) => (
                <button
                  key={n}
                  onClick={() => selectRecentYears(n)}
                  className="text-[10px] px-2 py-0.5 rounded-full border border-border text-muted-foreground hover:text-foreground hover:border-primary/40 transition-colors"
                >
                  최근 {n}개년
                </button>
              ))}
              <button
                onClick={() => setYears(allYearsSelected ? [] : selectableYears)}
                className={`text-[10px] px-2 py-0.5 rounded-full border transition-colors ${
                  allYearsSelected
                    ? 'border-primary text-primary'
                    : 'border-border text-muted-foreground hover:text-foreground hover:border-primary/40'
                }`}
              >
                전체
              </button>
            </div>
          </div>
          <FilterChips options={yearOptions} selected={years} onChange={setYears} available={selectableYears} />
        </div>
      )}

      {/* 범위 */}
      {isGeneral ? (
        generalAvailableUnits.length > 0 && (
          <div className="bg-card border border-border rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-muted-foreground">범위 (복수 선택)</label>
              <button
                onClick={() => setUnits(allGeneralUnitsSelected ? [] : selectableUnits)}
                className={`text-[10px] px-2 py-0.5 rounded-full border transition-colors ${
                  allGeneralUnitsSelected
                    ? 'border-primary text-primary'
                    : 'border-border text-muted-foreground hover:text-foreground hover:border-primary/40'
                }`}
              >
                전체
              </button>
            </div>
            <FilterChips options={generalAvailableUnits} selected={units} onChange={setUnits} available={selectableUnits} />
          </div>
        )
      ) : (
        (
          <div className="bg-card border border-border rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-muted-foreground">범위 (복수 선택)</label>
              <button
                onClick={() => setUnits(allLawUnitsSelected ? [] : selectableUnits)}
                className={`text-[10px] px-2 py-0.5 rounded-full border transition-colors ${
                  allLawUnitsSelected
                    ? 'border-primary text-primary'
                    : 'border-border text-muted-foreground hover:text-foreground hover:border-primary/40'
                }`}
              >
                전체
              </button>
            </div>
            <div className="space-y-2">
              {/* 과목 미선택이면 전체 과목의 단원을 모두 보여준다 (전부 회색) */}
              {(subjects.length > 0 ? subjects : SUBJECTS).map((s) => {
                const subjectUnits = UNITS[s]
                if (!subjectUnits) return null
                return (
                  <div key={s} className="space-y-1">
                    <p className="text-[10px] text-muted-foreground font-medium">{s}</p>
                    <FilterChips options={subjectUnits} selected={units} onChange={setUnits} available={selectableUnits} />
                  </div>
                )
              })}
            </div>
          </div>
        )
      )}

      {/* 풀이 기록 */}
      <div className="bg-card border border-border rounded-xl p-4">
        <label className="flex items-center justify-between gap-2 cursor-pointer">
          <span className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={onlyUnsolved}
              onChange={(e) => setOnlyUnsolved(e.target.checked)}
              className="accent-[oklch(0.65_0.2_290)] w-3.5 h-3.5"
            />
            <span className="text-sm text-foreground">안 푼 문제만 풀기</span>
          </span>
          <span className="text-xs text-muted-foreground">
            지금 조건에서 안 푼 문제 <span className="text-foreground font-medium">{unsolvedCount}</span>
            /{filteredAll.length}문제
          </span>
        </label>
        {onlyUnsolved && (
          <p className="mt-1.5 text-xs text-muted-foreground">
            한 번이라도 채점한 문제는 빠지고, 한 번도 안 푼 문제만 나와요.
          </p>
        )}
      </div>

      {/* 문항 수 */}
      <div className="bg-card border border-border rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <label className="text-xs font-medium text-muted-foreground">문항 수</label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={allQuestions}
              onChange={(e) => setAllQuestions(e.target.checked)}
              className="accent-[oklch(0.65_0.2_290)] w-3.5 h-3.5"
            />
            <span className="text-xs text-foreground">전문제 풀기</span>
          </label>
        </div>
        {mode === 'cbt' && !allQuestions && (
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            고른 회차·과목·단원에서 실제 출제 비율대로 시험지를 구성해요. 한 회차만 고르면 그 시험지 번호 순서 그대로 나옵니다.
          </p>
        )}
        {!allQuestions && (
          <div className="grid grid-cols-4 gap-2">
            {countOptions.map((n) => (
              <button
                key={n}
                onClick={() => setCount(n)}
                className={`py-2 rounded-lg text-sm font-medium border transition-all ${
                  count === n
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-muted text-muted-foreground border-border hover:border-primary/40'
                }`}
              >
                {n}문항
                <div className="text-xs opacity-70 font-normal">{minutesFor(n)}분</div>
              </button>
            ))}
          </div>
        )}
        {allQuestions && filtered.length > 0 && (
          <p className="text-xs text-muted-foreground">
            필터된 전체 <span className="text-foreground font-medium">{filtered.length}문제</span>를 순서대로 풀기
          </p>
        )}
      </div>

      {/* 타이머 */}
      {mode === 'cbt' && (
        <div className="bg-card border border-border rounded-xl p-4">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={useTimer}
              onChange={(e) => setUseTimer(e.target.checked)}
              className="accent-[oklch(0.65_0.2_290)] w-4 h-4"
            />
            <span className="text-sm text-foreground">
              타이머 사용 ({allQuestions ? Math.ceil(filtered.length * 1.7) : minutesFor(count)}분)
            </span>
          </label>
        </div>
      )}

      {/* 결과 */}
      <div className="bg-card border border-border rounded-xl p-4 flex items-center justify-between text-sm">
        <span className="text-muted-foreground">
          필터 결과: <span className="text-foreground font-medium">{filtered.length}문제</span>
        </span>
        {!allQuestions && filtered.length < count && filtered.length > 0 && (
          <span className="text-yellow-400 text-xs">전체 {filtered.length}문제만 출제</span>
        )}
      </div>

      <button
        onClick={handleStart}
        disabled={filtered.length === 0 || activeSubjects.length === 0}
        className="w-full py-3 bg-primary text-primary-foreground rounded-xl font-semibold text-sm hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed transition-opacity"
      >
        {filtered.length === 0
          ? activeSubjects.length === 0
            ? '과목을 선택해주세요'
            : '문제은행에 문제가 없습니다'
          : allQuestions
            ? `${mode === 'cbt' ? 'CBT 시작' : '선학습 시작'} — 전체 ${filtered.length}문항`
            : `${mode === 'cbt' ? 'CBT 시작' : '선학습 시작'} — ${Math.min(count, filtered.length)}문항`}
      </button>
    </div>
  )
}
