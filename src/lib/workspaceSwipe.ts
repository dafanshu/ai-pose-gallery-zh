import { ANDROID_WORKSPACES } from './androidWorkspace'

const EDGE = 24
const DISTANCE = 82

export function canStartWorkspaceSwipe(x: number, width: number, touches: number, excluded: boolean) {
  return !excluded && touches === 1 && x >= EDGE && x <= width - EDGE
}

export function workspaceSwipePhase(dx: number, dy: number): 'pending' | 'cancel' | 'tracking' | 'ready' {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 12) return 'pending'
  if (Math.abs(dx) < 1.6 * Math.abs(dy)) return 'cancel'
  return Math.abs(dx) >= DISTANCE ? 'ready' : 'tracking'
}

export function adjacentWorkspace(path: string, dx: number) {
  const index = ANDROID_WORKSPACES.findIndex(item => item.to === path)
  return index < 0 || dx === 0 ? undefined : ANDROID_WORKSPACES[index + (dx < 0 ? 1 : -1)]?.to
}
