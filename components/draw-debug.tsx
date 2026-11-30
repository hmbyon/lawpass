'use client'

import { useEffect, useRef, useState } from 'react'

/**
 * 그리기 진단 표시 — 주소 끝에 ?drawdebug=1 을 붙였을 때만 나온다 (평소에는 아무것도 그리지 않는다).
 *
 * 아이패드에서 펜슬로 이어 긋거나 글자가 선택되는 문제는 데스크톱에서 재현되지 않아, 실제로 어떤
 * 이벤트가 어느 요소로 오는지 화면에 찍어 본다. 문서 전체를 capture 단계에서 엿볼 뿐 이벤트를
 * 막거나 바꾸지 않는다. 그림판·임시 그리기·본문 어디서 일어나는 일이든 같이 보인다
 */
const MAX_LINES = 28

function describe(t: EventTarget | null): string {
  if (!(t instanceof Element)) return t === document ? 'document' : String(t)
  const tag = t.tagName.toLowerCase()
  const cls = (t.getAttribute('class') ?? '').split(/\s+/).filter(Boolean).slice(0, 2).join('.')
  const inPad = t.closest('aside') ? ' [패널]' : ''
  return `${tag}${cls ? '.' + cls : ''}${inPad}`.slice(0, 48)
}

export function DrawDebug() {
  const [on, setOn] = useState(false)
  const [lines, setLines] = useState<string[]>([])
  const buf = useRef<string[]>([])
  const t0 = useRef(0)
  const moves = useRef(new Map<number, number>())
  const flushTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get('drawdebug')
    try {
      if (q === '1') sessionStorage.setItem('lawpass:drawdebug', '1')
      if (q === '0') sessionStorage.removeItem('lawpass:drawdebug')
      setOn(sessionStorage.getItem('lawpass:drawdebug') === '1')
    } catch {
      setOn(q === '1')
    }
  }, [])

  useEffect(() => {
    if (!on) return
    const push = (s: string) => {
      if (!t0.current) t0.current = performance.now()
      const ms = Math.round(performance.now() - t0.current)
      buf.current = [...buf.current, `${String(ms).padStart(6)} ${s}`].slice(-MAX_LINES)
      if (flushTimer.current) return
      flushTimer.current = setTimeout(() => {
        flushTimer.current = undefined
        setLines(buf.current)
      }, 80)
    }
    const ptr = (e: Event) => {
      const p = e as PointerEvent
      if (e.type === 'pointermove') {
        // 움직임은 한 줄씩 남기지 않고 개수만 센다. 손을 뗄 때 한 번에 적는다
        moves.current.set(p.pointerId, (moves.current.get(p.pointerId) ?? 0) + 1)
        return
      }
      const n = moves.current.get(p.pointerId)
      if (n && (e.type === 'pointerup' || e.type === 'pointercancel')) {
        push(`  (move ×${n})`)
        moves.current.delete(p.pointerId)
      }
      push(`${e.type} ${p.pointerType}#${p.pointerId} ${describe(e.target)}${p.isPrimary ? '' : ' (보조)'}`)
    }
    const plain = (e: Event) => push(`${e.type} ${describe(e.target)}`)
    const sel = () => {
      const s = window.getSelection()
      if (s && !s.isCollapsed) push(`selection "${s.toString().slice(0, 14)}…" (${s.toString().length}자) ${describe(s.anchorNode?.parentElement ?? null)}`)
    }
    const ptrEvents = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']
    const plainEvents = ['touchcancel', 'selectstart', 'contextmenu', 'dragstart', 'gesturestart', 'dblclick']
    ptrEvents.forEach((n) => document.addEventListener(n, ptr, true))
    plainEvents.forEach((n) => document.addEventListener(n, plain, true))
    const custom = (e: Event) => push(`★ ${String((e as CustomEvent).detail)}`)
    window.addEventListener('lawpass:drawdbg', custom)
    document.addEventListener('selectionchange', sel)
    return () => {
      window.removeEventListener('lawpass:drawdbg', custom)
      ptrEvents.forEach((n) => document.removeEventListener(n, ptr, true))
      plainEvents.forEach((n) => document.removeEventListener(n, plain, true))
      document.removeEventListener('selectionchange', sel)
      if (flushTimer.current) clearTimeout(flushTimer.current)
    }
  }, [on])

  if (!on) return null
  return (
    <div className="pointer-events-none fixed bottom-2 left-2 z-[9999] max-w-[92vw] rounded-lg bg-black/80 p-2 font-mono text-[10px] leading-tight text-green-300">
      <div className="pointer-events-auto mb-1 flex items-center gap-3 text-white">
        <span>그리기 진단</span>
        <button
          onClick={() => {
            buf.current = []
            t0.current = 0
            setLines([])
          }}
          className="rounded bg-white/20 px-1.5 py-0.5"
        >
          비우기
        </button>
        <button
          onClick={() => {
            try {
              sessionStorage.removeItem('lawpass:drawdebug')
            } catch {}
            setOn(false)
          }}
          className="rounded bg-white/20 px-1.5 py-0.5"
        >
          끄기
        </button>
      </div>
      {lines.map((l, i) => (
        <div key={i} className="whitespace-pre">
          {l}
        </div>
      ))}
    </div>
  )
}
