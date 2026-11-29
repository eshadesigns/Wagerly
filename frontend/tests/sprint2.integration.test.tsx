import { describe, expect, it, vi, afterEach } from 'vitest'
import { createApiClient } from '../src/api'
import { owner, partner, testGoal, testTasks, testInvitation, testPact } from './sprint2.fixtures'

// Set up a sample signed-in user for testing.
function setupClient(user = owner) {
  localStorage.setItem('wagerly:session', JSON.stringify({
    access_token: 'test-access-token',
    refresh_token: 'test-refresh-token',
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user,
  }))

  return createApiClient({
    baseUrl: 'http://localhost:3000',
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
})

// Tests for the remaining Sprint 2 frontend features.
describe('Sprint 2 frontend functionality', () => {
// Check that changes to a saved task are returned correctly.
it('allows the user to edit a saved task', async () => {
  const client = setupClient()

  const updatedTask = {
    ...testTasks[0],
    title: 'Review SWE lecture notes',
  }

  const mockFetch = vi.fn().mockResolvedValue(
    new Response(JSON.stringify({ task: updatedTask }))
  )

  vi.stubGlobal('fetch', mockFetch)

  const result = await client.updateTask(testTasks[0].id, {
    title: updatedTask.title,
  })

  expect(result.title).toBe(updatedTask.title)

  expect(mockFetch).toHaveBeenCalledWith(
    `http://localhost:3000/api/tasks/${testTasks[0].id}`,
    expect.objectContaining({
      method: 'PATCH',
      body: JSON.stringify({ title: updatedTask.title }),
    })
  )
})

// Check that invalid task information is not accepted.
it('prevents saving invalid task information', async () => {
  const client = setupClient()

  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
    new Response(JSON.stringify({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Task title is required.',
      },
    }), { status: 400 })
  ))

  await expect(client.updateTask(testTasks[0].id, {
    title: '',
  })).rejects.toMatchObject({
    status: 400,
    code: 'VALIDATION_ERROR',
  })
})

  // Check that the user can invite a partner for their goal.
  it('allows the user to invite an accountability partner', async () => {
    const client = setupClient()

    const mockFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({
        invitation: testInvitation,
      }), { status: 201 })
    )

    vi.stubGlobal('fetch', mockFetch)

    const result = await client.invitePartner(testGoal.id, { email: partner.email })

    expect(result.partner_email).toBe(partner.email)
    expect(result.status).toBe('pending')

    expect(mockFetch).toHaveBeenCalledWith(
      `http://localhost:3000/api/goals/${testGoal.id}/partner`,
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ email: partner.email }),
      })
    )
  })

  // Check that an invalid email returns an error.
  it('prevents sending an invalid invitation', async () => {
    const client = setupClient()

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      new Response(JSON.stringify({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid email address.',
        },
      }), { status: 400 })
    ))

    await expect(client.invitePartner(
      testGoal.id,
      { email: 'invalid-email' }
    )).rejects.toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
    })
  })

  // Check that the partner can accept an invitation.
  it('allows the partner to accept an invitation', async () => {
    const client = setupClient(partner)

    const mockFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({
        invitation: {
          ...testInvitation,
          status: 'accepted',
          role: 'partner',
        },
      }))
    )

    vi.stubGlobal('fetch', mockFetch)

    const result = await client.acceptInvitation(testInvitation.id)

    expect(result.status).toBe('accepted')

    expect(mockFetch).toHaveBeenCalledWith(
      `http://localhost:3000/api/invitations/${testInvitation.id}/accept`,
      expect.objectContaining({ method: 'POST' })
    )
  })

  // Check that the partner can decline an invitation.
  it('allows the partner to decline an invitation', async () => {
    const client = setupClient(partner)

    const mockFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({
        invitation: {
          ...testInvitation,
          status: 'declined',
          role: 'partner',
        },
      }))
    )

    vi.stubGlobal('fetch', mockFetch)

    const result = await client.declineInvitation(testInvitation.id)

    expect(result.status).toBe('declined')

    expect(mockFetch).toHaveBeenCalledWith(
      `http://localhost:3000/api/invitations/${testInvitation.id}/decline`,
      expect.objectContaining({ method: 'POST' })
    )
  })

  // Check that the user can create a pact for their goal.
  it('allows the user to create an accountability pact', async () => {
    const client = setupClient()

    const pact = {
      stakeType: 'custom_consequence' as const,
      consequence: 'Buy the team lunch',
    }

    const mockFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({
        pact: testPact,
      }), { status: 201 })
    )

    vi.stubGlobal('fetch', mockFetch)

    const result = await client.createPact(testGoal.id, pact)

    expect(result.consequence).toBe('Buy the team lunch')
    expect(result.status).toBe('active')

    expect(mockFetch).toHaveBeenCalledWith(
      `http://localhost:3000/api/goals/${testGoal.id}/pact`,
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify(pact),
      })
    )
  })

  // Check that a pact with an invalid amount returns an error.
  it('prevents saving an invalid pact', async () => {
    const client = setupClient()

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      new Response(JSON.stringify({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid virtual amount.',
        },
      }), { status: 400 })
    ))

    await expect(client.createPact(testGoal.id, {
      stakeType: 'virtual_amount',
      virtualAmount: -10,
    })).rejects.toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
    })
  })

  // Check that a completed task is sent for partner verification.
  it('allows the user to mark a task as complete', async () => {
    const client = setupClient()

    const mockFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({
        task: {
          ...testTasks[0],
          status: 'pending_verification',
        },
      }))
    )

    vi.stubGlobal('fetch', mockFetch)

    const result = await client.completeTask(testTasks[0].id)

    expect(result.status).toBe('pending_verification')

    expect(mockFetch).toHaveBeenCalledWith(
      `http://localhost:3000/api/tasks/${testTasks[0].id}/complete`,
      expect.objectContaining({ method: 'POST' })
    )
  })

  // Check that the partner can approve a completed task.
  it('allows the partner to approve a task', async () => {
    const client = setupClient(partner)

    const mockFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({
        task: {
          ...testTasks[0],
          status: 'verified',
        },
      }))
    )

    vi.stubGlobal('fetch', mockFetch)

    const result = await client.reviewTask(testTasks[0].id, { decision: 'approve' })

    expect(result.status).toBe('verified')

    expect(mockFetch).toHaveBeenCalledWith(
      `http://localhost:3000/api/tasks/${testTasks[0].id}/review`,
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ decision: 'approve' }),
      })
    )
  })

  // Check that a rejected task goes back to incomplete.
  it('allows the partner to reject a task', async () => {
    const client = setupClient(partner)

    const mockFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({
        task: {
          ...testTasks[0],
          status: 'incomplete',
          completed_at: null,
        },
      }))
    )

    vi.stubGlobal('fetch', mockFetch)

    const result = await client.reviewTask(testTasks[0].id, { decision: 'reject' })

    expect(result.status).toBe('incomplete')

    expect(mockFetch).toHaveBeenCalledWith(
      `http://localhost:3000/api/tasks/${testTasks[0].id}/review`,
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ decision: 'reject' }),
      })
    )
  })

  // Check that the correct goal progress is returned.
  it('updates the progress on the dashboard', async () => {
    const client = setupClient()

    const mockFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({
        goals: [{
          goal_id: testGoal.id,
          title: testGoal.title,
          total_tasks: 2,
          verified_tasks: 1,
          completion_percent: 50,
          status: 'active',
        }],
      }))
    )

    vi.stubGlobal('fetch', mockFetch)

    const result = await client.getDashboard()

    expect(result[0].completion_percent).toBe(50)
    expect(result[0].verified_tasks).toBe(1)

    expect(mockFetch).toHaveBeenCalledWith(
      'http://localhost:3000/api/dashboard',
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer test-access-token',
        }),
      })
    )
  })

  // Check the outcome when all tasks are completed.
  it('returns the completed goal outcome', async () => {
    const client = setupClient()

    const mockFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({
        outcome: {
          goal_id: testGoal.id,
          title: testGoal.title,
          status: 'completed',
          completed_tasks: 2,
          total_tasks: 2,
          completion_percent: 100,
          consequence_applies: false,
        },
      }))
    )

    vi.stubGlobal('fetch', mockFetch)

    const result = await client.getGoalOutcome(testGoal.id)

    expect(result.status).toBe('completed')
    expect(result.completion_percent).toBe(100)
    expect(result.consequence_applies).toBe(false)

    expect(mockFetch).toHaveBeenCalledWith(
      `http://localhost:3000/api/goals/${testGoal.id}/outcome`,
      expect.any(Object)
    )
  })

  // Check the outcome when the goal is missed.
  it('returns the missed goal outcome', async () => {
    const client = setupClient()

    const mockFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({
        outcome: {
          goal_id: testGoal.id,
          title: testGoal.title,
          status: 'missed',
          completed_tasks: 1,
          total_tasks: 2,
          completion_percent: 50,
          consequence_applies: true,
        },
      }))
    )

    vi.stubGlobal('fetch', mockFetch)

    const result = await client.getGoalOutcome(testGoal.id)

    expect(result.status).toBe('missed')
    expect(result.completion_percent).toBe(50)
    expect(result.consequence_applies).toBe(true)

    expect(mockFetch).toHaveBeenCalledWith(
      `http://localhost:3000/api/goals/${testGoal.id}/outcome`,
      expect.any(Object)
    )
  })
})