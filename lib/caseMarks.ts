import type { Question, WrongNote } from './types'
import { NO_ANSWER } from './answers'
import { citingChoiceLabels } from './caseDigest'

/**
 * 기출판례 화면에 보여 줄 "내가 객관식에서 남긴 표시".
 * 새로 저장하는 것은 없다 — 오답노트(WrongNote)에 이미 있는 값을 문제 id 별로 모아 읽기만 한다.
 *  - wrong: 틀린 적이 있다 (wrongCount > 0)
 *  - confused / guessed: 헷갈림 / 찍음으로 표시했다 (note.status)
 */
export interface NoteMark {
  wrong: boolean
  confused: boolean
  guessed: boolean
  // 오답노트에 남은 내 답(가장 최근 노트 기준). 정답없음·빈 값이면 없다. 판례 화면이 선지에 "내 답"으로 표시한다
  userAnswer?: string
  // 헷갈림·찍음으로 고른 선지·보기 라벨(오답노트의 confusedWith 를 모은 것). 비어 있으면 문제 전체에 건 표시다
  confusedWith: string[]
}

export function buildNoteMarks(notes: WrongNote[]): Map<string, NoteMark> {
  const marks = new Map<string, NoteMark>()
  const answeredAt = new Map<string, number>()
  for (const n of notes) {
    const wrong = (n.wrongCount ?? 0) > 0
    const confused = n.status === '헷갈림'
    const guessed = n.status === '찍음'
    if (!wrong && !confused && !guessed) continue
    const prev = marks.get(n.questionId)
    // 같은 문제의 노트가 여럿이면 가장 최근 노트의 답을 쓴다
    const mine = n.userAnswer?.trim()
    const newer = !!mine && mine !== NO_ANSWER && (n.createdAt ?? 0) >= (answeredAt.get(n.questionId) ?? -1)
    if (newer) answeredAt.set(n.questionId, n.createdAt ?? 0)
    const picked = [...(prev?.confusedWith ?? [])]
    for (const l of n.confusedWith ?? []) if (!picked.includes(l)) picked.push(l)
    marks.set(n.questionId, {
      confusedWith: picked,
      wrong: wrong || !!prev?.wrong,
      confused: confused || !!prev?.confused,
      guessed: guessed || !!prev?.guessed,
      userAnswer: newer ? mine : prev?.userAnswer,
    })
  }
  return marks
}

/** 판례 하나가 인용된 문제들 중 표시가 붙은 문제 수. 하나도 없으면 null */
export function summarizeMarks(
  questions: Question[],
  marks: Map<string, NoteMark>
): { wrong: number; confused: number; guessed: number } | null {
  let wrong = 0
  let confused = 0
  let guessed = 0
  for (const q of questions) {
    const m = marks.get(q.id)
    if (!m) continue
    if (m.wrong) wrong++
    if (m.confused) confused++
    if (m.guessed) guessed++
  }
  return wrong + confused + guessed > 0 ? { wrong, confused, guessed } : null
}

/**
 * 한 판례 화면에서 볼 표시. 헷갈림·찍음은 선지(보기)마다 눌러 둔 것이라, 그 판례를 인용한 선지가 아닌 곳에서만
 * 헷갈렸다면 이 판례에는 붙이지 않는다. 선지를 고르지 않고 문제 전체에 건 표시이거나, 이 판례가 해설 전체에서만
 * 인용된 경우(선지 구분이 없는 경우)에는 문제 단위로 그대로 보인다
 */
export function markForCase(q: Question, caseNumber: string, mark: NoteMark | undefined): NoteMark | undefined {
  if (!mark || (!mark.confused && !mark.guessed) || mark.confusedWith.length === 0) return mark
  const citing = citingChoiceLabels(q, caseNumber)
  if (citing.length === 0) return mark
  if (mark.confusedWith.some((l) => citing.includes(l))) return mark
  const next = { ...mark, confused: false, guessed: false }
  return next.wrong ? next : undefined
}

/** 이 판례 카드에서 보일 표시 요약. 판례 번호를 알아야 선지 단위로 걸러 센다 */
export function summarizeMarksForCase(
  questions: Question[],
  caseNumber: string,
  marks: Map<string, NoteMark>
): { wrong: number; confused: number; guessed: number } | null {
  const adjusted = new Map<string, NoteMark>()
  for (const q of questions) {
    const m = markForCase(q, caseNumber, marks.get(q.id))
    if (m) adjusted.set(q.id, m)
  }
  return summarizeMarks(questions, adjusted)
}
