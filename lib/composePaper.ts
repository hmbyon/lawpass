import type { Question } from './types'
import { orderAsPaper } from './questionSource'

/**
 * 합계가 total 이 되도록 weights 에 비례해서 나눈다. 각 몫은 caps(가진 문제 수)를 넘지 않고,
 * 가진 문제가 모자라면 가진 만큼만 나눈다. 최대잔여법 — 소수점 이하가 큰 쪽부터 1씩 더 준다.
 * 열려 있는(아직 더 받을 수 있는) 칸의 가중치가 전부 0이면 가진 문제 수를 가중치로 쓴다
 */
function allocate(caps: number[], weights: number[], total: number, rng: () => number): number[] {
  const alloc = caps.map(() => 0)
  let left = Math.min(total, caps.reduce((a, b) => a + b, 0))
  while (left > 0) {
    const open = caps.map((_, i) => i).filter((i) => alloc[i] < caps[i])
    if (open.length === 0) break
    let w = open.map((i) => weights[i])
    if (w.reduce((a, b) => a + b, 0) === 0) w = open.map((i) => caps[i])
    const wsum = w.reduce((a, b) => a + b, 0)
    const shares = open.map((i, k) => ({ i, exact: (left * w[k]) / wsum }))
    let given = 0
    for (const sh of shares) {
      const g = Math.min(Math.floor(sh.exact), caps[sh.i] - alloc[sh.i])
      alloc[sh.i] += g
      given += g
    }
    if (given === 0) {
      // 몫이 전부 1 미만 — 소수점이 큰 쪽(같으면 무작위)에 하나만 준다
      shares.sort((x, y) => y.exact - Math.floor(y.exact) - (x.exact - Math.floor(x.exact)) || rng() - 0.5)
      alloc[shares[0].i] += 1
      given = 1
    }
    left -= given
  }
  return alloc
}

function shuffle<T>(arr: T[], rng: () => number): T[] {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

function groupBy<T>(list: T[], key: (t: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>()
  for (const t of list) {
    const k = key(t)
    const g = m.get(k)
    if (g) g.push(t)
    else m.set(k, [t])
  }
  return m
}

/**
 * pool 에서 n 문제를 뽑아 시험지 한 부로 구성한다. 과목별 문항 수와 과목 안의 단원별 문항 수를 비율로 정한다.
 *
 * 비율의 기준은 두 가지다.
 * - pool 이 변호사시험 문제만이면 pool 자체의 분포 — 고른 회차들의 실제 출제 비율이다
 * - 모의고사가 섞여 있으면 reference(변호사시험 전 회차) 분포. 모의고사는 단원 쏠림이 변시와 달라
 *   (예: 물권이 변시 평균 10문제인데 모의고사 분포를 따르면 14문제) 실제 시험 비율을 기준으로 삼는다
 *
 * 뽑는 문제는 칸(과목·단원)마다 무작위. pool 이 n 이하면 전부 쓴다. 순서는 orderAsPaper 를 따른다
 */
export function composePaper(
  pool: Question[],
  n: number,
  rng: () => number = Math.random,
  reference: Question[] = [],
): Question[] {
  if (pool.length <= n) return orderAsPaper(pool, rng)
  const useReference = reference.length > 0 && pool.some((q) => q.examType !== '변호사시험')
  const refSubject = new Map<string, number>()
  const refUnit = new Map<string, number>()
  if (useReference) {
    for (const q of reference) {
      refSubject.set(q.subject, (refSubject.get(q.subject) ?? 0) + 1)
      const k = `${q.subject}/${q.unit ?? ''}`
      refUnit.set(k, (refUnit.get(k) ?? 0) + 1)
    }
  }
  const subjects = [...groupBy(pool, (q) => q.subject).entries()]
  const subjectQuota = allocate(
    subjects.map(([, g]) => g.length),
    subjects.map(([subject, g]) => (useReference ? (refSubject.get(subject) ?? 0) : g.length)),
    n,
    rng,
  )
  const picked: Question[] = []
  subjects.forEach(([subject, qs], si) => {
    const units = [...groupBy(qs, (q) => q.unit ?? '').entries()]
    const unitQuota = allocate(
      units.map(([, g]) => g.length),
      units.map(([unit, g]) => (useReference ? (refUnit.get(`${subject}/${unit}`) ?? 0) : g.length)),
      subjectQuota[si],
      rng,
    )
    units.forEach(([, uq], ui) => picked.push(...shuffle(uq, rng).slice(0, unitQuota[ui])))
  })
  return orderAsPaper(picked, rng)
}
