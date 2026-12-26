import { db } from '@/lib/firebase'
import { doc, getDoc, setDoc } from 'firebase/firestore'
import { sanitizeCaseMemos, type CaseMemoMap } from '@/lib/caseMemos'

/**
 * 판례 카드별 내 메모 — 사용자 본인 트리 아래 문서 하나.
 *
 *   users/{uid}/{mode}/caseMemos   { memos: { [판례key]: { text, updatedAt } } }
 *
 * firestore.rules 의 본인 규칙(users/{userId}/{document=**})만 걸린다
 */
const ref = (uid: string, mode: string) => doc(db, 'users', uid, mode, 'caseMemos')

export async function fetchCaseMemos(uid: string, mode: string): Promise<CaseMemoMap | null> {
  const snap = await getDoc(ref(uid, mode))
  return snap.exists() ? sanitizeCaseMemos(snap.data()?.memos) : null
}

export async function saveCaseMemos(uid: string, mode: string, memos: CaseMemoMap): Promise<void> {
  await setDoc(ref(uid, mode), { memos: JSON.parse(JSON.stringify(memos)) })
}
