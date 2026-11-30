'use client'

import { useEffect, useMemo, useState } from 'react'
import type { ExamType, Question, Subject, WrongNote } from '@/lib/types'
import { getPoolQuestions, getQuestions } from '@/lib/store'
import { solvedCountOf, type SolvedMap } from '@/lib/solvedMerge'
import { canonicalUnit } from '@/lib/units'

/**
 * 진도표 — 과목·연도·단원별 풀이 현황.
 *
 * 관리자의 'PDF 분석'과 일반 사용자의 '학습 현황'이 함께 쓴다. 원래 pdf-tab.tsx 안에 있던
 * 계산과 화면을 그대로 옮겼다 — 한 벌만 두어야 고칠 곳도 하나다
 */

const SUBJECTS: Subject[] = ['민법', '민사소송법', '상법', '형법', '형사소송법', '헌법', '행정법']

export interface ProgressRow {
  examType: ExamType
  year: number
  unit: string
  total: number
  solved: number
  /**
   * 회독 수 — 이 묶음의 모든 문제가 '최소 몇 번씩' 풀렸는가.
   *
   * 합이나 평균이 아니라 최솟값이다. 한 문제라도 덜 풀었으면 그 문제의 횟수가 곧 이 묶음의
   * 회독 수다("다 못 돌린 회차는 돈 것이 아니다"). 안 푼 문제가 하나라도 있으면 0이다
   */
  rounds: number
}

/** 하위 묶음들의 회독 수 중 최솟값. 빈 묶음은 0 (셀 것이 없으면 돈 것도 없다) */
function minRounds(rows: ProgressRow[]): number {
  return rows.length === 0 ? 0 : Math.min(...rows.map((r) => r.rounds))
}

/** 회독 수를 화면에 붙이는 꼬리표. 0회독(아직 다 못 돌린 상태)은 붙이지 않는다 */
function roundsLabel(rounds: number): string {
  return rounds > 0 ? ` · ${rounds}회독` : ''
}

/**
 * 과목 → (시험구분·연도·단원)별 문제 수와 푼 수.
 *
 * 예전에는 안에서 getQuestions()·getWrongNotes() 를 읽었다. 이제 두 화면이 쓰므로 무엇을 셀지를
 * 밖에서 받고, 세는 규칙은 그대로 둔다. 세는 대상은 역할과 상관없이 하나다 — progressQuestions
 */
/**
 * 진도표가 세는 문제. 관리자든 일반 사용자든 같다 — 내 문제 + 공유받은 문제집.
 * CBT·선학습이 풀게 하는 목록(app-shell 의 [...questions, ...poolQuestions])과 같은 범위다.
 * 내 문제만 세면 올린 문제가 없는 사람에게는 늘 빈 표가 뜬다
 */
export function progressQuestions(): Question[] {
  return [...getQuestions(), ...getPoolQuestions()]
}

export function computeProgress(
  questions: Question[],
  wrongNotes: WrongNote[],
  // 채점된 문제의 푼 횟수(맞힌 문제 포함). 오답노트에는 틀렸거나 표시한 문제만 있어 이것이 없으면 맞힌 문제가 빠진다
  solved: SolvedMap = {}
): Record<string, ProgressRow[]> {
  const noteTotals = new Map(wrongNotes.map((n) => [n.questionId, n.totalCount ?? 0]))
  // 문제마다 몇 번 풀었는가. 맞았든 틀렸든 풀 때마다 오른다 (옛 기록은 오답노트 횟수로 이어 본다)
  const countById = new Map<string, number>()
  for (const id of new Set([...noteTotals.keys(), ...Object.keys(solved)])) {
    countById.set(id, solvedCountOf(id, solved, noteTotals.get(id)))
  }
  const solvedIds = new Set([...countById].filter(([, c]) => c > 0).map(([id]) => id))

  const rowMap = new Map<string, ProgressRow & { subject: Subject }>()
  for (const q of questions) {
    // 가운뎃점 모양만 다른 같은 단원('미수론・공범론' / '미수론·공범론')이 따로 뜨지 않게 정식 표기로 맞춘다
    const unit = canonicalUnit(q.subject, q.unit) ?? (q.unit?.trim() || '(단원 미지정)')
    const key = `${q.subject}|${q.examType}|${q.year}|${unit}`
    // rounds 는 Infinity 에서 시작해 문제마다 낮은 쪽으로 깎인다. 안 푼 문제는 0 이라
    // 그것 하나로 이 묶음 전체가 0회독이 된다
    const row = rowMap.get(key) ?? { subject: q.subject, examType: q.examType, year: q.year, unit, total: 0, solved: 0, rounds: Number.POSITIVE_INFINITY }
    row.total += 1
    if (solvedIds.has(q.id)) row.solved += 1
    row.rounds = Math.min(row.rounds, countById.get(q.id) ?? 0)
    rowMap.set(key, row)
  }

  const bySubject: Record<string, ProgressRow[]> = {}
  for (const { subject, ...row } of rowMap.values()) {
    // 문제가 하나라도 있어야 행이 생기므로 여기까지 Infinity 가 남을 일은 없지만,
    // 화면으로 내보내는 값에 Infinity 를 흘리지 않는다
    if (!Number.isFinite(row.rounds)) row.rounds = 0
    if (!bySubject[subject]) bySubject[subject] = []
    bySubject[subject].push(row)
  }
  for (const subject in bySubject) {
    bySubject[subject].sort((a, b) =>
      a.examType !== b.examType
        ? a.examType.localeCompare(b.examType)
        : b.year !== a.year
          ? b.year - a.year
          : a.unit.localeCompare(b.unit)
    )
  }
  return bySubject
}

function groupRowsByYear(rows: ProgressRow[]) {
  const map = new Map<number, ProgressRow[]>()
  for (const r of rows) {
    const arr = map.get(r.year) ?? []
    arr.push(r)
    map.set(r.year, arr)
  }
  return Array.from(map.entries())
    .map(([year, yearRows]) => ({
      year,
      rows: yearRows.slice().sort((a, b) => a.examType.localeCompare(b.examType) || a.unit.localeCompare(b.unit)),
      total: yearRows.reduce((sum, r) => sum + r.total, 0),
      solved: yearRows.reduce((sum, r) => sum + r.solved, 0),
      rounds: minRounds(yearRows),
    }))
    .sort((a, b) => b.year - a.year)
}

function groupRowsByUnit(rows: ProgressRow[]) {
  const map = new Map<string, ProgressRow[]>()
  for (const r of rows) {
    const arr = map.get(r.unit) ?? []
    arr.push(r)
    map.set(r.unit, arr)
  }
  return Array.from(map.entries())
    .map(([unit, unitRows]) => ({
      unit,
      total: unitRows.reduce((sum, r) => sum + r.total, 0),
      solved: unitRows.reduce((sum, r) => sum + r.solved, 0),
      rounds: minRounds(unitRows),
    }))
    .sort((a, b) => a.unit.localeCompare(b.unit))
}

function progressStatus(solved: number, total: number) {
  const icon = solved === 0 ? '⬜' : solved === total ? '✅' : '🔄'
  const label = solved === 0 ? '미완료' : solved === total ? '완료' : '진행중'
  return { icon, label }
}

type ProgressViewMode = 'year' | 'unit' | 'all'
const PROGRESS_VIEW_OPTIONS: { id: ProgressViewMode; label: string }[] = [
  { id: 'year', label: '연도별' },
  { id: 'unit', label: '단원별' },
  { id: 'all', label: '전체목록' },
]


/**
 * 진도표 범위 — 시험 구분별로 '최근 N개년'만 세게 한다.
 *
 * 전체 문제집이 아니라 "변시 3개년 + 모의 1개년"처럼 회독을 돌리는 범위만 보고 싶을 때 쓴다.
 * 개년은 올라와 있는 연도 중 최신부터 센다(과목별로 따로). 'all' 은 제한 없음, 0 은 그 구분을 뺀다.
 * 범위는 이 기기의 localStorage 에만 둔다 — 보기 설정일 뿐 풀이 기록은 건드리지 않는다
 */
type ScopeYears = number | 'all'
interface ProgressScope {
  변호사시험: ScopeYears
  모의고사: ScopeYears
}
const DEFAULT_SCOPE: ProgressScope = { 변호사시험: 'all', 모의고사: 'all' }
const SCOPE_STORAGE_KEY = 'lawpass:progress-scope'
const SCOPE_CHOICES: ScopeYears[] = ['all', 1, 2, 3, 4, 5, 0]
const scopeChoiceLabel = (v: ScopeYears) => (v === 'all' ? '전체' : v === 0 ? '제외' : `최근 ${v}개년`)

function readScope(): ProgressScope {
  try {
    const raw = JSON.parse(localStorage.getItem(SCOPE_STORAGE_KEY) ?? 'null')
    const ok = (v: unknown): v is ScopeYears => v === 'all' || (typeof v === 'number' && Number.isInteger(v) && v >= 0)
    if (raw && ok(raw.변호사시험) && ok(raw.모의고사)) return { 변호사시험: raw.변호사시험, 모의고사: raw.모의고사 }
  } catch {
    // 저장값이 깨졌으면 기본값(전체)으로
  }
  return DEFAULT_SCOPE
}

/** 과목 하나의 행에서 범위 밖 연도를 걷어낸다 */
function applyScope(rows: ProgressRow[], scope: ProgressScope): ProgressRow[] {
  const keep = new Set<string>()
  for (const examType of ['변호사시험', '모의고사'] as const) {
    const limit = scope[examType]
    const years = Array.from(new Set(rows.filter((r) => r.examType === examType).map((r) => r.year))).sort((a, b) => b - a)
    for (const y of limit === 'all' ? years : years.slice(0, limit)) keep.add(`${examType}|${y}`)
  }
  return rows.filter((r) => keep.has(`${r.examType}|${r.year}`))
}

export function ProgressTable({ progress: allProgress }: { progress: Record<string, ProgressRow[]> }) {
  const [expandedSubjects, setExpandedSubjects] = useState<Set<string>>(new Set())
  const [expandedYears, setExpandedYears] = useState<Set<string>>(new Set())
  const [progressView, setProgressView] = useState<ProgressViewMode>('all')
  const [scope, setScope] = useState<ProgressScope>(DEFAULT_SCOPE)
  // localStorage 는 서버 렌더에 없으므로 마운트 뒤에 읽는다
  useEffect(() => setScope(readScope()), [])

  function changeScope(examType: keyof ProgressScope, value: ScopeYears) {
    const next = { ...scope, [examType]: value }
    setScope(next)
    try {
      localStorage.setItem(SCOPE_STORAGE_KEY, JSON.stringify(next))
    } catch {
      // 저장 실패는 무시 — 이번 화면에서만 적용된다
    }
  }

  const progress = useMemo(() => {
    const out: Record<string, ProgressRow[]> = {}
    for (const s of Object.keys(allProgress)) {
      const rows = applyScope(allProgress[s], scope)
      if (rows.length) out[s] = rows
    }
    return out
  }, [allProgress, scope])
  const scoped = scope.변호사시험 !== 'all' || scope.모의고사 !== 'all'

  function toggleSubjectExpand(s: string) {
    setExpandedSubjects((prev) => {
      const next = new Set(prev)
      if (next.has(s)) next.delete(s)
      else next.add(s)
      return next
    })
  }

  function toggleYearExpand(key: string) {
    setExpandedYears((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  if (Object.keys(allProgress).length === 0) return null

  return (
      <div className="bg-card border border-border rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h2 className="font-semibold text-sm text-foreground">진도표</h2>
          <div className="flex gap-1.5">
            {PROGRESS_VIEW_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                onClick={() => setProgressView(opt.id)}
                className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-all ${
                  progressView === opt.id
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-muted text-muted-foreground border-border hover:text-foreground'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap text-xs text-muted-foreground">
          <span>범위</span>
          {(['변호사시험', '모의고사'] as const).map((examType) => (
            <label key={examType} className="flex items-center gap-1">
              {examType === '변호사시험' ? '변시' : '모의'}
              <select
                value={String(scope[examType])}
                onChange={(e) => changeScope(examType, e.target.value === 'all' ? 'all' : Number(e.target.value))}
                className="bg-muted border border-border rounded-md px-1.5 py-1 text-xs text-foreground"
              >
                {SCOPE_CHOICES.map((c) => (
                  <option key={String(c)} value={String(c)}>
                    {scopeChoiceLabel(c)}
                  </option>
                ))}
              </select>
            </label>
          ))}
          {scoped && <span>· 이 범위 기준으로만 셉니다 (이 기기에 저장)</span>}
        </div>
        {Object.keys(progress).length === 0 && (
          <p className="text-xs text-muted-foreground">고른 범위에 해당하는 문제가 없어요.</p>
        )}
        <div className="space-y-2">
          {[
            ...SUBJECTS.filter((s) => progress[s]?.length),
            ...Object.keys(progress).filter((s) => !SUBJECTS.includes(s as Subject) && progress[s]?.length),
          ].map((s) => {
            const rows = progress[s]
            const total = rows.reduce((sum, r) => sum + r.total, 0)
            const solved = rows.reduce((sum, r) => sum + r.solved, 0)
            const rounds = minRounds(rows)
            const expanded = expandedSubjects.has(s)
            return (
              <div key={s} className="bg-muted rounded-lg overflow-hidden">
                <button
                  onClick={() => toggleSubjectExpand(s)}
                  className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left hover:bg-muted/70 transition-colors"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`transition-transform text-muted-foreground ${expanded ? 'rotate-90' : ''}`}>▶</span>
                    <span className="text-sm font-medium text-foreground">{s}</span>
                  </div>
                  <span className="text-xs text-muted-foreground shrink-0">
                    {solved}/{total}문제{roundsLabel(rounds)}
                  </span>
                </button>
                {expanded && (
                  <div className="px-3 pb-3 space-y-1.5">
                    {progressView === 'all' &&
                      groupRowsByYear(rows).map((yg) => {
                        const yearKey = `${s}|${yg.year}`
                        const yearExpanded = expandedYears.has(yearKey)
                        return (
                          <div key={yg.year} className="bg-card border border-border rounded-lg overflow-hidden">
                            <button
                              onClick={() => toggleYearExpand(yearKey)}
                              className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left hover:bg-accent transition-colors"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span className={`text-xs transition-transform text-muted-foreground ${yearExpanded ? 'rotate-90' : ''}`}>▶</span>
                                <span className="text-xs font-medium text-foreground">{yg.year}년</span>
                              </div>
                              <span className="text-xs text-muted-foreground shrink-0">
                                {yg.solved}/{yg.total}문제{roundsLabel(yg.rounds)}
                              </span>
                            </button>
                            {yearExpanded && (
                              <div className="px-3 pb-2 space-y-1.5">
                                {yg.rows.map((r, i) => {
                                  const { icon, label } = progressStatus(r.solved, r.total)
                                  return (
                                    <div
                                      key={i}
                                      className="flex items-center justify-between gap-2 bg-muted rounded-lg px-3 py-2"
                                    >
                                      <div className="flex-1 min-w-0">
                                        <p className="text-xs font-medium text-foreground truncate">
                                          {r.examType} · {r.unit}
                                        </p>
                                      </div>
                                      <span className="text-xs shrink-0">
                                        {icon} {label} ({r.solved}/{r.total}){roundsLabel(r.rounds)}
                                      </span>
                                    </div>
                                  )
                                })}
                              </div>
                            )}
                          </div>
                        )
                      })}

                    {progressView === 'year' &&
                      groupRowsByYear(rows).map((yg) => {
                        const { icon, label } = progressStatus(yg.solved, yg.total)
                        return (
                          <div
                            key={yg.year}
                            className="flex items-center justify-between gap-2 bg-card border border-border rounded-lg px-3 py-2"
                          >
                            <span className="text-xs font-medium text-foreground">{yg.year}년</span>
                            <span className="text-xs shrink-0">
                              {icon} {label} ({yg.solved}/{yg.total}){roundsLabel(yg.rounds)}
                            </span>
                          </div>
                        )
                      })}

                    {progressView === 'unit' &&
                      groupRowsByUnit(rows).map((ug) => {
                        const { icon, label } = progressStatus(ug.solved, ug.total)
                        return (
                          <div
                            key={ug.unit}
                            className="flex items-center justify-between gap-2 bg-card border border-border rounded-lg px-3 py-2"
                          >
                            <span className="text-xs font-medium text-foreground truncate">{ug.unit}</span>
                            <span className="text-xs shrink-0">
                              {icon} {label} ({ug.solved}/{ug.total}){roundsLabel(ug.rounds)}
                            </span>
                          </div>
                        )
                      })}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>
  )
}
