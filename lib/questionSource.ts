import type { Question } from './types'
import { examPaperPosition, EXAM_PAPER_NAMES, type ExamPaperName } from './examPaperOrder'

/**
 * 문제가 어느 시험에서 나온 것인지 한 줄로 적는다.
 *
 * 저장된 값은 examType('변호사시험'|'모의고사')·year·sourceFile 셋뿐이다. 회차도 시행월도
 * 따로 저장되지 않으므로, 회차는 연도에서 역산하고 시행월은 파일명에서 읽는다.
 * 스키마를 늘리지 않아 이미 저장된 문제에도 그대로 적용된다.
 */

// 변호사시험 제1회가 2012년. route.ts 프롬프트가 회차를 검산할 때 쓰는 것과 같은 관례다
const FIRST_BAR_EXAM_YEAR = 2011

/**
 * 파일명에서 모의고사 시행월을 읽는다. 변시 모의고사는 6·8·10월 세 차례뿐인데
 * 부르는 이름이 갈린다 — "6모", "6월 모의시험", "1차 모의고사"(1차=6월).
 *
 * 세 규칙 모두 '모'나 '모의'라는 글자를 요구한다. 그게 없으면 "민법 6문제"나
 * "6월 특강"까지 6월 모의고사로 읽힌다. 앞자리에 숫자가 더 붙는 경우도 막는다 —
 * "16회 모의"의 16을 6으로 읽으면 안 된다
 */
export function examMonthOf(sourceFile: string | undefined): 6 | 8 | 10 | null {
  const s = sourceFile ?? ''
  // "6모" — 뒤에 '의'가 오면 "6모의고사"가 아니라 다른 말일 수 있어 제외한다
  const short = /(?:^|[^0-9])(6|8|10)\s*모(?![의])/.exec(s)
  if (short) return Number(short[1]) as 6 | 8 | 10
  const spelled = /(6|8|10)\s*월\s*모의/.exec(s)
  if (spelled) return Number(spelled[1]) as 6 | 8 | 10
  const ordinal = /([123])\s*차\s*모의/.exec(s)
  if (ordinal) return ([6, 8, 10] as const)[Number(ordinal[1]) - 1]
  return null
}

/**
 * 모의고사 회차 라벨 ↔ 숫자. 필터 칩(FilterChips)은 문자열만 다루므로, 화면에는 라벨로
 * 오가고 실제 비교는 숫자로 한다 — 여기 한 곳에서만 변환해서 quiz-filter·cases-tab·
 * caseDigest가 같은 표기를 쓰게 한다
 */
export const EXAM_MONTH_OPTIONS = ['6모', '8모', '10모'] as const
export type ExamMonthLabel = (typeof EXAM_MONTH_OPTIONS)[number]
const EXAM_MONTH_VALUE: Record<ExamMonthLabel, 6 | 8 | 10> = { '6모': 6, '8모': 8, '10모': 10 }

export function examMonthLabel(month: 6 | 8 | 10): ExamMonthLabel {
  return `${month}모` as ExamMonthLabel
}

export function examMonthValue(label: ExamMonthLabel): 6 | 8 | 10 {
  return EXAM_MONTH_VALUE[label]
}

/** 변호사시험 회차. 연도를 모르면 null */
export function barExamRound(year: number): number | null {
  if (!year || year <= FIRST_BAR_EXAM_YEAR) return null
  return year - FIRST_BAR_EXAM_YEAR
}

/** 변호사시험 회차 라벨. 모의고사 회차(examMonthLabel)와 같은 자리에서 쓰려고 문자열로 둔다 */
export function barExamRoundLabel(round: number): string {
  return `${round}회`
}

/**
 * 같은 시험을 가리키는 열쇠. 이 열쇠가 같은데 파일이 여럿이면 그때만 파일명을 덧붙인다
 */
function examKey(q: Pick<Question, 'examType' | 'year' | 'sourceFile'>): string {
  return `${q.examType}|${q.year}|${examMonthOf(q.sourceFile) ?? ''}`
}

/**
 * 파일명을 괄호로 덧붙일지 정하는 판단자를 만든다.
 *
 * 예전에는 "파일명에 문구가 안 담은 글자가 남으면" 붙였다. 그래서 문제집이 하나뿐인데도
 * "2026년 6모(2026.6모_공법)"처럼 같은 말을 두 번 적었다.
 *
 * 파일명이 필요한 이유는 하나뿐이다 — **같은 회차·같은 시행월의 문제집이 둘 이상일 때**
 * 어느 판본인지 가리는 것. 그러니 그 조건 그대로 판단한다. 나중에 다른 출판사의 같은
 * 회차가 올라오면 그때부터 저절로 괄호가 붙는다
 */
export function makeSourceLabeler(all: Question[]): (q: Question) => string {
  const filesPerExam = new Map<string, Set<string>>()
  for (const q of all) {
    const file = (q.sourceFile ?? '').trim()
    if (!file) continue
    const key = examKey(q)
    const found = filesPerExam.get(key)
    if (found) found.add(file)
    else filesPerExam.set(key, new Set([file]))
  }
  return (q) => sourceLabel(q, (filesPerExam.get(examKey(q))?.size ?? 0) > 1)
}

/**
 * 출처 한 줄. 정보가 없으면 그만큼만 줄여 적는다 —
 * 모르는 자리를 '미상' 같은 말로 채우면 줄만 길어지고 읽는 데 도움이 안 된다
 */
export function sourceLabel(
  q: Pick<Question, 'examType' | 'year' | 'sourceFile'>,
  // 같은 회차·시행월에 다른 문제집이 또 있는가. 없으면 파일명을 적을 이유가 없다
  needsFile = false
): string {
  const file = (q.sourceFile ?? '').trim()

  if (q.examType === '변호사시험') {
    const round = barExamRound(q.year)
    const base = round ? `${round}회 변시` : '변시'
    return file && needsFile ? `${base}(${file})` : base
  }

  const month = examMonthOf(file)
  if (month) {
    const base = q.year ? `${q.year}년 ${month}모` : `${month}모`
    return file && needsFile ? `${base}(${file})` : base
  }
  // 월을 못 읽었어도 판단은 같다 — 그 해에 이런 문제집이 하나뿐이면 파일명을 적어 봐야
  // 가릴 것이 없다. 둘 이상일 때만 어느 판본인지 밝힌다
  if (q.year) return file && needsFile ? `${q.year}년 모의고사(${file})` : `${q.year}년 모의고사`
  return file || '모의고사'
}

export interface SourceBucket {
  label: string
  questions: Question[]
}

/**
 * 출처별로 묶는다. 판례 하나가 여러 회차에 걸쳐 나오는 것이 이 화면의 핵심이라,
 * 문제번호만 늘어놓으면 어느 시험 것인지 알 수 없다.
 *
 * 순서는 문제를 만난 순서를 따르고, 묶음 안은 문제번호순으로 세운다
 */
export function groupBySource(questions: Question[], all: Question[] = questions): SourceBucket[] {
  // 괄호를 붙일지는 전체 문제집을 봐야 안다. 이 판례를 인용한 문제만 보면
  // 같은 회차의 다른 판본이 있는지 알 수 없다
  const label = makeSourceLabeler(all)
  const buckets = new Map<string, Question[]>()
  for (const q of questions) {
    const key = label(q)
    const found = buckets.get(key)
    if (found) found.push(q)
    else buckets.set(key, [q])
  }
  return Array.from(buckets.entries()).map(([label, list]) => ({
    label,
    questions: [...list].sort((a, b) => Number(a.no) - Number(b.no)),
  }))
}

/**
 * 시험지 순서대로 늘어놓는다. 한 회차의 문제만 담긴 목록이고 시험지 번호를 알 때만 순서를 돌려주고,
 * 그 밖에는 null 이다.
 *
 * - 모의고사 6·8·10모: `no` 가 원래 시험지 번호다(공법·민사·형사 각 1~40/1~70 이 빠짐·중복 없이 붙는다)
 * - 변호사시험: `no` 는 단원별 교재 번호라 시험지 번호가 아니다. examPaperOrder 번호표에 있는 회차(1~15회)만
 *   번호표대로 정렬한다. 번호표에 없는 문제가 하나라도 섞이면 null — 있는 척 정렬하면 엉뚱한 순서가 된다
 * - 옛 모의고사: 번호가 시험지 번호가 아니므로 다루지 않는다
 *
 * 한 회차 안에서 여러 시험지(공법·민사·형사)가 섞이면 공법 → 민사 → 형사 순으로 붙인다
 */
const PAPER_RANK: Record<string, number> = {
  헌법: 0, 행정법: 0,
  민법: 1, 상법: 1, 민사소송법: 1,
  형법: 2, 형사소송법: 2,
}

export function sortByOriginalExamOrder(list: Question[]): Question[] | null {
  if (list.length === 0) return null
  const first = list[0]
  if (first.examType === '변호사시험') {
    if (!list.every((q) => q.examType === '변호사시험' && q.year === first.year)) return null
    const keyed = list.map((q) => ({ q, pos: examPaperPosition(q) }))
    if (keyed.some((k) => !k.pos)) return null
    return keyed
      .sort((a, b) => a.pos!.paperIndex - b.pos!.paperIndex || a.pos!.no - b.pos!.no)
      .map((k) => k.q)
  }
  const month = examMonthOf(first.sourceFile)
  if (first.examType !== '모의고사' || month === null) return null
  const sameExam = list.every(
    (q) => q.examType === '모의고사' && q.year === first.year && examMonthOf(q.sourceFile) === month,
  )
  if (!sameExam) return null
  const rank = (q: Question) => PAPER_RANK[q.subject] ?? 3
  return [...list].sort((a, b) => rank(a) - rank(b) || a.no - b.no)
}

/**
 * 시험지에 적힌 대로의 소속 시험지와 문제 번호(문 N.). 모르면 null.
 * sortByOriginalExamOrder 와 같은 근거를 쓴다 — 변시는 번호표, 6·8·10모는 no 그대로
 */
export function examPaperLabel(q: Question): { paper: ExamPaperName; no: number } | null {
  if (q.examType === '변호사시험') {
    const pos = examPaperPosition(q)
    return pos ? { paper: pos.paper, no: pos.no } : null
  }
  if (q.examType === '모의고사' && examMonthOf(q.sourceFile) !== null) {
    const rank = PAPER_RANK[q.subject]
    return rank === undefined ? null : { paper: EXAM_PAPER_NAMES[rank], no: q.no }
  }
  return null
}

// ───────── 시험지 구성·표시 ─────────

const SUBJECT_RANK: Record<string, number> = {
  헌법: 0, 행정법: 1,
  // 민사법은 14·15회(2025·2026) 순서인 민법 → 민사소송법 → 상법을 따른다
  민법: 2, 민사소송법: 3, 상법: 4,
  형법: 5, 형사소송법: 6,
}

/** 과목이 속한 시험지 이름(공법·민사법·형사법). 법학 과목이 아니면 과목 이름 그대로 */
export function paperGroupName(subject: string): string {
  const rank = PAPER_RANK[subject]
  return rank === undefined ? subject : EXAM_PAPER_NAMES[rank]
}

/**
 * 시험지 순서로 늘어놓는다. 한 회차의 문제만 있으면 실제 시험지 번호순, 그 밖에는
 * 공법 → 민사법 → 형사법, 과목은 헌법 → 행정법 → 민법 → 민사소송법 → 상법 → 형법 → 형사소송법.
 * 과목 안은 섞는다 — 실제 시험지도 한 과목 안에서 단원이 번호순으로 정렬돼 있지 않다
 */
export function orderAsPaper(list: Question[], rng: () => number = Math.random): Question[] {
  const original = sortByOriginalExamOrder(list)
  if (original) return original
  return list
    .map((q) => ({ q, r: rng() }))
    .sort(
      (a, b) =>
        (PAPER_RANK[a.q.subject] ?? 3) - (PAPER_RANK[b.q.subject] ?? 3) ||
        (SUBJECT_RANK[a.q.subject] ?? 99) - (SUBJECT_RANK[b.q.subject] ?? 99) ||
        a.q.subject.localeCompare(b.q.subject) ||
        a.r - b.r,
    )
    .map((x) => x.q)
}

/**
 * 시험지 화면에 붙일 '문 N.' 번호표. 한 회차를 시험지 순서 그대로 푸는 경우는 시험지 번호를 쓰고,
 * 그 밖에는 시험지(공법·민사법·형사법)마다 1번부터 새로 매긴다.
 * 시험지가 뒤섞인 순서(옛 임시저장 등)면 쪽마다 제목이 끊기지 않게 한 시험지로 묶는다
 */
export function examPaperLabels(list: Question[]): { paper: string; no: number }[] {
  const sorted = sortByOriginalExamOrder(list)
  if (sorted && sorted.every((q, i) => q.id === list[i].id)) {
    const labels = list.map(examPaperLabel)
    if (labels.every((l) => l !== null)) return labels as { paper: string; no: number }[]
  }
  const groups = list.map((q) => paperGroupName(q.subject))
  const seen = new Set<string>()
  let contiguous = true
  groups.forEach((g, i) => {
    if (i > 0 && g !== groups[i - 1] && seen.has(g)) contiguous = false
    seen.add(g)
  })
  if (!contiguous) return list.map((_, i) => ({ paper: '시험지', no: i + 1 }))
  const counters: Record<string, number> = {}
  return groups.map((g) => {
    counters[g] = (counters[g] ?? 0) + 1
    return { paper: g, no: counters[g] }
  })
}
