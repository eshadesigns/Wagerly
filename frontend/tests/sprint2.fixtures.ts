// Sample users for testing the accountability partner.
export const owner = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'owner@example.com',
}

export const partner = {
  id: '22222222-2222-4222-8222-222222222222',
  email: 'partner@example.com',
}

// Sample goal for preparing for my SWE final.
export const testGoal = {
  id: '44444444-4444-4444-8444-444444444444',
  user_id: owner.id,
  title: 'Prepare for my SWE final',
  description: 'Review my notes and practice for the final.',
  deadline: new Date(Date.now() + 30 * 86400000).toISOString(),
  created_at: new Date().toISOString(),
  status: 'active',
  resolved_at: null,
}

// Tasks to use when testing editing and completion.
export const testTasks = [
  {
    id: '55555555-5555-4555-8555-555555555555',
    goal_id: testGoal.id,
    title: 'Review lecture notes',
    description: 'Go through the notes from each module.',
    display_order: 1,
    status: 'incomplete',
    completed_at: null,
    created_at: new Date().toISOString(),
  },
  {
    id: '66666666-6666-4666-8666-666666666666',
    goal_id: testGoal.id,
    title: 'Complete practice questions',
    description: 'Practice the topics I need more help with.',
    display_order: 2,
    status: 'incomplete',
    completed_at: null,
    created_at: new Date().toISOString(),
  },
]

// Sample invitation sent to the accountability partner.
export const testInvitation = {
  id: '88888888-8888-4888-8888-888888888888',
  goal_id: testGoal.id,
  goal_title: testGoal.title,
  owner_email: owner.email,
  partner_email: partner.email,
  status: 'pending',
  role: 'owner',
  created_at: new Date().toISOString(),
}

// Sample pact for the goal.
export const testPact = {
  id: '99999999-9999-4999-8999-999999999999',
  goal_id: testGoal.id,
  user_id: owner.id,
  partner_id: partner.id,
  deadline: testGoal.deadline,
  stake_type: 'custom_consequence',
  virtual_amount: null,
  consequence: 'Buy the team lunch',
  status: 'active',
  created_at: new Date().toISOString(),
}