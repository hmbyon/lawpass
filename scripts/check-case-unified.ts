/**
 * 통합 판례 집계(buildUnifiedCaseDigest) 검증 (check:case-unified).
 * 테스트 러너가 없어서 다른 check:* 처럼 tsc 로 CommonJS 로 떨궈 node 로 돌린다.
 *
 * 실데이터 통계는 환경 변수가 있을 때만 낸다 (데이터는 저장소에 두지 않는다):
 *   LAWPASS_OBJECTIVE_DIR — 선택형 추출 JSON(Question[]) 폴더. 그 안의 *.json 을 전부 읽는다
 *   LAWPASS_CASE_DIR      — 사례형 카드 JSON 폴더(_index.json + 카드). 색인에 문항 cases 가 없으면(v1)
 *                           카드 답안의 <mark class="case"> 로 문항 cases 를 메모리에서 재현한다
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { CASE_SUMMARY_CLUSTERS } from '../lib/caseSummaryClusters'
import { buildCaseDigest, buildUnifiedCaseDigest, normalizeCaseNumber, caseStudyProblemCount, caseStudySubjectLabel, filterCases, inOrigin, mergeUnitSelection, originCount, questionMatcher, withFilteredCounts, recordProblemCount, selectedUnitsOf, subjectsOfCase, type CaseDigest, type CaseOrigin } from '../lib/caseDigest'
import { isRecordCard } from '../lib/caseStudy/group'
import { RECORD_CASE_UNITS } from '../lib/record/caseUnits'
import { SUBJECT_UNITS } from '../lib/units'
import type { CaseIndex } from '../lib/caseStudy/types'
import type { Question } from '../lib/types'

// 기존 필드만 직렬화 (그룹 순서 포함). 선택형 결과는 이것이 한 글자도 달라지면 안 된다
const OLD = ['key', 'caseNumber', 'decidedDate', 'court', 'summary', 'otherSummaries', 'year', 'questions', 'count', 'subjects', 'units'] as const
const legacy = (d: CaseDigest) =>
  JSON.stringify({
    totalGroups: d.totalGroups,
    questionsWithCases: d.questionsWithCases,
    groups: d.groups.map((g) => Object.fromEntries(OLD.map((k) => [k, k === 'questions' ? g.questions.map((q) => q.id) : g[k]]))),
  })
const full = (d: CaseDigest) =>
  JSON.stringify(d.groups.map((g) => ({ ...g, questions: g.questions.map((q) => q.id), sources: g.sources.map((s) => (s.kind === 'objective' ? s.questionId : s.problemId)) })))
const EMPTY: CaseIndex = { schema: 1, cards: [] }

function goldenSame(qs: Question[], what: string) {
  const base = buildCaseDigest(qs)
  assert.equal(legacy(buildUnifiedCaseDigest(qs)), legacy(base), `${what}: unified(q) = buildCaseDigest(q)`)
  assert.equal(legacy(buildUnifiedCaseDigest(qs, EMPTY)), legacy(base), `${what}: unified(q, 빈 색인) = buildCaseDigest(q)`)
  assert.equal(full(buildUnifiedCaseDigest(qs, EMPTY)), full(base), `${what}: 새 필드까지 동일`)
  for (const g of base.groups) {
    assert.deepEqual(g.counts, { objective: g.count, caseStudy: 0, record: 0, total: g.count })
    assert.equal(g.sources.length, g.count)
    assert.equal(g.hasSummary, g.summary !== '')
  }
}

// ── fixture ──────────────────────────────────────────────────────
const q = (id: string, no: number, cases: { caseNumber: string; decidedDate?: string; court?: string; summary: string }[]) =>
  ({ id, no, subject: '민법', examType: '변호사시험', year: 2024, unit: '채권총론', cases }) as unknown as Question
const objective: Question[] = [
  q('o1', 3, [{ caseNumber: '2001다46730', decidedDate: '2003. 6. 13. 선고', court: '대법원', summary: '선택형 요지' }]),
  q('o2', 7, [{ caseNumber: '95다8713', decidedDate: '1995.04.25.', summary: '2자리 연도 판례 요지' }]),
  q('o3', 9, [{ caseNumber: '2010다1', summary: '선택형에만 있는 판례' }]),
]
const problem = (id: string, cases: string[], extra: object = {}) => ({ id, kind: '변시', exam: 11, qno: '제2문의 1', sub: '문1', points: 20, cases, ...extra })
const index = {
  schema: 1,
  cards: [{
    id: '1a-1', subject: '민법', category: '민법총칙', chapter: '법인', order: [0, 0], title: '법인·비법인사단', pages: '',
    cases: ['2001다46730', '2002다64780', '1995다8713'], // 카드 단위 cases 는 쓰지 않는다
    problems: [
      problem('1a-1#1', ['2001다46730', '2002다64780', '2002다64780']), // 같은 문항이 같은 판례를 두 번 → 1건
      problem('1a-1#2', ['1995다8713'], { kind: '모의', exam: '24.6', qno: '제2문의 2' }), // 4자리 표기 (선택형은 2자리)
      problem('1a-1#3', ['2001다46730'], { stubFor: '4-2#3' }), // stub 은 건너뛴다
    ],
  }],
} as unknown as CaseIndex

goldenSame(objective, 'fixture')
const u = buildUnifiedCaseDigest(objective, index)
const byKey = new Map(u.groups.map((g) => [g.key, g]))
// 선택형 그룹은 순서·기존 필드 그대로, 사례형 전용은 뒤에 붙는다
assert.deepEqual(u.groups.map((g) => g.key), ['2001다46730', '1995다8713', '2010다1', '2002다64780'])
assert.equal(u.totalGroups, 4)
assert.equal(u.questionsWithCases, 3, '선택형 문제 수는 그대로')

// 합치기: 선택형+사례형 → 그룹 1개, 선고일·법원·요지는 선택형 값
const merged = byKey.get('2001다46730')!
assert.deepEqual(merged.counts, { objective: 1, caseStudy: 1, record: 0, total: 2 }, 'stub 문항은 세지 않는다')
assert.equal(merged.count, 1, '기존 count 는 선택형 값')
assert.equal(merged.decidedDate, '2003. 6. 13. 선고')
assert.equal(merged.year, 2003)
assert.equal(merged.court, '대법원')
assert.equal(merged.summary, '선택형 요지')
assert.equal(merged.hasSummary, true)
assert.deepEqual(merged.sources.map((s) => s.kind), ['objective', 'caseStudy'])
const cs = merged.sources[1]
assert.ok(cs.kind === 'caseStudy')
if (cs.kind === 'caseStudy') {
  assert.deepEqual(
    { cardId: cs.cardId, problemId: cs.problemId, cardTitle: cs.cardTitle, problemLabel: cs.problemLabel, subject: cs.subject, examType: cs.examType, year: cs.year },
    { cardId: '1a-1', problemId: '1a-1#1', cardTitle: '법인·비법인사단', problemLabel: '변시 11회 제2문의 1 문1', subject: '민법', examType: '변시', year: 2022 }
  )
}

// 2자리(선택형 95다8713) / 4자리(사례형 1995다8713) → 한 그룹, 표기는 선택형 것
const twoDigit = byKey.get('1995다8713')!
assert.deepEqual(twoDigit.counts, { objective: 1, caseStudy: 1, record: 0, total: 2 })
assert.equal(twoDigit.caseNumber, '95다8713')
const mock = twoDigit.sources.find((s) => s.kind === 'caseStudy')
assert.ok(mock && mock.kind === 'caseStudy' && mock.problemLabel === '모의 24.6 제2문의 2 문1' && mock.year === 2024)

// 사례형 전용 → 선고일 미상(year null), 요지 없음, 선택형 필드 비어 있음, 같은 문항 2번 인용은 1건
const only = byKey.get('2002다64780')!
assert.equal(only.year, null)
assert.equal(only.decidedDate, undefined)
assert.equal(only.court, undefined)
assert.equal(only.summary, '')
assert.equal(only.hasSummary, false)
assert.equal(only.count, 0)
assert.deepEqual(only.questions, [])
assert.deepEqual(only.subjects, [])
assert.deepEqual(only.counts, { objective: 0, caseStudy: 1, record: 0, total: 1 })
assert.equal(only.caseNumber, '2002다64780')
assert.deepEqual(only.sources.map((s) => s.kind), ['caseStudy'])

// 선택형에만 있는 판례는 그대로
assert.deepEqual(byKey.get('2010다1')!.counts, { objective: 1, caseStudy: 0, record: 0, total: 1 })

// v1 색인(문항 cases 없음)은 빈 색인과 같다
const v1 = { schema: 1, cards: [{ ...index.cards[0], problems: index.cards[0].problems.map(({ cases: _c, ...p }) => p) }] } as unknown as CaseIndex
assert.equal(full(buildUnifiedCaseDigest(objective, v1)), full(buildCaseDigest(objective)), 'v1 색인은 아무것도 더하지 않는다')

console.log('통과: 골든(색인 없음·빈 색인·v1 색인 = buildCaseDigest), 합치기, 2자리/4자리, 사례형 전용, 중복 인용, stub 제외')

// ── 기록형 카드: 판례 탭에 합쳐지고, 과목 이름은 그대로, undefined 없음 ──
const recordIndex = {
  schema: 1,
  cards: [
    ...index.cards,
    {
      id: '기록-공법', subject: '공법 기록형', category: '기록형', chapter: '', order: [0, 0], title: '공법 기록형', pages: '', cases: [],
      problems: [
        { id: '기록-공법#변시14', kind: '변시', exam: 14, qno: '기록형', cases: ['2001다46730', '2020두1'] },
        { id: '기록-공법#모의24.6', kind: '모의', exam: '24.6', qno: '기록형', cases: ['2020두1'] },
      ],
    },
  ],
} as unknown as CaseIndex
assert.equal(isRecordCard(recordIndex.cards[1]), true)
assert.equal(isRecordCard(recordIndex.cards[0]), false)
const ru = buildUnifiedCaseDigest(objective, recordIndex)
const rKey = new Map(ru.groups.map((g) => [g.key, g]))
assert.deepEqual(rKey.get('2001다46730')!.counts, { objective: 1, caseStudy: 1, record: 1, total: 3 }, '기록형 인용이 선택형 판례에 합쳐진다 — 사례형과 따로 센다')
assert.deepEqual(rKey.get('2020두1')!.counts, { objective: 0, caseStudy: 0, record: 2, total: 2 }, '기록형 전용 판례')
const recSources = ru.groups.flatMap((g) => g.sources).filter((s) => s.kind === 'caseStudy' && s.cardId === '기록-공법')
assert.deepEqual(
  recSources.map((s) => s.kind === 'caseStudy' && s.problemLabel).sort(),
  ['모의 24.6 기록형', '변시 14회 기록형', '변시 14회 기록형']
)
// 과목 칩(cases-tab availableSubjects 와 같은 계산): 기록형 이름이 그대로, undefined 없음
const chips = Array.from(new Set(ru.groups.flatMap((g) => [...g.subjects, ...g.sources.flatMap((s) => (s.kind === 'caseStudy' ? [caseStudySubjectLabel(s.subject)] : []))])))
assert.ok(chips.includes('공법 기록형'))
assert.ok(chips.every((s) => typeof s === 'string' && s !== 'undefined'), JSON.stringify(chips))
assert.equal(caseStudySubjectLabel('민소'), '민사소송법')
// 기록형 과목으로 거르면 기록형 판례만, 단원이 골라져 있어도 예외 없이 동작한다
assert.deepEqual(filterCases(ru.groups, { subjects: ['공법 기록형'], origin: 'all' }).map((g) => g.key).sort(), ['2001다46730', '2020두1'])
assert.deepEqual(filterCases(ru.groups, { subjects: ['공법 기록형'], units: ['채권총론'], origin: 'all' }).map((g) => g.key).sort(), ['2001다46730', '2020두1'])
assert.deepEqual(selectedUnitsOf('공법 기록형', ['채권총론']), [])
assert.deepEqual(mergeUnitSelection('공법 기록형', ['채권총론'], ['x']), ['채권총론'])
// 출처 구분: 기록형 출처에만 record 표시, 사례형 출처 모양은 그대로
assert.ok(recSources.every((s) => s.kind === 'caseStudy' && s.record === true))
assert.ok(ru.groups.flatMap((g) => g.sources).every((s) => s.kind !== 'caseStudy' || s.cardId === '기록-공법' || !('record' in s)))
// 1) 기록형 전용 판례는 'record' 에서만 잡힌다
const keysIn = (o: CaseOrigin) => filterCases(ru.groups, { origin: o }).map((g) => g.key).sort()
assert.ok(inOrigin(rKey.get('2020두1')!, 'record') && !inOrigin(rKey.get('2020두1')!, 'caseStudy'))
assert.ok(keysIn('record').includes('2020두1') && !keysIn('caseStudy').includes('2020두1'))
assert.deepEqual(keysIn('record'), ['2001다46730', '2020두1'])
assert.deepEqual(filterCases(ru.groups, { subjects: ['공법 기록형'], origin: 'caseStudy' }), [], '사례형 칩에서는 기록형 과목으로 걸리지 않는다')
// 2) 사례형 문항 수에 기록형이 들지 않는다 (1a-1#1·#2 = 2), 기록형 시험 수는 따로 (2)
assert.equal(caseStudyProblemCount(ru.groups), 2)
assert.equal(caseStudyProblemCount(ru.groups), caseStudyProblemCount(u.groups), '기록형 카드를 더해도 사례형 문항 수는 그대로')
assert.equal(recordProblemCount(ru.groups), 2)
assert.equal(recordProblemCount(u.groups), 0)
// 3) 사례형·기록형에 모두 나온 판례(2001다46730): 'all'·'caseStudy'·'record' 각각 판례 1건
for (const o of ['all', 'caseStudy', 'record'] as CaseOrigin[]) {
  assert.equal(keysIn(o).filter((k) => k === '2001다46730').length, 1, o)
}
const both = rKey.get('2001다46730')!
assert.deepEqual([originCount(both, 'all'), originCount(both, 'objective'), originCount(both, 'caseStudy'), originCount(both, 'record')], [3, 1, 1, 1])
console.log('통과: 기록형 카드 — 합치기, 문항 라벨, 과목 칩 이름, 기록형 과목 필터·단원 없음, 출처 구분(record), 사례형 문항 수에서 제외')

// ── 기록형 판례 단원(lib/record/caseUnits.ts): 선택형에 없는 판례도 판례 하나하나의 단원으로 걸린다 ──
{
  const known = new Set(Object.values(SUBJECT_UNITS).flat())
  for (const [key, us] of Object.entries(RECORD_CASE_UNITS)) {
    assert.equal(normalizeCaseNumber(key), key, `${key}: 키가 normalizeCaseNumber 결과와 다르다`)
    assert.ok(us.length > 0 && us.length <= 3, `${key}: 판례 하나의 단원은 1~3개`)
    for (const u of us) assert.ok(known.has(u), `${key}: 커리큘럼에 없는 단원 "${u}"`)
  }
  // 한 카드에 인용된 판례라도 판례마다 단원이 따로 붙는다
  assert.deepEqual(RECORD_CASE_UNITS['1996다23207'], ['채권총론'])
  assert.deepEqual(RECORD_CASE_UNITS['2000다19373'], ['강제집행'])
  const unitIndex = {
    schema: 1,
    cards: [
      {
        id: '민사-변시-10-4', subject: '민사', category: '기록형', chapter: '', order: [0, 0], title: '4. 사해행위취소', pages: '', cases: [],
        problems: [{ id: '민사-변시-10-4', kind: '변시', exam: 10, qno: '4. 사해행위취소', sub: '', points: 0, cases: ['1996다23207', '2000다19373', '2099다1'] }],
      },
    ],
  } as unknown as CaseIndex
  const ud = buildUnifiedCaseDigest([], unitIndex)
  const keysU = (units: string[], subjects: string[] = []) =>
    filterCases(ud.groups, { years: null, subjects, units, origin: 'record' }).map((g) => g.key).sort()
  assert.deepEqual(keysU([]), ['1996다23207', '2000다19373', '2099다1'], '단원 안 고르면 그대로')
  assert.deepEqual(keysU(['채권총론']), ['1996다23207'], '같은 카드여도 채권총론 판례만')
  assert.deepEqual(keysU(['강제집행']), ['2000다19373'], '같은 카드여도 강제집행 판례만')
  assert.deepEqual(keysU(['채권총론'], ['민법']), ['1996다23207'], '과목 칩(민법)과 함께 골라도 같다')
  assert.deepEqual(keysU(['물권법']), [], '붙은 단원이 아니면 빠진다 — 단원을 모르는 판례(2099다1)도 빠진다')
  assert.deepEqual(keysU(['범죄론']), ['1996다23207', '2000다19373', '2099다1'], '민사 판례는 형법 단원 선택에 영향 없음')
  // 과목 칩만 골라도(단원 없이) 기록형 판례가 그 판례의 단원이 속한 과목으로 걸린다 — 기록형 과목 이름('민사')이 아니어도
  assert.deepEqual(keysU([], ['민법']), ['1996다23207'], '민법 칩 → 단원이 채권총론인 판례')
  assert.deepEqual(keysU([], ['민사소송법']), ['2000다19373'], '민사소송법 칩 → 단원이 강제집행인 판례')
  assert.deepEqual(keysU([], ['형법']), [], '형법 칩 → 민사 판례는 안 걸린다')
  assert.deepEqual(keysU([], ['민사']), ['1996다23207', '2000다19373', '2099다1'], '기록형 과목 이름으로는 예전처럼 걸린다')
  const gOf = (k: string) => ud.groups.find((g) => g.key === k)!
  assert.deepEqual(subjectsOfCase(gOf('1996다23207'), 'record'), ['민법'])
  assert.deepEqual(subjectsOfCase(gOf('2000다19373'), 'record'), ['민사소송법'])
  assert.deepEqual(subjectsOfCase(gOf('2099다1'), 'record'), [], '단원을 못 붙인 기록형 전용 판례는 과목을 못 정한다')
  assert.deepEqual(subjectsOfCase(gOf('1996다23207'), 'objective'), [], '선택형 칩에서는 기록형 출처의 과목을 더하지 않는다')
  const src = ud.groups.find((g) => g.key === '1996다23207')!.sources[0]
  assert.deepEqual(src.kind === 'caseStudy' ? src.units : null, ['채권총론'], '출처에 판례의 단원이 실린다')
}
console.log('통과: 기록형 판례 단원 — 표가 커리큘럼과 맞음, 판례마다 따로 걸림(같은 카드여도), 선택형에 없는 판례도 걸림')

// ── 실데이터 통계 (환경 변수가 있을 때만) ───────────────────────────
const objDir = process.env.LAWPASS_OBJECTIVE_DIR
const caseDir = process.env.LAWPASS_CASE_DIR
if (!objDir || !caseDir) {
  console.log('실데이터 통계: 건너뜀 (LAWPASS_OBJECTIVE_DIR·LAWPASS_CASE_DIR 미설정)')
} else {
  const read = (f: string) => JSON.parse(fs.readFileSync(f, 'utf8'))
  const qs: Question[] = []
  for (const f of fs.readdirSync(objDir).filter((f) => f.endsWith('.json')).sort()) {
    const list = read(path.join(objDir, f))
    if (Array.isArray(list)) for (const x of list) if (x && typeof x === 'object' && 'cases' in x) qs.push({ ...x, id: `${f}:${x.id}` })
  }
  goldenSame(qs, '실데이터')
  const idx = read(path.join(caseDir, '_index.json')) as CaseIndex
  let rebuilt = 0
  for (const c of idx.cards) {
    for (const p of c.problems) {
      if (p.cases?.length || p.stubFor) continue
      const cp = read(path.join(caseDir, `${c.id}.json`)).problems.find((x: { id: string }) => x.id === p.id)
      const html = (cp?.answer?.blocks ?? []).map((b: { html: string }) => b.html).join(' ')
      const marks = [...html.matchAll(/<mark class="case">(.*?)<\/mark>/g)].map((m) => m[1])
      if (marks.length) { p.cases = marks; rebuilt++ }
    }
  }
  const base = buildCaseDigest(qs)
  const uni = buildUnifiedCaseDigest(qs, idx)
  const csGroups = uni.groups.filter((g) => g.counts.caseStudy + g.counts.record > 0)
  const overlap = csGroups.filter((g) => g.counts.objective > 0).length
  const onlyCs = csGroups.length - overlap
  const csRefs = uni.groups.reduce((n, g) => n + g.counts.caseStudy + g.counts.record, 0)
  console.log(`실데이터 통계${rebuilt ? ` (색인 v1 → 문항 ${rebuilt}개의 cases 를 카드 답안 mark.case 로 재현)` : ''}`)
  console.log(`  선택형: 문제 ${qs.length}개 · 판례 그룹 ${base.totalGroups}개`)
  console.log(`  사례형: 문항 단위 인용 ${csRefs}건 · 판례 ${csGroups.length}종 (선택형과 겹침 ${overlap}종 / 사례형 전용 ${onlyCs}종)`)
  console.log(`  통합: 판례 그룹 ${base.totalGroups} → ${uni.totalGroups}개 (+${uni.totalGroups - base.totalGroups}) · 선택형 그룹 기존 필드 동일`)
  assert.equal(uni.totalGroups, base.totalGroups + onlyCs)
  assert.equal(legacy({ ...uni, groups: uni.groups.slice(0, base.totalGroups), totalGroups: base.totalGroups }), legacy(base), '통합 후에도 선택형 그룹 기존 필드 동일')
}

// ── 다른 요약 목록: 대표를 뺀 요약을 문구별로 모아 인용한 문제를 붙인다 ──
{
  const mk = (id: string, no: number, summary: string) =>
    ({ id, no, subject: '행정법', examType: '변호사시험', year: 2023, cases: [{ caseNumber: '2017두38874', summary }] }) as unknown as Question
  const qs = [mk('a', 1, '입국금지결정은 처분이 아니다. 길게 쓴 대표 요약이다'), mk('b', 2, '사증발급 거부처분은 사전통지 대상이 아니다'), mk('c', 3, '사증발급 거부처분은 사전통지 대상이 아니다'), mk('d', 4, '재량권 불행사는 위법하다')]
  const g = buildUnifiedCaseDigest(qs).groups[0]
  assert.equal(g.summary, '입국금지결정은 처분이 아니다. 길게 쓴 대표 요약이다')
  assert.equal(g.otherSummaries, 2)
  assert.deepEqual(g.otherSummaryList.map((o) => [o.text, o.questions.map((q) => q.id)]), [
    ['사증발급 거부처분은 사전통지 대상이 아니다', ['b', 'c']],
    ['재량권 불행사는 위법하다', ['d']],
  ])
  console.log('ok   otherSummaryList')
}

// ── 고른 칩에 드는 요약 강조: questionMatcher 와 summaryQuestions ──
{
  const mk = (id: string, no: number, subject: string, year: number, summary: string) =>
    ({ id, no, subject, examType: '변호사시험', year, cases: [{ caseNumber: '2017두38874', summary }] }) as unknown as Question
  const qs = [mk('a', 1, '행정법', 2023, '대표 요약이 가장 길게 적혀 있다 입국금지'), mk('b', 2, '헌법', 2022, '사증발급 거부'), mk('c', 3, '행정법', 2021, '사증발급 거부')]
  const g = buildUnifiedCaseDigest(qs).groups[0]
  assert.deepEqual(g.summaryQuestions.map((q) => q.id), ['a'])
  const only헌법 = questionMatcher({ subjects: ['헌법'] })
  assert.equal(g.summaryQuestions.some(only헌법), false)
  assert.equal(g.otherSummaryList[0].questions.some(only헌법), true)
  assert.equal(questionMatcher({})(qs[0]), true)
  assert.equal(questionMatcher({ examYears: ['2021'] })(qs[2]), true)
  assert.equal(questionMatcher({ examYears: ['2021'] })(qs[0]), false)
  console.log('ok   questionMatcher·summaryQuestions')
}

// ── 같은 뜻 요약 묶음(CASE_SUMMARY_CLUSTERS): 묶음의 문구들은 한 줄로 합쳐지고 문제들도 합쳐진다 ──
{
  const key = Object.keys(CASE_SUMMARY_CLUSTERS).find((k) => CASE_SUMMARY_CLUSTERS[k][0].length >= 3)!
  assert.ok(key, '묶음 표에 3개 이상 묶인 판례가 있어야 한다')
  assert.equal(normalizeCaseNumber(key), key, '표의 키는 정규화된 판례 키다')
  const [rep, m1, m2] = CASE_SUMMARY_CLUSTERS[key][0]
  const mk = (id: string, no: number, summary: string) =>
    ({ id, no, subject: '민법', examType: '변호사시험', year: 2023, cases: [{ caseNumber: key, summary }] }) as unknown as Question
  const g = buildUnifiedCaseDigest([mk('a', 1, m1), mk('b', 2, m2), mk('c', 3, rep), mk('d', 4, '표에 없는 전혀 다른 요약 문구')]).groups[0]
  assert.equal(g.otherSummaries, 1, '같은 묶음 3개 + 표에 없는 1개 → 2줄')
  const longest = [m1, m2, rep].reduce((a, b) => (b.length > a.length ? b : a))
  assert.equal(g.summary, longest, '첫 줄은 묶음 안에서 가장 긴 문구 그대로')
  assert.deepEqual(g.summaryQuestions.map((q) => q.id).sort(), ['a', 'b', 'c'], '묶인 문제들이 합쳐진다')
  assert.deepEqual(g.otherSummaryList.map((o) => o.text), ['표에 없는 전혀 다른 요약 문구'])
  // 표에 없는 글자는 묶이지 않는다
  const g2 = buildUnifiedCaseDigest([mk('a', 1, m1), mk('b', 2, m1 + ' ')]).groups[0]
  assert.equal(g2.otherSummaries, 0, '공백만 다른 같은 문구는 하나')
  console.log('ok   CASE_SUMMARY_CLUSTERS')
}

// ── 칩을 고르면 출제 횟수도 그 조건에 드는 것만 센다: withFilteredCounts ──
{
  const key = '2020다1'
  const mk = (id: string, no: number, subject: string, year: number) =>
    ({ id, no, subject, examType: '변호사시험', year, cases: [{ caseNumber: key, summary: '요약 ' + id }] }) as unknown as Question
  const groups = buildUnifiedCaseDigest([mk('a', 1, '민법', 2021), mk('b', 2, '민법', 2022), mk('c', 3, '헌법', 2022)]).groups
  assert.equal(withFilteredCounts(groups, {}), groups, '칩을 안 골랐으면 그대로')
  const f = withFilteredCounts(groups, { examYears: ['2022'] })[0]
  assert.deepEqual([f.counts.objective, f.count, f.counts.total], [2, 2, 2])
  const f2 = withFilteredCounts(groups, { subjects: ['민법'], examYears: ['2022'] })[0]
  assert.deepEqual([f2.counts.objective, f2.count], [1, 1])
  assert.equal(f2.questions.length, 3, 'questions 는 그대로')
  assert.equal(groups[0].counts.objective, 3, '원본은 바뀌지 않는다')
  console.log('ok   withFilteredCounts')
}
