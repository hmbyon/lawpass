/**
 * 선지·보기 메모의 기기 간 합치기. 문제 id · 라벨마다 나중에 고친 쪽을 남긴다.
 * 빈 text 는 '지웠음' 표시다. 저장 시각이 없는 옛 메모는 0 으로 본다
 */
export interface ChoiceMemoEntry {
  text: string
  updatedAt: number
}

export interface ChoiceMemoRecord {
  id: string
  memos: Record<string, ChoiceMemoEntry>
}

const same = (a: ChoiceMemoEntry, b: ChoiceMemoEntry) => a.text === b.text && a.updatedAt === b.updatedAt

function pick(a: ChoiceMemoEntry, b: ChoiceMemoEntry, now: number): ChoiceMemoEntry {
  if (a.updatedAt !== b.updatedAt) return a.updatedAt > b.updatedAt ? a : b
  if (a.text === b.text) return a
  // 시각으로 가릴 수 없으면(두 기기의 옛 메모) 어느 쪽도 버리지 않고 이어 붙인다
  if (a.text.includes(b.text)) return { text: a.text, updatedAt: now }
  if (b.text.includes(a.text)) return { text: b.text, updatedAt: now }
  return { text: `${b.text}\n\n${a.text}`, updatedAt: now }
}

/** fromRemote: 로컬에 반영할 것, toRemote: 원격에 올릴 것이 있는지 */
export function mergeChoiceMemos(
  local: ChoiceMemoRecord[],
  remote: ChoiceMemoRecord[] | null,
  now: number = Date.now()
): { merged: ChoiceMemoRecord[]; fromRemote: ChoiceMemoRecord[]; toRemote: boolean } {
  const byId = new Map<string, Record<string, ChoiceMemoEntry>>(local.map((r) => [r.id, { ...r.memos }]))
  const remoteById = new Map((remote ?? []).map((r) => [r.id, r.memos ?? {}]))
  const fromRemote: ChoiceMemoRecord[] = []

  for (const [id, memos] of remoteById) {
    const mine = byId.get(id) ?? {}
    const changed: Record<string, ChoiceMemoEntry> = {}
    for (const [label, theirs] of Object.entries(memos)) {
      const next = mine[label] ? pick(mine[label], theirs, now) : theirs
      if (!mine[label] || !same(next, mine[label])) changed[label] = next
      mine[label] = next
    }
    byId.set(id, mine)
    if (Object.keys(changed).length > 0) fromRemote.push({ id, memos: changed })
  }

  const merged = [...byId].map(([id, memos]) => ({ id, memos }))
  const toRemote =
    remote === null ||
    merged.some((r) =>
      Object.entries(r.memos).some(([label, e]) => {
        const theirs = remoteById.get(r.id)?.[label]
        return !theirs || !same(e, theirs)
      })
    )
  return { merged, fromRemote, toRemote }
}
