import type { Question } from './types'
import { orderAsPaper } from './questionSource'

/**
 * 합계가 total 이 되도록 sizes 에 비례해서 나눈다. 각 몫은 자기 크기를 넘지 않고,
 * 합이 모자라면(sizes 합 < total) 가진 만큼만 나눈다. 최대잔여법 — 소수점 이하가 큰 쪽부터 1씩 더 준다.
 */
function allocate(sizes: number[], total: number, rng: () => number): number[] {
  const alloc = sizes.map(() => 0)
  let left = Math.min(total, sizes.reduce((a, b) => a + b, 0))
  while (left > 0) {
    const open = sizes.map((s, i) => i).filter((i) => alloc[i] < sizes[i])
    if (open.length === 0) break
    const weight = open.reduce((a, i) => a + sizes[i], 0)
    const shares = open.map((i) => ({ i, exact: (left * sizes[i]) / weight }))
    let given = 0
    for (const sh of shares) {
      const g = Math.min(Math.floor(sh.exact), sizes[sh.i] - alloc[sh.i])
      alloc[sh.i] += g
      given += g
    }
    if (given === 0) {
      // 몫이 전부 1 미만 — 소수점이 큰 쪽(같으면 무작위)에 하나만 준다
      shares.sort((a, b) => b.exact - Math.floor(b.exact) - (a.exact - Math.floor(a.exact)) || rng() - 0.5)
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
 * pool 에서 n 문제를 뽑아 시험지 한 부로 구성한다. 과목별 문항 수와 과목 안의 단원별 문항 수를
 * pool 의 분포에 비례해서 정한다 — 고른 회차의 문제만 pool 에 들어 있으므로 그 회차들의 실제 출제 비율이 된다.
 * 뽑는 문제는 칸(과목·단원)마다 무작위. pool 이 n 이하면 전부 쓴다. 순서는 orderAsPaper 를 따른다
 */
export function composePaper(pool: Question[], n: number, rng: () => number = Math.random): Question[] {
  if (pool.length <= n) return orderAsPaper(pool, rng)
  const subjects = [...groupBy(pool, (q) => q.subject).values()]
  const subjectQuota = allocate(subjects.map((g) => g.length), n, rng)
  const picked: Question[] = []
  subjects.forEach((qs, si) => {
    const units = [...groupBy(qs, (q) => q.unit ?? '').values()]
    const unitQuota = allocate(units.map((g) => g.length), subjectQuota[si], rng)
    units.forEach((uq, ui) => picked.push(...shuffle(uq, rng).slice(0, unitQuota[ui])))
  })
  return orderAsPaper(picked, rng)
}
