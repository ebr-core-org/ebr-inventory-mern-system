import { useEffect, useRef, type RefObject } from 'react'

// Calls onOutside when the user presses anywhere outside `ref` while `enabled` is true.
// Used to close dropdowns.
export function useClickOutside(ref: RefObject<HTMLElement | null>, enabled: boolean, onOutside: () => void) {
  const onOutsideRef = useRef(onOutside)
  useEffect(() => {
    onOutsideRef.current = onOutside
  })

  useEffect(() => {
    if (!enabled) return
    function handlePointerDown(event: PointerEvent) {
      if (!ref.current?.contains(event.target as Node)) onOutsideRef.current()
    }
    document.addEventListener('pointerdown', handlePointerDown)
    return () => document.removeEventListener('pointerdown', handlePointerDown)
  }, [ref, enabled])
}
