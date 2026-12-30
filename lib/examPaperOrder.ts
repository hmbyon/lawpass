import type { Question } from './types'
import table from './examPaperOrder.json'

/**
 * 변호사시험 선택형의 시험지 번호표.
 *
 * 문제 DB의 `no` 는 단원별 교재에서 매긴 번호라 시험지 번호가 아니다. 그래서 법무부 문제지
 * (PDF·hwp)에서 문제를 읽어 DB와 맞춘 표를 따로 둔다. 표는 연도 → 문제 서명 해시 → [시험지, 번호]이고
 * 시험지는 0=공법 1=민사법 2=형사법. 만드는 스크립트는 LawPass AI/PDF 파싱/검증기록/시험지번호/ 에 있다.
 * 1~15회(2012~2026) 2250문제가 들어 있다 — 표에 없는 문제는 null 을 돌려 기존 동작을 그대로 둔다.
 *
 * 서명은 연도 + 지문 앞 60자 + 첫 선지 앞 30자(글자·숫자·자모·甲乙丙丁만 남김)의 FNV-1a 해시다.
 * 스크립트(build.py)와 같은 정규화를 써야 하므로 둘 중 하나만 고치면 안 된다
 */
export const EXAM_PAPER_NAMES = ['공법', '민사법', '형사법'] as const
export type ExamPaperName = (typeof EXAM_PAPER_NAMES)[number]

function norm(s: string | undefined): string {
  return (s ?? '')
    .replace(/○/g, 'O')
    .replace(/×/g, 'X')
    .replace(/ⓞ/g, 'O')
    .replace(/[^0-9A-Za-z가-힣ㄱ-ㆎ甲乙丙丁戊己庚辛]/g, '')
}

function fnv1a(s: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, '0')
}

const byYear = table as unknown as Record<string, Record<string, [number, number]>>

export function examPaperPosition(q: Question): { paper: ExamPaperName; paperIndex: number; no: number } | null {
  if (q.examType !== '변호사시험') return null
  const year = byYear[String(q.year)]
  if (!year) return null
  const sig = `${q.year}|${norm(q.passage).slice(0, 60)}|${norm(q.choices[0]?.text).slice(0, 30)}`
  const hit = year[fnv1a(sig)]
  if (!hit) return null
  return { paper: EXAM_PAPER_NAMES[hit[0]], paperIndex: hit[0], no: hit[1] }
}
