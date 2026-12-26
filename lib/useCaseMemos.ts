import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { onAuthStateChanged } from 'firebase/auth'
import { auth } from '@/lib/firebase'
import { getAppMode } from '@/lib/appMode'
import { fetchCaseMemos, saveCaseMemos } from '@/lib/firebaseServices/caseMemos'
import { mergeCaseMemos, readLocalCaseMemos, writeLocalCaseMemos, type CaseMemoMap } from '@/lib/caseMemos'

/**
 * 판례 카드 메모. 이 기기에 먼저 쓰고 Firestore 에 올린다. 로그인되면 원격과 합친다(판례마다 새것이 이긴다).
 * 마운트 뒤에 읽는다(서버 렌더와 첫 화면을 맞추려는 것)
 */
export function useCaseMemos() {
  const [uid, setUid] = useState<string | null>(null)
  const [memos, setMemos] = useState<CaseMemoMap>({})
  const memosRef = useRef<CaseMemoMap>({})
  const uidRef = useRef<string | null>(null)

  const apply = useCallback((next: CaseMemoMap) => {
    memosRef.current = next
    setMemos(next)
  }, [])

  useEffect(() => onAuthStateChanged(auth, (u) => setUid(u?.uid ?? null)), [])

  useEffect(() => {
    uidRef.current = uid
    const mode = getAppMode()
    const local = readLocalCaseMemos(uid, mode)
    apply(local)
    if (!uid) return
    let alive = true
    fetchCaseMemos(uid, mode)
      .then((remote) => {
        if (!alive) return
        // 읽어 오는 사이에 쓴 메모가 있을 수 있어 이 기기의 최신 상태와 합친다
        const { merged, fromRemote, toRemote } = mergeCaseMemos(memosRef.current, remote)
        if (fromRemote) {
          writeLocalCaseMemos(uid, mode, merged)
          apply(merged)
        }
        if (toRemote) saveCaseMemos(uid, mode, merged).catch(() => {})
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [uid, apply])

  const setMemo = useCallback(
    (key: string, text: string) => {
      const mode = getAppMode()
      const next = { ...memosRef.current, [key]: { text, updatedAt: Date.now() } }
      writeLocalCaseMemos(uidRef.current, mode, next)
      apply(next)
      if (uidRef.current) saveCaseMemos(uidRef.current, mode, next).catch(() => {})
    },
    [apply]
  )

  return useMemo(() => ({ memos, setMemo }), [memos, setMemo])
}
