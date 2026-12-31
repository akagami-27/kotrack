import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { CalendarDays, Coffee, Users, Wallet, ShieldCheck } from 'lucide-react'

import { apiRequest } from '../api/client'
import { useAuth } from '../auth/useAuth'
import { isAdminRole } from '../auth/roles'

type Handler = { id: number; name: string }

type User = {
  id: number
  name: string
  role: string
  is_active: boolean
}

type DrinkSessionResponse = {
  id: number
  session_date: string
  packets_used: string | number
  price_per_packet: string | number
  total_cost: string | number
  created_by: number
}

export default function AdminCreateSession() {
  const navigate = useNavigate()
  const { user } = useAuth()

  const [date, setDate] = useState('')
  const [packets, setPackets] = useState('1')
  const [price, setPrice] = useState('25.00')
  const [note, setNote] = useState('')

  const [users, setUsers] = useState<User[]>([])
  const [selectedUserIds, setSelectedUserIds] = useState<number[]>([])
  const [handlers, setHandlers] = useState<Handler[]>([])
  const [handlerId, setHandlerId] = useState('')

  const [loadingUsers, setLoadingUsers] = useState(true)
  const [submitting, setSubmitting] = useState(false)

  const [error, setError] = useState('')
  const [createdSession, setCreatedSession] =
    useState<DrinkSessionResponse | null>(null)

  useEffect(() => {
  async function loadUsers() {
    try {
      const data = await apiRequest<User[]>('/api/users')

      setUsers(
        data.filter((account) => account.is_active),
      )
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load participants.',
      )
    } finally {
      setLoadingUsers(false)
    }

    try {
      const eligibleHandlers = await apiRequest<Handler[]>(
        '/api/users/session-handlers',
      )

      setHandlers(eligibleHandlers)
    } catch (err) {
      console.error('Unable to load session handlers:', err)
    }
  }

  loadUsers()
}, [])

  function toggleParticipant(userId: number) {
    setSelectedUserIds((current) => {
      if (current.includes(userId)) {
        return current.filter((id) => id !== userId)
      }

      return [...current, userId]
    })
  }

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault()

    setError('')

    if (!date) {
      setError('Please select a session date.')
      return
    }

    const packetAmount = Number(packets)
    const packetPrice = Number(price)

    if (
      !Number.isFinite(packetAmount) ||
      packetAmount <= 0
    ) {
      setError('Packets used must be greater than 0.')
      return
    }

    if (
      !Number.isFinite(packetPrice) ||
      packetPrice <= 0
    ) {
      setError('Price per packet must be greater than 0.')
      return
    }

    if (selectedUserIds.length === 0) {
      setError('Please select at least one participant.')
      return
    }

    setSubmitting(true)

    try {
      const response =
        await apiRequest<DrinkSessionResponse>(
          '/api/sessions',
          {
            method: 'POST',
            body: JSON.stringify({
              session_date: date,
              packets_used: packetAmount,
              price_per_packet: packetPrice,
              participant_user_ids: selectedUserIds,
              handler_id: handlerId ? Number(handlerId) : null,
              note: note.trim() || null,
            }),
          },
        )

      setCreatedSession(response)
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to create session.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  if (!isAdminRole(user?.role)) {
    return (
      <main className="dashboard-surface dashboard-home flex min-h-[100dvh] items-center justify-center bg-[#070910] px-6 pb-[env(safe-area-inset-bottom)] pt-[max(1rem,env(safe-area-inset-top))] text-white">
        <div className="cyber-panel rounded-2xl border border-amber-300/10 bg-black/20 p-8 text-center">
          <h1 className="text-2xl font-semibold">Access denied</h1>
          <p className="mt-2 text-sm text-white/40">Administrator access is required.</p>
          <Link to="/dashboard" className="mt-6 inline-flex min-h-11 items-center rounded-xl border border-amber-300/15 bg-amber-300/[0.07] px-5 text-sm font-medium text-amber-100">Return to dashboard</Link>
        </div>
      </main>
    )
  }

  if (createdSession) {
    return (
      <main className="dashboard-surface dashboard-home relative flex min-h-[100dvh] items-center justify-center overflow-hidden bg-[#070910] px-4 pb-[env(safe-area-inset-bottom)] pt-[max(1rem,env(safe-area-inset-top))] text-white sm:px-6">
        <div className="pointer-events-none fixed inset-0"><div className="absolute inset-0 opacity-[0.035]" style={{ backgroundImage: 'linear-gradient(rgba(245,158,11,.35) 1px, transparent 1px), linear-gradient(90deg, rgba(245,158,11,.35) 1px, transparent 1px)', backgroundSize: '32px 32px' }} /><div className="absolute left-1/2 top-[-180px] h-[520px] w-[520px] -translate-x-1/2 rounded-full bg-amber-400/[0.045] blur-[140px]" /></div>
        <section className="cyber-panel relative z-10 w-full max-w-xl rounded-2xl border border-amber-300/[0.10] bg-black/20 p-6 text-center backdrop-blur-xl sm:p-9">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-emerald-400/15 bg-emerald-400/[0.06] text-emerald-300"><CheckIcon /></div>
          <p className="mt-6 font-mono text-[9px] uppercase tracking-[0.24em] text-emerald-300/70">Session created / complete</p>
          <h1 className="mt-3 text-2xl font-semibold tracking-tight">Session created successfully</h1>
          <p className="mx-auto mt-3 max-w-sm text-xs leading-6 text-white/40">The session has been created and participant costs were calculated by the backend.</p>
          <div className="mt-7 rounded-xl border border-amber-300/[0.08] bg-black/20 p-5 text-left">
            <SummaryRow label="Session ID" value={`#${createdSession.id}`} />
            <div className="my-3 border-t border-white/[0.06]" />
            <SummaryRow label="Date" value={createdSession.session_date} />
            <div className="my-3 border-t border-white/[0.06]" />
            <SummaryRow label="Packets" value={String(createdSession.packets_used)} />
            <div className="my-3 border-t border-white/[0.06]" />
            <SummaryRow label="Price per packet" value={`RM ${Number(createdSession.price_per_packet).toFixed(2)}`} />
            <div className="my-3 border-t border-white/[0.06]" />
            <SummaryRow label="Total cost" value={`RM ${Number(createdSession.total_cost).toFixed(2)}`} />
            <div className="my-3 border-t border-white/[0.06]" />
            <SummaryRow label="Participants" value={`${selectedUserIds.length} people`} />
          </div>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <button type="button" onClick={() => navigate('/admin')} className="min-h-11 flex-1 rounded-xl border border-amber-300/20 bg-amber-300/[0.09] py-3 text-xs font-semibold text-amber-100 transition hover:bg-amber-300/[0.14]">Admin dashboard</button>
            <Link to="/sessions" className="flex min-h-11 flex-1 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.025] py-3 text-xs font-medium text-white/60 transition hover:border-amber-300/15 hover:bg-amber-300/[0.035] hover:text-white">View sessions</Link>
          </div>
        </section>
      </main>
    )
  }

  return (
    <main className="dashboard-surface dashboard-home relative min-h-[100dvh] overflow-x-hidden bg-[#070910] pb-[env(safe-area-inset-bottom)] text-white" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute inset-0 opacity-[0.035]" style={{ backgroundImage: 'linear-gradient(rgba(245,158,11,.35) 1px, transparent 1px), linear-gradient(90deg, rgba(245,158,11,.35) 1px, transparent 1px)', backgroundSize: '32px 32px' }} />
        <div className="absolute left-1/2 top-[-180px] h-[520px] w-[520px] -translate-x-1/2 rounded-full bg-amber-400/[0.045] blur-[140px]" />
        <div className="absolute bottom-[-260px] right-[-160px] h-[520px] w-[520px] rounded-full bg-violet-500/[0.035] blur-[150px]" />
        <div className="absolute left-0 right-0 top-[96px] h-px bg-gradient-to-r from-transparent via-amber-300/10 to-transparent" />
      </div>
      <header className="relative z-10 border-b border-white/[0.06] bg-[#070910]/80 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 pb-4 pt-4 sm:px-6 sm:pb-5">
          <Link to="/admin" className="flex min-w-0 items-center gap-3">
            <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-amber-300/20 bg-amber-300/[0.035] shadow-[0_0_25px_rgba(245,158,11,0.06)]"><span className="font-bold text-amber-200">K</span><span className="absolute -right-px -top-px h-2 w-2 rounded-full bg-amber-300/70 shadow-[0_0_8px_rgba(245,158,11,0.8)]" /></div>
            <div><p className="text-sm font-semibold tracking-tight">KoTrack</p><p className="mt-1 text-[9px] uppercase tracking-wider text-white/30">Admin control</p></div>
          </Link>
          <div className="flex shrink-0 items-center gap-2 sm:gap-3"><span className="hidden text-xs text-white/45 sm:block">{user?.name ?? 'Admin'}</span><Link to="/admin" className="inline-flex min-h-10 items-center rounded-xl border border-amber-300/[0.12] bg-amber-300/[0.035] px-3 text-[10px] text-amber-100/75 transition hover:border-amber-300/25 hover:bg-amber-300/[0.08] sm:px-4 sm:text-xs">Admin dashboard</Link></div>
        </div>
      </header>

      <div className="relative z-10 mx-auto max-w-5xl px-3 py-5 sm:px-6 sm:py-9">
        <section className="dashboard-intro relative isolate overflow-hidden rounded-2xl p-4 sm:p-5">
          <div className="flex items-center gap-2"><span className="h-px w-7 bg-amber-300/50" /><p className="font-mono text-[9px] uppercase tracking-[0.28em] text-amber-300/55">SESSION MANAGEMENT / CREATE-01</p></div>
           <div className="mt-3"><h1 className="flex items-center gap-3 text-3xl font-semibold leading-none tracking-[-0.035em] sm:text-4xl"><span className="flex h-10 w-10 items-center justify-center rounded-xl border border-amber-300/15 bg-amber-300/[0.06] text-amber-200"><Coffee size={21} strokeWidth={1.7} /></span>Create a session</h1><p className="mt-3 max-w-2xl text-xs leading-5 text-white/40 sm:text-sm sm:leading-6">Create a drink session, select participants and assign a handler. KoTrack calculates the total and each participant's amount owed.</p></div>
        </section>

        {error && <div role="alert" className="mt-4 rounded-xl border border-red-400/15 bg-red-400/[0.05] px-4 py-3 text-xs leading-5 text-red-300">{error}</div>}

        <form onSubmit={handleSubmit} className="cyber-panel mt-5 min-w-0 rounded-2xl border border-amber-300/[0.08] bg-black/20 p-4 backdrop-blur-xl sm:p-6">
           <div className="mb-5 flex items-center justify-between gap-3"><div><p className="font-mono text-[8px] uppercase tracking-[0.22em] text-amber-300/45">SESSION DETAILS / 01</p><h2 className="mt-1 flex items-center gap-2 text-lg font-semibold text-white/90"><CalendarDays size={17} className="text-amber-200/70" />Session information</h2></div><span className="rounded-full border border-amber-300/10 bg-amber-300/[0.035] px-3 py-1 font-mono text-[8px] uppercase tracking-wider text-amber-100/55">New session</span></div>
          <div className="grid min-w-0 gap-5 sm:grid-cols-2 sm:gap-6">

            {/* Date */}
            <div className="min-w-0">
              <label
                htmlFor="session-date"
                className="mb-2 block text-xs font-medium text-white/55"
              >
                <CalendarDays className="mr-1.5 inline" size={12} />Session date
              </label>

              <input
                id="session-date"
                type="date"
                value={date}
                onChange={(event) =>
                  setDate(event.target.value)
                }
                required
                disabled={submitting}
                className="block min-h-12 w-full min-w-0 max-w-full rounded-xl border border-amber-300/[0.10] bg-[#0b0d15]/90 px-3 py-3 text-base text-white outline-none transition focus:border-amber-300/30 disabled:opacity-50 sm:px-4 sm:text-sm"
              />
            </div>

            {/* Packets */}
            <div className="min-w-0">
              <label
                htmlFor="packets"
                className="mb-2 block text-xs font-medium text-white/55"
              >
                <Coffee className="mr-1.5 inline" size={12} />Packets used
              </label>

              <input
                id="packets"
                type="number"
                min="0.001"
                step="0.001"
                value={packets}
                onChange={(event) =>
                  setPackets(event.target.value)
                }
                required
                disabled={submitting}
                className="block min-h-12 w-full min-w-0 max-w-full rounded-xl border border-amber-300/[0.10] bg-[#0b0d15]/90 px-3 py-3 text-base text-white outline-none transition focus:border-amber-300/30 disabled:opacity-50 sm:px-4 sm:text-sm"
              />
            </div>

            {/* Price */}
            <div className="min-w-0 sm:col-span-2">

              <label
                htmlFor="price"
                className="mb-2 block text-xs font-medium text-white/55"
              >
                <Wallet className="mr-1.5 inline" size={12} />Price per packet
              </label>

              <div className="relative">
                <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-sm text-white/25">
                  RM
                </span>

                <input
                  id="price"
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={price}
                  onChange={(event) =>
                    setPrice(event.target.value)
                  }
                  required
                  disabled={submitting}
                  className="block min-h-12 w-full min-w-0 max-w-full rounded-xl border border-amber-300/[0.10] bg-[#0b0d15]/90 py-3 pl-12 pr-3 text-base text-white outline-none transition focus:border-amber-300/30 disabled:opacity-50 sm:pr-4 sm:text-sm"
                />
              </div>

              <p className="mt-2 text-[10px] text-white/20">
                This is the packet price used by the backend
                to calculate the session total.
              </p>

            </div>

            <div className="min-w-0 sm:col-span-2">
              <label htmlFor="session-handler" className="mb-2 block text-xs font-medium text-white/55">
                <ShieldCheck className="mr-1.5 inline" size={12} />Session handler
              </label>
              <select
                id="session-handler"
                value={handlerId}
                onChange={(event) => setHandlerId(event.target.value)}
                disabled={submitting}
                className="block min-h-12 w-full min-w-0 max-w-full rounded-xl border border-amber-300/[0.10] bg-[#0b0d15]/90 px-3 text-base text-white outline-none focus:border-amber-300/30 disabled:opacity-50 sm:text-sm"
              >
                <option value="">Unassigned</option>
                {handlers.map((handler) => (
                  <option key={handler.id} value={handler.id}>
                    {handler.name}
                  </option>
                ))}
              </select>
              <p className="mt-2 text-[10px] text-white/30">
                Choose an active administrator to handle this session.
              </p>
            </div>

            <div className="min-w-0 sm:col-span-2">
              <label htmlFor="session-note" className="mb-2 block text-xs font-medium text-white/55">
                Session note <span className="ml-1 text-white/25">Optional</span>
              </label>
              <textarea
                id="session-note"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                maxLength={2000}
                rows={4}
                disabled={submitting}
                placeholder="Add details or instructions for participants..."
                className="block min-h-28 w-full min-w-0 max-w-full resize-y rounded-xl border border-amber-300/[0.10] bg-[#0b0d15]/90 px-3 py-3 text-base text-white placeholder:text-white/20 outline-none transition focus:border-amber-300/30 disabled:opacity-50 sm:px-4 sm:text-sm"
              />
              <p className="mt-2 text-[10px] text-white/25">Visible to participants and administrators in session details.</p>
            </div>

            {/* Participants */}
            <div className="min-w-0 sm:col-span-2">

              <div className="mb-3 flex items-center justify-between">

                <label className="block text-xs font-medium text-white/55">
                <Users className="mr-1.5 inline" size={12} />Participants
                </label>

                <span className="text-[10px] text-white/25">
                  {selectedUserIds.length} selected
                </span>

              </div>

              <div className="max-h-[min(22rem,42dvh)] min-w-0 overflow-y-auto overscroll-contain rounded-xl border border-amber-300/[0.08] bg-black/15 p-2 sm:p-3">

                {loadingUsers ? (
                  <div className="px-3 py-5 text-center text-xs text-white/30">
                    Loading users...
                  </div>
                ) : users.length === 0 ? (
                  <div className="px-3 py-5 text-center text-xs text-white/30">
                    No active users available.
                  </div>
                ) : (
                  <div className="space-y-2">

                    {users.map((account) => {

                      const selected =
                        selectedUserIds.includes(account.id)

                      return (
                        <button
                          key={account.id}
                          type="button"
                          onClick={() =>
                            toggleParticipant(account.id)
                          }
                          disabled={submitting}
                          className={`flex min-h-12 w-full min-w-0 items-center justify-between gap-3 rounded-xl border px-3 py-3 text-left transition sm:px-4 ${
                            selected
                              ? 'border-amber-300/25 bg-amber-300/[0.07]'
                              : 'border-white/[0.055] bg-black/15 hover:border-amber-300/[0.14] hover:bg-amber-300/[0.025]'
                          } disabled:cursor-not-allowed disabled:opacity-50`}
                        >

                          <div className="flex min-w-0 items-center gap-3">

                            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-amber-300/[0.10] bg-amber-300/[0.045] text-xs font-semibold text-amber-100/70">
                              {account.name
                                .charAt(0)
                                .toUpperCase()}
                            </div>

                            <div className="min-w-0">
                              <p className="break-words text-sm text-white/70">
                                {account.name}
                              </p>

                              {account.id === user?.id && (
                                <p className="mt-0.5 text-[10px] text-white/25">
                                  You
                                </p>
                              )}
                            </div>

                          </div>

                          <div
                            className={`flex h-5 w-5 items-center justify-center rounded-md border ${
                              selected
                                ? 'border-amber-300/30 bg-amber-300 text-[#171109]'
                                : 'border-white/15 bg-transparent'
                            }`}
                          >
                            {selected && <CheckSmallIcon />}
                          </div>

                        </button>
                      )
                    })}

                  </div>
                )}

              </div>

              <p className="mt-2 text-[10px] text-white/20">
                Select everyone who will drink during this session.
              </p>

            </div>

          </div>

          <div className="my-7 border-t border-amber-300/[0.08]" />

          {/* Calculation notice */}
          <div className="rounded-xl border border-amber-300/[0.10] bg-amber-300/[0.025] p-4 sm:p-5">

            <p className="font-mono text-[9px] uppercase tracking-[0.18em] text-amber-300/60">
              Automatic calculation
            </p>

            <p className="mt-2 text-sm leading-6 text-white/45">
              KoTrack calculates the session total from packets
              and price per packet, then divides the total equally
              between the selected participants.
            </p>

          </div>

          {/* Summary */}
          <div className="mt-6 rounded-xl border border-amber-300/[0.08] bg-black/15 p-5">

            <p className="font-mono text-[9px] uppercase tracking-[0.18em] text-amber-300/45">
              Session summary
            </p>

            <div className="mt-4 space-y-3">

              <SummaryRow
                label="Date"
                value={date || 'Not selected'}
              />

              <SummaryRow
                label="Packets"
                value={packets}
              />

              <SummaryRow
                label="Price per packet"
                value={`RM ${Number(price || 0).toFixed(2)}`}
              />

              <SummaryRow
                label="Participants"
                value={
                  selectedUserIds.length > 0
                    ? `${selectedUserIds.length} people`
                    : 'None selected'
                }
              />

            </div>

          </div>

          {/* Actions */}
          <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">

            <Link
              to="/admin"
              className="min-h-11 rounded-xl border border-white/[0.08] bg-white/[0.02] px-5 py-3 text-center text-xs font-medium text-white/50 transition hover:border-amber-300/15 hover:bg-amber-300/[0.035] hover:text-white"
            >
              Cancel
            </Link>

            <button
              type="submit"
              disabled={
                submitting ||
                loadingUsers ||
                selectedUserIds.length === 0
              }
              className="min-h-11 rounded-xl border border-amber-300/20 bg-amber-300/[0.10] px-6 py-3 text-xs font-semibold text-amber-100 transition hover:bg-amber-300/[0.16] disabled:cursor-not-allowed disabled:opacity-40"
            >
              {submitting
                ? 'Creating session...'
                : 'Create session'}
            </button>

          </div>

        </form>

      </div>

    </main>
  )
}


function SummaryRow({
  label,
  value,
}: {
  label: string
  value: string
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-xs text-white/25">
        {label}
      </span>

      <span className="text-right text-xs font-medium text-white/60">
        {value}
      </span>
    </div>
  )
}


function CheckIcon() {
  return (
    <svg
      width="25"
      height="25"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
    >
      <path d="m5 12 4 4L19 6" />
    </svg>
  )
}


function CheckSmallIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
    >
      <path d="m5 12 4 4L19 6" />
    </svg>
  )
}
