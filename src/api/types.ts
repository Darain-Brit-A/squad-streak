export interface Api {
  demo: boolean
  /** Current time in ms; demo mode can be days ahead of the phone. */
  now(): number
  /** Signed-in user id, or null. */
  session(): Promise<string | null>
  signUp(email: string, password: string): Promise<void>
  signIn(email: string, password: string): Promise<void>
  signOut(): Promise<void>
  /** Calls back when the session ends, by signing out or because the server no longer accepts it. */
  onSignedOut(callback: () => void): () => void
  changePassword(password: string): Promise<void>
  rpc<T = any>(name: string, args?: Record<string, unknown>): Promise<T>
  uploadProof(groupId: string, photo: Blob): Promise<string>
  /** URL that works in this tab, or null if the photo has been deleted. Fails if it could not be loaded. */
  proofUrl(path: string): Promise<string | null>
  /** Removes your own photo if nothing uses it any more; otherwise does nothing. */
  deleteProof(path: string): Promise<void>
  deleteOldProofs(groupIds: string[]): Promise<void>
  subscribe(groupId: string, onChange: () => void): () => void
}

export interface Group { id: string; name: string; timezone: string; role: 'admin' | 'member'; needs: number }
export interface Profile { id: string; name: string; emoji: string }
export interface Home { profile: Profile | null; groups: Group[] }

export interface TodayTask {
  id: string; title: string; emoji: string; target: number; unit: string; group: boolean
  proof_required: boolean; value: number; done: boolean; note: string; proof_path: string | null
  /** Added today, so not doing it is no miss; missing until 007_second_chances.sql has been run. */
  free?: boolean
}
export interface TodayMember {
  user_id: string; name: string; emoji: string; checked_in: boolean; away: boolean; due: number; done: number
  /** Tasks done counting part-done ones; missing until 006_progress.sql has been run. */
  progress?: number
}
export interface Today { today: string; now: string; ends_at: string; tasks: TodayTask[]; members: TodayMember[] }

export interface GroupInfo {
  today: string
  role: 'admin' | 'member'
  group: { id: string; name: string; timezone: string; penalty_days: number; require_checkin: boolean }
  code: string
  members: { user_id: string; name: string; emoji: string; role: string; status: string }[]
  pool: { id: string; body: string }[]
  tasks: {
    id: string; title: string; emoji: string; target: number; unit: string; weekdays: number[]
    proof_required: boolean; group: boolean; starts_on: string
  }[]
  away: { id: string; from: string; to: string }[]
}

export interface Penalty {
  id: string; user_id: string; name: string; emoji: string; day: string; level: number
  status: 'open' | 'assigned' | 'submitted' | 'completed' | 'failed' | 'voided'
  open_until: string; due_at: string | null; review_until: string | null
  body: string | null; note: string; proof_path: string | null; veto_used: boolean; attempts: number
  mine: boolean; eligible: boolean; can_veto: boolean
  reasons: string[]
  proposals: { id: string; body: string; mine: boolean }[]
  my_vote: string | null; voted: number; voters: number; my_review: boolean | null
}

export interface FeedEvent {
  id: number; type: string; data: any; at: string
  actor: string | null; actor_emoji: string | null; subject: string | null; subject_emoji: string | null
  reactions: Record<string, number>; mine: string[]
}

export interface Stat {
  user_id: string; name: string; emoji: string; points: number; streak: number
  completed: number; failed: number; misses: number
}

export interface MemberDetail {
  today: string
  days: { day: string; status: string }[]
  misses: { day: string; label: string }[]
  tasks: { title: string; emoji: string; target: number; unit: string }[]
}
