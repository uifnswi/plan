const moves = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'])

/**
 * 키보드로 초점을 옮기기 전까지 <html data-pointer>를 둔다. 이때는 초점 테두리를 그리지 않는다.
 * :focus-visible만으로는 누른 입력창과 창이 열리며 초점을 받은 칸에도 테두리가 생긴다.
 */
export function trackInputMode() {
  const root = document.documentElement
  root.dataset.pointer = ''
  addEventListener('pointerdown', () => { root.dataset.pointer = '' }, true)
  addEventListener('keydown', (e) => {
    // 글을 쓰면서 커서를 옮기는 방향키는 초점을 옮기지 않는다.
    const typing = e.target instanceof HTMLElement && e.target.matches('input, textarea, [contenteditable]')
    if (e.key === 'Tab' || (moves.has(e.key) && !typing)) delete root.dataset.pointer
  }, true)
}
