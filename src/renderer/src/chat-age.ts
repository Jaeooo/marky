export type ChatAge = 'today' | 'yesterday' | 'week' | 'older'

/** The heading a conversation goes under, by calendar day rather than hours passed. */
export function chatAge(time: number, now = new Date()): ChatAge {
  const daysAgo = (days: number): number =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate() - days).getTime()
  if (time >= daysAgo(0)) return 'today'
  if (time >= daysAgo(1)) return 'yesterday'
  return time >= daysAgo(7) ? 'week' : 'older'
}
