/**
 * 기록형 정리본 — 데이터 형식과 화면이 쓰는 순수 함수.
 *
 *   users/{ADMIN_UID}/{mode}/caseStudy/notes/{id}      정리본 문서 (부 하나 = 문서 하나)
 *   users/{ADMIN_UID}/{mode}/caseStudy/notes/_index    색인 (본문 blocks 없음)
 *
 * 상대 경로만 쓴다 — check:* 스크립트(tsc CLI, 경로 별칭 없음)에서도 컴파일된다
 */

import { examPasses, examYearOptions, isExamFilterOn } from '../caseStudy/group'

export interface NoteExam {
  kind: '변시' | '모의'
  exam: string | number // '14', '24.6'
}
export interface NoteCell {
  h: string
  cs?: number
  rs?: number
  bg?: 'g1' | 'g2' // 셀 배경 (g1 진한 회색 머리칸, g2 옅은 회색)
}
export type NoteBlock =
  | { t: 'p'; h: string; ind?: number; al?: 'c' | 'r'; hg?: 1; fl?: 1 | 2 | 3 | 4 } // ind 0.5 단위, hg 내어쓰기, fl 첫 줄 들여쓰기(em)
  | { t: 'table'; rows: NoteCell[][]; sz?: 's' } // sz 's' = 원본에서 글자가 작은 표(기출 쟁점 표)
export interface NoteSub {
  title: string
  blocks: NoteBlock[]
  exams?: NoteExam[]
}
export interface NoteItem {
  id: string
  title: string
  blocks: NoteBlock[]
  subs: NoteSub[]
  exams?: NoteExam[]
}
export interface NoteDoc {
  schema: 1
  id: string
  subject: string
  title: string
  part: string | number
  items: NoteItem[]
}

export interface NotesIndexItem {
  id: string
  title: string
  exams?: NoteExam[]
  subs?: { title: string; exams?: NoteExam[] }[]
}
export interface NotesIndexDoc {
  id: string
  subject: string
  part: string | number
  order: number
  items: NotesIndexItem[]
}
export interface NotesIndex {
  schema: 1
  docs: NotesIndexDoc[]
}

// 색인 문서 id. 정리본 문서가 이 id 를 쓰면 색인을 덮으므로 가져오기에서 막는다
export const NOTES_INDEX_ID = '_index'

const SUBJECT_ORDER = ['공법', '민사', '형사']
const subjectRank = (s: string) => (SUBJECT_ORDER.includes(s) ? SUBJECT_ORDER.indexOf(s) : SUBJECT_ORDER.length)

/** 과목 칩 순서: 공법 → 민사 → 형사, 그 밖은 뒤 */
export function noteSubjects(index: NotesIndex): string[] {
  return Array.from(new Set(index.docs.map((d) => d.subject))).sort((a, b) => subjectRank(a) - subjectRank(b))
}

/** 그 과목의 부 목록 (order 순) */
export function notePartsOf(index: NotesIndex, subject: string): NotesIndexDoc[] {
  return index.docs.filter((d) => d.subject === subject).sort((a, b) => a.order - b.order)
}

/** 부 라벨. 숫자만 있으면 '1부', 아니면 그대로 */
export function partLabel(part: string | number): string {
  const s = String(part).trim()
  return /^\d+$/.test(s) ? `${s}부` : s
}

/** 회차 칩 라벨이자 비교 key — "변시 14", "모의 24.6" */
export function examKey(e: NoteExam): string {
  return `${e.kind} ${String(e.exam).trim()}`
}

// 변시 → 모의, 그다음 번호순. 모의 '24.10' 이 '24.6' 뒤에 오도록 점 앞뒤를 따로 숫자로 견준다
function examCompare(a: NoteExam, b: NoteExam): number {
  const kr = (k: string) => (k === '변시' ? 0 : k === '모의' ? 1 : 2)
  if (kr(a.kind) !== kr(b.kind)) return kr(a.kind) - kr(b.kind)
  const pa = String(a.exam).split('.').map(Number)
  const pb = String(b.exam).split('.').map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0)
    if (d) return d
  }
  return 0
}

/** 회차 목록을 중복 없이 정렬해 라벨로 */
export function sortedExamKeys(exams: NoteExam[]): string[] {
  const seen = new Map<string, NoteExam>()
  for (const e of exams) if (e && (e.kind === '변시' || e.kind === '모의')) seen.set(examKey(e), e)
  return [...seen.values()].sort(examCompare).map(examKey)
}

/** 항목 하나에 달린 회차 전부 (항목 + 소항목) */
export function itemExams(item: NotesIndexItem): NoteExam[] {
  return [...(item.exams ?? []), ...(item.subs ?? []).flatMap((s) => s.exams ?? [])]
}

/** 그 과목 정리본에 나오는 연도 칩(최신순). 유형·연도 필터의 '최근 N개년' 기준이다 */
export function noteYearOptions(index: NotesIndex, subject: string): string[] {
  const exams = notePartsOf(index, subject).flatMap((d) => d.items.flatMap(itemExams))
  return examYearOptions(exams.filter((e) => e && (e.kind === '변시' || e.kind === '모의')))
}

/** 유형·연도 필터를 통과하는 회차들 (필터가 꺼져 있으면 전부) */
function passingExams(exams: NoteExam[] | undefined, kinds: string[], years: string[]): NoteExam[] {
  return (exams ?? []).filter((e) => e && examPasses(e.kind, e.exam, kinds, years))
}

/** 필터가 켜졌을 때 보일 항목: 기출 항목이고 소항목 중 하나라도 필터를 통과한다. 필터가 꺼져 있으면 모든 항목 */
export function itemPassesExamFilter(item: NotesIndexItem, kinds: string[], years: string[]): boolean {
  if (!isExamFilterOn(kinds, years)) return true
  return isExamItem(item) && (item.subs ?? []).some((s) => passingExams(s.exams, kinds, years).length > 0)
}

/** 기출 항목의 회차 칩 중 필터를 통과하는 것 (필터가 꺼져 있으면 examChipsOfItem 과 같다) */
export function examChipsForFilter(item: NotesIndexItem, kinds: string[], years: string[]): string[] {
  if (!isExamFilterOn(kinds, years)) return examChipsOfItem(item)
  return isExamItem(item) ? sortedExamKeys((item.subs ?? []).flatMap((s) => passingExams(s.exams, kinds, years))) : []
}

/**
 * 필터를 건 채 보일 소항목: 필터를 통과하는 회차가 달린 소항목만(회차 칩을 골랐으면 그 회차까지). 필터가 꺼져 있으면 subsForExam 과 같다.
 * 맞는 소항목이 없으면(색인·본문이 어긋난 경우) 빈 화면 대신 subsForExam 으로 돌아간다
 */
export function subsForFilter<S>(body: { subs?: S[] }, item: NotesIndexItem, key: string | null | undefined, kinds: string[], years: string[]): S[] {
  if (!isExamFilterOn(kinds, years)) return subsForExam(body, item, key)
  const all = body.subs ?? []
  const picked = all.filter((_, i) => passingExams(item.subs?.[i]?.exams, kinds, years).some((e) => !key || examKey(e) === key))
  return picked.length > 0 ? picked : subsForExam(body, item, key)
}

/** 표 셀 colSpan/rowSpan — 정수 1~20 */
export function clampSpan(n: unknown): number {
  const v = Math.trunc(Number(n))
  return Number.isFinite(v) ? Math.min(20, Math.max(1, v)) : 1
}

/** 문단 들여쓰기 칸 수 — 0.5 단위 0~6 */
export function clampIndent(n: unknown): number {
  // 0.5 단위로 반올림한다 (데이터의 ind 가 1.5·2.5 처럼 온다). 정수는 그대로다
  const v = Math.round(Number(n) * 2) / 2
  return Number.isFinite(v) ? Math.min(6, Math.max(0, v)) : 0
}

/** 제목이 빈 항목 — 머리줄 없이 본문을 펼쳐 둔다 */
export function isUntitledItem(item: { title?: unknown }): boolean {
  return typeof item.title !== 'string' || item.title.trim() === ''
}

/** 문단 정렬 클래스 (허용값만) */
export function alignClass(al: unknown): string {
  return al === 'c' ? 'text-center' : al === 'r' ? 'text-right' : ''
}

/** 표 셀 배경 클래스 (허용값만) */
export function cellBgClass(bg: unknown): string {
  return bg === 'g1' || bg === 'g2' ? `note-bg-${bg}` : ''
}

/** 기재례 박스: 1열 표 — 행이 1개 이상이고 모든 행에 셀이 정확히 1개(여러 열을 차지하는 셀 없음) */
export function isBoxTable(block: NoteBlock): boolean {
  return (
    block?.t === 'table' &&
    Array.isArray(block.rows) &&
    block.rows.length > 0 &&
    block.rows.every((row) => Array.isArray(row) && row.length === 1 && clampSpan(row[0]?.cs) === 1)
  )
}

/**
 * 표 글자 크기. sz 's'(작은 표) → 12px, 기재례 박스 → 본문과 같은 크기, 그 밖의 여러 열 표 → 13px.
 * Tailwind 가 임의값 클래스를 만들도록 'text-[13px]' 는 리터럴로 둔다
 */
export function tableSizeClass(block: NoteBlock): string {
  if ((block as { sz?: unknown })?.sz === 's') return 'text-xs'
  if (isBoxTable(block)) return 'text-sm'
  return 'text-[13px]'
}

/** 기출 항목: 소항목이 1개 이상이고 모든 소항목에 회차 태그가 있다 */
export function isExamItem(item: NotesIndexItem): boolean {
  const subs = item.subs ?? []
  return subs.length > 0 && subs.every((s) => (s.exams?.length ?? 0) > 0)
}

/** 기출 항목의 회차 칩 (변시 번호순 → 모의 연·월순). 기출 항목이 아니면 없다 */
export function examChipsOfItem(item: NotesIndexItem): string[] {
  return isExamItem(item) ? sortedExamKeys((item.subs ?? []).flatMap((s) => s.exams ?? [])) : []
}

/**
 * 회차 칩으로 고른 소항목. 색인 item.subs[i] 와 본문 body.subs[i] 는 같은 순서라 인덱스로 맞춘다.
 * 고른 칩이 없으면 전부. 고른 키에 맞는 소항목이 하나도 없으면(색인·본문이 어긋난 경우) 빈 화면 대신 전부를 보여준다
 */
export function subsForExam<S>(body: { subs?: S[] }, item: NotesIndexItem, key: string | null | undefined): S[] {
  const all = body.subs ?? []
  if (!key) return all
  const picked = all.filter((_, i) => (item.subs?.[i]?.exams ?? []).some((e) => examKey(e) === key))
  return picked.length > 0 ? picked : all
}

/** 본문 문단의 내어쓰기·첫 줄 들여쓰기 클래스 (허용값 1 일 때만) */
export function paragraphClass(block: { hg?: unknown; fl?: unknown }): string {
  return [block?.hg === 1 && 'note-hg', block?.fl === 1 && 'note-fl'].filter(Boolean).join(' ')
}

/**
 * 본문 문단의 왼쪽 여백(rem). 들여쓰기는 인라인 style 로 주므로, 내어쓰기(hg)의 한 칸(1.25rem)도
 * 여기에 더한다 — CSS .note-hg 의 padding-left 는 인라인 style 에 가려진다
 */
export function paragraphPadding(block: { ind?: unknown; hg?: unknown }): number {
  return (clampIndent(block?.ind) + (block?.hg === 1 ? 1 : 0)) * 1.25
}

// 회차 조각: "13회 변시", "14회, 7회, 6회 변시", "26.6모, 26.8모"
const ROUND = String.raw`(?:\d+회|\d+\.\d+모)`
const ROUND_PIECE = String.raw`${ROUND}(?:\s*,\s*${ROUND})*(?:\s*(?:변시|모의))?`
const ROUND_TAIL = new RegExp(String.raw`\s*\((${ROUND_PIECE}(?:\s*/\s*${ROUND_PIECE})*)\)\s*$`)

/**
 * 제목 맨 끝 회차 괄호 "(12회, 10회 변시 / 26.10모)" 를 떼어 " / " 로 나눈 뱃지들(tags)로. 중간 괄호는 제목에 남긴다.
 * 없으면 제목 그대로, tag null·tags []. tag 는 첫 뱃지(예전 반환값 호환)
 */
export function splitTitleTag(title: string): { text: string; tag: string | null; tags: string[] } {
  const m = ROUND_TAIL.exec(title ?? '')
  if (!m) return { text: title ?? '', tag: null, tags: [] }
  const tags = m[1].split('/').map((t) => t.trim())
  return { text: title.slice(0, m.index), tag: tags[0], tags }
}

/**
 * 목차 번호 문단 "2. 위법성 조각" — 들여쓰기 없는 문단이 "숫자. " 로 시작한다. 위에 간격을 둬 목차를 가른다.
 * 태그를 지우는 것은 판정용일 뿐이다(화면에는 sanitizeNote 출력만 그린다)
 */
export function isNumberedHeading(block: NoteBlock): boolean {
  if (block?.t !== 'p' || clampIndent(block.ind) !== 0) return false
  return /^\d+\.\s/.test(String(block.h ?? '').replace(/<[^>]*>/g, ''))
}

/** 본문 문단의 첫 줄 들여쓰기(em). fl 이 1~4 정수일 때만 그 값, 그 밖(없음·0·문자열·4 초과)은 무시하고 0 */
export function paragraphFirstLineEm(block: { fl?: unknown }): number {
  const fl = block?.fl
  return typeof fl === 'number' && Number.isInteger(fl) && fl >= 1 && fl <= 4 ? fl : 0
}
