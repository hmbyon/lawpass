import { db } from '@/lib/firebase'
import { doc, getDoc, setDoc } from 'firebase/firestore'
import type { DrillRecord, DrillResults } from '@/lib/record/drillProgress'

/**
 * 기록형 문제 풀기 자가채점 결과 — 사용자 본인 트리 아래 문서 하나에 카드 id → 결과 map.
 *
 *   users/{uid}/{mode}/recordDrill/results/cards   { results: { [cardId]: DrillRecord } }
 *
 * 사례형 풀이 기록(caseAttempts)·D-1 찜(caseD1)과 같은 꼴의 경로다. firestore.rules 의 본인 규칙
 * (users/{userId}/**)만 걸린다 — 본인만 읽고 쓴다. 카드가 149장 규모라 문서 하나로 충분하다
 */
const resultsRef = (uid: string, mode: string) => doc(db, 'users', uid, mode, 'recordDrill', 'results', 'cards')

export async function fetchDrillResults(uid: string, mode: string): Promise<DrillResults> {
  const snap = await getDoc(resultsRef(uid, mode))
  return snap.exists() ? ((snap.data().results ?? {}) as DrillResults) : {}
}

/**
 * 기록형 문제 풀기에서 쓴 답안 — 카드마다 문서 하나.
 *
 *   users/{uid}/{mode}/recordDrill/answers/{cardId}   { text, at }
 *
 * 답안이 길 수 있어(형사 기록형 수천 자) 카드 전부를 문서 하나에 모으면 1MB 를 넘길 수 있다 — 그래서 카드별로 나눈다.
 * 카드 id 의 '.' 는 문서 id 로 쓸 수 있다. 본인 규칙(users/{userId}/**)만 걸린다
 */
const answerRef = (uid: string, mode: string, cardId: string) => doc(db, 'users', uid, mode, 'recordDrill', 'answers', cardId)

export interface DrillAnswer {
  text: string
  at: number // 마지막 저장 시각(ms)
}

export async function fetchDrillAnswer(uid: string, mode: string, cardId: string): Promise<DrillAnswer | null> {
  const snap = await getDoc(answerRef(uid, mode, cardId))
  if (!snap.exists()) return null
  const d = snap.data()
  return { text: typeof d.text === 'string' ? d.text : '', at: typeof d.at === 'number' ? d.at : 0 }
}

export async function saveDrillAnswer(uid: string, mode: string, cardId: string, rec: DrillAnswer): Promise<void> {
  await setDoc(answerRef(uid, mode, cardId), { text: rec.text, at: rec.at })
}

// 카드 하나만 합쳐 쓴다(merge). 객체 키로 넘기므로 카드 id 의 '.' 등이 필드 경로로 해석되지 않는다
export async function saveDrillResult(uid: string, mode: string, cardId: string, rec: DrillRecord): Promise<void> {
  await setDoc(resultsRef(uid, mode), { results: { [cardId]: rec } }, { merge: true })
}
