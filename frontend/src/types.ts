export interface AuthUser {
  id: string
  email: string
}

export interface AuthSession {
  access_token: string
  refresh_token: string
  token_type?: string
  expires_in?: number
  expires_at?: number
  user?: AuthUser
}

export interface AuthResponse {
  user: AuthUser
  session: AuthSession | null
  emailConfirmationRequired?: boolean
}

export type GoalStatus = 'active' | 'completed' | 'missed'
export type TaskStatus = 'incomplete' | 'pending_verification' | 'verified'

export interface Goal {
  id: string
  user_id: string
  status?: GoalStatus
  resolved_at?: string | null
  title: string
  description: string
  deadline: string
  created_at: string
}

export interface Task {
  id: string
  goal_id: string
  title: string
  description: string
  display_order: number
  status?: TaskStatus
  completed_at?: string | null
  created_at: string
}

export interface GoalWithTasks extends Goal {
  tasks: Task[]
}

export type WagerStatus = 'on-track' | 'at-risk' | 'completed' | 'missed'
export type GoalRole = 'owner' | 'partner'
export type InvitationStatus = 'pending' | 'accepted' | 'declined'

interface InvitationFields {
  id: string
  goal_id: string
  goal_title: string
  owner_email: string
  partner_email: string
  status: InvitationStatus
  created_at: string
}

export interface Invitation extends InvitationFields {
  role: GoalRole
}

export interface InvitationRecord extends InvitationFields {
  owner_id: string
  partner_id: string
}

export type PactInput =
  | { stakeType: 'virtual_amount'; virtualAmount: number }
  | { stakeType: 'custom_consequence'; consequence: string }

export interface PactSummary {
  id: string
  status: 'active' | 'honored' | 'forfeited'
  stake_type: PactInput['stakeType']
  virtual_amount: number | null
  consequence: string | null
}

export interface Pact extends PactSummary {
  goal_id: string
  user_id: string
  partner_id: string
  deadline: string
  created_at: string
}

export interface PendingReview {
  task_id: string
  goal_id: string
  goal_title: string
  owner_email: string
  title: string
  description: string
  display_order: number
  completed_at: string
}

export interface DashboardGoal {
  goal_id: string
  title: string
  description: string
  deadline: string
  created_at: string
  resolved_at: string | null
  role: GoalRole
  status: GoalStatus
  progress_status: 'on_track' | 'at_risk' | 'completed' | 'missed'
  total_tasks: number
  incomplete_tasks: number
  pending_verification_tasks: number
  verified_tasks: number
  completion_percent: number
  partner_email: string | null
  pact: PactSummary | null
}

export interface GoalOutcomeData {
  goal_id: string
  title: string
  status: GoalStatus
  deadline: string
  resolved_at: string | null
  completed_tasks: number
  total_tasks: number
  completion_percent: number
  consequence_applies: boolean
  pact: PactSummary | null
}
