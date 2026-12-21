// 상대 경로: lib/caseDigest.ts 를 거쳐 check:* 스크립트(tsc CLI, 경로 별칭 없음)에서도 컴파일된다
import type { CaseIndex, IndexCard, IndexProblem } from './types'

export type SubjectFilter = '전체' | string

// 기록형 카드(공법·민사·형사 기록형). 판례 탭에만 쓰고 사례형 화면에서는 뺀다
export const isRecordCard = (c: Pick<IndexCard, 'category'>): boolean => c.category === '기록형'

const SUBJECT_ORDER = ['민법', '민소', '상법', '형법', '형소', '헌법', '행정법']
// 목록에 없는 과목은 맨 뒤로
const subjectRank = (s: string) => (SUBJECT_ORDER.includes(s) ? SUBJECT_ORDER.indexOf(s) : SUBJECT_ORDER.length)

export function problemLabel(p: Pick<IndexProblem, 'kind' | 'exam' | 'qno' | 'sub'>): string {
  const exam = p.kind === '변시' ? `변시 ${p.exam}회` : `모의 ${p.exam}`
  return [exam, p.qno, p.sub].filter(Boolean).join(' ')
}

// 답안이 실제로 있는 곳. stub 문항이면 그 카드·문항으로 보낸다
export function answerTarget(card: IndexCard, p: IndexProblem): { card: string; problem: string } {
  if (!p.stubFor) return { card: card.id, problem: p.id }
  // 문항 id 는 '{카드id}#{번호}' 이다
  if (typeof p.stubFor === 'string') return { card: p.stubFor.split('#')[0], problem: p.stubFor }
  return p.stubFor
}

// 과목 → 교재 순서(order). 이전/다음 카드도 이 순서를 따른다
export function sortCards(cards: IndexCard[]): IndexCard[] {
  return [...cards].sort(
    (a, b) =>
      subjectRank(a.subject) - subjectRank(b.subject) ||
      a.order[0] - b.order[0] ||
      a.order[1] - b.order[1]
  )
}

export function filterCards(index: CaseIndex, subject: SubjectFilter, query: string): IndexCard[] {
  const q = query.trim().toLowerCase()
  return sortCards(index.cards).filter((c) => {
    if (subject !== '전체' && c.subject !== subject) return false
    if (!q) return true
    const hay = [c.id, c.title, c.chapter, c.category, ...c.problems.map(problemLabel)].join(' ').toLowerCase()
    return hay.includes(q)
  })
}

export interface ChapterGroup {
  category: string
  chapters: { chapter: string; cards: IndexCard[] }[]
}

// 진도별: 정렬된 순서를 지킨 채 category → chapter 로 묶는다 (처음 나온 순서가 곧 교재 순서다)
export function groupByChapter(cards: IndexCard[]): ChapterGroup[] {
  const out: ChapterGroup[] = []
  for (const c of cards) {
    let cat = out[out.length - 1]
    if (!cat || cat.category !== c.category) out.push((cat = { category: c.category, chapters: [] }))
    let ch = cat.chapters[cat.chapters.length - 1]
    if (!ch || ch.chapter !== c.chapter) cat.chapters.push((ch = { chapter: c.chapter, cards: [] }))
    ch.cards.push(c)
  }
  return out
}

// ── 시험 유형·연도 필터 (사례형 답안·목차와 기록형 정리본이 같이 쓴다) ─────────────────────────
// 시험 유형 칩(복수 선택, 선택형과 같은 문구) → 색인 kind. 아무것도 안 고르거나 둘 다 고르면 전체(유사 포함)
export const KIND_OF: Record<string, string> = { 변호사시험: '변시', 모의고사: '모의' }
export const KIND_CHIPS = Object.keys(KIND_OF)

// 회차의 연도. 색인에는 examLabel 이 없어 회차 값에서 읽는다(변시 11회 → 2022, 모의 '23.10' → 2023).
// 연도를 못 읽는 회차(예: kind '유사')는 null — 연도를 하나라도 고르면 걸러진다
export function examYear(kind: string, exam: number | string): string | null {
  if (kind === '변시') return Number.isFinite(Number(exam)) ? String(2011 + Number(exam)) : null
  const y = Number(String(exam).split('.')[0])
  return kind === '모의' && Number.isFinite(y) && y > 0 ? String(2000 + y) : null
}

/** 유형·연도 필터가 걸려 있는가 (유형을 하나만 골랐거나 연도를 하나라도 골랐을 때) */
export function isExamFilterOn(kinds: string[], years: string[]): boolean {
  return years.length > 0 || (kinds.length > 0 && kinds.length < KIND_CHIPS.length)
}

/** 회차(kind, exam) 하나가 유형 AND 연도 필터를 통과하는가. 필터가 꺼져 있으면 모두 통과 */
export function examPasses(kind: string, exam: number | string, kinds: string[], years: string[]): boolean {
  const picked = kinds.map((k) => KIND_OF[k])
  const allKinds = picked.length === 0 || picked.length === KIND_CHIPS.length
  if (!allKinds && !picked.includes(kind)) return false
  if (years.length === 0) return true
  const y = examYear(kind, exam)
  return !!y && years.includes(y)
}

/** 연도 칩 목록(최신순). 회차 목록에서 읽을 수 있는 연도만 */
export function examYearOptions(exams: { kind: string; exam: number | string }[]): string[] {
  const ys = exams.map((e) => examYear(e.kind, e.exam)).filter((y): y is string => !!y)
  return [...new Set(ys)].sort((a, b) => Number(b) - Number(a))
}

export interface ExamGroup {
  key: string
  label: string
  items: { problem: IndexProblem; target: { card: string; problem: string } }[]
}

export function mockValue(exam: number | string): number {
  // '25.10' 은 숫자로 읽으면 25.1 이 되어 25.8 보다 앞선다. 연·월을 나눠 센다
  const [y, m] = String(exam).split('.').map(Number)
  return (y || 0) * 100 + (m || 0)
}

// 회차별: 변시 11→15회, 그다음 모의 최신순, 맨 뒤에 그 밖의 유형(유사). 같은 문항이 stub 과 본 답안으로 두 번 나오면 한 번만 둔다
export function groupByExam(cards: IndexCard[]): ExamGroup[] {
  const groups = new Map<string, ExamGroup & { kind: string; exam: number | string }>()
  const seen = new Set<string>()
  for (const c of cards) {
    for (const p of c.problems) {
      const target = answerTarget(c, p)
      const dedupe = `${target.card}|${target.problem}`
      if (seen.has(dedupe)) continue
      seen.add(dedupe)
      const key = `${p.kind}|${p.exam}`
      let g = groups.get(key)
      if (!g) {
        g = { key, kind: p.kind, exam: p.exam, label: p.kind === '변시' ? `변시 제${p.exam}회` : `모의 ${p.exam}`, items: [] }
        groups.set(key, g)
      }
      g.items.push({ problem: p, target })
    }
  }
  const coll = new Intl.Collator('ko', { numeric: true })
  const list = [...groups.values()]
  for (const g of list) {
    g.items.sort((a, b) => coll.compare(a.problem.qno, b.problem.qno) || coll.compare(a.problem.sub ?? '', b.problem.sub ?? ''))
  }
  return list.sort((a, b) => {
    const kindRank = (k: string) => (k === '변시' ? 0 : k === '모의' ? 1 : 2)
    if (a.kind !== b.kind) return kindRank(a.kind) - kindRank(b.kind)
    return a.kind === '변시' ? Number(a.exam) - Number(b.exam) : mockValue(b.exam) - mockValue(a.exam)
  })
}

/**
 * 판례 화면에서 "카드 보기"로 갈 수 있는가. 판례 색인을 만든 뒤 카드가 지워졌거나(문서 없음)
 * 다시 올리며 문항이 빠졌으면 갈 곳이 없다 — 그때는 이동하지 않고 판례 화면에 머문다
 */
export type CaseJumpStatus = 'ok' | 'missing-card' | 'missing-problem'

export function caseJumpStatus(card: { problems?: { id: string }[] } | null | undefined, problemId: string): CaseJumpStatus {
  if (!card) return 'missing-card'
  return (card.problems ?? []).some((p) => p.id === problemId) ? 'ok' : 'missing-problem'
}
