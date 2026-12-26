import { useEffect, useState } from 'react'
import { auth } from '@/lib/firebase'
import { getAppMode } from '@/lib/appMode'
import type { Highlight } from '@/lib/highlights'
import { fetchCaseHighlights, saveCaseHighlights, type CaseHighlightRecord } from '@/lib/firebaseServices/caseHighlights'

function readLocal(key: string): CaseHighlightRecord | null {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as CaseHighlightRecord) : null
  } catch {
    return null
  }
}
/**
 * 이 기기에 저장된 표시만 읽는다(서버 조회 없음) — 접힌 카드가 요지에 친 표시를 읽기 전용으로 그릴 때 쓴다.
 * 카드가 수백 개 보이는 목록에서 카드마다 서버를 부르지 않게 하려고 훅(useSavedHighlights)과 따로 뒀다
 */
export function readSavedHighlights(prefix: string, id: string): Highlight[] {
  const uid = auth.currentUser?.uid ?? null
  return readLocal(`${prefix}_${uid ?? 'guest'}_${getAppMode()}_${id}`)?.highlights ?? []
}
function writeLocal(key: string, record: CaseHighlightRecord) {
  try {
    localStorage.setItem(key, JSON.stringify(record))
  } catch {
    // 저장소가 막혀도 원격 저장은 한다
  }
}

/**
 * HighlightEditor 에 넘길 load/save — 사례형 문제 본문(CaseQuestionText)과 같은 저장 방식.
 * 표시는 이 기기(localStorage `{prefix}_{uid}_{mode}_{id}`)에 먼저 쓰고 Firestore(caseHighlights/{docId})에 올린다.
 * 열 때 원격이 더 새것이면 받아 오고(version 이 바뀐다 — HighlightEditor 의 key 에 넣어 다시 읽게 한다),
 * 이 기기 쪽이 더 새것이면 올리지 못했던 표시를 다시 올린다.
 * prefix 는 다른 화면의 키(lawpass_casehl_·lawpass_highlights_)와 겹치지 않는 이름을 쓴다
 */
export function useSavedHighlights(prefix: string, id: string, docId: string) {
  const mode = getAppMode()
  const uid = auth.currentUser?.uid ?? null
  const key = `${prefix}_${uid ?? 'guest'}_${mode}_${id}`
  const [version, setVersion] = useState(0)

  useEffect(() => {
    if (!uid) return
    let alive = true
    fetchCaseHighlights(uid, mode, docId)
      .then((remote) => {
        if (!alive) return
        const local = readLocal(key)
        if (remote && (!local || remote.updatedAt > local.updatedAt)) {
          writeLocal(key, remote)
          setVersion((v) => v + 1)
        } else if (local && (!remote || local.updatedAt > remote.updatedAt)) {
          saveCaseHighlights(uid, mode, docId, local).catch(() => {})
        }
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [uid, mode, docId, key])

  const load = () => readLocal(key)?.highlights ?? []
  const save = (highlights: Highlight[]) => {
    const record: CaseHighlightRecord = { ...readLocal(key), highlights, updatedAt: Date.now() }
    writeLocal(key, record)
    if (uid) saveCaseHighlights(uid, mode, docId, record).catch(() => {})
  }
  return { version, load, save }
}
