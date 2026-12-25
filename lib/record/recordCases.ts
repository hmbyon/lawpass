/**
 * 기록형 카드(교재 답안·정리 표)에서 판례번호를 뽑아 판례 탭의 '기록형' 출처로 보탠다. 화면·Firestore 없음(순수 함수).
 * 상대 경로만 쓴다 — check:* 스크립트(tsc CLI, 경로 별칭 없음)에서도 컴파일된다.
 *
 *  ① extractCitations   카드 글에서 판례번호 + (적혀 있으면) 선고일을 뽑는다
 *  ② resolveCitations   같은 선고일·사건부호인데 번호가 한두 글자 다른 것은 같은 판례의 오타·OCR 깨짐으로 보고 정정한다
 *  ③ buildRecordIndexCards  판례 탭의 digest 가 읽는 색인 카드(category '기록형')로 바꾼다
 */
import type { RecordCard } from './cardStorage'
import type { IndexCard, IndexProblem } from '../caseStudy/types'
import { normalizeCaseNumber } from '../caseDigest'

export interface Citation {
  key: string // normalizeCaseNumber — 판례 탭의 묶음 키
  number: string // '2005다65500' (공백 없는 표기)
  date: string | null // 'YYYY-MM-DD'. 선고일이 같이 적혀 있을 때만
}

// 대법원·헌법재판소 사건부호만 판례로 본다. 사건 본문에 나오는 하급심·집행 사건번호(2025타채20135, 2018구합12345,
// 2014고단12345 …)는 이 목록에 없어 걸러진다. '누'는 1998년 이전 대법원 행정사건 부호다(그 뒤는 고등법원 사건)
const CODES = ['다카', '다', '도', '두', '마', '모', '므', '스', '추', '헌가', '헌바', '헌마', '헌라', '헌사', '누']
const CODE_ALT = [...CODES].sort((a, b) => b.length - a.length).join('|')
const YEAR = '(\\d{4}|\\d{2})'

// 선고일 + (선고) + 번호: '2001. 4. 13, 2000두3337', '2014. 8. 28. 선고 2011헌바32', '2017. 8. 29. 선고 2016도 18986'
const DATED = new RegExp(`(\\d{4})\\s*\\.\\s*(\\d{1,2})\\s*\\.\\s*(\\d{1,2})\\s*[.,]?\\s*(?:선고\\s*)?${YEAR}\\s*(${CODE_ALT})\\s*(\\d{1,7})(?!\\d)`, 'g')
// 날짜 없이 번호만: '97도666 전합', '2009도9003'. 앞이 숫자면(연도 일부) 건너뛴다
const BARE = new RegExp(`(^|[^\\d])${YEAR}\\s*(${CODE_ALT})\\s*(\\d{3,7})(?!\\d)`, 'g')

const compact = (year: string, code: string, serial: string) => `${year}${code}${serial}`
const pad = (n: string) => n.padStart(2, '0')

function accept(year: string, code: string): boolean {
  if (code === '누') return year.length === 2 ? true : Number(year) <= 1998
  return true
}

/** html 조각 → 글자 */
export function plainText(html: string | undefined | null): string {
  return (html ?? '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

/** 한 덩어리 글에서 판례번호를 뽑는다. 같은 번호는 하나로(선고일이 있는 쪽을 남긴다) */
export function extractCitations(text: string): Citation[] {
  const out = new Map<string, Citation>()
  const covered: [number, number][] = []
  for (const m of text.matchAll(DATED)) {
    const [whole, y, mo, d, ny, code, serial] = m
    if (!accept(ny, code)) continue
    const number = compact(ny, code, serial)
    const key = normalizeCaseNumber(number)
    const date = `${y}-${pad(mo)}-${pad(d)}`
    out.set(key, { key, number, date })
    covered.push([m.index ?? 0, (m.index ?? 0) + whole.length])
  }
  for (const m of text.matchAll(BARE)) {
    const [whole, lead, ny, code, serial] = m
    const at = (m.index ?? 0) + lead.length
    if (covered.some(([s, e]) => at >= s && at < e)) continue
    if (!accept(ny, code)) continue
    const number = compact(ny, code, serial)
    const key = normalizeCaseNumber(number)
    if (!out.has(key)) out.set(key, { key, number, date: null })
    void whole
  }
  return [...out.values()]
}

/** 카드의 교재 답안(문단·표)·정리 표·당사자·제목을 한 글로 모은다 */
export function recordCardText(card: RecordCard): string {
  const parts: string[] = [card.title ?? '', plainText(card.parties), plainText(card.tailH)]
  for (const b of card.textbook?.blocks ?? []) {
    if (b?.t === 'table') for (const row of b.rows ?? []) for (const c of row ?? []) parts.push(plainText(c?.h))
    else parts.push(plainText((b as { h?: string })?.h))
  }
  for (const row of card.rows ?? []) for (const c of row ?? []) parts.push(plainText(c?.h))
  return parts.join('\n')
}

// ── 오타·OCR 정정 ───────────────────────────────────────────

/** 글자 하나 바뀜·빠짐·더해짐·이웃한 두 글자 바뀜까지를 한 번의 차이로 본다 */
export function withinOneEdit(a: string, b: string): boolean {
  if (a === b) return true
  const la = a.length
  const lb = b.length
  if (Math.abs(la - lb) > 1) return false
  if (la === lb) {
    const diff: number[] = []
    for (let i = 0; i < la; i++) if (a[i] !== b[i]) diff.push(i)
    if (diff.length === 1) return true
    return diff.length === 2 && diff[1] === diff[0] + 1 && a[diff[0]] === b[diff[1]] && a[diff[1]] === b[diff[0]]
  }
  const [s, l] = la < lb ? [a, b] : [b, a]
  let i = 0
  while (i < s.length && s[i] === l[i]) i++
  return s.slice(i) === l.slice(i + 1)
}

const codeOf = (key: string) => /^\d{4}([가-힣]+)\d+$/.exec(key)?.[1] ?? ''

/** 판례 탭에 이미 있는 판례(key → 선고일 'YYYY-MM-DD' 또는 null, 화면에 쓰는 표기) */
export type KnownCases = Map<string, { date: string | null; caseNumber: string }>

export interface Correction {
  from: string // 카드에 적힌 번호
  to: string // 정정한 번호
  date: string // 선고일(같은 날짜라는 것이 정정의 근거다)
  basis: 'known' | 'consensus' // known: 이미 있는 판례에 맞춤 / consensus: 기록형 카드끼리 맞춤(더 많이 나온 쪽)
  cards: string[]
}

export interface RecordCitations {
  cardId: string
  citations: Citation[]
}

/**
 * 같은 선고일 · 같은 사건부호인데 번호가 한 글자 다르면 같은 판례의 오타로 보고 맞춘다.
 *  - 선고일이 적혀 있지 않은 번호는 손대지 않는다(번호만으로는 다른 판례와 구별되지 않는다)
 *  - 이미 판례 탭에 있는 판례(known)가 있으면 그것에 맞추고, 없으면 기록형 카드들 사이에서 더 자주 나온 쪽에 맞춘다(동률이면 그대로 둔다)
 *  - 후보가 둘 이상이면 어느 쪽인지 알 수 없으므로 그대로 둔다
 */
export function resolveCitations(
  all: RecordCitations[],
  known: KnownCases
): { resolved: RecordCitations[]; corrections: Correction[] } {
  // 번호(key)별로 나온 횟수와 선고일
  const freq = new Map<string, { date: string | null; n: number; number: string }>()
  for (const c of all)
    for (const ci of c.citations) {
      const f = freq.get(ci.key)
      if (f) {
        f.n++
        if (!f.date && ci.date) f.date = ci.date
      } else freq.set(ci.key, { date: ci.date, n: 1, number: ci.number })
    }

  const mapTo = new Map<string, { to: string; toNumber: string; basis: 'known' | 'consensus'; date: string }>()
  const knownByDate = new Map<string, string[]>()
  for (const [k, v] of known) if (v.date) knownByDate.set(v.date, [...(knownByDate.get(v.date) ?? []), k])
  const freqByDate = new Map<string, string[]>()
  for (const [k, v] of freq) if (v.date) freqByDate.set(v.date, [...(freqByDate.get(v.date) ?? []), k])

  for (const [key, f] of freq) {
    if (known.has(key) || !f.date) continue
    const code = codeOf(key)
    // ① 이미 있는 판례: 같은 날 · 같은 부호 · 한 글자 차이, 후보가 딱 하나일 때
    const fromKnown = (knownByDate.get(f.date) ?? []).filter((k) => codeOf(k) === code && withinOneEdit(k, key))
    if (fromKnown.length === 1) {
      mapTo.set(key, { to: fromKnown[0], toNumber: known.get(fromKnown[0])!.caseNumber, basis: 'known', date: f.date })
      continue
    }
    if (fromKnown.length > 1) continue
    // ② 기록형 카드끼리: 같은 날 · 같은 부호 · 한 글자 차이 중 더 자주 나온 쪽
    const peers = (freqByDate.get(f.date) ?? []).filter((k) => k !== key && codeOf(k) === code && withinOneEdit(k, key) && !known.has(k))
    if (peers.length === 0) continue
    const best = peers.reduce((a, b) => (freq.get(b)!.n > freq.get(a)!.n ? b : a), peers[0])
    const tie = peers.filter((p) => freq.get(p)!.n === freq.get(best)!.n).length > 1
    if (tie || freq.get(best)!.n <= f.n) continue
    mapTo.set(key, { to: best, toNumber: freq.get(best)!.number, basis: 'consensus', date: f.date })
  }

  const corrections = new Map<string, Correction>()
  const resolved = all.map((c) => {
    const seen = new Set<string>()
    const citations: Citation[] = []
    for (const ci of c.citations) {
      const m = mapTo.get(ci.key)
      const next: Citation = m ? { key: m.to, number: m.toNumber, date: ci.date } : ci
      if (m) {
        const cur = corrections.get(ci.key) ?? { from: ci.number, to: m.toNumber, date: m.date, basis: m.basis, cards: [] }
        cur.cards.push(c.cardId)
        corrections.set(ci.key, cur)
      }
      if (seen.has(next.key)) continue
      seen.add(next.key)
      citations.push(next)
    }
    return { cardId: c.cardId, citations }
  })
  return { resolved, corrections: [...corrections.values()] }
}

// ── 판례 탭 색인 카드로 ─────────────────────────────────────

// 문항 라벨에 들어갈 짧은 이름: 끝의 괄호 설명을 떼고 길면 줄인다
export function recordQno(card: RecordCard): string {
  const t = (card.title ?? '').replace(/\s*\([^)]*\)\s*$/, '').trim()
  return t.length > 22 ? `${t.slice(0, 22)}…` : t
}

/**
 * 판례번호가 든 기록형 카드를 판례 탭의 색인 카드(category '기록형')로 바꾼다.
 * 문항 하나 = 카드 하나. 과목은 카드 묶음의 과목(공법·민사·형사)이다
 */
export function buildRecordIndexCards(cards: RecordCard[], known: KnownCases): { cards: IndexCard[]; corrections: Correction[] } {
  const all: RecordCitations[] = cards.map((c) => ({ cardId: c.id, citations: extractCitations(recordCardText(c)) }))
  const { resolved, corrections } = resolveCitations(all, known)
  const byId = new Map(resolved.map((r) => [r.cardId, r.citations]))
  const out: IndexCard[] = []
  for (const card of cards) {
    const cites = byId.get(card.id) ?? []
    if (cites.length === 0 || !card.exam) continue
    const problem: IndexProblem = {
      id: card.id,
      kind: card.exam.kind,
      exam: card.exam.exam,
      qno: recordQno(card),
      sub: '',
      points: 0,
      cases: cites.map((c) => c.number),
    }
    out.push({
      id: card.id,
      subject: card.subject ?? '',
      category: '기록형',
      chapter: '',
      order: [0, 0],
      title: card.title,
      pages: '',
      cases: problem.cases,
      problems: [problem],
    })
  }
  return { cards: out, corrections }
}
