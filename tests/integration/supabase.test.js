import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { Pool } from 'pg';
import { createClient } from '@supabase/supabase-js';
import { createApp } from '../../backend/src/index.js';

const config = {
  url: process.env.SUPABASE_TEST_URL,
  anonKey: process.env.SUPABASE_TEST_ANON_KEY,
  databaseUrl: process.env.SUPABASE_TEST_DB_URL,
  projectRef: process.env.SUPABASE_TEST_PROJECT_REF,
};

const missingConfig = [
  ['SUPABASE_TEST_URL', config.url],
  ['SUPABASE_TEST_ANON_KEY', config.anonKey],
  ['SUPABASE_TEST_DB_URL', config.databaseUrl],
  ['SUPABASE_TEST_PROJECT_REF', config.projectRef],
  ['SUPABASE_TEST_ALLOW_CLEANUP=true', process.env.SUPABASE_TEST_ALLOW_CLEANUP === 'true'],
].filter(([, value]) => !value).map(([name]) => name);

const skipReason = missingConfig.length > 0
  ? `Set ${missingConfig.join(', ')} to run against a dedicated Supabase test project.`
  : false;

const taskPlan = [
  { title: 'Choose a weekly schedule', description: 'Select three realistic days and add them to your calendar.' },
  { title: 'Complete an easy first session', description: 'Start with a short, comfortable practice session.' },
  { title: 'Review and adjust the plan', description: 'Review progress and adjust next week as needed.' },
];

describe('Supabase database integration', { skip: skipReason }, () => {
  const createdUsers = [];
  let pool;
  let server;
  let baseUrl;

  function userClient(accessToken) {
    const client = createClient(config.url, config.anonKey, {
      auth: {
        autoRefreshToken: false,
        detectSessionInUrl: false,
        persistSession: false,
      },
      global: {
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    });
    return client;
  }

  async function createTestUser() {
    const email = `wagerly-it-${randomUUID()}@example.com`;
    const password = randomBytes(32).toString('base64url');
    const client = createClient(config.url, config.anonKey, {
      auth: {
        autoRefreshToken: false,
        detectSessionInUrl: false,
        persistSession: false,
      },
    });
    const { data, error } = await client.auth.signUp({ email, password });
    if (data.user?.id) {
      createdUsers.push({ id: data.user.id, email });
    }
    assert.ifError(error);
    assert.ok(data.user, 'Supabase should return a test user');
    assert.ok(
      data.session,
      'Disable email confirmation in the dedicated test project so tests can authenticate without inbox access',
    );
    return {
      user: data.user,
      session: data.session,
      dataClient: userClient(data.session.access_token),
    };
  }

  async function request(path, { token, method = 'GET', body } = {}) {
    const headers = {};
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  }

  async function createGoal(token, title) {
    const response = await request('/api/goals', {
      method: 'POST',
      token,
      body: {
        title,
        description: 'Created by the isolated Supabase integration suite.',
        deadline: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      },
    });
    assert.equal(response.status, 201);
    return response.body.goal;
  }


  // Create a goal with saved tasks for testing the Sprint 2 features.
  async function createGoalWithTasks(owner) {
    const token = owner.session.access_token;
    const goal = await createGoal(token, 'Prepare for my SWE final');

    const response = await request(`/api/goals/${goal.id}/tasks`, {
      method: 'POST',
      token,
      body: {
        tasks: [
          {
            title: 'Review lecture notes',
            description: 'Go through the notes from each module.',
          },
          {
            title: 'Complete practice questions',
            description: 'Practice the topics covered in class.',
          },
          {
            title: 'Review difficult topics',
            description: 'Spend extra time on topics I need help with.',
          },
        ],
      },
    });

    assert.equal(response.status, 201);
    assert.equal(response.body.tasks.length, 3);

    return {
      goal,
      tasks: response.body.tasks,
      token,
    };
  }

  // Invite a partner and have them accept the invitation.
  async function addAcceptedPartner(goal, ownerToken, partner) {
    const invitation = await request(`/api/goals/${goal.id}/partner`, {
      method: 'POST',
      token: ownerToken,
      body: {
        email: partner.user.email,
      },
    });

    assert.equal(invitation.status, 201);

    const accepted = await request(
      `/api/invitations/${invitation.body.invitation.id}/accept`,
      {
        method: 'POST',
        token: partner.session.access_token,
      },
    );

    assert.equal(accepted.status, 200);
    assert.equal(accepted.body.invitation.status, 'accepted');

    return accepted.body.invitation;
  }

  before(async () => {
    const targetHost = new URL(config.url).hostname;
    const databaseTarget = new URL(config.databaseUrl);
    const localHosts = new Set(['localhost', '127.0.0.1', '::1']);
    if (
      !localHosts.has(targetHost) &&
      targetHost !== `${config.projectRef}.supabase.co`
    ) {
      throw new Error('SUPABASE_TEST_URL does not match SUPABASE_TEST_PROJECT_REF; refusing to run.');
    }
    if (!localHosts.has(targetHost)) {
      const databaseUser = decodeURIComponent(databaseTarget.username);
      const matchesProject = databaseTarget.hostname === `db.${config.projectRef}.supabase.co` ||
        databaseUser.endsWith(`.${config.projectRef}`);
      if (!matchesProject) {
        throw new Error('SUPABASE_TEST_DB_URL does not match SUPABASE_TEST_PROJECT_REF; refusing to run.');
      }
    } else if (!localHosts.has(databaseTarget.hostname)) {
      throw new Error('A local Supabase test URL requires a local database URL; refusing to run.');
    }

    pool = new Pool({ connectionString: config.databaseUrl });
    const app = createApp({
      env: {
        SUPABASE_URL: config.url,
        SUPABASE_ANON_KEY: config.anonKey,
        FRONTEND_ORIGIN: 'http://localhost:5173',
        AUTH_REGISTER_RATE_LIMIT: '100',
        AUTH_LOGIN_RATE_LIMIT: '100',
        AUTH_VERIFY_EMAIL_RATE_LIMIT: '100',
        AUTH_REFRESH_RATE_LIMIT: '100',
      },
      generateGoalTasks: async () => taskPlan,
      logger: () => {},
    });
    server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    try {
      if (server) {
        server.closeAllConnections();
        await new Promise((resolve, reject) => {
          server.close((error) => error ? reject(error) : resolve());
        });
      }
    } finally {
      if (pool) {
        try {
          if (createdUsers.length > 0) {
            const ids = createdUsers.map(({ id }) => id);
            const emails = createdUsers.map(({ email }) => email);
            await pool.query(
              'DELETE FROM auth.users WHERE id = ANY($1::uuid[]) AND email = ANY($2::text[])',
              [ids, emails],
            );
          }
        } finally {
          await pool.end();
        }
      }
    }
  });

  it('enforces user ownership for goals and tasks through authenticated RLS requests', async () => {
    const owner = await createTestUser();
    const other = await createTestUser();
    const goal = await createGoal(owner.session.access_token, `RLS goal ${randomUUID()}`);
    const generated = await request(`/api/goals/${goal.id}/tasks/generate`, {
      method: 'POST',
      token: owner.session.access_token,
    });
    assert.equal(generated.status, 201);
    assert.equal(generated.body.tasks.length, taskPlan.length);

    const otherGoal = await request(`/api/goals/${goal.id}`, {
      token: other.session.access_token,
    });
    assert.equal(otherGoal.status, 404);
    const otherTasksEndpoint = await request(`/api/goals/${goal.id}/tasks`, {
      token: other.session.access_token,
    });
    assert.equal(otherTasksEndpoint.status, 404);

    const invisibleGoal = await other.dataClient
      .from('goals')
      .select('id')
      .eq('id', goal.id);
    assert.ifError(invisibleGoal.error);
    assert.deepEqual(invisibleGoal.data, []);

    const invisibleTasks = await other.dataClient
      .from('tasks')
      .select('id')
      .eq('goal_id', goal.id);
    assert.ifError(invisibleTasks.error);
    assert.deepEqual(invisibleTasks.data, []);
  });

  it('serializes concurrent generation and saves exactly one complete batch', async () => {
    const owner = await createTestUser();
    const goal = await createGoal(owner.session.access_token, `Concurrency goal ${randomUUID()}`);
    const url = `/api/goals/${goal.id}/tasks/generate`;
    const responses = await Promise.all([
      request(url, { method: 'POST', token: owner.session.access_token }),
      request(url, { method: 'POST', token: owner.session.access_token }),
    ]);

    assert.deepEqual(responses.map(({ status }) => status).sort(), [201, 409]);
    const saved = await owner.dataClient
      .from('tasks')
      .select('id, goal_id, title, description, display_order')
      .eq('goal_id', goal.id)
      .order('display_order', { ascending: true });
    assert.ifError(saved.error);
    assert.equal(saved.data.length, taskPlan.length);
    assert.deepEqual(saved.data.map(({ display_order }) => display_order), [1, 2, 3]);
    assert.deepEqual(saved.data.map(({ title }) => title), taskPlan.map(({ title }) => title));
    assert.ok(saved.data.every((task) => task.goal_id === goal.id && task.description.length > 0));
  });

  // Test editing saved tasks through the actual backend and database.
  it('persists manual batches containing one or two tasks through the migrated RPC', async () => {
    const owner = await createTestUser();
    const token = owner.session.access_token;
    for (const count of [1, 2]) {
      const goal = await createGoal(token, `Manual batch of ${count}`);
      const response = await request(`/api/goals/${goal.id}/tasks`, {
        method: 'POST',
        token,
        body: { tasks: taskPlan.slice(0, count) },
      });
      assert.equal(response.status, 201);
      const stored = await request(`/api/goals/${goal.id}/tasks`, { token });
      assert.equal(stored.status, 200);
      assert.deepEqual(stored.body.tasks, response.body.tasks);
      assert.deepEqual(stored.body.tasks.map(task => task.display_order), taskPlan.slice(0, count).map((_, i) => i + 1));
    }
  });

  it('allows the owner to edit a saved task title', async () => {
    const owner = await createTestUser();
    const { tasks, token } = await createGoalWithTasks(owner);

    const response = await request(`/api/tasks/${tasks[0].id}`, {
      method: 'PATCH',
      token,
      body: {
        title: 'Review SWE lecture slides',
      },
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.task.title, 'Review SWE lecture slides');
    assert.equal(response.body.task.description, tasks[0].description);

    // Make sure the updated title was saved in Supabase.
    const saved = await owner.dataClient
      .from('tasks')
      .select('title')
      .eq('id', tasks[0].id)
      .single();

    assert.ifError(saved.error);
    assert.equal(saved.data.title, 'Review SWE lecture slides');
  });

  it('allows the owner to edit a saved task description', async () => {
    const owner = await createTestUser();
    const { tasks, token } = await createGoalWithTasks(owner);

    const response = await request(`/api/tasks/${tasks[0].id}`, {
      method: 'PATCH',
      token,
      body: {
        description: 'Review the lecture slides and take notes.',
      },
    });

    assert.equal(response.status, 200);
    assert.equal(
      response.body.task.description,
      'Review the lecture slides and take notes.',
    );
    assert.equal(response.body.task.title, tasks[0].title);

    const saved = await owner.dataClient
      .from('tasks')
      .select('description')
      .eq('id', tasks[0].id)
      .single();

    assert.ifError(saved.error);
    assert.equal(
      saved.data.description,
      'Review the lecture slides and take notes.',
    );
  });

  it('allows the owner to edit both the title and description', async () => {
    const owner = await createTestUser();
    const { goal, tasks, token } = await createGoalWithTasks(owner);

    const response = await request(`/api/tasks/${tasks[0].id}`, {
      method: 'PATCH',
      token,
      body: {
        title: 'Study for the final exam',
        description: 'Review all the modules before the final.',
      },
    });

    assert.equal(response.status, 200);

    const saved = await request(`/api/goals/${goal.id}/tasks`, {
      token,
    });

    assert.equal(saved.status, 200);
    assert.equal(saved.body.tasks.length, 3);
    assert.equal(saved.body.tasks[0].title, 'Study for the final exam');
    assert.equal(
      saved.body.tasks[0].description,
      'Review all the modules before the final.',
    );

    // Editing one task should not change the other tasks.
    assert.equal(saved.body.tasks[1].title, tasks[1].title);
    assert.equal(saved.body.tasks[2].title, tasks[2].title);
  });

  it('prevents another user from editing a task they do not own', async () => {
    const owner = await createTestUser();
    const other = await createTestUser();
    const { tasks } = await createGoalWithTasks(owner);

    const response = await request(`/api/tasks/${tasks[0].id}`, {
      method: 'PATCH',
      token: other.session.access_token,
      body: {
        title: 'Changed by another user',
      },
    });

    assert.equal(response.status, 404);
    assert.equal(response.body.error.code, 'TASK_NOT_FOUND');

    const saved = await owner.dataClient
      .from('tasks')
      .select('title')
      .eq('id', tasks[0].id)
      .single();

    assert.ifError(saved.error);
    assert.equal(saved.data.title, tasks[0].title);
  });

  it('prevents editing a task waiting for partner verification', async () => {
    const owner = await createTestUser();
    const partner = await createTestUser();
    const { goal, tasks, token } = await createGoalWithTasks(owner);

    await addAcceptedPartner(goal, token, partner);

    const completed = await request(`/api/tasks/${tasks[0].id}/complete`, {
      method: 'POST',
      token,
    });

    assert.equal(completed.status, 200);
    assert.equal(completed.body.task.status, 'pending_verification');

    const edited = await request(`/api/tasks/${tasks[0].id}`, {
      method: 'PATCH',
      token,
      body: {
        title: 'Updated after marking complete',
      },
    });

    assert.equal(edited.status, 409);
    assert.equal(edited.body.error.code, 'TASK_LOCKED');
  });

  it('prevents editing a task that has already been verified', async () => {
    const owner = await createTestUser();
    const { tasks, token } = await createGoalWithTasks(owner);

    // Tasks are verified automatically when there is no accepted partner.
    const completed = await request(`/api/tasks/${tasks[0].id}/complete`, {
      method: 'POST',
      token,
    });

    assert.equal(completed.status, 200);
    assert.equal(completed.body.task.status, 'verified');

    const edited = await request(`/api/tasks/${tasks[0].id}`, {
      method: 'PATCH',
      token,
      body: {
        title: 'Updated after verification',
      },
    });

    assert.equal(edited.status, 409);
    assert.equal(edited.body.error.code, 'TASK_LOCKED');
  });

  it('prevents editing tasks after the goal is completed', async () => {
    const owner = await createTestUser();
    const { goal, tasks, token } = await createGoalWithTasks(owner);

    // Complete all the tasks so the goal is marked as completed.
    for (const task of tasks) {
      const completed = await request(`/api/tasks/${task.id}/complete`, {
        method: 'POST',
        token,
      });

      assert.equal(completed.status, 200);
      assert.equal(completed.body.task.status, 'verified');
    }

    const outcome = await request(`/api/goals/${goal.id}/outcome`, {
      token,
    });

    assert.equal(outcome.status, 200);
    assert.equal(outcome.body.outcome.status, 'completed');

    const edited = await request(`/api/tasks/${tasks[0].id}`, {
      method: 'PATCH',
      token,
      body: {
        title: 'Updated after completing the goal',
      },
    });

    assert.equal(edited.status, 409);
    assert.equal(edited.body.error.code, 'GOAL_CLOSED');
  });

  // Test accountability partner invitations.
  it('allows the owner to invite an accountability partner', async () => {
    const owner = await createTestUser();
    const partner = await createTestUser();
    const { goal, token } = await createGoalWithTasks(owner);

    const response = await request(`/api/goals/${goal.id}/partner`, {
      method: 'POST',
      token,
      body: {
        email: partner.user.email,
      },
    });

    assert.equal(response.status, 201);
    assert.equal(response.body.invitation.goal_id, goal.id);
    assert.equal(response.body.invitation.partner_email, partner.user.email);
    assert.equal(response.body.invitation.status, 'pending');

    // Make sure the invitation was saved in Supabase.
    const saved = await owner.dataClient
      .from('partner_invitations')
      .select('status, partner_email')
      .eq('id', response.body.invitation.id)
      .single();

    assert.ifError(saved.error);
    assert.equal(saved.data.status, 'pending');
    assert.equal(saved.data.partner_email, partner.user.email);
  });

  it('shows the invitation to both the owner and the invited partner', async () => {
    const owner = await createTestUser();
    const partner = await createTestUser();
    const { goal, token } = await createGoalWithTasks(owner);

    const invitation = await request(`/api/goals/${goal.id}/partner`, {
      method: 'POST',
      token,
      body: {
        email: partner.user.email,
      },
    });

    assert.equal(invitation.status, 201);

    const sent = await request('/api/invitations', {
      token,
    });

    const received = await request('/api/invitations', {
      token: partner.session.access_token,
    });

    assert.equal(sent.status, 200);
    assert.equal(received.status, 200);

    const invitationId = invitation.body.invitation.id;

    assert.ok(sent.body.invitations.some(
      (item) => item.id === invitationId,
    ));

    assert.ok(received.body.invitations.some(
      (item) => item.id === invitationId,
    ));
  });

  it('allows the invited partner to accept an invitation', async () => {
    const owner = await createTestUser();
    const partner = await createTestUser();
    const { goal, token } = await createGoalWithTasks(owner);

    const accepted = await addAcceptedPartner(goal, token, partner);

    assert.equal(accepted.status, 'accepted');

    const saved = await owner.dataClient
      .from('partner_invitations')
      .select('status')
      .eq('id', accepted.id)
      .single();

    assert.ifError(saved.error);
    assert.equal(saved.data.status, 'accepted');

    // The partner should be able to view the goal after accepting.
    const sharedGoal = await request(`/api/goals/${goal.id}`, {
      token: partner.session.access_token,
    });

    assert.equal(sharedGoal.status, 200);
    assert.equal(sharedGoal.body.goal.id, goal.id);
  });

  it('allows the invited partner to decline an invitation', async () => {
    const owner = await createTestUser();
    const partner = await createTestUser();
    const { goal, token } = await createGoalWithTasks(owner);

    const invitation = await request(`/api/goals/${goal.id}/partner`, {
      method: 'POST',
      token,
      body: {
        email: partner.user.email,
      },
    });

    assert.equal(invitation.status, 201);

    const declined = await request(
      `/api/invitations/${invitation.body.invitation.id}/decline`,
      {
        method: 'POST',
        token: partner.session.access_token,
      },
    );

    assert.equal(declined.status, 200);
    assert.equal(declined.body.invitation.status, 'declined');

    const saved = await owner.dataClient
      .from('partner_invitations')
      .select('status')
      .eq('id', invitation.body.invitation.id)
      .single();

    assert.ifError(saved.error);
    assert.equal(saved.data.status, 'declined');

    // The partner should not have access after declining.
    const sharedGoal = await request(`/api/goals/${goal.id}`, {
      token: partner.session.access_token,
    });

    assert.equal(sharedGoal.status, 404);
  });

  it('prevents a user from inviting themselves as their partner', async () => {
    const owner = await createTestUser();
    const { goal, token } = await createGoalWithTasks(owner);

    const response = await request(`/api/goals/${goal.id}/partner`, {
      method: 'POST',
      token,
      body: {
        email: owner.user.email,
      },
    });

    assert.equal(response.status, 400);
    assert.equal(response.body.error.code, 'CANNOT_INVITE_SELF');
  });

  it('rejects an invitation sent to a user who does not exist', async () => {
    const owner = await createTestUser();
    const { goal, token } = await createGoalWithTasks(owner);

    const response = await request(`/api/goals/${goal.id}/partner`, {
      method: 'POST',
      token,
      body: {
        email: `missing-${randomUUID()}@example.com`,
      },
    });

    assert.equal(response.status, 404);
    assert.equal(response.body.error.code, 'PARTNER_NOT_FOUND');
  });

  it('prevents sending another invitation while one is pending', async () => {
    const owner = await createTestUser();
    const partner = await createTestUser();
    const { goal, token } = await createGoalWithTasks(owner);

    const first = await request(`/api/goals/${goal.id}/partner`, {
      method: 'POST',
      token,
      body: {
        email: partner.user.email,
      },
    });

    assert.equal(first.status, 201);

    const duplicate = await request(`/api/goals/${goal.id}/partner`, {
      method: 'POST',
      token,
      body: {
        email: partner.user.email,
      },
    });

    assert.equal(duplicate.status, 409);
    assert.equal(duplicate.body.error.code, 'INVITATION_EXISTS');

    // Only one invitation should be saved for this goal.
    const saved = await owner.dataClient
      .from('partner_invitations')
      .select('id')
      .eq('goal_id', goal.id);

    assert.ifError(saved.error);
    assert.equal(saved.data.length, 1);
  });

  it('prevents another user from accepting an invitation', async () => {
    const owner = await createTestUser();
    const partner = await createTestUser();
    const other = await createTestUser();
    const { goal, token } = await createGoalWithTasks(owner);

    const invitation = await request(`/api/goals/${goal.id}/partner`, {
      method: 'POST',
      token,
      body: {
        email: partner.user.email,
      },
    });

    assert.equal(invitation.status, 201);

    const response = await request(
      `/api/invitations/${invitation.body.invitation.id}/accept`,
      {
        method: 'POST',
        token: other.session.access_token,
      },
    );

    assert.equal(response.status, 404);
    assert.equal(response.body.error.code, 'INVITATION_NOT_FOUND');

    const saved = await owner.dataClient
      .from('partner_invitations')
      .select('status')
      .eq('id', invitation.body.invitation.id)
      .single();

    assert.ifError(saved.error);
    assert.equal(saved.data.status, 'pending');
  });

  it('prevents a partner from responding to an accepted invitation again', async () => {
    const owner = await createTestUser();
    const partner = await createTestUser();
    const { goal, token } = await createGoalWithTasks(owner);

    const accepted = await addAcceptedPartner(goal, token, partner);

    const response = await request(
      `/api/invitations/${accepted.id}/decline`,
      {
        method: 'POST',
        token: partner.session.access_token,
      },
    );

    assert.equal(response.status, 409);
    assert.equal(
      response.body.error.code,
      'INVITATION_ALREADY_RESPONDED',
    );

    // The original accepted status should stay the same.
    const saved = await owner.dataClient
      .from('partner_invitations')
      .select('status')
      .eq('id', accepted.id)
      .single();

    assert.ifError(saved.error);
    assert.equal(saved.data.status, 'accepted');
  });

  // Test creating and managing accountability pacts.
  it('allows the owner to create a pact with a virtual amount', async () => {
    const owner = await createTestUser();
    const partner = await createTestUser();
    const { goal, token } = await createGoalWithTasks(owner);

    await addAcceptedPartner(goal, token, partner);

    const response = await request(`/api/goals/${goal.id}/pact`, {
      method: 'POST',
      token,
      body: {
        stakeType: 'virtual_amount',
        virtualAmount: 25.50,
      },
    });

    assert.equal(response.status, 201);
    assert.equal(response.body.pact.goal_id, goal.id);
    assert.equal(response.body.pact.stake_type, 'virtual_amount');
    assert.equal(Number(response.body.pact.virtual_amount), 25.50);
    assert.equal(response.body.pact.status, 'active');

    // Make sure the pact was saved in Supabase.
    const saved = await owner.dataClient
      .from('pacts')
      .select('stake_type, virtual_amount, status')
      .eq('goal_id', goal.id)
      .single();

    assert.ifError(saved.error);
    assert.equal(saved.data.stake_type, 'virtual_amount');
    assert.equal(Number(saved.data.virtual_amount), 25.50);
    assert.equal(saved.data.status, 'active');
  });

  it('rejects a pact insert when a concurrent transaction resolves the goal first', async () => {
    const owner = await createTestUser();
    const partner = await createTestUser();
    const { goal, token } = await createGoalWithTasks(owner);
    await addAcceptedPartner(goal, token, partner);

    const connection = await pool.connect();
    try {
      await connection.query('BEGIN');
      await connection.query(
        "UPDATE public.goals SET status = 'missed', resolved_at = now() WHERE id = $1",
        [goal.id],
      );
      const insert = owner.dataClient.from('pacts').insert({
        goal_id: goal.id,
        user_id: owner.user.id,
        partner_id: partner.user.id,
        stake_type: 'virtual_amount',
        virtual_amount: 20,
        deadline: goal.deadline,
      }).then(result => result);
      await connection.query('COMMIT');

      const result = await insert;
      assert.equal(result.error?.message, 'GOAL_CLOSED');
      const saved = await request(`/api/goals/${goal.id}/pact`, { token });
      assert.equal(saved.status, 404);
    } finally {
      await connection.query('ROLLBACK');
      connection.release();
    }
  });

  it('allows the owner to create a pact with a custom consequence', async () => {
    const owner = await createTestUser();
    const partner = await createTestUser();
    const { goal, token } = await createGoalWithTasks(owner);

    await addAcceptedPartner(goal, token, partner);

    const response = await request(`/api/goals/${goal.id}/pact`, {
      method: 'POST',
      token,
      body: {
        stakeType: 'custom_consequence',
        consequence: 'Buy my study partner lunch',
      },
    });

    assert.equal(response.status, 201);
    assert.equal(response.body.pact.stake_type, 'custom_consequence');
    assert.equal(
      response.body.pact.consequence,
      'Buy my study partner lunch',
    );
    assert.equal(response.body.pact.status, 'active');

    const saved = await owner.dataClient
      .from('pacts')
      .select('consequence, virtual_amount')
      .eq('goal_id', goal.id)
      .single();

    assert.ifError(saved.error);
    assert.equal(saved.data.consequence, 'Buy my study partner lunch');
    assert.equal(saved.data.virtual_amount, null);
  });

  it('allows both the owner and partner to view their pact', async () => {
    const owner = await createTestUser();
    const partner = await createTestUser();
    const { goal, token } = await createGoalWithTasks(owner);

    await addAcceptedPartner(goal, token, partner);

    const created = await request(`/api/goals/${goal.id}/pact`, {
      method: 'POST',
      token,
      body: {
        stakeType: 'virtual_amount',
        virtualAmount: 20,
      },
    });

    assert.equal(created.status, 201);

    const ownerPact = await request(`/api/goals/${goal.id}/pact`, {
      token,
    });

    const partnerPact = await request(`/api/goals/${goal.id}/pact`, {
      token: partner.session.access_token,
    });

    assert.equal(ownerPact.status, 200);
    assert.equal(partnerPact.status, 200);
    assert.equal(ownerPact.body.pact.id, created.body.pact.id);
    assert.equal(partnerPact.body.pact.id, created.body.pact.id);
    assert.equal(Number(partnerPact.body.pact.virtual_amount), 20);
  });

  it('prevents creating a pact without an accepted partner', async () => {
    const owner = await createTestUser();
    const partner = await createTestUser();
    const { goal, token } = await createGoalWithTasks(owner);

    // Creating a pact without a partner should not work.
    const withoutPartner = await request(`/api/goals/${goal.id}/pact`, {
      method: 'POST',
      token,
      body: {
        stakeType: 'virtual_amount',
        virtualAmount: 15,
      },
    });

    assert.equal(withoutPartner.status, 409);
    assert.equal(withoutPartner.body.error.code, 'PARTNER_REQUIRED');

    const invitation = await request(`/api/goals/${goal.id}/partner`, {
      method: 'POST',
      token,
      body: {
        email: partner.user.email,
      },
    });

    assert.equal(invitation.status, 201);
    assert.equal(invitation.body.invitation.status, 'pending');

    // Sending an invitation is not enough. The partner has to accept.
    const pendingPartner = await request(`/api/goals/${goal.id}/pact`, {
      method: 'POST',
      token,
      body: {
        stakeType: 'virtual_amount',
        virtualAmount: 15,
      },
    });

    assert.equal(pendingPartner.status, 409);
    assert.equal(pendingPartner.body.error.code, 'PARTNER_REQUIRED');

    const saved = await owner.dataClient
      .from('pacts')
      .select('id')
      .eq('goal_id', goal.id);

    assert.ifError(saved.error);
    assert.equal(saved.data.length, 0);
  });

  it('prevents creating more than one pact for the same goal', async () => {
    const owner = await createTestUser();
    const partner = await createTestUser();
    const { goal, token } = await createGoalWithTasks(owner);

    await addAcceptedPartner(goal, token, partner);

    const first = await request(`/api/goals/${goal.id}/pact`, {
      method: 'POST',
      token,
      body: {
        stakeType: 'virtual_amount',
        virtualAmount: 25,
      },
    });

    assert.equal(first.status, 201);

    const duplicate = await request(`/api/goals/${goal.id}/pact`, {
      method: 'POST',
      token,
      body: {
        stakeType: 'virtual_amount',
        virtualAmount: 50,
      },
    });

    assert.equal(duplicate.status, 409);
    assert.equal(duplicate.body.error.code, 'PACT_EXISTS');

    // Make sure the original pact was not changed or duplicated.
    const saved = await owner.dataClient
      .from('pacts')
      .select('id, virtual_amount')
      .eq('goal_id', goal.id);

    assert.ifError(saved.error);
    assert.equal(saved.data.length, 1);
    assert.equal(saved.data[0].id, first.body.pact.id);
    assert.equal(Number(saved.data[0].virtual_amount), 25);
  });

  it('prevents unauthorized users from creating or viewing a pact', async () => {
    const owner = await createTestUser();
    const partner = await createTestUser();
    const other = await createTestUser();
    const { goal, token } = await createGoalWithTasks(owner);

    await addAcceptedPartner(goal, token, partner);

    // Only the goal owner should be able to create the pact.
    const partnerCreate = await request(`/api/goals/${goal.id}/pact`, {
      method: 'POST',
      token: partner.session.access_token,
      body: {
        stakeType: 'virtual_amount',
        virtualAmount: 30,
      },
    });

    assert.equal(partnerCreate.status, 404);
    assert.equal(partnerCreate.body.error.code, 'GOAL_NOT_FOUND');

    const created = await request(`/api/goals/${goal.id}/pact`, {
      method: 'POST',
      token,
      body: {
        stakeType: 'virtual_amount',
        virtualAmount: 20,
      },
    });

    assert.equal(created.status, 201);

    // A user who is not involved should not be able to view the pact.
    const otherPact = await request(`/api/goals/${goal.id}/pact`, {
      token: other.session.access_token,
    });

    assert.equal(otherPact.status, 404);

    const invisiblePact = await other.dataClient
      .from('pacts')
      .select('id')
      .eq('goal_id', goal.id);

    assert.ifError(invisiblePact.error);
    assert.deepEqual(invisiblePact.data, []);
  });

  // Test marking tasks as complete.
  it('allows the owner to complete a task without a partner', async () => {
    const owner = await createTestUser();
    const { tasks, token } = await createGoalWithTasks(owner);

    assert.equal(tasks[0].status, 'incomplete');

    const response = await request(`/api/tasks/${tasks[0].id}/complete`, {
      method: 'POST',
      token,
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.task.id, tasks[0].id);
    assert.equal(response.body.task.status, 'verified');
    assert.ok(response.body.task.completed_at);

    // Make sure the completed status was saved in Supabase.
    const saved = await owner.dataClient
      .from('tasks')
      .select('status, completed_at')
      .eq('id', tasks[0].id)
      .single();

    assert.ifError(saved.error);
    assert.equal(saved.data.status, 'verified');
    assert.ok(saved.data.completed_at);
  });

  it('marks a completed task as pending when there is an accepted partner', async () => {
    const owner = await createTestUser();
    const partner = await createTestUser();
    const { goal, tasks, token } = await createGoalWithTasks(owner);

    await addAcceptedPartner(goal, token, partner);

    const response = await request(`/api/tasks/${tasks[0].id}/complete`, {
      method: 'POST',
      token,
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.task.status, 'pending_verification');
    assert.ok(response.body.task.completed_at);

    // The task should stay pending until the partner reviews it.
    const saved = await owner.dataClient
      .from('tasks')
      .select('status, completed_at')
      .eq('id', tasks[0].id)
      .single();

    assert.ifError(saved.error);
    assert.equal(saved.data.status, 'pending_verification');
    assert.ok(saved.data.completed_at);
  });

  it('only changes the status of the task marked complete', async () => {
    const owner = await createTestUser();
    const { goal, tasks, token } = await createGoalWithTasks(owner);

    const response = await request(`/api/tasks/${tasks[0].id}/complete`, {
      method: 'POST',
      token,
    });

    assert.equal(response.status, 200);

    const saved = await request(`/api/goals/${goal.id}/tasks`, {
      token,
    });

    assert.equal(saved.status, 200);
    assert.equal(saved.body.tasks.length, 3);
    assert.equal(saved.body.tasks[0].status, 'verified');
    assert.equal(saved.body.tasks[1].status, 'incomplete');
    assert.equal(saved.body.tasks[2].status, 'incomplete');

    // The other tasks should not have a completion date.
    assert.equal(saved.body.tasks[1].completed_at, null);
    assert.equal(saved.body.tasks[2].completed_at, null);
  });

  it('does not change the completion date when a task is completed again', async () => {
    const owner = await createTestUser();
    const { tasks, token } = await createGoalWithTasks(owner);

    const first = await request(`/api/tasks/${tasks[0].id}/complete`, {
      method: 'POST',
      token,
    });

    assert.equal(first.status, 200);
    assert.equal(first.body.task.status, 'verified');
    assert.ok(first.body.task.completed_at);

    const second = await request(`/api/tasks/${tasks[0].id}/complete`, {
      method: 'POST',
      token,
    });

    assert.equal(second.status, 200);
    assert.equal(second.body.task.id, first.body.task.id);
    assert.equal(second.body.task.status, 'verified');

    // Completing the same task again should not change the original date.
    assert.equal(
      second.body.task.completed_at,
      first.body.task.completed_at,
    );
  });

  it('prevents another user or partner from completing the owners task', async () => {
    const owner = await createTestUser();
    const partner = await createTestUser();
    const other = await createTestUser();
    const { goal, tasks, token } = await createGoalWithTasks(owner);

    await addAcceptedPartner(goal, token, partner);

    const otherComplete = await request(`/api/tasks/${tasks[0].id}/complete`, {
      method: 'POST',
      token: other.session.access_token,
    });

    assert.equal(otherComplete.status, 404);
    assert.equal(otherComplete.body.error.code, 'TASK_NOT_FOUND');

    // Partners can review tasks but should not complete them for the owner.
    const partnerComplete = await request(`/api/tasks/${tasks[0].id}/complete`, {
      method: 'POST',
      token: partner.session.access_token,
    });

    assert.equal(partnerComplete.status, 404);
    assert.equal(partnerComplete.body.error.code, 'TASK_NOT_FOUND');

    const saved = await owner.dataClient
      .from('tasks')
      .select('status, completed_at')
      .eq('id', tasks[0].id)
      .single();

    assert.ifError(saved.error);
    assert.equal(saved.data.status, 'incomplete');
    assert.equal(saved.data.completed_at, null);
  });

  it('rejects a completion request for a task that does not exist', async () => {
    const owner = await createTestUser();

    const response = await request(`/api/tasks/${randomUUID()}/complete`, {
      method: 'POST',
      token: owner.session.access_token,
    });

    assert.equal(response.status, 404);
    assert.equal(response.body.error.code, 'TASK_NOT_FOUND');
  });

  // Test partner verification of completed tasks.
  it('allows the assigned partner to approve a completed task', async () => {
    const owner = await createTestUser();
    const partner = await createTestUser();
    const { goal, tasks, token } = await createGoalWithTasks(owner);

    await addAcceptedPartner(goal, token, partner);

    const completed = await request(`/api/tasks/${tasks[0].id}/complete`, {
      method: 'POST',
      token,
    });

    assert.equal(completed.status, 200);
    assert.equal(completed.body.task.status, 'pending_verification');

    const approved = await request(`/api/tasks/${tasks[0].id}/review`, {
      method: 'POST',
      token: partner.session.access_token,
      body: {
        decision: 'approve',
      },
    });

    assert.equal(approved.status, 200);
    assert.equal(approved.body.task.status, 'verified');

    // Make sure the approved status was saved in Supabase.
    const saved = await owner.dataClient
      .from('tasks')
      .select('status, completed_at')
      .eq('id', tasks[0].id)
      .single();

    assert.ifError(saved.error);
    assert.equal(saved.data.status, 'verified');
    assert.ok(saved.data.completed_at);
  });

  it('allows the assigned partner to reject a completed task', async () => {
    const owner = await createTestUser();
    const partner = await createTestUser();
    const { goal, tasks, token } = await createGoalWithTasks(owner);

    await addAcceptedPartner(goal, token, partner);

    const completed = await request(`/api/tasks/${tasks[0].id}/complete`, {
      method: 'POST',
      token,
    });

    assert.equal(completed.status, 200);
    assert.equal(completed.body.task.status, 'pending_verification');

    const rejected = await request(`/api/tasks/${tasks[0].id}/review`, {
      method: 'POST',
      token: partner.session.access_token,
      body: {
        decision: 'reject',
      },
    });

    assert.equal(rejected.status, 200);
    assert.equal(rejected.body.task.status, 'incomplete');
    assert.equal(rejected.body.task.completed_at, null);

    // A rejected task should go back to being incomplete.
    const saved = await owner.dataClient
      .from('tasks')
      .select('status, completed_at')
      .eq('id', tasks[0].id)
      .single();

    assert.ifError(saved.error);
    assert.equal(saved.data.status, 'incomplete');
    assert.equal(saved.data.completed_at, null);
  });

  it('shows completed tasks waiting for the partner to review', async () => {
    const owner = await createTestUser();
    const partner = await createTestUser();
    const { goal, tasks, token } = await createGoalWithTasks(owner);

    await addAcceptedPartner(goal, token, partner);

    const completed = await request(`/api/tasks/${tasks[0].id}/complete`, {
      method: 'POST',
      token,
    });

    assert.equal(completed.status, 200);

    const pending = await request('/api/reviews/pending', {
      token: partner.session.access_token,
    });

    assert.equal(pending.status, 200);
    assert.equal(pending.body.tasks.length, 1);
    assert.equal(pending.body.tasks[0].task_id, tasks[0].id);
    assert.equal(pending.body.tasks[0].goal_id, goal.id);
    assert.equal(pending.body.tasks[0].title, tasks[0].title);

    // Tasks that are still incomplete should not appear for review.
    assert.ok(!pending.body.tasks.some(
      (task) => task.task_id === tasks[1].id,
    ));

    assert.ok(!pending.body.tasks.some(
      (task) => task.task_id === tasks[2].id,
    ));
  });

  it('removes tasks from pending reviews after the partner responds', async () => {
    const owner = await createTestUser();
    const partner = await createTestUser();
    const { goal, tasks, token } = await createGoalWithTasks(owner);

    await addAcceptedPartner(goal, token, partner);

    for (const task of tasks.slice(0, 2)) {
      const completed = await request(`/api/tasks/${task.id}/complete`, {
        method: 'POST',
        token,
      });

      assert.equal(completed.status, 200);
      assert.equal(completed.body.task.status, 'pending_verification');
    }

    const beforeReview = await request('/api/reviews/pending', {
      token: partner.session.access_token,
    });

    assert.equal(beforeReview.status, 200);
    assert.equal(beforeReview.body.tasks.length, 2);

    const approved = await request(`/api/tasks/${tasks[0].id}/review`, {
      method: 'POST',
      token: partner.session.access_token,
      body: {
        decision: 'approve',
      },
    });

    assert.equal(approved.status, 200);

    const rejected = await request(`/api/tasks/${tasks[1].id}/review`, {
      method: 'POST',
      token: partner.session.access_token,
      body: {
        decision: 'reject',
      },
    });

    assert.equal(rejected.status, 200);

    const afterReview = await request('/api/reviews/pending', {
      token: partner.session.access_token,
    });

    assert.equal(afterReview.status, 200);
    assert.equal(afterReview.body.tasks.length, 0);
  });

  it('prevents the owner and unrelated users from verifying a task', async () => {
    const owner = await createTestUser();
    const partner = await createTestUser();
    const other = await createTestUser();
    const { goal, tasks, token } = await createGoalWithTasks(owner);

    await addAcceptedPartner(goal, token, partner);

    const completed = await request(`/api/tasks/${tasks[0].id}/complete`, {
      method: 'POST',
      token,
    });

    assert.equal(completed.status, 200);
    assert.equal(completed.body.task.status, 'pending_verification');

    const ownerReview = await request(`/api/tasks/${tasks[0].id}/review`, {
      method: 'POST',
      token,
      body: {
        decision: 'approve',
      },
    });

    assert.equal(ownerReview.status, 403);
    assert.equal(ownerReview.body.error.code, 'NOT_ASSIGNED_PARTNER');

    const otherReview = await request(`/api/tasks/${tasks[0].id}/review`, {
      method: 'POST',
      token: other.session.access_token,
      body: {
        decision: 'approve',
      },
    });

    assert.equal(otherReview.status, 403);
    assert.equal(otherReview.body.error.code, 'NOT_ASSIGNED_PARTNER');

    // The task should still be waiting for the actual partner.
    const saved = await owner.dataClient
      .from('tasks')
      .select('status')
      .eq('id', tasks[0].id)
      .single();

    assert.ifError(saved.error);
    assert.equal(saved.data.status, 'pending_verification');
  });

  it('prevents a partner from reviewing a task that is still incomplete', async () => {
    const owner = await createTestUser();
    const partner = await createTestUser();
    const { goal, tasks, token } = await createGoalWithTasks(owner);

    await addAcceptedPartner(goal, token, partner);

    const response = await request(`/api/tasks/${tasks[0].id}/review`, {
      method: 'POST',
      token: partner.session.access_token,
      body: {
        decision: 'approve',
      },
    });

    assert.equal(response.status, 409);
    assert.equal(response.body.error.code, 'TASK_NOT_PENDING');

    const saved = await owner.dataClient
      .from('tasks')
      .select('status')
      .eq('id', tasks[0].id)
      .single();

    assert.ifError(saved.error);
    assert.equal(saved.data.status, 'incomplete');
  });

  it('prevents a partner from reviewing an already verified task again', async () => {
    const owner = await createTestUser();
    const partner = await createTestUser();
    const { goal, tasks, token } = await createGoalWithTasks(owner);

    await addAcceptedPartner(goal, token, partner);

    const completed = await request(`/api/tasks/${tasks[0].id}/complete`, {
      method: 'POST',
      token,
    });

    assert.equal(completed.status, 200);

    const approved = await request(`/api/tasks/${tasks[0].id}/review`, {
      method: 'POST',
      token: partner.session.access_token,
      body: {
        decision: 'approve',
      },
    });

    assert.equal(approved.status, 200);
    assert.equal(approved.body.task.status, 'verified');

    const secondReview = await request(`/api/tasks/${tasks[0].id}/review`, {
      method: 'POST',
      token: partner.session.access_token,
      body: {
        decision: 'reject',
      },
    });

    assert.equal(secondReview.status, 409);
    assert.equal(secondReview.body.error.code, 'TASK_NOT_PENDING');

    const saved = await owner.dataClient
      .from('tasks')
      .select('status')
      .eq('id', tasks[0].id)
      .single();

    assert.ifError(saved.error);
    assert.equal(saved.data.status, 'verified');
  });

  it('allows the owner to resubmit a rejected task for verification', async () => {
    const owner = await createTestUser();
    const partner = await createTestUser();
    const { goal, tasks, token } = await createGoalWithTasks(owner);

    await addAcceptedPartner(goal, token, partner);

    const completed = await request(`/api/tasks/${tasks[0].id}/complete`, {
      method: 'POST',
      token,
    });

    assert.equal(completed.status, 200);

    const rejected = await request(`/api/tasks/${tasks[0].id}/review`, {
      method: 'POST',
      token: partner.session.access_token,
      body: {
        decision: 'reject',
      },
    });

    assert.equal(rejected.status, 200);
    assert.equal(rejected.body.task.status, 'incomplete');

    // The owner should be able to complete the task again.
    const resubmitted = await request(`/api/tasks/${tasks[0].id}/complete`, {
      method: 'POST',
      token,
    });

    assert.equal(resubmitted.status, 200);
    assert.equal(resubmitted.body.task.status, 'pending_verification');

    const approved = await request(`/api/tasks/${tasks[0].id}/review`, {
      method: 'POST',
      token: partner.session.access_token,
      body: {
        decision: 'approve',
      },
    });

    assert.equal(approved.status, 200);
    assert.equal(approved.body.task.status, 'verified');

    const saved = await owner.dataClient
      .from('tasks')
      .select('status')
      .eq('id', tasks[0].id)
      .single();

    assert.ifError(saved.error);
    assert.equal(saved.data.status, 'verified');
  });

  // Test the progress dashboard and task completion percentages.
  it('returns an empty dashboard when the user has no goals', async () => {
    const owner = await createTestUser();

    const response = await request('/api/dashboard', {
      token: owner.session.access_token,
    });

    assert.equal(response.status, 200);
    assert.deepEqual(response.body.goals, []);
  });

  it('shows the goals created by the user on their dashboard', async () => {
    const owner = await createTestUser();
    const { goal, token } = await createGoalWithTasks(owner);

    const secondGoal = await createGoal(
      token,
      'Finish my group project',
    );

    const response = await request('/api/dashboard', {
      token,
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.goals.length, 2);

    const studyGoal = response.body.goals.find(
      (item) => item.goal_id === goal.id,
    );

    const projectGoal = response.body.goals.find(
      (item) => item.goal_id === secondGoal.id,
    );

    assert.ok(studyGoal);
    assert.ok(projectGoal);
    assert.equal(studyGoal.title, goal.title);
    assert.equal(projectGoal.title, 'Finish my group project');
    assert.equal(studyGoal.role, 'owner');
    assert.equal(projectGoal.role, 'owner');
  });

  it('shows zero progress when none of the tasks are completed', async () => {
    const owner = await createTestUser();
    const { goal, token } = await createGoalWithTasks(owner);

    const response = await request(`/api/goals/${goal.id}/progress`, {
      token,
    });

    assert.equal(response.status, 200);

    const progress = response.body.progress;

    assert.equal(progress.goal_id, goal.id);
    assert.equal(progress.total_tasks, 3);
    assert.equal(progress.incomplete_tasks, 3);
    assert.equal(progress.pending_verification_tasks, 0);
    assert.equal(progress.verified_tasks, 0);
    assert.equal(progress.completion_percent, 0);
    assert.equal(progress.status, 'active');
    assert.equal(progress.progress_status, 'on_track');
  });

  it('updates the progress percentage as tasks are completed', async () => {
    const owner = await createTestUser();
    const { goal, tasks, token } = await createGoalWithTasks(owner);

    const first = await request(`/api/tasks/${tasks[0].id}/complete`, {
      method: 'POST',
      token,
    });

    assert.equal(first.status, 200);

    const firstProgress = await request(`/api/goals/${goal.id}/progress`, {
      token,
    });

    assert.equal(firstProgress.status, 200);
    assert.equal(firstProgress.body.progress.verified_tasks, 1);
    assert.equal(firstProgress.body.progress.incomplete_tasks, 2);
    assert.equal(firstProgress.body.progress.completion_percent, 33.33);

    const second = await request(`/api/tasks/${tasks[1].id}/complete`, {
      method: 'POST',
      token,
    });

    assert.equal(second.status, 200);

    const secondProgress = await request(`/api/goals/${goal.id}/progress`, {
      token,
    });

    assert.equal(secondProgress.status, 200);
    assert.equal(secondProgress.body.progress.verified_tasks, 2);
    assert.equal(secondProgress.body.progress.incomplete_tasks, 1);
    assert.equal(secondProgress.body.progress.completion_percent, 66.67);

    // Make sure the dashboard shows the same updated progress.
    const dashboard = await request('/api/dashboard', {
      token,
    });

    assert.equal(dashboard.status, 200);

    const updatedGoal = dashboard.body.goals.find(
      (item) => item.goal_id === goal.id,
    );

    assert.ok(updatedGoal);
    assert.equal(updatedGoal.completion_percent, 66.67);
  });

  it('only counts tasks toward progress after the partner approves them', async () => {
    const owner = await createTestUser();
    const partner = await createTestUser();
    const { goal, tasks, token } = await createGoalWithTasks(owner);

    await addAcceptedPartner(goal, token, partner);

    const completed = await request(`/api/tasks/${tasks[0].id}/complete`, {
      method: 'POST',
      token,
    });

    assert.equal(completed.status, 200);
    assert.equal(completed.body.task.status, 'pending_verification');

    const beforeReview = await request(`/api/goals/${goal.id}/progress`, {
      token,
    });

    assert.equal(beforeReview.status, 200);
    assert.equal(beforeReview.body.progress.pending_verification_tasks, 1);
    assert.equal(beforeReview.body.progress.verified_tasks, 0);
    assert.equal(beforeReview.body.progress.incomplete_tasks, 2);
    assert.equal(beforeReview.body.progress.completion_percent, 0);

    const approved = await request(`/api/tasks/${tasks[0].id}/review`, {
      method: 'POST',
      token: partner.session.access_token,
      body: {
        decision: 'approve',
      },
    });

    assert.equal(approved.status, 200);

    const afterReview = await request(`/api/goals/${goal.id}/progress`, {
      token,
    });

    assert.equal(afterReview.status, 200);
    assert.equal(afterReview.body.progress.pending_verification_tasks, 0);
    assert.equal(afterReview.body.progress.verified_tasks, 1);
    assert.equal(afterReview.body.progress.completion_percent, 33.33);
  });

  it('shows zero percent progress for a goal without any tasks', async () => {
    const owner = await createTestUser();
    const token = owner.session.access_token;

    const goal = await createGoal(
      token,
      'Start preparing for my final',
    );

    const response = await request(`/api/goals/${goal.id}/progress`, {
      token,
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.progress.total_tasks, 0);
    assert.equal(response.body.progress.incomplete_tasks, 0);
    assert.equal(response.body.progress.verified_tasks, 0);
    assert.equal(response.body.progress.pending_verification_tasks, 0);

    // A goal without tasks should still return a valid percentage.
    assert.equal(response.body.progress.completion_percent, 0);
  });

  it('shows shared goal progress on the accountability partners dashboard', async () => {
    const owner = await createTestUser();
    const partner = await createTestUser();
    const { goal, tasks, token } = await createGoalWithTasks(owner);

    await addAcceptedPartner(goal, token, partner);

    const completed = await request(`/api/tasks/${tasks[0].id}/complete`, {
      method: 'POST',
      token,
    });

    assert.equal(completed.status, 200);

    const approved = await request(`/api/tasks/${tasks[0].id}/review`, {
      method: 'POST',
      token: partner.session.access_token,
      body: {
        decision: 'approve',
      },
    });

    assert.equal(approved.status, 200);

    const ownerProgress = await request(`/api/goals/${goal.id}/progress`, {
      token,
    });

    const partnerDashboard = await request('/api/dashboard', {
      token: partner.session.access_token,
    });

    assert.equal(ownerProgress.status, 200);
    assert.equal(partnerDashboard.status, 200);

    const sharedGoal = partnerDashboard.body.goals.find(
      (item) => item.goal_id === goal.id,
    );

    assert.ok(sharedGoal);
    assert.equal(sharedGoal.role, 'partner');
    assert.equal(ownerProgress.body.progress.role, 'owner');
    assert.equal(sharedGoal.total_tasks, 3);
    assert.equal(sharedGoal.verified_tasks, 1);
    assert.equal(
      sharedGoal.completion_percent,
      ownerProgress.body.progress.completion_percent,
    );
  });

  it('prevents unrelated users from viewing another users goal progress', async () => {
    const owner = await createTestUser();
    const other = await createTestUser();
    const { goal } = await createGoalWithTasks(owner);

    const otherToken = other.session.access_token;

    const otherGoal = await createGoal(
      otherToken,
      'Complete my own assignment',
    );

    const response = await request('/api/dashboard', {
      token: otherToken,
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.goals.length, 1);
    assert.equal(response.body.goals[0].goal_id, otherGoal.id);

    // The dashboard should not include goals belonging to other users.
    assert.ok(!response.body.goals.some(
      (item) => item.goal_id === goal.id,
    ));

    const privateProgress = await request(`/api/goals/${goal.id}/progress`, {
      token: otherToken,
    });

    assert.equal(privateProgress.status, 404);
    assert.equal(privateProgress.body.error.code, 'GOAL_NOT_FOUND');
  });

  // Test the final outcome of a goal.
  it('marks a goal as completed when all tasks are verified', async () => {
    const owner = await createTestUser();
    const { goal, tasks, token } = await createGoalWithTasks(owner);

    for (const task of tasks) {
      const completed = await request(`/api/tasks/${task.id}/complete`, {
        method: 'POST',
        token,
      });

      assert.equal(completed.status, 200);
      assert.equal(completed.body.task.status, 'verified');
    }

    const response = await request(`/api/goals/${goal.id}/outcome`, {
      token,
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.outcome.goal_id, goal.id);
    assert.equal(response.body.outcome.status, 'completed');
    assert.equal(response.body.outcome.completed_tasks, 3);
    assert.equal(response.body.outcome.total_tasks, 3);
    assert.equal(response.body.outcome.completion_percent, 100);
    assert.ok(response.body.outcome.resolved_at);
    assert.equal(response.body.outcome.consequence_applies, false);

    // Make sure the final goal status was saved in Supabase.
    const saved = await owner.dataClient
      .from('goals')
      .select('status, resolved_at')
      .eq('id', goal.id)
      .single();

    assert.ifError(saved.error);
    assert.equal(saved.data.status, 'completed');
    assert.ok(saved.data.resolved_at);
  });

  it('keeps a goal active until the partner verifies all completed tasks', async () => {
    const owner = await createTestUser();
    const partner = await createTestUser();
    const { goal, tasks, token } = await createGoalWithTasks(owner);

    await addAcceptedPartner(goal, token, partner);

    for (const task of tasks) {
      const completed = await request(`/api/tasks/${task.id}/complete`, {
        method: 'POST',
        token,
      });

      assert.equal(completed.status, 200);
      assert.equal(completed.body.task.status, 'pending_verification');
    }

    const beforeReview = await request(`/api/goals/${goal.id}/outcome`, {
      token,
    });

    assert.equal(beforeReview.status, 200);
    assert.equal(beforeReview.body.outcome.status, 'active');
    assert.equal(beforeReview.body.outcome.completion_percent, 0);

    for (const task of tasks) {
      const approved = await request(`/api/tasks/${task.id}/review`, {
        method: 'POST',
        token: partner.session.access_token,
        body: {
          decision: 'approve',
        },
      });

      assert.equal(approved.status, 200);
    }

    const afterReview = await request(`/api/goals/${goal.id}/outcome`, {
      token,
    });

    assert.equal(afterReview.status, 200);
    assert.equal(afterReview.body.outcome.status, 'completed');
    assert.equal(afterReview.body.outcome.completion_percent, 100);
  });

  it('marks a goal as missed when the deadline passes with incomplete tasks', async () => {
    const owner = await createTestUser();
    const { goal, tasks, token } = await createGoalWithTasks(owner);

    const completed = await request(`/api/tasks/${tasks[0].id}/complete`, {
      method: 'POST',
      token,
    });

    assert.equal(completed.status, 200);

    // Move the test goal deadline into the past without waiting for it to expire.
    await pool.query(
      'UPDATE public.goals SET deadline = $1 WHERE id = $2 AND user_id = $3',
      [
        new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
        goal.id,
        owner.user.id,
      ],
    );

    const response = await request(`/api/goals/${goal.id}/outcome`, {
      token,
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.outcome.status, 'missed');
    assert.equal(response.body.outcome.completed_tasks, 1);
    assert.equal(response.body.outcome.total_tasks, 3);
    assert.equal(response.body.outcome.completion_percent, 33.33);
    assert.ok(response.body.outcome.resolved_at);

    const saved = await owner.dataClient
      .from('goals')
      .select('status')
      .eq('id', goal.id)
      .single();

    assert.ifError(saved.error);
    assert.equal(saved.data.status, 'missed');
  });

  it('marks an expired goal without any tasks as missed', async () => {
    const owner = await createTestUser();
    const token = owner.session.access_token;

    const goal = await createGoal(token, 'Prepare for my final exam');

    await pool.query(
      'UPDATE public.goals SET deadline = $1 WHERE id = $2 AND user_id = $3',
      [
        new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
        goal.id,
        owner.user.id,
      ],
    );

    const response = await request(`/api/goals/${goal.id}/outcome`, {
      token,
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.outcome.status, 'missed');
    assert.equal(response.body.outcome.total_tasks, 0);
    assert.equal(response.body.outcome.completed_tasks, 0);
    assert.equal(response.body.outcome.completion_percent, 0);
  });

  it('marks the accountability pact as honored when the goal is completed', async () => {
    const owner = await createTestUser();
    const partner = await createTestUser();
    const { goal, tasks, token } = await createGoalWithTasks(owner);

    await addAcceptedPartner(goal, token, partner);

    const pact = await request(`/api/goals/${goal.id}/pact`, {
      method: 'POST',
      token,
      body: {
        stakeType: 'virtual_amount',
        virtualAmount: 25,
      },
    });

    assert.equal(pact.status, 201);

    for (const task of tasks) {
      const completed = await request(`/api/tasks/${task.id}/complete`, {
        method: 'POST',
        token,
      });

      assert.equal(completed.status, 200);

      const approved = await request(`/api/tasks/${task.id}/review`, {
        method: 'POST',
        token: partner.session.access_token,
        body: {
          decision: 'approve',
        },
      });

      assert.equal(approved.status, 200);
    }

    const response = await request(`/api/goals/${goal.id}/outcome`, {
      token,
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.outcome.status, 'completed');
    assert.equal(response.body.outcome.pact.status, 'honored');
    assert.equal(response.body.outcome.consequence_applies, false);

    const saved = await owner.dataClient
      .from('pacts')
      .select('status')
      .eq('goal_id', goal.id)
      .single();

    assert.ifError(saved.error);
    assert.equal(saved.data.status, 'honored');
  });

  it('applies the accountability consequence when the goal is missed', async () => {
    const owner = await createTestUser();
    const partner = await createTestUser();
    const { goal, token } = await createGoalWithTasks(owner);

    await addAcceptedPartner(goal, token, partner);

    const pact = await request(`/api/goals/${goal.id}/pact`, {
      method: 'POST',
      token,
      body: {
        stakeType: 'custom_consequence',
        consequence: 'Buy my study partner lunch',
      },
    });

    assert.equal(pact.status, 201);

    const expiredDeadline = new Date(
      Date.now() - 24 * 60 * 60 * 1000,
    ).toISOString();

    // Update only the goal and pact created for this test.
    await pool.query(
      'UPDATE public.goals SET deadline = $1 WHERE id = $2 AND user_id = $3',
      [expiredDeadline, goal.id, owner.user.id],
    );

    await pool.query(
      'UPDATE public.pacts SET deadline = $1 WHERE goal_id = $2 AND user_id = $3',
      [expiredDeadline, goal.id, owner.user.id],
    );

    const response = await request(`/api/goals/${goal.id}/outcome`, {
      token,
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.outcome.status, 'missed');
    assert.equal(response.body.outcome.pact.status, 'forfeited');
    assert.equal(response.body.outcome.consequence_applies, true);
    assert.equal(
      response.body.outcome.pact.consequence,
      'Buy my study partner lunch',
    );

    const saved = await owner.dataClient
      .from('pacts')
      .select('status')
      .eq('goal_id', goal.id)
      .single();

    assert.ifError(saved.error);
    assert.equal(saved.data.status, 'forfeited');
  });

  it('shows completed and missed goals in the users goal history', async () => {
    const owner = await createTestUser();

    const completedGoal = await createGoalWithTasks(owner);
    const missedGoal = await createGoalWithTasks(owner);
    const activeGoal = await createGoalWithTasks(owner);

    const token = owner.session.access_token;

    for (const task of completedGoal.tasks) {
      const completed = await request(`/api/tasks/${task.id}/complete`, {
        method: 'POST',
        token,
      });

      assert.equal(completed.status, 200);
    }

    await pool.query(
      'UPDATE public.goals SET deadline = $1 WHERE id = $2 AND user_id = $3',
      [
        new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
        missedGoal.goal.id,
        owner.user.id,
      ],
    );

    const response = await request('/api/goals/outcomes', {
      token,
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.outcomes.length, 2);

    const completed = response.body.outcomes.find(
      (item) => item.goal_id === completedGoal.goal.id,
    );

    const missed = response.body.outcomes.find(
      (item) => item.goal_id === missedGoal.goal.id,
    );

    assert.ok(completed);
    assert.ok(missed);
    assert.equal(completed.status, 'completed');
    assert.equal(missed.status, 'missed');

    // Goals that are still active should not appear in the history.
    assert.ok(!response.body.outcomes.some(
      (item) => item.goal_id === activeGoal.goal.id,
    ));
  });

  it('allows the user to filter their goal history by outcome', async () => {
    const owner = await createTestUser();
    const completedGoal = await createGoalWithTasks(owner);
    const missedGoal = await createGoalWithTasks(owner);
    const token = owner.session.access_token;

    for (const task of completedGoal.tasks) {
      const completed = await request(`/api/tasks/${task.id}/complete`, {
        method: 'POST',
        token,
      });

      assert.equal(completed.status, 200);
    }

    await pool.query(
      'UPDATE public.goals SET deadline = $1 WHERE id = $2 AND user_id = $3',
      [
        new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
        missedGoal.goal.id,
        owner.user.id,
      ],
    );

    const completed = await request('/api/goals/outcomes?status=completed', {
      token,
    });

    const missed = await request('/api/goals/outcomes?status=missed', {
      token,
    });

    assert.equal(completed.status, 200);
    assert.equal(missed.status, 200);

    assert.equal(completed.body.outcomes.length, 1);
    assert.equal(completed.body.outcomes[0].goal_id, completedGoal.goal.id);
    assert.equal(completed.body.outcomes[0].status, 'completed');

    assert.equal(missed.body.outcomes.length, 1);
    assert.equal(missed.body.outcomes[0].goal_id, missedGoal.goal.id);
    assert.equal(missed.body.outcomes[0].status, 'missed');
  });

  it('prevents unrelated users from viewing another users goal outcomes', async () => {
    const owner = await createTestUser();
    const other = await createTestUser();
    const { goal, tasks, token } = await createGoalWithTasks(owner);

    for (const task of tasks) {
      const completed = await request(`/api/tasks/${task.id}/complete`, {
        method: 'POST',
        token,
      });

      assert.equal(completed.status, 200);
    }

    const ownerOutcome = await request(`/api/goals/${goal.id}/outcome`, {
      token,
    });

    assert.equal(ownerOutcome.status, 200);
    assert.equal(ownerOutcome.body.outcome.status, 'completed');

    const otherOutcome = await request(`/api/goals/${goal.id}/outcome`, {
      token: other.session.access_token,
    });

    assert.equal(otherOutcome.status, 404);
    assert.equal(otherOutcome.body.error.code, 'GOAL_NOT_FOUND');

    const otherHistory = await request('/api/goals/outcomes', {
      token: other.session.access_token,
    });

    assert.equal(otherHistory.status, 200);
    assert.deepEqual(otherHistory.body.outcomes, []);
  });
});