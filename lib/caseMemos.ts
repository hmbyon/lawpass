import type { AppMode } from './appMode'

/**
 * 판례 카드별 내 메모(키워드 한 줄 등). 판례 하나는 즐겨찾기·체크와 같이 정규화한 사건번호(CaseGroup.key)로 가리킨다.
 * 한 사람의 메모가 많지 않아 문서 하나(users/{uid}/{mode}/caseMemos)에 {키: 메모}로 모아 두고, 이 기기(localStorage)에도 같이 둔다.
 * 지운 메모는 text 를 빈 문자열로 남겨(updatedAt 이 있는 채로) 다른 기기에서 옛 메모가 되살아나지 않게 한다.
 */
export interface CaseMemo {
  text: string
  updatedAt: number
}
export type CaseMemoMap = Record<string, CaseMemo>

const STORAGE_PREFIX = 'lawpass_case_memos_'

function storageKey(uid: string | null, mode: AppMode): string {
  return `${STORAGE_PREFIX}${uid ?? 'guest'}_${mode}`
}

export function readLocalCaseMemos(uid: string | null, mode: AppMode): CaseMemoMap {
  if (typeof window === 'undefined') return {}
  try {
    const raw = localStorage.getItem(storageKey(uid, mode))
    const parsed = raw ? JSON.parse(raw) : {}
    return sanitizeCaseMemos(parsed)
  } catch {
    return {}
  }
}

export function writeLocalCaseMemos(uid: string | null, mode: AppMode, memos: CaseMemoMap) {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(storageKey(uid, mode), JSON.stringify(memos))
  } catch {
    // 저장 실패(용량 초과 등)는 조용히 무시한다 — 원격 저장은 따로 한다
  }
}

/** 저장소·원격에서 읽은 값을 믿지 않고 걸러 낸다 */
export function sanitizeCaseMemos(value: unknown): CaseMemoMap {
  const out: CaseMemoMap = {}
  if (!value || typeof value !== 'object') return out
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
    const m = v as Partial<CaseMemo> | null
    if (m && typeof m.text === 'string' && typeof m.updatedAt === 'number') out[key] = { text: m.text, updatedAt: m.updatedAt }
  }
  return out
}

/**
 * 이 기기와 원격을 합친다. 판례마다 updatedAt 이 큰 쪽을 남긴다.
 * fromRemote: 원격이 더 새것이라 이 기기에 반영된 것이 있는지, toRemote: 이 기기가 더 새것이라 올릴 것이 있는지
 */
export function mergeCaseMemos(
  local: CaseMemoMap,
  remote: CaseMemoMap | null
): { merged: CaseMemoMap; fromRemote: boolean; toRemote: boolean } {
  const merged: CaseMemoMap = { ...local }
  let fromRemote = false
  let toRemote = remote === null && Object.keys(local).length > 0
  for (const [key, r] of Object.entries(remote ?? {})) {
    const mine = merged[key]
    if (!mine || r.updatedAt > mine.updatedAt) {
      merged[key] = r
      fromRemote = true
    }
  }
  for (const [key, m] of Object.entries(local)) {
    const r = remote?.[key]
    if (remote && (!r || m.updatedAt > r.updatedAt)) toRemote = true
  }
  return { merged, fromRemote, toRemote }
}

/** 화면에 보일 메모. 지워진(빈) 메모는 없는 것으로 본다 */
export function memoText(memos: CaseMemoMap, key: string): string {
  return memos[key]?.text.trim() ? memos[key].text : ''
}
