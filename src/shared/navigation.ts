export type NavigationDirection = 'back' | 'forward'

export interface NavigationState {
  canGoBack: boolean
  canGoForward: boolean
}

export const EMPTY_NAVIGATION: NavigationState = { canGoBack: false, canGoForward: false }

export function isNavigationDirection(value: unknown): value is NavigationDirection {
  return value === 'back' || value === 'forward'
}
