import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { ApiError } from './api'
import type { ApiClient } from './api'
import type { Goal, Invitation, PactInput, PactSummary, Task } from './types'

const field = 'w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm'
const panel = 'rounded-2xl border border-zinc-200 bg-white p-5'
const primary = 'rounded-xl bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50'
const secondary = 'rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm font-medium hover:bg-zinc-50 disabled:opacity-50'

export function message(error: unknown) {
  return error instanceof Error ? error.message : 'The request could not be completed.'
}

export function useResource<T>(load: () => Promise<T>, sourceRevision = 0) {
  const [value, setValue] = useState<T>()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    void load().then(
      result => { if (active) setValue(result) },
      cause => { if (active) setError(message(cause)) },
    ).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [load, revision, sourceRevision])
  return { value, setValue, error, loading, reload: () => setRevision(current => current + 1) }
}

export function LoadFeedback({ loading, error, reload }: { loading: boolean; error: string; reload: () => void }) {
  return <>
    {loading && <p role="status" className="my-2 text-sm text-zinc-500">Loading…</p>}
    {error && <div className="my-2 flex items-center gap-3">
      <p role="alert" className="text-sm text-red-700">{error}</p>
      <button className={secondary} onClick={reload}>Retry</button>
    </div>}
  </>
}

function useAction() {
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const [error, setError] = useState('')
  async function run(action: () => Promise<void>) {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (cause) {
      setError(message(cause))
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  return { busy, error, setError, run }
}

const taskLabels = { incomplete: 'Incomplete', pending_verification: 'Pending verification', verified: 'Verified' }

export function TaskCard({ task, editable, completable = false, api, onChanged }: {
  task: Task; editable: boolean; completable?: boolean; api: ApiClient; onChanged: (task: Task) => void
}) {
  const [draft, setDraft] = useState<Pick<Task, 'title' | 'description'> | null>(null)
  const { busy, error, setError, run } = useAction()
  const status = task.status ?? 'incomplete'
  function save(event: FormEvent) {
    event.preventDefault()
    if (!draft) return
    const title = draft.title.trim()
    const description = draft.description.trim()
    if (!title || title.length > 120 || !description || description.length > 1000) {
      setError('Enter a title of 1–120 characters and a description of 1–1,000 characters.')
      return
    }
    void run(async () => {
      onChanged(await api.updateTask(task.id, { title, description }))
      setDraft(null)
    })
  }

  return <article className={panel}>
    <div className="flex gap-3">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-indigo-50 font-mono text-xs text-indigo-700">{task.display_order}</span>
      <div className="min-w-0 flex-1">
        <h3 className="font-semibold text-zinc-900">{task.title}</h3>
        <p className="mt-1 whitespace-pre-wrap text-sm text-zinc-500">{task.description}</p>
        <p className="mt-2 text-xs font-medium text-indigo-700">{taskLabels[status]}</p>
        {draft ? <form noValidate onSubmit={save} className="mt-3 space-y-3">
          <label className="block text-sm">Task title<input className={field} value={draft.title} onChange={event => setDraft({ ...draft, title: event.target.value })} /></label>
          <label className="block text-sm">Task description<textarea className={field} value={draft.description} onChange={event => setDraft({ ...draft, description: event.target.value })} /></label>
          <div className="flex gap-2">
            <button className={primary} disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
            <button type="button" className={secondary} disabled={busy} onClick={() => { setDraft(null); setError('') }}>Cancel</button>
          </div>
        </form> : status === 'incomplete' && <div className="mt-3 flex flex-wrap gap-2">
          {editable && <button className={secondary} disabled={busy} onClick={() => {
            setError('')
            setDraft({ title: task.title, description: task.description })
          }}>Edit task</button>}
          {completable && <button className={primary} disabled={busy} onClick={() => void run(async () => {
            onChanged(await api.completeTask(task.id))
          })}>{busy ? 'Submitting…' : 'Mark complete'}</button>}
        </div>}
        {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      </div>
    </div>
  </article>
}

export function PactDetails({ pact }: { pact: PactSummary }) {
  return <div className="text-sm text-zinc-700">
    <p>{pact.stake_type === 'virtual_amount' ? `Virtual stake: ${pact.virtual_amount}` : pact.consequence}</p>
    <p className="mt-1 capitalize">Pact {pact.status}</p>
  </div>
}

function PactForm({ partner, deadline, onSave, busy }: {
  partner: string; deadline: string; onSave: (input: PactInput) => void; busy: boolean
}) {
  const [type, setType] = useState<PactInput['stakeType']>('virtual_amount')
  const [amount, setAmount] = useState('')
  const [consequence, setConsequence] = useState('')
  const [review, setReview] = useState<PactInput | null>(null)
  const [error, setError] = useState('')
  function prepare(event: FormEvent) {
    event.preventDefault()
    const value = Number(amount)
    const text = consequence.trim()
    if (type === 'virtual_amount' && (!Number.isFinite(value) || value <= 0 || value > 1_000_000
      || Math.abs(value * 100 - Math.round(value * 100)) > 0.000001)) {
      setError('Enter a virtual amount greater than 0 and up to 1,000,000 with at most two decimal places.')
      return
    }
    if (type === 'custom_consequence' && (!text || text.length > 500)) {
      setError('Enter a consequence of 1–500 characters.')
      return
    }
    setError('')
    setReview(type === 'virtual_amount'
      ? { stakeType: type, virtualAmount: value }
      : { stakeType: type, consequence: text })
  }

  if (review) return <div className="space-y-2">
    <h3 className="font-medium">Review pact</h3>
    <p className="text-sm">Partner: {partner}</p>
    <p className="text-sm">Deadline: {deadline.slice(0, 10)}</p>
    <p className="text-sm">{review.stakeType === 'virtual_amount' ? `Virtual stake: ${review.virtualAmount}` : review.consequence}</p>
    <div className="flex gap-2">
      <button className={secondary} disabled={busy} onClick={() => setReview(null)}>Edit pact</button>
      <button className={primary} disabled={busy} onClick={() => onSave(review)}>{busy ? 'Saving…' : 'Save pact'}</button>
    </div>
  </div>

  return <form noValidate onSubmit={prepare} className="space-y-3">
    <label className="block text-sm">Stake type
      <select className={field} value={type} onChange={event => setType(event.target.value as PactInput['stakeType'])}>
        <option value="virtual_amount">Virtual amount</option>
        <option value="custom_consequence">Custom consequence</option>
      </select>
    </label>
    {type === 'virtual_amount'
      ? <label className="block text-sm">Virtual amount<input type="number" step="0.01" className={field} value={amount} onChange={event => setAmount(event.target.value)} /></label>
      : <label className="block text-sm">Custom consequence<textarea className={field} value={consequence} onChange={event => setConsequence(event.target.value)} /></label>}
    <button className={primary}>Review pact</button>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
  </form>
}

export function GoalAccountability({ goal, owner, active, api, onChanged, revision }: {
  goal: Pick<Goal, 'id' | 'deadline'>; owner: boolean; active: boolean; api: ApiClient; onChanged: () => void; revision: number
}) {
  const [email, setEmail] = useState('')
  const { busy, error, setError, run } = useAction()
  const load = useCallback(async () => {
    const pact = api.getPact(goal.id).catch(cause => {
      if (cause instanceof ApiError && cause.code === 'PACT_NOT_FOUND') return null
      throw cause
    })
    const [invitations, savedPact] = await Promise.all([api.listInvitations(), pact])
    const related = invitations.filter(item => item.goal_id === goal.id)
    const invitation = related.find(item => item.status !== 'declined') ?? related[0]
    return { invitation, pact: savedPact }
  }, [api, goal.id])
  const details = useResource<{ invitation?: Invitation; pact: PactSummary | null }>(load, revision)
  const state = details.value


  function invite(event: FormEvent) {
    event.preventDefault()
    const address = email.trim().toLowerCase()
    if (address.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
      setError('Enter a valid registered email address.')
      return
    }
    void run(async () => {
      const invitation = await api.invitePartner(goal.id, { email: address })
      details.setValue(current => ({ pact: current?.pact ?? null, invitation: { ...invitation, role: 'owner' } }))
      setEmail('')
      details.reload()
      onChanged()
    })
  }
  function save(input: PactInput) {
    void run(async () => {
      const pact = await api.createPact(goal.id, input)
      details.setValue(current => ({ ...current, pact }))
      details.reload()
      onChanged()
    })
  }
  const invitation = state?.invitation
  const accepted = invitation?.status === 'accepted'
  return <section className={`${panel} mt-6 space-y-4`}>
    <h2 className="font-semibold">Accountability</h2>
    <LoadFeedback {...details} />
    {state && <>
      {invitation && <p className="text-sm">{owner ? invitation.partner_email : invitation.owner_email} · <span className="capitalize">{invitation.status}</span></p>}
      {owner && active && (!invitation || invitation.status === 'declined') &&
        <form noValidate onSubmit={invite} className="flex flex-wrap items-end gap-2">
          <label className="flex-1 text-sm">Partner email<input className={field} type="email" value={email} onChange={event => setEmail(event.target.value)} /></label>
          <button className={primary} disabled={busy}>{busy ? 'Sending…' : 'Send invitation'}</button>
        </form>}
      {state.pact ? <PactDetails pact={state.pact} /> : owner && active && (accepted
        ? <PactForm partner={invitation.partner_email} deadline={goal.deadline} onSave={save} busy={busy} />
        : <p className="text-sm text-zinc-500">An accepted partner is required to create a pact.</p>)}
    </>}
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
  </section>
}

function QueueCard({ children }: { children: ReactNode }) {
  return <div className={`${panel} space-y-2`}>{children}</div>
}

export function Invitations({ api, onChanged }: { api: ApiClient; onChanged: () => void }) {
  const queue = useResource(api.listInvitations)
  const action = useAction()
  const received = queue.value?.filter(item => item.role === 'partner')
  function respond(id: string, accept: boolean) {
    void action.run(async () => {
      const result = await (accept ? api.acceptInvitation(id) : api.declineInvitation(id))
      queue.setValue(current => current?.map(item => item.id === id ? { ...result, role: item.role } : item))
      queue.reload()
      onChanged()
    })
  }
  return <section className="max-w-3xl space-y-3 p-8">
    <h1 className="text-2xl font-semibold">Invitations</h1>
    <LoadFeedback {...queue} />
    {action.error && <p role="alert" className="text-sm text-red-700">{action.error}</p>}
    {received?.length === 0 && <QueueCard>No received invitations.</QueueCard>}
    {received?.map(item => <QueueCard key={item.id}>
      <h2 className="font-semibold">{item.goal_title}</h2>
      <p className="text-sm">{item.owner_email} · <span className="capitalize">{item.status}</span></p>
      {item.status === 'pending' && <div className="flex gap-2">
        <button className={primary} disabled={action.busy} onClick={() => respond(item.id, true)}>Accept invitation</button>
        <button className={secondary} disabled={action.busy} onClick={() => respond(item.id, false)}>Decline invitation</button>
      </div>}
    </QueueCard>)}
    {action.busy && <p role="status" className="text-sm">Saving response…</p>}
  </section>
}

export function Reviews({ api, onChanged }: { api: ApiClient; onChanged: () => void }) {
  const queue = useResource(api.listPendingReviews)
  const action = useAction()
  function review(id: string, decision: 'approve' | 'reject') {
    void action.run(async () => {
      await api.reviewTask(id, { decision })
      queue.setValue(current => current?.filter(item => item.task_id !== id))
      queue.reload()
      onChanged()
    })
  }
  return <section className="max-w-3xl space-y-3 p-8">
    <h1 className="text-2xl font-semibold">Task verification</h1>
    <LoadFeedback {...queue} />
    {action.error && <p role="alert" className="text-sm text-red-700">{action.error}</p>}
    {queue.value?.length === 0 && <QueueCard>No tasks awaiting verification.</QueueCard>}
    {queue.value?.map(task => <QueueCard key={task.task_id}>
      <p className="text-xs text-zinc-500">{task.goal_title} · {task.owner_email}</p>
      <h2 className="font-semibold">{task.title}</h2>
      <p className="whitespace-pre-wrap text-sm">{task.description}</p>
      <div className="flex gap-2">
        <button className={primary} disabled={action.busy} onClick={() => review(task.task_id, 'approve')}>Approve task</button>
        <button className={secondary} disabled={action.busy} onClick={() => review(task.task_id, 'reject')}>Reject task</button>
      </div>
    </QueueCard>)}
    {action.busy && <p role="status" className="text-sm">Saving review…</p>}
  </section>
}
