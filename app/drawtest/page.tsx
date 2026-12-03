'use client'

import { useEffect, useRef, useState } from 'react'

// 진단용 빈 그림 화면. 앱의 그리기 코드와 아무 상관없이 캔버스 하나에 펜 입력만 그린다.
// 여기서도 획이 빠지면 앱 코드가 아니라 기기·사파리 쪽 문제다.
export default function DrawTestPage() {
  const ref = useRef<HTMLCanvasElement>(null)
  const [downs, setDowns] = useState(0)
  const [ups, setUps] = useState(0)

  useEffect(() => {
    const c = ref.current
    if (!c) return
    const dpr = window.devicePixelRatio || 1
    const r = c.getBoundingClientRect()
    c.width = r.width * dpr
    c.height = r.height * dpr
    const ctx = c.getContext('2d')!
    ctx.scale(dpr, dpr)
    ctx.lineWidth = 3
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = '#000'
    let drawing = false
    let last = { x: 0, y: 0 }
    const pos = (e: PointerEvent) => {
      const b = c.getBoundingClientRect()
      return { x: e.clientX - b.left, y: e.clientY - b.top }
    }
    const down = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return
      drawing = true
      last = pos(e)
      ctx.beginPath()
      ctx.arc(last.x, last.y, 1.5, 0, Math.PI * 2)
      ctx.fill()
      setDowns((n) => n + 1)
    }
    const move = (e: PointerEvent) => {
      if (!drawing) return
      const p = pos(e)
      ctx.beginPath()
      ctx.moveTo(last.x, last.y)
      ctx.lineTo(p.x, p.y)
      ctx.stroke()
      last = p
    }
    const up = () => {
      if (!drawing) return
      drawing = false
      setUps((n) => n + 1)
    }
    c.addEventListener('pointerdown', down)
    c.addEventListener('pointermove', move)
    c.addEventListener('pointerup', up)
    c.addEventListener('pointercancel', up)
    return () => {
      c.removeEventListener('pointerdown', down)
      c.removeEventListener('pointermove', move)
      c.removeEventListener('pointerup', up)
      c.removeEventListener('pointercancel', up)
    }
  }, [])

  return (
    <div className="flex h-screen flex-col bg-white p-3 text-black">
      <div className="mb-2 text-sm">
        펜 down {downs} · up {ups} — 여기서 "안녕하세요"를 써 보세요
      </div>
      <canvas
        ref={ref}
        className="w-full flex-1 rounded border border-black/30 select-none"
        style={{ touchAction: 'none' }}
      />
    </div>
  )
}
