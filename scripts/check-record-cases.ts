/**
 * 기록형 카드 → 판례 탭 출처 변환 검증 (check:record-cases).
 * 테스트 러너가 없어서 다른 check:* 처럼 tsc 로 CommonJS 로 떨궈 node 로 돌린다.
 *
 * 실데이터는 환경 변수가 있을 때만 (데이터는 저장소에 두지 않는다):
 *   LAWPASS_CARDS_DIR — 카드-*.json 이 든 폴더. 뽑힌 번호 수와 정정 목록을 보여 준다
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  buildRecordIndexCards, extractCitations, recordQno, resolveCitations, withinOneEdit, type KnownCases, type RecordCitations,
} from '../lib/record/recordCases'
import type { RecordCard, RecordCardsDoc } from '../lib/record/cardStorage'
import { normalizeCaseNumber } from '../lib/caseDigest'

const nums = (t: string) => extractCitations(t).map((c) => c.number).sort()

// ① 뽑기 — 선고일이 같이 있는 표기들
assert.deepEqual(nums('대법원 2001. 4. 13, 2000두3337 판결'), ['2000두3337'])
assert.deepEqual(nums('헌법재판소 2014. 8. 28. 선고 2011헌바32 결정'), ['2011헌바32'])
assert.deepEqual(nums('대법원 2017. 8. 29. 선고 2016도 18986 판결'), ['2016도18986'])
assert.deepEqual(nums('대법원 1987. 9. 22. 선고 87다카1164 판결'), ['87다카1164'])
assert.equal(extractCitations('대법원 2001. 4. 13, 2000두3337 판결')[0].date, '2001-04-13')
// 번호만 있는 표기
assert.deepEqual(nums('6) 99도857 기 2009도9003 n'), ['2009도9003', '99도857'])
// 사건 본문의 하급심·집행 사건번호는 판례가 아니다
assert.deepEqual(nums('2025. 9. 5. 서울중앙지방법원 2025타채20135호로 압류 및 추심명령'), [])
assert.deepEqual(nums('대전지방법원 2018구합12345호, 서울중앙지방법원 2014고단12345'), [])
// 연도 앞이 숫자면 연도로 보지 않는다 / 1999년 이후 '누'는 고등법원 사건
assert.deepEqual(nums('12016도18986'), [])
assert.deepEqual(nums('대법원 1996. 5. 30. 선고 96누5773 판결'), ['96누5773'])
assert.deepEqual(nums('서울고등법원 2013. 5. 1. 선고 2012누12345 판결'), [])
// 같은 번호가 날짜 있는 표기와 없는 표기로 함께 나오면 날짜 있는 쪽을 남긴다
assert.equal(extractCitations('2009도9003 … 대법원 2009. 11. 12. 선고 2009도9003 판결').length, 1)
assert.equal(extractCitations('2009도9003 … 대법원 2009. 11. 12. 선고 2009도9003 판결')[0].date, '2009-11-12')

// ② 한 글자 차이
assert.ok(withinOneEdit('2005다65500', '2005다65501'))
assert.ok(withinOneEdit('2005다65500', '2005다6550'))
assert.ok(withinOneEdit('2005다65500', '2005다65050'))
assert.ok(!withinOneEdit('2005다65500', '2005다65511'))

// ③ 정정
const cite = (cardId: string, list: [string, string | null][]): RecordCitations => ({
  cardId,
  citations: list.map(([number, date]) => ({ key: normalizeCaseNumber(number), number, date })),
})
const known: KnownCases = new Map([['2005다65500', { date: '2009-02-12', caseNumber: '2005다65500' }]])
{
  // 같은 날·같은 부호·한 글자 차이 → 이미 있는 판례로
  const r = resolveCitations([cite('a', [['2005다65508', '2009-02-12']])], known)
  assert.equal(r.resolved[0].citations[0].key, '2005다65500')
  assert.equal(r.corrections.length, 1)
  assert.equal(r.corrections[0].basis, 'known')
  // 선고일이 없으면 손대지 않는다
  const r2 = resolveCitations([cite('a', [['2005다65508', null]])], known)
  assert.equal(r2.resolved[0].citations[0].key, '2005다65508')
  assert.equal(r2.corrections.length, 0)
  // 선고일이 다르면 다른 판례
  const r3 = resolveCitations([cite('a', [['2005다65508', '2010-01-01']])], known)
  assert.equal(r3.corrections.length, 0)
  // 이미 있는 번호는 그대로
  const r4 = resolveCitations([cite('a', [['2005다65500', '2009-02-12']])], known)
  assert.equal(r4.corrections.length, 0)
  // 기록형 카드끼리: 더 자주 나온 쪽에 맞춘다. 동률이면 그대로
  const none: KnownCases = new Map()
  const r5 = resolveCitations(
    [cite('a', [['2011두3388', '2013-12-12']]), cite('b', [['2011두3388', '2013-12-12']]), cite('c', [['2011두3383', '2013-12-12']])],
    none
  )
  assert.equal(r5.corrections.length, 1)
  assert.equal(r5.corrections[0].to, '2011두3388')
  assert.equal(r5.resolved[2].citations[0].key, '2011두3388')
  const r6 = resolveCitations([cite('a', [['2011두3388', '2013-12-12']]), cite('c', [['2011두3383', '2013-12-12']])], none)
  assert.equal(r6.corrections.length, 0)
}

// ④ 색인 카드
const card = (id: string, title: string, h: string): RecordCard => ({
  id, exam: { kind: '변시', exam: '15' }, label: '15회 변시', note: null, title, parties: '', rows: [], subject: '공법',
  textbook: { source: 's', blocks: [{ t: 'p', h }] },
});
{
  const { cards } = buildRecordIndexCards(
    [card('x1', '헌법소원심판청구서 (①~⑥)', '각주 1) 대법원 2009. 2. 12. 선고 2005다65500 판결'), card('x2', '없음', '판례 없음')],
    known
  )
  assert.equal(cards.length, 1)
  assert.equal(cards[0].category, '기록형')
  assert.equal(cards[0].problems[0].qno, '헌법소원심판청구서')
  assert.deepEqual(cards[0].problems[0].cases, ['2005다65500'])
  assert.equal(recordQno(card('y', '가'.repeat(30), '')).length, 23)
}

// ⑤ 실데이터(있을 때만)
const dir = process.env.LAWPASS_CARDS_DIR
if (dir) {
  const cards: RecordCard[] = []
  for (const f of fs.readdirSync(dir).filter((n) => /^카드-.*\.json$/.test(n))) {
    const d = JSON.parse(fs.readFileSync(`${dir}/${f}`, 'utf8')) as RecordCardsDoc
    for (const c of d.cards ?? []) cards.push({ ...c, subject: d.subject })
  }
  const { cards: idx, corrections } = buildRecordIndexCards(cards, new Map())
  const distinct = new Set(idx.flatMap((c) => c.problems[0].cases ?? []))
  console.log(`실데이터: 카드 ${cards.length}장 중 판례번호가 든 카드 ${idx.length}장, 서로 다른 판례 ${distinct.size}건, 기록형 카드끼리 정정 ${corrections.length}건`)
  for (const c of corrections) console.log(`  정정 ${c.from} → ${c.to} (${c.date}, ${c.basis}, ${c.cards.join(', ')})`)
}

console.log('check:record-cases OK')
