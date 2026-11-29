import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../src/App'
import { createApiClient } from '../src/api'
import type {
  AuthSession, DashboardGoal, GoalOutcomeData, InvitationRecord, Pact, Task,
} from '../src/types'

const deadline = '2099-12-01T00:00:00.000Z'
const consequence = 'Buy my study partner lunch'

function sessionFor(id: string, expired = false): AuthSession {
  return {
    access_token: `access-${id}`, refresh_token: `refresh-${id}`,
    expires_at: Math.floor(Date.now() / 1000) + (expired ? 0 : 3600),
    user: { id, email: `${id}@example.com` },
  }
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status })
}

function failure(code: string, message: string, status = 400) {
  return json({ error: { code, message } }, status)
}

function clientFor(id: string, expired = false) {
  const storage = window.sessionStorage
  storage.setItem('wagerly:session', JSON.stringify(sessionFor(id, expired)))
  return createApiClient({ baseUrl: 'http://test', storage })
}

function mockSprintApi() {
  const tasks: Task[] = [
    { id: 'notes', title: 'Review notes', description: 'Review each module', display_order: 1 },
    { id: 'practice', title: 'Practice questions', description: 'Complete the practice set', display_order: 2 },
  ].map(task => ({ ...task, goal_id: 'study', status: 'incomplete', completed_at: null, created_at: deadline }))
  const requests: Array<{ account: string; path: string; method: string; body: unknown }> = []
  let invitation: InvitationRecord | undefined
  let pact: Pact | undefined
  let missed = false
  let editFailure = false
  let dashboardFailure = false
  function dashboard(account: string): DashboardGoal {
    const verified = tasks.filter(task => task.status === 'verified').length
    const status = missed ? 'missed' : verified === tasks.length ? 'completed' : 'active'
    return {
      goal_id: 'study', title: 'Study for the final', description: 'Review course materials', deadline, created_at: deadline,
      resolved_at: status === 'active' ? null : deadline, role: account === 'owner' ? 'owner' : 'partner', status,
      progress_status: status === 'active' ? 'on_track' : status, total_tasks: tasks.length,
      incomplete_tasks: tasks.filter(task => task.status === 'incomplete').length,
      pending_verification_tasks: tasks.filter(task => task.status === 'pending_verification').length,
      verified_tasks: verified, completion_percent: verified / tasks.length * 100,
      partner_email: invitation?.status === 'accepted' ? invitation.partner_email : null,
      pact: pact ? { ...pact, status: status === 'missed' ? 'forfeited' : status === 'completed' ? 'honored' : 'active' } : null,
    }
  }
  function outcome(): GoalOutcomeData {
    const goal = dashboard('owner')
    return { ...goal, completed_tasks: goal.verified_tasks, consequence_applies: goal.pact?.status === 'forfeited' }
  }

  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname
    const method = init.method ?? 'GET'
    const account = new Headers(init.headers).get('Authorization')?.replace('Bearer access-', '') ?? ''
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined
    requests.push({ account, path, method, body })
    const owner = account === 'owner'
    const partner = account === 'partner'
    const canRead = owner || (partner && invitation?.status === 'accepted')
    if (path === '/api/dashboard' && method === 'GET') {
      if (dashboardFailure) return failure('DATABASE_UNAVAILABLE', 'Dashboard unavailable.', 503)
      return json({ goals: canRead ? [dashboard(account)] : [] })
    }
    if (path === '/api/goals/study/tasks' && canRead && method === 'GET') return json({ tasks })
    if (path === '/api/goals/study/partner' && owner && method === 'POST') {
      if (body.email !== 'partner@example.com') return failure('PARTNER_NOT_FOUND', 'No user has that email address.', 404)
      invitation = {
        id: 'study-invite', goal_id: 'study', goal_title: 'Study for the final',
        owner_id: 'owner', partner_id: 'partner', owner_email: 'owner@example.com',
        partner_email: body.email, status: 'pending', created_at: deadline,
      }
      return json({ invitation }, 201)
    }
    if (path === '/api/invitations' && method === 'GET') {
      return json({ invitations: invitation && (owner || partner) ? [{ ...invitation, role: account }] : [] })
    }
    if (path.startsWith('/api/invitations/study-invite/') && method === 'POST' && partner && invitation) {
      invitation.status = path.endsWith('/accept') ? 'accepted' : 'declined'
      return json({ invitation })
    }
    if (path === '/api/goals/study/pact' && canRead) {
      if (method === 'POST' && owner && invitation?.status === 'accepted') {
        pact = {
          id: 'study-pact', goal_id: 'study', user_id: 'owner', partner_id: 'partner', deadline,
          created_at: deadline, status: 'active', stake_type: body.stakeType,
          virtual_amount: body.virtualAmount ?? null, consequence: body.consequence ?? null,
        }
        return json({ pact }, 201)
      }
      if (method === 'GET') return pact ? json({ pact: dashboard(account).pact }) : failure('PACT_NOT_FOUND', 'No pact.', 404)
    }
    if (path === '/api/reviews/pending' && method === 'GET') {
      return json({ tasks: partner && canRead ? tasks.filter(task => task.status === 'pending_verification').map(task => ({
        task_id: task.id, goal_id: 'study', goal_title: 'Study for the final', owner_email: 'owner@example.com',
        title: task.title, description: task.description, display_order: task.display_order, completed_at: task.completed_at,
      })) : [] })
    }
    const task = tasks.find(item => path === `/api/tasks/${item.id}` || path.startsWith(`/api/tasks/${item.id}/`))
    if (task && method === 'PATCH' && owner) {
      if (editFailure) return failure('TASK_LOCKED', 'Only incomplete tasks can be edited.', 409)
      Object.assign(task, body)
      return json({ task })
    }
    if (task && method === 'POST' && path.endsWith('/complete') && owner) {
      task.status = invitation?.status === 'accepted' ? 'pending_verification' : 'verified'
      task.completed_at = deadline
      return json({ task })
    }
    if (task && method === 'POST' && path.endsWith('/review') && partner && canRead) {
      task.status = body.decision === 'approve' ? 'verified' : 'incomplete'
      if (task.status === 'incomplete') task.completed_at = null
      return json({ task })
    }
    if (path === '/api/goals/outcomes' && method === 'GET') {
      return json({ outcomes: owner && outcome().status !== 'active' ? [outcome()] : [] })
    }
    if (path === '/api/goals/study/outcome' && method === 'GET' && canRead) return json({ outcome: outcome() })
    return failure('UNEXPECTED_REQUEST', `Unexpected ${method} ${path}`, 404)
  }))
  return {
    requests,
    rejectEdits: () => { editFailure = true },
    failDashboard: (fail: boolean) => { dashboardFailure = fail },
    markMissed: () => { missed = true },
    acceptPartner: () => {
      invitation = {
        id: 'study-invite', goal_id: 'study', goal_title: 'Study for the final',
        owner_id: 'owner', partner_id: 'partner', owner_email: 'owner@example.com',
        partner_email: 'partner@example.com', status: 'accepted', created_at: deadline,
      }
    },
  }
}

beforeEach(() => window.sessionStorage.clear())
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function openGoal(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('heading', { name: 'Study for the final' }))
  await screen.findByRole('heading', { name: 'Tasks' })
}

function taskCard(title: string) {
  return within(screen.getByRole('heading', { name: title }).closest('article')!)
}

describe('Sprint 2 frontend with mocked HTTP responses', () => {
  it('saves an edited task, discards a cancelled draft, and reloads saved text', async () => {
    const api = mockSprintApi()
    const client = clientFor('owner')
    const user = userEvent.setup()
    const view = render(<App api={client} />)
    await openGoal(user)
    await user.click(taskCard('Review notes').getByRole('button', { name: 'Edit task' }))
    await user.clear(screen.getByLabelText('Task title'))
    await user.type(screen.getByLabelText('Task title'), 'Review annotated notes')
    await user.clear(screen.getByLabelText('Task description'))
    await user.type(screen.getByLabelText('Task description'), 'Cover modules one and two')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    await screen.findByRole('heading', { name: 'Review annotated notes' })
    await user.click(taskCard('Review annotated notes').getByRole('button', { name: 'Edit task' }))
    await user.type(screen.getByLabelText('Task title'), ' discarded')
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(api.requests.filter(item => item.method === 'PATCH')).toEqual([{
      account: 'owner', path: '/api/tasks/notes', method: 'PATCH',
      body: { title: 'Review annotated notes', description: 'Cover modules one and two' },
    }])
    view.unmount()
    render(<App api={client} />)
    await openGoal(user)
    expect(screen.getByText('Cover modules one and two')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Review annotated notes' })).toBeInTheDocument()
  })

  it('keeps the edit draft on validation and API errors', async () => {
    const api = mockSprintApi()
    const user = userEvent.setup()
    render(<App api={clientFor('owner')} />)
    await openGoal(user)
    await user.click(taskCard('Review notes').getByRole('button', { name: 'Edit task' }))
    await user.clear(screen.getByLabelText('Task title'))
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a title')
    expect(api.requests.some(item => item.method === 'PATCH')).toBe(false)
    api.rejectEdits()
    await user.type(screen.getByLabelText('Task title'), 'New title')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Only incomplete tasks can be edited.')
    expect(screen.getByLabelText('Task title')).toHaveValue('New title')
  })

  it('validates partner addresses, reports missing accounts, and shows a declined invitation', async () => {
    const api = mockSprintApi()
    const user = userEvent.setup()
    let view = render(<App api={clientFor('owner')} />)
    await openGoal(user)
    const email = await screen.findByLabelText('Partner email')
    await user.type(email, 'invalid')
    await user.click(screen.getByRole('button', { name: 'Send invitation' }))
    expect(screen.getByRole('alert')).toHaveTextContent('valid registered email')
    expect(api.requests.some(item => item.method === 'POST')).toBe(false)
    await user.clear(email)
    await user.type(email, 'unknown@example.com')
    await user.click(screen.getByRole('button', { name: 'Send invitation' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No user has that email address.')
    await user.clear(email)
    await user.type(email, ' Partner@Example.com ')
    await user.click(screen.getByRole('button', { name: 'Send invitation' }))
    expect(await screen.findByText('Pending', { exact: false })).toBeInTheDocument()
    view.unmount()

    view = render(<App api={clientFor('partner')} />)
    await user.click(await screen.findByRole('button', { name: 'Invitations' }))
    await user.click(await screen.findByRole('button', { name: 'Decline invitation' }))
    expect(await screen.findByText('declined')).toBeInTheDocument()
    view.unmount()

    render(<App api={clientFor('owner')} />)
    await openGoal(user)
    expect(await screen.findByText('declined')).toBeInTheDocument()
    expect(screen.getByLabelText('Partner email')).toBeInTheDocument()
  })

  it('connects invitation acceptance, pact creation, review decisions, dashboard progress, and history', async () => {
    const api = mockSprintApi()
    const user = userEvent.setup()
    let view = render(<App api={clientFor('owner')} />)
    await openGoal(user)
    await user.type(await screen.findByLabelText('Partner email'), 'partner@example.com')
    await user.click(screen.getByRole('button', { name: 'Send invitation' }))
    await screen.findByText('pending')
    view.unmount()

    view = render(<App api={clientFor('partner')} />)
    await user.click(await screen.findByRole('button', { name: 'Invitations' }))
    await user.click(await screen.findByRole('button', { name: 'Accept invitation' }))
    await screen.findByText('accepted')
    view.unmount()

    view = render(<App api={clientFor('owner')} />)
    await openGoal(user)
    await user.click(await screen.findByRole('button', { name: 'Review pact' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a virtual amount')
    await user.selectOptions(screen.getByLabelText('Stake type'), 'custom_consequence')
    await user.click(screen.getByRole('button', { name: 'Review pact' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a consequence')
    await user.type(screen.getByLabelText('Custom consequence'), consequence)
    await user.click(screen.getByRole('button', { name: 'Review pact' }))
    await user.click(screen.getByRole('button', { name: 'Save pact' }))
    await screen.findByText('Pact active')
    for (const title of ['Review notes', 'Practice questions']) {
      await user.click(taskCard(title).getByRole('button', { name: 'Mark complete' }))
      await taskCard(title).findByText('Pending verification')
    }
    view.unmount()

    view = render(<App api={clientFor('partner')} />)
    await user.click(await screen.findByRole('button', { name: 'Verify tasks' }))
    const approve = await screen.findAllByRole('button', { name: 'Approve task' })
    await user.click(approve[0])
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Reject task' })).toHaveLength(1))
    await user.click(screen.getByRole('button', { name: 'Reject task' }))
    await screen.findByText('No tasks awaiting verification.')
    view.unmount()

    view = render(<App api={clientFor('owner')} />)
    expect(await screen.findByText('50%')).toBeInTheDocument()
    expect(screen.getByText('1 verified · 0 pending verification')).toBeInTheDocument()
    await openGoal(user)
    expect(taskCard('Review notes').getByText('Verified')).toBeInTheDocument()
    expect(taskCard('Practice questions').getByText('Incomplete')).toBeInTheDocument()
    await user.click(taskCard('Practice questions').getByRole('button', { name: 'Mark complete' }))
    await taskCard('Practice questions').findByText('Pending verification')
    view.unmount()

    view = render(<App api={clientFor('partner')} />)
    await user.click(await screen.findByRole('button', { name: 'Verify tasks' }))
    await user.click(await screen.findByRole('button', { name: 'Approve task' }))
    await screen.findByText('No tasks awaiting verification.')
    view.unmount()

    render(<App api={clientFor('owner')} />)
    expect(await screen.findByText('100%')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'History' }))
    await user.click(await screen.findByRole('button', { name: /Study for the final/ }))
    expect(await screen.findByRole('heading', { name: 'Goal Completed' })).toBeInTheDocument()
    expect(screen.getByText('Pact honored')).toBeInTheDocument()
    expect(api.requests.filter(item => item.path.endsWith('/review')).map(item => item.body)).toEqual([
      { decision: 'approve' }, { decision: 'reject' }, { decision: 'approve' },
    ])
    expect(api.requests.find(item => item.path.endsWith('/pact') && item.method === 'POST')?.body)
      .toEqual({ stakeType: 'custom_consequence', consequence })
  })

  it('retries failed dashboard loads and displays a missed outcome with its forfeited pact', async () => {
    const api = mockSprintApi()
    api.acceptPartner()
    api.failDashboard(true)
    const user = userEvent.setup()
    render(<App api={clientFor('owner')} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Dashboard unavailable.')
    api.failDashboard(false)
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    await openGoal(user)
    await user.type(await screen.findByLabelText('Virtual amount'), '25.50')
    await user.click(screen.getByRole('button', { name: 'Review pact' }))
    await user.click(screen.getByRole('button', { name: 'Save pact' }))
    await screen.findByText('Pact active')
    api.markMissed()
    await user.click(screen.getByRole('button', { name: 'History' }))
    await user.click(await screen.findByRole('button', { name: /Study for the final/ }))
    expect(await screen.findByRole('heading', { name: 'Goal Missed' })).toBeInTheDocument()
    expect(screen.getByText('Virtual stake: 25.5')).toBeInTheDocument()
    expect(screen.getByText('Pact forfeited')).toBeInTheDocument()
    expect(screen.getByText('The pact consequence applies.')).toBeInTheDocument()
  })
})

describe('session transitions', () => {
  it('does not restore an expired account after signing out during refresh', async () => {
    let finishRefresh!: (response: Response) => void
    const fetch = vi.fn(() => new Promise<Response>(resolve => { finishRefresh = resolve }))
    vi.stubGlobal('fetch', fetch)
    const client = clientFor('owner', true)
    const refresh = client.restoreSession()
    client.logout()
    finishRefresh(json({ user: sessionFor('owner').user, session: sessionFor('owner') }))
    await expect(refresh).rejects.toMatchObject({ code: 'SESSION_CHANGED' })
    expect(client.getSession()).toBeNull()
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('does not retry an old protected request under a different signed-in account', async () => {
    let finishRequest!: (response: Response) => void
    const fetch = vi.fn((url: string) => url.endsWith('/login')
      ? Promise.resolve(json({ user: sessionFor('partner').user, session: sessionFor('partner') }))
      : new Promise<Response>(resolve => { finishRequest = resolve }))
    vi.stubGlobal('fetch', fetch)
    const client = clientFor('owner')
    const edit = client.updateTask('notes', { title: 'Changed' })
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
    client.logout()
    await client.login('partner@example.com', 'password')
    finishRequest(failure('INVALID_ACCESS_TOKEN', 'Expired.', 401))
    await expect(edit).rejects.toMatchObject({ code: 'SESSION_CHANGED' })
    expect(client.getSession()?.user?.id).toBe('partner')
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})
