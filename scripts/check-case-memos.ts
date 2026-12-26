// 판례 메모의 기기·원격 병합과 걸러내기를 확인한다.
import { mergeCaseMemos, memoText, sanitizeCaseMemos } from '../lib/caseMemos'

let fail = 0
const eq = (name: string, a: unknown, b: unknown) => {
  const ok = JSON.stringify(a) === JSON.stringify(b)
  if (!ok) { fail++; console.error('FAIL', name, JSON.stringify(a), '!=', JSON.stringify(b)) } else console.log('ok  ', name)
}

const m = (text: string, updatedAt: number) => ({ text, updatedAt })
// 원격이 더 새것
let r = mergeCaseMemos({ a: m('옛', 1) }, { a: m('새', 2) })
eq('remote newer wins', [r.merged.a.text, r.fromRemote, r.toRemote], ['새', true, false])
// 이 기기가 더 새것 → 올린다
r = mergeCaseMemos({ a: m('새', 5) }, { a: m('옛', 2) })
eq('local newer pushes', [r.merged.a.text, r.fromRemote, r.toRemote], ['새', false, true])
// 서로 다른 판례는 합쳐진다
r = mergeCaseMemos({ a: m('A', 1) }, { b: m('B', 1) })
eq('union', [Object.keys(r.merged).sort(), r.fromRemote, r.toRemote], [['a', 'b'], true, true])
// 지운 메모(빈 문자열)가 더 새것이면 옛 메모가 되살아나지 않는다
r = mergeCaseMemos({ a: m('', 9) }, { a: m('사증발급거부', 3) })
eq('tombstone wins', [memoText(r.merged, 'a'), r.toRemote], ['', true])
// 원격 문서가 아직 없으면 이 기기 것을 올린다
eq('no remote', mergeCaseMemos({ a: m('A', 1) }, null).toRemote, true)
eq('nothing to push', mergeCaseMemos({}, null).toRemote, false)
// 깨진 값은 버린다
eq('sanitize', sanitizeCaseMemos({ a: { text: 'x', updatedAt: 1 }, b: { text: 3 }, c: null }), { a: { text: 'x', updatedAt: 1 } })
process.exit(fail ? 1 : 0)
