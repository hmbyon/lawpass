import type { Question, WrongNote } from '@/lib/types'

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
}

export function buildNoteMarks(notes: WrongNote[]): Map<string, NoteMark> {
  const marks = new Map<string, NoteMark>()
  for (const n of notes) {
    const wrong = (n.wrongCount ?? 0) > 0
    const confused = n.status === '헷갈림'
    const guessed = n.status === '찍음'
    if (!wrong && !confused && !guessed) continue
    const prev = marks.get(n.questionId)
    marks.set(n.questionId, {
      wrong: wrong || !!prev?.wrong,
      confused: confused || !!prev?.confused,
      guessed: guessed || !!prev?.guessed,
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
