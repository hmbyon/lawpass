'use client'

import type { ReactNode } from 'react'
import { ChoiceMemoButton, ChoiceMemoPanel, useChoiceMemos } from '@/components/choice-memo'

// 선택형 선지 메모와 같은 저장소(getChoiceMemosFor / saveChoiceMemoFor)를 쓴다. 문항·항목 하나에 메모 하나라 라벨은 고정이다
const LABEL = '메모'

/**
 * 사례형·기록형 답안의 영구 메모. 선택형처럼 🖊️ 버튼은 머리줄 오른쪽에 두고, 쓴 메모는 따로(📌 노란 박스) 보인다.
 * 버튼(button)과 메모칸(panel)을 따로 받아 원하는 자리에 놓는다. 메모가 없고 닫혀 있으면 panel 은 null 이다.
 * memoKey 는 문항·항목마다 다른 값이어야 하고(예: 'answer:{문항 id}'), 선택형 문제 id 와 겹치지 않게 접두어를 붙인다.
 */
export function AnswerMemo({
  memoKey,
  panelClassName = '',
  children,
}: {
  memoKey: string
  panelClassName?: string
  children: (slot: { button: ReactNode; panel: ReactNode }) => ReactNode
}) {
  const m = useChoiceMemos(memoKey)
  const button = <ChoiceMemoButton label={LABEL} m={m} className="no-print" />
  const show = Boolean(m.memos[LABEL]) || m.openLabel === LABEL
  const panel = show ? (
    <div className={panelClassName}>
      <ChoiceMemoPanel label={LABEL} m={m} />
    </div>
  ) : null
  return <>{children({ button, panel })}</>
}
