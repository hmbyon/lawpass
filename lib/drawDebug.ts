/** 그리기 진단 표시(components/draw-debug.tsx)에 한 줄 보낸다. ?drawdebug=1 이 켜져 있을 때만 전달된다 */
export function drawDbg(msg: string) {
  try {
    if (typeof window === 'undefined' || sessionStorage.getItem('lawpass:drawdebug') !== '1') return
    window.dispatchEvent(new CustomEvent('lawpass:drawdbg', { detail: msg }))
  } catch {
    // 진단용이라 실패해도 그리기에는 영향이 없어야 한다
  }
}
