import { useEffect, type RefObject } from 'react'

/**
 * 캔버스 위의 터치가 사파리의 글자 선택·더블탭 제스처로 넘어가지 않게 막는다.
 *
 * 아이패드 사파리에서 펜슬로 글씨를 빠르게 이어 쓰면, 앞 획 바로 뒤에 같은 자리 근처에 닿은 펜슬을
 * 사파리가 '두 번 탭(글자 선택)'으로 읽어 그 터치를 가져가 버린다. 그 터치는 pointerdown 으로도
 * touchstart 로도 페이지에 오지 않아 획이 통째로 사라지고, 가져간 제스처는 근처 글자를 선택한다
 * ('창 전체가 선택된다'). pointerdown 의 preventDefault 로는 이 제스처가 멈추지 않고,
 * touchstart 를 passive 가 아니게 받아 막아야 멈춘다.
 *
 * 펜슬(stylus)과 손가락 모두 막는다 — 이 캔버스는 이미 touch-action: none 이라 스크롤이 필요 없는 자리다.
 */
export function useBlockTouchGestures(ref: RefObject<HTMLElement | null>, active: boolean) {
  useEffect(() => {
    const el = ref.current
    if (!el || !active) return
    const stop = (e: TouchEvent) => {
      if (e.cancelable) e.preventDefault()
    }
    el.addEventListener('touchstart', stop, { passive: false })
    el.addEventListener('touchmove', stop, { passive: false })
    return () => {
      el.removeEventListener('touchstart', stop)
      el.removeEventListener('touchmove', stop)
    }
  }, [ref, active])
}
