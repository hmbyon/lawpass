import assert from 'node:assert/strict'
import { mergeChoiceMemos, type ChoiceMemoRecord } from '../lib/choiceMemoMerge'

const rec = (text: string, updatedAt = 0): ChoiceMemoRecord[] => [{ id: 'q', memos: { '①': { text, updatedAt } } }]
const text = (r: ChoiceMemoRecord[]) => r[0].memos['①'].text

// 처음 올리기: 옛 메모가 그대로 올라간다
let r = mergeChoiceMemos(rec('Q. 왜?'), null)
assert.equal(r.toRemote, true)
assert.equal(text(r.merged), 'Q. 왜?')
// 메모 없는 기기는 받기만 한다
r = mergeChoiceMemos([], rec('Q. 왜?'))
assert.equal(text(r.fromRemote), 'Q. 왜?')
assert.equal(r.toRemote, false)
// 두 기기의 옛 메모가 다르면 둘 다 남고, 다음 동기화에서 더 늘지 않는다
r = mergeChoiceMemos(rec('나'), rec('너'), 100)
assert.ok(text(r.merged).includes('나') && text(r.merged).includes('너'))
const again = mergeChoiceMemos(rec('너'), r.merged, 200)
assert.equal(text(again.merged), text(r.merged))
assert.equal(again.toRemote, false)
// 나중에 고친 쪽, 지운 것도 이긴다
assert.equal(text(mergeChoiceMemos(rec('새', 20), rec('옛', 10)).merged), '새')
assert.equal(text(mergeChoiceMemos(rec('옛', 10), rec('', 20)).merged), '')
console.log('ok')
