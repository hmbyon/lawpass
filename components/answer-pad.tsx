'use client'

import { useState, type CSSProperties } from 'react'
import { DrawingPad, useDockedPad } from '@/components/drawing-pad'

/**
 * 사례형·기록형 답안 화면의 영구 그림판. 선학습의 그림판(DrawingPad)을 그대로 쓴다 — 넓은 화면에서는 오른쪽에 붙박이,
 * 좁은 화면에서는 버튼으로 여는 작은 창. 그림은 문제 저장소에 없는 id 의 그림으로 저장되어(saveQuestionDrawing →
 * lawpass_foreign_drawings) 기기 간에도 맞춰진다. padKey 가 바뀌면(다른 문항·항목으로 넘어가면) 그림판이 새로 열려 그 문항 그림을 불러온다.
 */
export function useAnswerPad() {
  const docked = useDockedPad()
  const [open, setOpen] = useState(false)
  // 붙박이 패널 폭(끌어서 넓힌 값)과 그 폭 때문에 본문이 비켜 줘야 하는 폭. 문항을 넘겨도 이어지게 여기서 쥔다
  const [dockW, setDockW] = useState<number | null>(null)
  const [reserve, setReserve] = useState(0)
  return { docked, open, setOpen, dockW, setDockW, reserve, setReserve }
}
export type AnswerPadState = ReturnType<typeof useAnswerPad>

const noop = () => {}

export function AnswerPad({ pad, padKey, label }: { pad: AnswerPadState; padKey: string | null; label: string }) {
  if (!padKey) return null
  return (
    <DrawingPad
      key={padKey}
      questionId={padKey}
      questionNo=""
      label={label}
      open={pad.open}
      onClose={() => pad.setOpen(false)}
      onSaved={noop}
      dockW={pad.dockW}
      onDockWChange={pad.setDockW}
      onReserveChange={pad.setReserve}
    />
  )
}

/** 좁은 화면에서만 보이는 그림판 여는 버튼 (넓은 화면은 붙박이 패널이 늘 떠 있다) */
export function AnswerPadButton({ pad, padKey, className = '' }: { pad: AnswerPadState; padKey: string | null; className?: string }) {
  if (pad.docked || !padKey) return null
  return (
    <button
      type="button"
      onClick={() => pad.setOpen(!pad.open)}
      className={`text-xs text-muted-foreground border border-border rounded-lg px-2.5 py-1 hover:text-foreground hover:border-foreground/30 transition-colors no-print ${className}`}
    >
      🎨 그림판
    </button>
  )
}

/**
 * 붙박이 그림판이 있을 때 본문을 오른쪽에서 비켜 세우는 style (선학습 padShiftStyle 과 같은 식).
 * 본문 왼쪽 끝이 갈 자리 = max(8, min(가운데 정렬 자리, 화면폭 - 그림판 자리 - 본문폭)). main(가운데 정렬) 안의 요소라
 * margin-left 는 main 안쪽 왼쪽 끝 기준이고, 그 끝이 (100vw - 100%) / 2 이므로 빼 준다.
 * always=false 면 그림판을 끌어 넓혔을 때(reserve > 0)만 적용한다 — 이미 42rem 인 본문은 기본 폭에서는 비킬 일이 없다
 */
export function padShiftStyle(pad: AnswerPadState, always: boolean): CSSProperties | undefined {
  if (!pad.docked) return undefined
  if (!always && pad.reserve <= 0) return undefined
  // 기본 폭(clamp)의 그림판 + 오른쪽 띄움(16px) + 본문과의 사이 여유(8px)
  const r = pad.reserve > 0 ? `${pad.reserve}px` : '(clamp(220px, (100vw - 42rem) / 2 - 2rem, 340px) + 24px)'
  return {
    '--card-w': `max(15rem, min(42rem, 100vw - ${r} - 8px))`,
    maxWidth: 'var(--card-w)',
    marginLeft: `calc(max(8px, min((100vw - var(--card-w)) / 2, 100vw - ${r} - var(--card-w))) - (100vw - 100%) / 2)`,
  } as CSSProperties
}
