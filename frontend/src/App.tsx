import { useState, useEffect, useRef, useCallback } from 'react'
import {
  ApiError,
  defaultApiClient,
} from './api'
import type { ApiClient } from './api'
import type { AuthSession, DashboardGoal, Goal, GoalStatus, Task } from './types'
import { GoalAccountability, Invitations, LoadFeedback, PactDetails, Reviews, TaskCard, message, useResource } from './Accountability'
import GoalOutcome from './GoalOutcome'

// ─── Types ───────────────────────────────────────────────────────────────────

type Screen = 'dashboard' | 'create' | 'detail' | 'invitations' | 'verify' | 'outcome' | 'history'
type GoalDetailData = Pick<Goal, 'id' | 'title' | 'description' | 'deadline' | 'status'> & { tasks: Task[] }
type ManualTaskDraft = { id: string; title: string; description: string }

// ─── Utilities ────────────────────────────────────────────────────────────────

function cn(...classes: (string | undefined | boolean | null)[]) {
  return classes.filter(Boolean).join(' ')
}

function fmtDate(d: string) {
  return new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

function genId() {
  return Math.random().toString(36).slice(2, 9)
}

// ─── Icons ────────────────────────────────────────────────────────────────────

const icons = {
  home: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z"/><polyline points="9,22 9,12 15,12 15,22"/>
    </svg>
  ),
  history: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="12,8 12,12 14,14"/><path d="M3.05 11a9 9 0 1 0 .5-4.5"/><polyline points="3,2 3,7 8,7"/>
    </svg>
  ),
  user: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2"/><circle cx="12" cy="7" r="4"/>
    </svg>
  ),
  check: (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="20,6 9,17 4,12"/>
    </svg>
  ),
  plus: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
    </svg>
  ),
  chevRight: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="9,18 15,12 9,6"/>
    </svg>
  ),
  chevLeft: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="15,18 9,12 15,6"/>
    </svg>
  ),
  trash: (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="3,6 5,6 21,6"/><path d="M19,6l-1,14a2 2 0 01-2 2H8a2 2 0 01-2-2L5,6"/><path d="M10,11v6"/><path d="M14,11v6"/><path d="M9,6V4a1 1 0 011-1h4a1 1 0 011 1v2"/>
    </svg>
  ),
  sparkles: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3l1.5 4.5L18 9l-4.5 1.5L12 15l-1.5-4.5L6 9l4.5-1.5z"/><path d="M19 3l.6 1.8 1.8.6-1.8.6L19 7.8l-.6-1.8-1.8-.6 1.8-.6z"/><path d="M5 18l.4 1.2 1.2.4-1.2.4L5 21.2l-.4-1.2-1.2-.4 1.2-.4z"/>
    </svg>
  ),
  clock: (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10"/><polyline points="12,6 12,12 16,14"/>
    </svg>
  ),
  arrowRight: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="5" y1="12" x2="19" y2="12"/><polyline points="12,5 19,12 12,19"/>
    </svg>
  ),
}

// ─── Base Components ──────────────────────────────────────────────────────────

function ProgressBar({ value, label }: { value: number; label: string }) {
  const color = value === 100 ? 'bg-emerald-500' : value >= 60 ? 'bg-emerald-400' : value >= 30 ? 'bg-amber-400' : 'bg-orange-400'
  return (
    <div role="progressbar" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}
      className="h-1.5 overflow-hidden rounded-full bg-zinc-100">
      <div className={cn('h-full rounded-full transition-all duration-700', color)} style={{ width: `${value}%` }} />
    </div>
  )
}

function Btn({
  children, onClick, variant = 'primary', size = 'md', disabled, className, fullWidth,
}: {
  children: React.ReactNode; onClick?: () => void; variant?: 'primary' | 'secondary' | 'ghost' | 'success' | 'danger' | 'accent'
  size?: 'sm' | 'md' | 'lg'; disabled?: boolean; className?: string; fullWidth?: boolean
}) {
  const variants = {
    primary: 'bg-zinc-900 text-white hover:bg-zinc-800 active:scale-[0.98]',
    secondary: 'bg-white text-zinc-700 border border-zinc-200 hover:bg-zinc-50 active:scale-[0.98]',
    ghost: 'text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 active:scale-[0.98]',
    success: 'bg-emerald-500 text-white hover:bg-emerald-600 active:scale-[0.98]',
    danger: 'bg-red-500 text-white hover:bg-red-600 active:scale-[0.98]',
    accent: 'bg-indigo-600 text-white hover:bg-indigo-700 active:scale-[0.98]',
  }
  const sizes = { sm: 'px-3 py-1.5 text-xs', md: 'px-4 py-2 text-sm', lg: 'px-6 py-3 text-sm' }
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-xl font-medium transition-all duration-150 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed select-none',
        variants[variant], sizes[size], fullWidth && 'w-full', className
      )}
    >
      {children}
    </button>
  )
}

function Card({ children, className, onClick }: { children: React.ReactNode; className?: string; onClick?: () => void }) {
  return (
    <div
      onClick={onClick}
      className={cn(
        'bg-white rounded-2xl border border-zinc-100 shadow-sm',
        onClick && 'cursor-pointer hover:border-zinc-200 hover:shadow-md transition-all duration-200',
        className
      )}
    >
      {children}
    </div>
  )
}

function StatCard({ label, value, sub, accent }: { label: string; value: string; sub?: string; accent?: string }) {
  return (
    <Card className="p-5">
      <p className="text-xs font-mono text-zinc-400 uppercase tracking-wider mb-2">{label}</p>
      <p className={cn('text-2xl font-semibold text-zinc-900', accent)}>{value}</p>
      {sub && <p className="text-xs text-zinc-400 mt-1">{sub}</p>}
    </Card>
  )
}

// ─── Sidebar ──────────────────────────────────────────────────────────────────

function Sidebar({
  screen, setScreen, email, onLogout,
}: {
  screen: Screen
  setScreen: (s: Screen) => void
  email: string
  onLogout: () => void
}) {
  const items = [
    { id: 'dashboard', label: 'Dashboard', icon: icons.home },
    { id: 'history', label: 'History', icon: icons.history },
    { id: 'invitations', label: 'Invitations', icon: icons.user },
    { id: 'verify', label: 'Verify tasks', icon: icons.check },
  ] as const

  return (
    <aside className="w-56 shrink-0 bg-[#161514] flex flex-col h-screen sticky top-0 border-r border-black/10">
      {/* Logo */}
      <div className="px-5 pt-6 pb-4">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 bg-indigo-500 rounded-lg flex items-center justify-center">
            <span className="text-white font-bold text-sm">W</span>
          </div>
          <span className="text-white font-semibold text-base tracking-tight">Wagerly</span>
        </div>
      </div>

      {/* Create CTA */}
      <div className="px-3 pb-2">
        <button
          onClick={() => setScreen('create')}
          className="w-full flex items-center gap-2 px-3 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium rounded-xl transition-colors cursor-pointer"
        >
          {icons.plus} New Goal
        </button>
      </div>

      <div className="px-3 py-2 flex-1">
        <p className="px-2 py-1 text-xs font-mono uppercase tracking-wider mb-1 text-[#e5f6ff]/40">Menu</p>
        {items.map(({ id, label, icon }) => (
          <button
            key={id}
            onClick={() => setScreen(id)}
            aria-current={screen === id ? 'page' : undefined}
            className={cn(
              "w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer mb-0.5",
              (screen === id || (screen === 'detail' && id === 'dashboard'))
                ? "bg-white/15 text-[#e5f6ff]"
                : "text-[#e5f6ff]/60 hover:text-[#e5f6ff] hover:bg-white/10"
            )}
          >
            {icon} {label}
          </button>
        ))}
      </div>

      <div className="px-4 py-4 border-t border-white/10">
        <div className="flex items-center gap-2.5 mb-2">
          <div className="w-7 h-7 rounded-full bg-white/10 flex items-center justify-center text-[#e5f6ff]/80">
            {icons.user}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-[10px] font-mono text-[#e5f6ff]/40 uppercase tracking-wider leading-none">Profile</p>
            <p className="text-xs text-[#e5f6ff] font-medium truncate mt-0.5" title={email}>{email}</p>
          </div>
        </div>
        <button onClick={onLogout} className="text-xs text-[#d42295] hover:underline transition-colors cursor-pointer font-semibold">Sign out</button>
      </div>
    </aside>
  )
}

// ─── Dashboard ────────────────────────────────────────────────────────────────

function Dashboard({
  goals, setScreen, setSelectedId,
}: {
  goals: DashboardGoal[]
  setScreen: (s: Screen) => void
  setSelectedId: (id: string) => void
}) {
  return (
    <div className="p-8 max-w-5xl">
      <div className="flex items-start justify-between mb-8">
        <div>
          <p className="text-zinc-400 text-sm font-mono mb-1">{new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' })}</p>
          <h1 className="text-2xl font-semibold text-zinc-900">Your goals</h1>
        </div>
        <Btn onClick={() => setScreen('create')} size="md">{icons.plus} Create goal</Btn>
      </div>

      <div className="grid grid-cols-2 gap-4 mb-8 max-w-xl">
        <StatCard label="Personal goals" value={String(goals.filter(goal => goal.role === 'owner').length)} sub="saved to your account" />
        <StatCard label="Saved tasks" value={String(goals.reduce((count, goal) => count + goal.total_tasks, 0))} sub="Across your goals" accent="text-indigo-700" />
      </div>

      <div className="mb-2">
        <h2 className="text-sm font-mono text-zinc-400 uppercase tracking-wider mb-4">Goals</h2>
        <div className="flex flex-col gap-4">
          {goals.length === 0 && (
            <Card className="p-8 text-center">
              <p className="text-zinc-600 font-medium mb-1">Nothing here yet</p>
              <p className="text-zinc-400 text-sm mb-4">Create a goal and generate actionable tasks to get started.</p>
              <Btn onClick={() => setScreen('create')} size="sm">{icons.plus} Create a goal</Btn>
            </Card>
          )}
          {goals.map(goal => (
            <GoalCard
              key={goal.goal_id}
              goal={goal}
              onClick={() => { setSelectedId(goal.goal_id); setScreen('detail') }}
            />
          ))}
        </div>
      </div>
    </div>
  )
}

function GoalCard({ goal, onClick }: { goal: DashboardGoal; onClick: () => void }) {
  return (
    <Card onClick={onClick} className="relative p-5 focus-within:border-indigo-500">
      <button type="button" aria-label={`Open goal: ${goal.title}`}
        className="absolute inset-0 z-10 cursor-pointer rounded-2xl focus-visible:outline-2 focus-visible:outline-indigo-600" />
      <div className="flex items-start justify-between gap-4 mb-4">
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold text-zinc-900 truncate">{goal.title}</h3>
          {goal.description && <p className="text-sm text-zinc-500 mt-1 line-clamp-2">{goal.description}</p>}
        </div>
        <span className="text-zinc-300 shrink-0">{icons.chevRight}</span>
      </div>

      <div className="flex items-center justify-between text-xs text-zinc-500">
        <span className="font-mono">{goal.total_tasks} {goal.total_tasks === 1 ? 'task' : 'tasks'}</span>
        <span className="flex items-center gap-1">{icons.clock} Due {fmtDate(goal.deadline)}</span>
      </div>
      <div className="mt-3 space-y-2 text-sm text-zinc-600">
        <p className="flex justify-between"><span className="capitalize">{goal.progress_status.replace('_', ' ')}</span><span>{goal.completion_percent}%</span></p>
        <ProgressBar value={goal.completion_percent} label={`Progress for ${goal.title}`} />
        {goal.role === 'partner' && <p>Shared with you</p>}
        <p>{goal.verified_tasks} verified · {goal.pending_verification_tasks} pending verification</p>
        {goal.partner_email && <p>Partner: {goal.partner_email}</p>}
        {goal.pact && <PactDetails pact={goal.pact} />}
      </div>
    </Card>
  )
}

function GoalDetail({
  goal, owner, setScreen, onTasksChanged, onTaskChanged, onChanged, onOutcome, revision, api,
}: {
  goal: GoalDetailData
  owner: boolean
  onChanged: () => void
  onOutcome: () => void
  revision: number
  setScreen: (s: Screen) => void
  onTasksChanged: (tasks: Task[]) => void
  onTaskChanged: (task: Task) => void
  api: ApiClient
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const busyRef = useRef(false)

  const active = !goal.status || goal.status === 'active'

  async function generate() {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setError(null)
    try {
      let tasks: Task[]
      try {
        tasks = await api.generateTasks(goal.id)
      } catch (cause) {
        if (!(cause instanceof ApiError) || cause.code !== 'TASKS_ALREADY_GENERATED') throw cause
        tasks = await api.getTasks(goal.id)
      }
      onTasksChanged(tasks)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not generate tasks.')
    } finally {
      setBusy(false)
      busyRef.current = false
    }
  }

  return (
    <div className="p-8 max-w-3xl">
      <button onClick={() => setScreen('dashboard')} className="flex items-center gap-2 text-sm text-zinc-500 hover:text-zinc-900 mb-6 cursor-pointer">
        {icons.chevLeft} Back to goals
      </button>
      <div className="flex items-start justify-between gap-5 mb-6">
        <div>
          <p className="text-xs font-mono text-zinc-400 uppercase tracking-wider mb-2">Personal goal</p>
          <h1 className="text-2xl font-semibold text-zinc-900">{goal.title}</h1>
          <p className="text-sm text-zinc-500 mt-2">Due {fmtDate(goal.deadline)}</p>
        </div>
        {owner && active && goal.tasks.length === 0 && (
          <Btn onClick={generate} disabled={busy} size="md">{icons.sparkles} {busy ? 'Generating…' : 'Generate tasks'}</Btn>
        )}
      </div>

      {!active && <Btn onClick={onOutcome} variant="secondary" className="mb-5">View goal outcome</Btn>}
      {goal.description && <Card className="p-5 mb-6"><p className="text-sm text-zinc-700 whitespace-pre-wrap">{goal.description}</p></Card>}
      {error && <p role="alert" className="mb-5 text-sm text-red-700">{error}</p>}
      <h2 className="text-sm font-mono text-zinc-400 uppercase tracking-wider mb-4">Tasks</h2>
      {busy && <p role="status" className="mb-4 text-sm text-zinc-500">Generating tasks…</p>}
      {goal.tasks.length === 0 && !busy ? (
        <Card className="p-6 text-sm text-zinc-500">No tasks saved for this goal yet. Generate a plan to get started.</Card>
      ) : (
        <div className="flex flex-col gap-3">
          {goal.tasks.map(task => (
            <TaskCard key={task.id} task={task} api={api} editable={owner && active} completable={owner && active}
              onChanged={onTaskChanged} />
          ))}
        </div>
      )}
      <GoalAccountability goal={goal} owner={owner} active={active} api={api} onChanged={onChanged} revision={revision} />
    </div>
  )
}

// ─── Create Wager ─────────────────────────────────────────────────────────────

function CreateWager({
  setScreen, onGoalSaved, onOpenGoal, api,
}: {
  setScreen: (s: Screen) => void
  onGoalSaved: (goal: Goal) => void
  onOpenGoal: (goal: Goal, tasks: Task[]) => void
  api: ApiClient
}) {
  const [step, setStep] = useState<1 | 2>(1)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [deadline, setDeadline] = useState('')
  const [goal, setGoal] = useState<Goal | null>(null)
  const [tasks, setTasks] = useState<Task[]>([])
  const [taskMode, setTaskMode] = useState<'ai' | 'manual'>('ai')
  const [manualTasks, setManualTasks] = useState<ManualTaskDraft[]>([
    { id: genId(), title: '', description: '' },
  ])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const busyRef = useRef(false)

  async function generateForGoal(savedGoal: Goal) {
    if (busyRef.current) return
    busyRef.current = true
    setError(null)
    setBusy(true)
    try {
      try {
        setTasks(await api.generateTasks(savedGoal.id))
      } catch (cause) {
        if (!(cause instanceof ApiError) || cause.code !== 'TASKS_ALREADY_GENERATED') throw cause
        setTasks(await api.getTasks(savedGoal.id))
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not generate tasks.')
    } finally {
      setBusy(false)
      busyRef.current = false
    }
  }

  async function saveAndGenerate() {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setError(null)
    try {
      const savedGoal = await api.createGoal({
        title: title.trim(),
        description: description.trim(),
        deadline,
      })
      setGoal(savedGoal)
      onGoalSaved(savedGoal)
      setStep(2)
      try {
        setTasks(await api.generateTasks(savedGoal.id))
      } catch (cause) {
        if (cause instanceof ApiError && cause.code === 'TASKS_ALREADY_GENERATED') {
          setTasks(await api.getTasks(savedGoal.id))
        } else {
          setError(cause instanceof Error ? cause.message : 'Could not generate tasks.')
        }
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save your goal.')
    } finally {
      setBusy(false)
      busyRef.current = false
    }
  }

  function switchToManual() {
    setTaskMode('manual')
    setError(null)
  }

  function updateManualTask(id: string, field: 'title' | 'description', value: string) {
    setManualTasks(current => current.map(task => task.id === id ? { ...task, [field]: value } : task))
  }

  function addManualTask() {
    if (manualTasks.length < 7) {
      setManualTasks(current => [...current, { id: genId(), title: '', description: '' }])
    }
  }

  function removeManualTask(id: string) {
    if (manualTasks.length > 1) setManualTasks(current => current.filter(task => task.id !== id))
  }

  async function saveManualTasks() {
    if (!goal || busyRef.current) return
    const input = manualTasks.map(({ title: taskTitle, description: taskDescription }) => ({
      title: taskTitle.trim(),
      description: taskDescription.trim(),
    }))
    if (input.some(task => !task.title || !task.description || task.title.length > 120 || task.description.length > 1000)) {
      setError('Each task needs a title and description within the character limits.')
      return
    }
    busyRef.current = true
    setBusy(true)
    setError(null)
    try {
      const savedTasks = await api.createManualTasks(goal.id, input)
      onOpenGoal(goal, savedTasks)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save tasks.')
    } finally {
      setBusy(false)
      busyRef.current = false
    }
  }

  const today = new Date()
  const minDeadline = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`

  return (
    <div className="min-h-screen flex flex-col">
      <div className="bg-white border-b border-zinc-100 px-8 py-5 sticky top-0 z-10">
        <div className="max-w-2xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button onClick={() => setScreen('dashboard')} className="text-zinc-400 hover:text-zinc-700 p-1 rounded-lg hover:bg-zinc-100 transition-colors cursor-pointer">
              {icons.chevLeft}
            </button>
            <div>
              <p className="text-xs font-mono text-zinc-400">Step {step} of 2</p>
              <p className="text-sm font-semibold text-zinc-900">{step === 1 ? 'Define your goal' : 'Your task plan'}</p>
            </div>
          </div>
          <div className="flex gap-1.5">
            {[1, 2].map(item => <div key={item} className={cn('h-1.5 rounded-full transition-all', item <= step ? 'w-8 bg-zinc-900' : 'w-4 bg-zinc-200')} />)}
          </div>
        </div>
      </div>

      <div className="flex-1 px-8 py-8">
        <div className="max-w-2xl mx-auto">
          {step === 1 ? (
            <div>
              <h2 className="text-xl font-semibold text-zinc-900 mb-1">What's your goal?</h2>
              <p className="text-zinc-500 text-sm mb-6">Set a clear outcome and a deadline. Wagerly will save your goal before generating its task plan.</p>
              <div className="flex flex-col gap-5">
                <div>
                  <Label>Goal</Label>
                  <Input value={title} onChange={setTitle} placeholder="e.g. Launch my app to 100 users" />
                  <p className="text-xs text-zinc-400 mt-1.5">Up to 120 characters.</p>
                </div>
                <div>
                  <Label>Description (optional)</Label>
                  <textarea
                    value={description}
                    onChange={event => setDescription(event.target.value)}
                    maxLength={2000}
                    rows={4}
                    placeholder="Add context that will help create useful tasks."
                    className="w-full px-4 py-2.5 rounded-xl border border-zinc-200 text-sm text-zinc-900 placeholder-zinc-400 focus:outline-none focus:border-zinc-400 focus:ring-2 focus:ring-zinc-100 resize-none bg-white"
                  />
                </div>
                <div>
                  <Label>Deadline</Label>
                  <Input type="date" value={deadline} onChange={setDeadline} className="w-full" />
                  <p className="text-xs text-zinc-400 mt-1.5">The date is saved as a calendar date, without shifting across time zones.</p>
                </div>
                {title && deadline && (
                  <Card className="p-4 border-indigo-100 bg-indigo-50/40">
                    <p className="text-xs font-mono text-indigo-400 uppercase tracking-wider mb-1">Preview</p>
                    <p className="text-zinc-900 font-medium">{title}</p>
                    <p className="text-zinc-500 text-sm mt-1">Due {fmtDate(deadline)}</p>
                  </Card>
                )}
              </div>
            </div>
          ) : (
            <div>
              <div className="flex items-start justify-between gap-4 mb-6">
                <div>
                  <h2 className="text-xl font-semibold text-zinc-900 mb-1">Your next steps</h2>
                  <p className="text-zinc-500 text-sm">{goal?.title}</p>
                </div>
                {tasks.length === 0 && (
                  <Btn variant="secondary" onClick={() => goal && generateForGoal(goal)} disabled={busy}>
                    {icons.sparkles} {busy ? 'Generating…' : 'Retry generation'}
                  </Btn>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-zinc-100 mb-6">
                <button
                  type="button"
                  onClick={() => setTaskMode('ai')}
                  className={cn('rounded-lg px-3 py-2 text-sm font-medium transition-colors cursor-pointer', taskMode === 'ai' ? 'bg-white text-zinc-900 shadow-sm' : 'text-zinc-500')}
                >
                  {icons.sparkles} Generate with AI
                </button>
                <button
                  type="button"
                  onClick={switchToManual}
                  className={cn('rounded-lg px-3 py-2 text-sm font-medium transition-colors cursor-pointer', taskMode === 'manual' ? 'bg-white text-zinc-900 shadow-sm' : 'text-zinc-500')}
                >
                  Enter Manually
                </button>
              </div>
              {taskMode === 'manual' ? (
                <div className="flex flex-col gap-3">
                  {manualTasks.map((task, index) => (
                    <Card key={task.id} className="p-4">
                      <div className="flex items-start gap-3">
                        <span className="w-7 h-7 rounded-full bg-indigo-50 text-indigo-700 text-xs flex items-center justify-center font-mono shrink-0">{index + 1}</span>
                        <div className="flex-1 flex flex-col gap-2">
                          <input
                            value={task.title}
                            maxLength={120}
                            onChange={event => updateManualTask(task.id, 'title', event.target.value)}
                            placeholder="Task title"
                            aria-label={`Task ${index + 1} title`}
                            className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm text-zinc-900 placeholder-zinc-400 focus:outline-none focus:border-zinc-400 focus:ring-2 focus:ring-zinc-100"
                          />
                          <textarea
                            value={task.description}
                            maxLength={1000}
                            onChange={event => updateManualTask(task.id, 'description', event.target.value)}
                            placeholder="Describe what completing this step means"
                            aria-label={`Task ${index + 1} description`}
                            rows={3}
                            className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm text-zinc-900 placeholder-zinc-400 focus:outline-none focus:border-zinc-400 focus:ring-2 focus:ring-zinc-100 resize-none"
                          />
                        </div>
                        <button type="button" onClick={() => removeManualTask(task.id)} disabled={manualTasks.length === 1} aria-label={`Delete task ${index + 1}`} className="p-2 rounded-lg hover:bg-red-50 text-zinc-400 hover:text-red-500 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed">{icons.trash}</button>
                      </div>
                    </Card>
                  ))}
                  {manualTasks.length < 7 && (
                    <button type="button" onClick={addManualTask} className="self-start flex items-center gap-2 text-sm text-zinc-500 hover:text-zinc-900 py-2 px-3 rounded-xl hover:bg-zinc-100 cursor-pointer">
                      {icons.plus} Add Step
                    </button>
                  )}
                </div>
              ) : (
                <>
              {busy && <p role="status" className="text-sm text-zinc-500">Generating tasks for your goal…</p>}
              {error && !busy && (
                <Btn variant="secondary" onClick={switchToManual}>Switch to manual task entry</Btn>
              )}
              {!busy && tasks.length === 0 && !error && (
                <Card className="p-6 text-sm text-zinc-500">No tasks have been generated yet. You can retry without creating another goal.</Card>
              )}
              {tasks.length > 0 && (
                <div className="flex flex-col gap-3">
                  {tasks.map(task => (
                    <TaskCard key={task.id} task={task} editable={goal?.status !== 'completed' && goal?.status !== 'missed'} api={api}
                      onChanged={updated => setTasks(current => current.map(item => item.id === updated.id ? updated : item))} />
                  ))}
                </div>
              )}
                </>
              )}
            </div>
          )}
          {error && <p role="alert" className="mt-5 text-sm text-red-700">{error}</p>}
        </div>
      </div>

      <div className="bg-white border-t border-zinc-100 px-8 py-4 sticky bottom-0">
        <div className="max-w-2xl mx-auto flex justify-between gap-3">
          <Btn variant="secondary" onClick={() => setScreen('dashboard')}>Back to goals</Btn>
          {step === 1 ? (
            <Btn onClick={saveAndGenerate} disabled={title.trim().length < 1 || title.trim().length > 120 || !deadline || deadline < minDeadline || busy} size="lg">
              {busy ? 'Saving goal…' : 'Save goal & generate tasks'} {icons.arrowRight}
            </Btn>
          ) : (
            <Btn onClick={taskMode === 'manual' ? saveManualTasks : () => goal && onOpenGoal(goal, tasks)} disabled={taskMode === 'manual' ? busy : tasks.length === 0 || busy} size="lg">
              {taskMode === 'manual' ? (busy ? 'Saving tasks…' : 'Save Tasks') : 'View saved goal'} {icons.arrowRight}
            </Btn>
          )}
        </div>
      </div>
    </div>
  )
}

function Label({ children }: { children: React.ReactNode }) {
  return <label className="block text-sm font-medium text-zinc-700 mb-1.5">{children}</label>
}

function Input({ value, onChange, placeholder, type = 'text', className }: {
  value: string; onChange: (v: string) => void; placeholder?: string; type?: string; className?: string
}) {
  return (
    <input
      type={type}
      value={value}
      onChange={e => onChange(e.target.value)}
      placeholder={placeholder}
      className={cn('w-full px-4 py-2.5 rounded-xl border border-zinc-200 text-zinc-900 placeholder-zinc-400 text-sm focus:outline-none focus:border-zinc-400 focus:ring-2 focus:ring-zinc-100 transition-all bg-white', className)}
    />
  )
}

function HistoryScreen({ api, onOpen }: { api: ApiClient; onOpen: (id: string) => void }) {
  const history = useResource(api.listGoalOutcomes)
  return <section className="max-w-4xl space-y-3 p-8">
    <h1 className="mb-6 text-2xl font-semibold text-zinc-900">Goal history</h1>
    <LoadFeedback {...history} />
    {history.value?.length === 0 && <Card className="p-8 text-center text-zinc-500">No resolved goals yet.</Card>}
    {history.value?.map(outcome => <button key={outcome.goal_id} onClick={() => onOpen(outcome.goal_id)}
      className="block w-full rounded-2xl border border-zinc-200 bg-white p-5 text-left hover:border-indigo-300">
      <span className="block font-semibold">{outcome.title}</span>
      <span className="text-sm capitalize text-zinc-500">{outcome.status} · {outcome.completed_tasks} of {outcome.total_tasks} tasks</span>
      {outcome.resolved_at && <span className="ml-2 text-sm text-zinc-500">{fmtDate(outcome.resolved_at)}</span>}
    </button>)}
  </section>
}

function SavedOutcome({ id, api, onBack }: { id: string; api: ApiClient; onBack: () => void }) {
  const load = useCallback(() => api.getGoalOutcome(id), [api, id])
  const result = useResource(load)
  const outcome = result.value
  return <>
    <div className="mx-auto max-w-lg px-8"><LoadFeedback {...result} /></div>
    {outcome?.status === 'active' && <div className="mx-auto max-w-lg p-8">
      <Card className="space-y-4 p-6"><h1 className="text-xl font-semibold">{outcome.title}</h1>
        <p>This goal is awaiting a final outcome.</p>
        <Btn onClick={onBack}>Back to Dashboard</Btn>
      </Card>
    </div>}
    {outcome && outcome.status !== 'active' && <GoalOutcome goal={outcome} status={outcome.status}
      completedTasks={outcome.completed_tasks} totalTasks={outcome.total_tasks}
      pact={outcome.pact} consequenceApplies={outcome.consequence_applies} onBack={onBack} />}
  </>
}

function LandingLogin({
  onLogin, onRegister, onErrorClear, error, message, loading,
}: {
  onLogin: (email: string, password: string) => Promise<void>
  onRegister: (email: string, password: string) => Promise<void>
  onErrorClear: () => void
  error: string | null
  message: string | null
  loading: boolean
}) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [isRegistering, setIsRegistering] = useState(false)

  function submit(event: React.FormEvent) {
    event.preventDefault()
    if (isRegistering) void onRegister(email.trim(), password)
    else void onLogin(email.trim(), password)
  }

  return (
    <div className="min-h-screen bg-[#e5f6ff] text-[#161514] overflow-hidden">
      <header className="relative z-10 max-w-7xl mx-auto px-6 lg:px-10 py-6 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-[#d42295] text-[#e5f6ff] flex items-center justify-center font-extrabold text-lg shadow-[4px_4px_0_#161514]">W</div>
          <span className="font-extrabold text-xl tracking-tight">Wagerly</span>
        </div>
        <div className="hidden sm:flex items-center gap-3 text-sm font-semibold">
          <span className="px-3 py-1.5 rounded-full border border-[#161514]">Personal goals</span>
          <span className="px-3 py-1.5 rounded-full bg-[#90cf8a] border border-[#161514]">AI task plans</span>
        </div>
      </header>

      <main className="relative max-w-7xl mx-auto px-6 lg:px-10 pt-8 pb-16 lg:pt-16">
        <div className="absolute w-72 h-72 rounded-full bg-[#f46b16] -top-32 -right-32 opacity-70" />
        <div className="absolute w-56 h-56 rounded-full bg-[#90cf8a] bottom-0 left-1/3 opacity-80" />

        <div className="relative grid lg:grid-cols-[1.15fr_0.85fr] gap-12 lg:gap-20 items-center">
          <section>
            <div className="inline-flex items-center gap-2 bg-[#90cf8a] border border-[#161514] rounded-full px-4 py-2 text-xs font-bold uppercase tracking-wider mb-7">
              <span className="w-2 h-2 rounded-full bg-[#161514]" />
              Accountability that actually sticks
            </div>
            <h1 className="text-5xl sm:text-6xl lg:text-7xl font-extrabold leading-[0.98] tracking-[-0.045em] max-w-3xl">
              Make a promise.
              <span className="block text-[#d42295]">Follow through.</span>
            </h1>
            <p className="mt-7 text-lg sm:text-xl leading-relaxed max-w-xl font-medium">
              Turn ambitious goals into clear plans with AI-generated next steps and deadlines that keep you moving.
            </p>

            <div className="mt-9 grid sm:grid-cols-3 gap-3 max-w-2xl">
              {[
                ['01', 'Commit', 'Set a clear goal'],
                ['02', 'Plan', 'Break it into tasks'],
                ['03', 'Follow through', 'Work through your plan'],
              ].map(([number, title, copy], index) => (
                <div
                  key={title}
                  className={cn(
                    'rounded-2xl border border-[#161514] p-4 shadow-[4px_4px_0_#161514]',
                    index === 0 ? 'bg-[#d42295] text-[#e5f6ff]' : index === 1 ? 'bg-[#90cf8a]' : 'bg-[#f46b16]'
                  )}
                >
                  <p className="text-xs font-bold opacity-70">{number}</p>
                  <p className="font-extrabold mt-4">{title}</p>
                  <p className="text-xs font-semibold mt-1">{copy}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="relative">
            <div className="absolute -inset-4 bg-[#d42295] rounded-[2rem] rotate-3 border-2 border-[#161514]" />
            <div className="relative bg-[#90cf8a] border-2 border-[#161514] rounded-[2rem] p-6 sm:p-8 shadow-[8px_8px_0_#161514]">
              <div className="mb-8">
                <p className="text-xs font-extrabold uppercase tracking-[0.18em] mb-2">{isRegistering ? 'Start your journey' : 'Welcome back'}</p>
                <h2 className="text-3xl font-extrabold tracking-tight">{isRegistering ? 'Create your account' : 'Sign in to your goals'}</h2>
                <p className="text-sm font-medium mt-2">{isRegistering ? 'Create an account to save your goals.' : 'Your next milestone is waiting.'}</p>
              </div>

              {error && <p role="alert" className="mb-5 rounded-xl border-2 border-red-800 bg-red-100 px-4 py-3 text-sm font-semibold text-red-900">{error}</p>}
              {message && <p role="status" className="mb-5 rounded-xl border-2 border-[#161514] bg-[#e5f6ff] px-4 py-3 text-sm font-semibold">{message}</p>}
              <form onSubmit={submit} className="flex flex-col gap-5">
                <div>
                  <label className="block text-sm font-bold mb-2" htmlFor="email">Email address</label>
                  <input
                    id="email"
                    type="email"
                    required
                    value={email}
                    onChange={event => { setEmail(event.target.value); onErrorClear() }}
                    placeholder="you@example.com"
                    className="w-full px-4 py-3.5 rounded-xl bg-[#e5f6ff] border-2 border-[#161514] placeholder:text-[#161514]/50 focus:outline-none focus:ring-4 focus:ring-[#d42295] font-semibold"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-sm font-bold" htmlFor="password">Password</label>
                    {!isRegistering && <span className="text-xs font-bold text-[#161514]/60">Password recovery unavailable</span>}
                  </div>
                  <input
                    id="password"
                    type="password"
                    required
                    minLength={isRegistering ? 8 : 1}
                    maxLength={128}
                    value={password}
                    onChange={event => { setPassword(event.target.value); onErrorClear() }}
                    placeholder="Enter your password"
                    className="w-full px-4 py-3.5 rounded-xl bg-[#e5f6ff] border-2 border-[#161514] placeholder:text-[#161514]/50 focus:outline-none focus:ring-4 focus:ring-[#d42295] font-semibold"
                  />
                  {isRegistering && <p className="text-xs font-semibold mt-1.5">Use 8–128 characters.</p>}
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="mt-1 w-full flex items-center justify-center gap-2 rounded-xl bg-[#161514] text-[#e5f6ff] py-4 font-extrabold hover:bg-[#d42295] transition-colors cursor-pointer"
                >
                  {loading ? 'Please wait…' : isRegistering ? 'Create account' : 'Sign in to Wagerly'} {icons.arrowRight}
                </button>
              </form>

              <div className="flex items-center gap-3 my-6">
                <div className="h-px bg-[#161514] flex-1" />
                <span className="text-xs font-bold uppercase">{isRegistering ? 'Already registered?' : 'New here?'}</span>
                <div className="h-px bg-[#161514] flex-1" />
              </div>
              <button type="button" onClick={() => { setIsRegistering(!isRegistering); onErrorClear() }} className="w-full py-3.5 rounded-xl border-2 border-[#161514] font-extrabold hover:bg-[#f46b16] transition-colors cursor-pointer">
                {isRegistering ? 'Back to sign in' : 'Create a free account'}
              </button>
              <p className="text-center text-xs font-semibold mt-5">No real money. No gambling. Just meaningful follow-through.</p>
            </div>
          </section>
        </div>
      </main>
    </div>
  )
}

// ─── App Root ─────────────────────────────────────────────────────────────────

export default function App({ api = defaultApiClient }: { api?: ApiClient } = {}) {
  const [screen, setScreen] = useState<Screen>('dashboard')
  const [session, setSession] = useState<AuthSession | null>(null)
  const [authReady, setAuthReady] = useState(false)
  const [authBusy, setAuthBusy] = useState(false)
  const [authError, setAuthError] = useState<string | null>(null)
  const [authMessage, setAuthMessage] = useState<string | null>(null)
  const [goals, setGoals] = useState<DashboardGoal[]>([])
  const [details, setDetails] = useState<Record<string, GoalDetailData>>({})
  const [revision, setRevision] = useState(0)
  const [detailRevision, setDetailRevision] = useState(0)
  const refresh = useCallback(() => setRevision(current => current + 1), [])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const authBootstrapStarted = useRef(false)

  useEffect(() => {
    if (authBootstrapStarted.current) return
    authBootstrapStarted.current = true

    void (async () => {
      const currentUrl = new URL(window.location.href)
      const tokenHash = currentUrl.searchParams.get('token_hash')
      const confirmationLink = currentUrl.searchParams.get('type') === 'signup'
      if (tokenHash || confirmationLink) {
        api.logout()
        currentUrl.searchParams.delete('token_hash')
        currentUrl.searchParams.delete('type')
        window.history.replaceState({}, '', `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`)
        try {
          if (!tokenHash) throw new Error('This email confirmation link is invalid or expired.')
          const result = await api.verifyEmail(tokenHash)
          if (!result.session) throw new Error('The confirmation response did not include a session.')
          setSession(result.session)
          setAuthMessage('Email confirmed. You are now signed in.')
        } catch (cause) {
          setAuthError(cause instanceof Error ? cause.message : 'This email confirmation link is invalid or expired.')
        }
      } else {
        try {
          setSession(await api.restoreSession())
        } catch {
          setAuthError('Your session could not be renewed. Please sign in again.')
        }
      }
      setAuthReady(true)
    })()
  }, [api])

  useEffect(() => {
    function handleExpiredSession() {
      setSession(null)
      setGoals([])
      setDetails({})
      setSelectedId(null)
      setScreen('dashboard')
      setLoading(false)
      setError(null)
      setAuthMessage(null)
      setAuthError('Your session has expired. Please sign in again.')
    }
    window.addEventListener('wagerly:session-expired', handleExpiredSession)
    return () => window.removeEventListener('wagerly:session-expired', handleExpiredSession)
  }, [])

  useEffect(() => {
    if (!session) return
    function reloadOnFocus() {
      refresh()
      setDetailRevision(current => current + 1)
    }
    window.addEventListener('focus', reloadOnFocus)
    return () => window.removeEventListener('focus', reloadOnFocus)
  }, [session, refresh])

  useEffect(() => {
    if (!session) return
    let active = true
    setLoading(true)
    setError(null)
    void api.getDashboard().then(async items => {
      const results = await Promise.allSettled(items.map(async goal => {
        const tasks = await api.getTasks(goal.goal_id)
        const detail: GoalDetailData = { ...goal, id: goal.goal_id, tasks }
        return [goal.goal_id, detail] as const
      }))
      if (!active) return
      setGoals(items)
      setDetails(current => Object.fromEntries(items.flatMap((goal, index) => {
        const result = results[index]
        if (result.status === 'fulfilled') return [result.value]
        const detail = current[goal.goal_id]
        return detail ? [[goal.goal_id, { ...detail, ...goal }]] : []
      })))
      const failure = results.find(result => result.status === 'rejected')
      if (failure?.status === 'rejected') setError(message(failure.reason))
    }).catch(cause => { if (active) setError(message(cause)) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [api, session, revision])

  function navigate(next: Screen) {
    if (next === 'dashboard') refresh()
    setScreen(next)
  }

  async function handleLogin(email: string, password: string) {
    setAuthBusy(true)
    setAuthError(null)
    setAuthMessage(null)
    try {
      const result = await api.login(email, password)
      if (!result.session) throw new Error('The login response did not include a session.')
      setSession(result.session)
    } catch (cause) {
      setAuthError(cause instanceof Error ? cause.message : 'Could not sign in.')
    } finally {
      setAuthBusy(false)
    }
  }

  async function handleRegister(email: string, password: string) {
    setAuthBusy(true)
    setAuthError(null)
    setAuthMessage(null)
    try {
      const result = await api.register(email, password)
      if (result.session) {
        setSession(result.session)
        setAuthMessage('Your account is ready. You are now signed in.')
      } else {
        api.logout()
        setAuthMessage('Account created. Check your email, then open the confirmation link to sign in.')
      }
    } catch (cause) {
      setAuthError(cause instanceof Error ? cause.message : 'Could not create your account.')
    } finally {
      setAuthBusy(false)
    }
  }

  function handleLogout() {
    api.logout()
    setSession(null)
    setGoals([])
    setDetails({})
    setSelectedId(null)
    setScreen('dashboard')
    setLoading(false)
    setError(null)
    setAuthMessage(null)
    setAuthError(null)
  }

  function openGoal(goal: Goal, tasks: Task[]) {
    setDetails(current => ({ ...current, [goal.id]: { ...goal, tasks } }))
    setSelectedId(goal.id)
    setScreen('detail')
    refresh()
  }

  function openOutcome(id: string) {
    setSelectedId(id)
    setScreen('outcome')
  }

  const selectedGoal = selectedId ? details[selectedId] : undefined
  const selectedSummary = goals.find(goal => goal.goal_id === selectedId)

  if (!authReady) {
    return <div className="min-h-screen flex items-center justify-center bg-[#e5f6ff] text-sm text-zinc-600" role="status">Restoring your session…</div>
  }

  if (!session) {
    return (
      <LandingLogin
        onLogin={handleLogin}
        onRegister={handleRegister}
        onErrorClear={() => setAuthError(null)}
        error={authError}
        message={authMessage}
        loading={authBusy}
      />
    )
  }

  return (
    <div className="flex min-h-screen bg-[#e5f6ff] font-sans">
      <Sidebar screen={screen} setScreen={navigate} email={session.user?.email ?? ''} onLogout={handleLogout} />
      <main className="flex-1 overflow-y-auto">
        {error && <div className="mx-6 mt-4"><LoadFeedback loading={false} error={error} reload={refresh} /></div>}
        {screen === 'dashboard' && <>
          {loading && <p className="mx-8 mt-4 text-sm text-zinc-500" role="status">Loading your goals…</p>}
          {(goals.length > 0 || (!loading && !error)) &&
            <Dashboard goals={goals} setScreen={navigate} setSelectedId={setSelectedId} />}
        </>}
        {screen === 'create' && <CreateWager setScreen={navigate} onGoalSaved={refresh} onOpenGoal={openGoal} api={api} />}
        {screen === 'history' && <HistoryScreen api={api} onOpen={openOutcome} />}
        {screen === 'invitations' && <Invitations api={api} onChanged={refresh} />}
        {screen === 'verify' && <Reviews api={api} onChanged={refresh} />}
        {screen === 'outcome' && selectedId && <SavedOutcome key={selectedId} id={selectedId} api={api} onBack={() => navigate('dashboard')} />}
        {screen === 'detail' && (selectedGoal ? (
          <GoalDetail key={selectedGoal.id} goal={selectedGoal} owner={selectedSummary?.role !== 'partner'}
            setScreen={navigate} api={api} onOutcome={() => openOutcome(selectedGoal.id)}
            revision={detailRevision} onChanged={refresh}
            onTaskChanged={task => {
              setDetails(current => {
                const detail = current[selectedGoal.id]
                return detail ? {
                  ...current,
                  [selectedGoal.id]: { ...detail, tasks: detail.tasks.map(item => item.id === task.id ? task : item) },
                } : current
              })
              refresh()
            }}
            onTasksChanged={tasks => {
              setDetails(current => ({ ...current, [selectedGoal.id]: { ...current[selectedGoal.id], tasks } }))
              refresh()
            }}
          />
        ) : <div className="p-8"><Btn variant="secondary" onClick={() => navigate('dashboard')}>Back to goals</Btn></div>)}
      </main>
    </div>
  )
}
