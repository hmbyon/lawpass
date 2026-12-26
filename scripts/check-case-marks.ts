// 판례 카드의 헷갈림·찍음 표시가 선지 단위로 걸러지는지 확인한다.
import { buildNoteMarks, markForCase, summarizeMarksForCase } from '../lib/caseMarks'
import { citingChoiceLabels } from '../lib/caseDigest'
import type { Question, WrongNote } from '../lib/types'

let fail = 0
const eq = (name: string, a: unknown, b: unknown) => {
  const ok = JSON.stringify(a) === JSON.stringify(b)
  if (!ok) { fail++; console.error('FAIL', name, JSON.stringify(a), '!=', JSON.stringify(b)) } else console.log('ok  ', name)
}

const q = {
  id: 'q1', no: 28, explanation: '',
  choiceExplanations: { '①': '대판 2010두14954(전합)', '②': '다른 설명', '③': '대판 2000다1234' },
} as unknown as Question
const note = (o: Partial<WrongNote>) => ({ id: 'n', questionId: 'q1', userAnswer: '', wrongCount: 0, status: '헷갈림', createdAt: 1, ...o } as unknown as WrongNote)

eq('citing', citingChoiceLabels(q, '2010두14954'), ['①'])
// ②에서만 헷갈림 → 이 판례에는 안 붙는다
let m = buildNoteMarks([note({ confusedWith: ['②'] })])
eq('other choice hidden', markForCase(q, '2010두14954', m.get('q1')), undefined)
eq('summary none', summarizeMarksForCase([q], '2010두14954', m), null)
// ①에서 헷갈림 → 붙는다
m = buildNoteMarks([note({ confusedWith: ['①'] })])
eq('same choice shown', markForCase(q, '2010두14954', m.get('q1'))?.confused, true)
eq('summary one', summarizeMarksForCase([q], '2010두14954', m)?.confused, 1)
// 선지를 고르지 않은 헷갈림은 문제 단위로 그대로
m = buildNoteMarks([note({})])
eq('question-level kept', markForCase(q, '2010두14954', m.get('q1'))?.confused, true)
// 틀린 적 있으면 헷갈림만 빠지고 ✗ 는 남는다
m = buildNoteMarks([note({ confusedWith: ['②'], wrongCount: 1 })])
const r = markForCase(q, '2010두14954', m.get('q1'))
eq('wrong kept', [r?.wrong, r?.confused], [true, false])
// 여러 노트의 선지 표시는 합쳐진다
m = buildNoteMarks([note({ confusedWith: ['②'] }), note({ id: 'n2', confusedWith: ['①'], createdAt: 2 })])
eq('merged', m.get('q1')?.confusedWith, ['②', '①'])
process.exit(fail ? 1 : 0)
