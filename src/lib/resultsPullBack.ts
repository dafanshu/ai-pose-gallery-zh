export const RESULTS_PULL_BACK_DISTANCE = 80

export function canStartResultsPull(scrollTop: number, touches: number, excluded: boolean) {
  return scrollTop <= 1 && touches === 1 && !excluded
}

export function resultsPullPhase(dx: number, dy: number): 'pending' | 'cancel' | 'pulling' | 'ready' {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 10) return 'pending'
  if (dy <= 0 || dy < 1.5 * Math.abs(dx)) return 'cancel'
  return dy >= RESULTS_PULL_BACK_DISTANCE ? 'ready' : 'pulling'
}
