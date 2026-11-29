import type { AuthResponse, AuthSession, AuthUser, DashboardGoal, Goal, GoalOutcomeData, Invitation, InvitationRecord, Pact, PactInput, PendingReview, Task } from './types'

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

interface ApiClientOptions {
  baseUrl?: string
  storage?: Storage | null
  onSessionExpired?: () => void
}

interface GoalListResponse {
  goals: Goal[]
}

interface GoalResponse {
  goal: Goal
}

interface TaskListResponse {
  tasks: Task[]
}

interface ErrorResponse {
  error?: {
    code?: unknown
    message?: unknown
  }
}

const SESSION_KEY = 'wagerly:session'

function isAuthSession(value: unknown): value is AuthSession {
  if (!value || typeof value !== 'object') return false
  const session = value as Partial<AuthSession>
  return typeof session.access_token === 'string'
    && typeof session.refresh_token === 'string'
    && session.access_token.length > 0
    && session.refresh_token.length > 0
}

function isAuthUser(value: unknown): value is AuthUser {
  if (!value || typeof value !== 'object') return false
  const user = value as Partial<AuthUser>
  return typeof user.id === 'string' && typeof user.email === 'string'
}

function expiryTime(session: AuthSession): number {
  if (typeof session.expires_at === 'number') return session.expires_at * 1000
  if (typeof session.expires_in === 'number') return Date.now() + session.expires_in * 1000
  return 0
}

export function createApiClient(options: ApiClientOptions = {}) {
  const configuredBaseUrl = options.baseUrl ?? import.meta.env.VITE_API_BASE_URL
  const baseUrl = (configuredBaseUrl || 'http://localhost:3000').replace(/\/+$/, '')
  const storage = options.storage === undefined
    ? (typeof window === 'undefined' ? null : window.localStorage)
    : options.storage
  let sessionVersion = 0
  let refreshInFlight: { version: number; promise: Promise<AuthSession> } | null = null

  function readSession(): AuthSession | null {
    const stored = storage?.getItem(SESSION_KEY)
    if (!stored) return null
    try {
      const parsed: unknown = JSON.parse(stored)
      return isAuthSession(parsed) ? parsed : null
    } catch {
      storage?.removeItem(SESSION_KEY)
      return null
    }
  }

  function saveSession(session: AuthSession | null) {
    if (session) {
      const savedSession = session.expires_at === undefined && session.expires_in !== undefined
        ? { ...session, expires_at: Math.floor(Date.now() / 1000) + session.expires_in }
        : session
      storage?.setItem(SESSION_KEY, JSON.stringify(savedSession))
    }
    else storage?.removeItem(SESSION_KEY)
  }

  function replaceSession(session: AuthSession | null) {
    sessionVersion += 1
    saveSession(session)
  }

  function sessionChanged() {
    return new ApiError('Your session changed. Please try again.', 401, 'SESSION_CHANGED')
  }

  function checkSessionVersion(version: number) {
    if (version !== sessionVersion) throw sessionChanged()
  }

  function notifySessionExpired() {
    options.onSessionExpired?.()
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('wagerly:session-expired'))
    }
  }

  async function send<T>(path: string, init: RequestInit = {}): Promise<T> {
    let response: Response
    try {
      response = await fetch(`${baseUrl}${path}`, {
        ...init,
        headers: {
          Accept: 'application/json',
          ...(init.body ? { 'Content-Type': 'application/json' } : {}),
          ...init.headers,
        },
      })
    } catch {
      throw new ApiError('Could not reach the Wagerly API. Check that the backend is running and try again.', 0, 'NETWORK_ERROR')
    }

    const text = await response.text()
    let body: unknown
    if (text) {
      try {
        body = JSON.parse(text)
      } catch {
        if (response.ok) {
          throw new ApiError('The API returned an invalid response.', response.status, 'INVALID_RESPONSE')
        }
      }
    }

    if (!response.ok) {
      const error = body as ErrorResponse | undefined
      const message = typeof error?.error?.message === 'string'
        ? error.error.message
        : `The request failed (${response.status}).`
      const code = typeof error?.error?.code === 'string' ? error.error.code : 'REQUEST_FAILED'
      throw new ApiError(message, response.status, code)
    }

    if (body === undefined) {
      throw new ApiError('The API returned an empty response.', response.status, 'INVALID_RESPONSE')
    }
    return body as T
  }

  async function refreshSession(expectedRefreshToken?: string): Promise<AuthSession> {
    const current = readSession()
    if (!current) throw new ApiError('Your session has expired. Please sign in again.', 401, 'SESSION_EXPIRED')
    if (expectedRefreshToken && current.refresh_token !== expectedRefreshToken) throw sessionChanged()
    const version = sessionVersion
    if (refreshInFlight?.version === version) return refreshInFlight.promise

    const refreshToken = current.refresh_token
    const promise = (async () => {
      try {
        const result = await send<AuthResponse>('/api/auth/refresh', {
          method: 'POST',
          body: JSON.stringify({ refreshToken }),
        })
        if (!isAuthUser(result.user) || !isAuthSession(result.session)) {
          throw new ApiError('The API returned an invalid refreshed session.', 502, 'INVALID_RESPONSE')
        }
        const latest = readSession()
        checkSessionVersion(version)
        if (!latest) throw sessionChanged()
        if (latest.refresh_token !== refreshToken) {
          if (current.user?.id && latest.user?.id === current.user.id) return latest
          throw sessionChanged()
        }
        saveSession(result.session)
        return result.session
      } catch (error) {
        const latest = readSession()
        if (version === sessionVersion && latest?.refresh_token === refreshToken) {
          replaceSession(null)
          notifySessionExpired()
        }
        throw error
      } finally {
        if (refreshInFlight?.version === version) refreshInFlight = null
      }
    })()
    refreshInFlight = { version, promise }
    return promise
  }

  async function validSession(): Promise<AuthSession> {
    const session = readSession()
    if (!session) throw new ApiError('Please sign in to continue.', 401, 'AUTHENTICATION_REQUIRED')
    if (expiryTime(session) <= Date.now() + 60_000) {
      return refreshSession(session.refresh_token)
    }
    return session
  }

  function currentSessionFor(version: number, original: AuthSession) {
    checkSessionVersion(version)
    const current = readSession()
    if (!current || (current.refresh_token !== original.refresh_token
      && (!original.user?.id || original.user.id !== current.user?.id))) throw sessionChanged()
    return current
  }

  async function protectedRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
    const version = sessionVersion
    let session = await validSession()
    currentSessionFor(version, session)
    const makeRequest = (accessToken: string) => send<T>(path, {
      ...init,
      headers: { ...init.headers, Authorization: `Bearer ${accessToken}` },
    })

    try {
      const result = await makeRequest(session.access_token)
      currentSessionFor(version, session)
      return result
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 401) throw error
      const current = currentSessionFor(version, session)
      session = current.refresh_token === session.refresh_token
        ? await refreshSession(session.refresh_token)
        : current
      currentSessionFor(version, session)
      const result = await makeRequest(session.access_token)
      currentSessionFor(version, session)
      return result
    }
  }

  async function authenticate(path: string, credentials: { email: string; password: string }): Promise<AuthResponse> {
    const version = sessionVersion
    const result = await send<AuthResponse>(path, {
      method: 'POST',
      body: JSON.stringify(credentials),
    })
    if (!isAuthUser(result.user) || (result.session !== null && !isAuthSession(result.session))) {
      throw new ApiError('The API returned an invalid authentication response.', 502, 'INVALID_RESPONSE')
    }
    checkSessionVersion(version)
    if (result.session) replaceSession(result.session)
    return result
  }

  function goalPath(goalId: string) {
    return `/api/goals/${encodeURIComponent(goalId)}`
  }

  function taskPath(taskId: string) {
    return `/api/tasks/${encodeURIComponent(taskId)}`
  }

  function json(method: 'POST' | 'PATCH', body: unknown): RequestInit {
    return { method, body: JSON.stringify(body) }
  }

  return {
    getSession: readSession,
    restoreSession: async () => {
      const session = readSession()
      if (!session) return null
      return expiryTime(session) <= Date.now() + 60_000
        ? refreshSession(session.refresh_token)
        : session
    },
    login: (email: string, password: string) => authenticate('/api/auth/login', { email, password }),
    register: (email: string, password: string) => authenticate('/api/auth/register', { email, password }),
    verifyEmail: async (tokenHash: string) => {
      const version = sessionVersion
      const result = await send<AuthResponse>('/api/auth/verify-email', {
        method: 'POST',
        body: JSON.stringify({ tokenHash }),
      })
      if (!isAuthUser(result.user) || !isAuthSession(result.session)) {
        throw new ApiError('The API returned an invalid confirmation response.', 502, 'INVALID_RESPONSE')
      }
      checkSessionVersion(version)
      replaceSession(result.session)
      return result
    },
    logout: () => replaceSession(null),
    listGoals: async () => (await protectedRequest<GoalListResponse>('/api/goals')).goals,
    createGoal: async (goal: Pick<Goal, 'title' | 'description' | 'deadline'>) => (
      await protectedRequest<GoalResponse>('/api/goals', {
        method: 'POST',
        body: JSON.stringify(goal),
      })
    ).goal,
    getGoal: async (goalId: string) => (
      await protectedRequest<GoalResponse>(`/api/goals/${encodeURIComponent(goalId)}`)
    ).goal,
    getTasks: async (goalId: string) => (
      await protectedRequest<TaskListResponse>(`/api/goals/${encodeURIComponent(goalId)}/tasks`)
    ).tasks,
    generateTasks: async (goalId: string) => (
      await protectedRequest<TaskListResponse>(`/api/goals/${encodeURIComponent(goalId)}/tasks/generate`, {
        method: 'POST',
      })
    ).tasks,
    createManualTasks: async (goalId: string, tasks: Array<{ title: string; description: string }>) => (
      await protectedRequest<TaskListResponse>(`/api/goals/${encodeURIComponent(goalId)}/tasks`, {
        method: 'POST',
        body: JSON.stringify({ tasks }),
      })
    ).tasks,
    updateTask: async (taskId: string, changes: Partial<Pick<Task, 'title' | 'description'>>) => (
      await protectedRequest<{ task: Task }>(taskPath(taskId), json('PATCH', changes))
    ).task,
    invitePartner: async (goalId: string, input: { email: string }) => (
      await protectedRequest<{ invitation: InvitationRecord }>(`${goalPath(goalId)}/partner`, json('POST', input))
    ).invitation,
    listInvitations: async () => (
      await protectedRequest<{ invitations: Invitation[] }>('/api/invitations')
    ).invitations,
    acceptInvitation: async (id: string) => (
      await protectedRequest<{ invitation: InvitationRecord }>(`/api/invitations/${encodeURIComponent(id)}/accept`, { method: 'POST' })
    ).invitation,
    declineInvitation: async (id: string) => (
      await protectedRequest<{ invitation: InvitationRecord }>(`/api/invitations/${encodeURIComponent(id)}/decline`, { method: 'POST' })
    ).invitation,
    createPact: async (goalId: string, input: PactInput) => (
      await protectedRequest<{ pact: Pact }>(`${goalPath(goalId)}/pact`, json('POST', input))
    ).pact,
    getPact: async (goalId: string) => (
      await protectedRequest<{ pact: Pact }>(`${goalPath(goalId)}/pact`)
    ).pact,
    completeTask: async (taskId: string) => (
      await protectedRequest<{ task: Task }>(`${taskPath(taskId)}/complete`, { method: 'POST' })
    ).task,
    reviewTask: async (taskId: string, input: { decision: 'approve' | 'reject' }) => (
      await protectedRequest<{ task: Task }>(`${taskPath(taskId)}/review`, json('POST', input))
    ).task,
    listPendingReviews: async () => (
      await protectedRequest<{ tasks: PendingReview[] }>('/api/reviews/pending')
    ).tasks,
    getDashboard: async () => (
      await protectedRequest<{ goals: DashboardGoal[] }>('/api/dashboard')
    ).goals,
    getGoalOutcome: async (goalId: string) => (
      await protectedRequest<{ outcome: GoalOutcomeData }>(`${goalPath(goalId)}/outcome`)
    ).outcome,
    listGoalOutcomes: async () => (
      await protectedRequest<{ outcomes: GoalOutcomeData[] }>('/api/goals/outcomes')
    ).outcomes,
  }
}

export type ApiClient = ReturnType<typeof createApiClient>
export const defaultApiClient = createApiClient()

export const getSession = defaultApiClient.getSession
export const restoreSession = defaultApiClient.restoreSession
export const login = defaultApiClient.login
export const register = defaultApiClient.register
export const verifyEmail = defaultApiClient.verifyEmail
export const logout = defaultApiClient.logout
export const listGoals = defaultApiClient.listGoals
export const createGoal = defaultApiClient.createGoal
export const getGoal = defaultApiClient.getGoal
export const getTasks = defaultApiClient.getTasks
export const generateTasks = defaultApiClient.generateTasks
export const createManualTasks = defaultApiClient.createManualTasks

export const {
  updateTask, invitePartner, listInvitations, acceptInvitation, declineInvitation,
  createPact, getPact, completeTask, reviewTask, listPendingReviews, getDashboard,
  getGoalOutcome, listGoalOutcomes,
} = defaultApiClient
