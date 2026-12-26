// 판례 탭의 문제번호 버튼에 보일 표시(틀림·헷갈림·찍음, 헷갈린 선지 라벨)를 오답노트에서 모으는 것을 확인한다.
import { buildNoteMarks, summarizeMarks } from '../lib/caseMarks'
import type { Question, WrongNote } from '../lib/types'

let fail = 0
const eq = (name: string, a: unknown, b: unknown) => {
  const ok = JSON.stringify(a) === JSON.stringify(b)
  if (!ok) { fail++; console.error('FAIL', name, JSON.stringify(a), '!=', JSON.stringify(b)) } else console.log('ok  ', name)
}

const q = { id: 'q1', no: 28 } as unknown as Question
const note = (o: Partial<WrongNote>) => ({ id: 'n', questionId: 'q1', userAnswer: '', wrongCount: 0, status: '헷갈림', createdAt: 1, ...o } as unknown as WrongNote)

let m = buildNoteMarks([note({ confusedWith: ['③'] })])
eq('confused labels', [m.get('q1')?.confused, m.get('q1')?.confusedWith], [true, ['③']])
eq('summary', summarizeMarks([q], m)?.confused, 1)
m = buildNoteMarks([note({})])
eq('question-level mark has no labels', [m.get('q1')?.confused, m.get('q1')?.confusedWith], [true, []])
m = buildNoteMarks([note({ confusedWith: ['②'] }), note({ id: 'n2', confusedWith: ['①', '②'], createdAt: 2 })])
eq('labels merged across notes', m.get('q1')?.confusedWith, ['②', '①'])
m = buildNoteMarks([note({ status: null as never, wrongCount: 1 })])
eq('wrong only', [m.get('q1')?.wrong, m.get('q1')?.confused], [true, false])
process.exit(fail ? 1 : 0)
