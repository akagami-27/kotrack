import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'

import { useAuth } from '../auth/useAuth'
import { apiRequest } from '../api/client'
import DashboardBackground from '../components/DashboardBackground'

type Handler = { id: number; name: string }

type User = {
  id: number
  name: string
  role: string
  is_active: boolean
}

type SessionRequestResponse = {
  id: number
  status: string
}

export default function RequestSession() {
  const { user } = useAuth()

  const [date, setDate] = useState('')
  const [packets, setPackets] = useState('1')
  const [note, setNote] = useState('')

  const [users, setUsers] = useState<User[]>([])
  const [handlers, setHandlers] = useState<Handler[]>([])
  const [handlerId, setHandlerId] = useState('')
  const [selectedParticipantIds, setSelectedParticipantIds] = useState<number[]>([])
  const selectedUserIds =
    user && !selectedParticipantIds.includes(user.id)
      ? [user.id, ...selectedParticipantIds]
      : selectedParticipantIds

  const [loadingUsers, setLoadingUsers] = useState(true)
  const [submitting, setSubmitting] = useState(false)

  const [error, setError] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [requestId, setRequestId] = useState<number | null>(null)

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
    setSelectedParticipantIds((current) => {
      if (current.includes(userId)) {
        // Prevent the requester from removing themselves.
        if (userId === user?.id) {
          return current
        }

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

    if (
      !Number.isFinite(packetAmount) ||
      packetAmount <= 0
    ) {
      setError('Packets used must be greater than 0.')
      return
    }

    if (selectedUserIds.length === 0) {
      setError('Please select at least one participant.')
      return
    }

    if (!user) {
      setError('You must be logged in to submit a request.')
      return
    }

    if (!selectedUserIds.includes(user.id)) {
      setError('You must be included as a participant.')
      return
    }

    setSubmitting(true)

    try {
      const response =
        await apiRequest<SessionRequestResponse>(
          '/api/session-requests',
          {
            method: 'POST',
            body: JSON.stringify({
              session_date: date,
              packets_used: packetAmount,
              participant_user_ids: selectedUserIds,
              note: note.trim() || null,
              handler_id: handlerId ? Number(handlerId) : null,
            }),
          },
        )

      setRequestId(response.id)
      setSubmitted(true)
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to submit session request.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  if (submitted) {
    return (
      <main
        className="dashboard-home dashboard-surface dashboard-page min-h-[100dvh] bg-[#070910] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] text-white"
      >
        <DashboardBackground />`n        <div className="relative flex min-h-[100dvh] items-center justify-center overflow-hidden px-5">
          <div className="pointer-events-none absolute inset-0">
            <div className="absolute left-1/2 top-1/2 h-[500px] w-[500px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-violet-600/[0.06] blur-[150px]" />
          </div>

          <div className="relative z-10 w-full max-w-lg">
            <div className="rounded-3xl border border-white/[0.08] bg-white/[0.025] p-8 text-center backdrop-blur-xl sm:p-10">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-emerald-400/10 bg-emerald-400/[0.06] text-emerald-300">
                <CheckIcon />
              </div>

              <p className="mt-6 text-[10px] uppercase tracking-[0.2em] text-emerald-300/70">
                Request submitted
              </p>

              <h1 className="mt-3 text-2xl font-semibold tracking-tight">
                Session request received
              </h1>

              <p className="mx-auto mt-3 max-w-sm text-sm leading-6 text-white/35">
                Your request has been sent to an administrator.
                The session will only become active after it has
                been reviewed and approved.
              </p>

              <div className="mt-8 rounded-2xl border border-white/[0.06] bg-black/10 p-5 text-left">
                {requestId !== null && (
                  <>
                    <SummaryRow
                      label="Request ID"
                      value={`#${requestId}`}
                    />

                    <div className="my-4 border-t border-white/[0.05]" />
                  </>
                )}

                <SummaryRow
                  label="Requested by"
                  value={user?.name ?? 'You'}
                />

                <div className="my-4 border-t border-white/[0.05]" />

                <SummaryRow
                  label="Date"
                  value={date}
                />

                <div className="my-4 border-t border-white/[0.05]" />

                <SummaryRow
                  label="Packets"
                  value={packets}
                />

                <div className="my-4 border-t border-white/[0.05]" />

                <SummaryRow
                  label="Participants"
                  value={`${selectedUserIds.length} people`}
                />

                <div className="my-4 border-t border-white/[0.05]" />

                <div className="flex items-center justify-between gap-4">
                  <span className="text-xs text-white/25">
                    Status
                  </span>

                  <span className="rounded-full border border-amber-400/10 bg-amber-400/[0.06] px-2.5 py-1 text-[9px] text-amber-300">
                    Pending approval
                  </span>
                </div>
              </div>

              <div className="mt-6 flex flex-col gap-3 sm:flex-row">
                <Link
                  to="/dashboard"
                  className="flex-1 rounded-xl bg-white py-3 text-xs font-semibold text-black transition hover:bg-white/90"
                >
                  Back to dashboard
                </Link>

                <Link
                  to="/sessions"
                  className="flex-1 rounded-xl border border-white/10 bg-white/[0.03] py-3 text-xs font-medium text-white/55 transition hover:bg-white/[0.07] hover:text-white"
                >
                  View sessions
                </Link>
              </div>
            </div>
          </div>
        </div>
      </main>
    )
  }

  return (
    <main
      className="dashboard-home dashboard-surface dashboard-page min-h-[100dvh] bg-[#070910] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] text-white"
    >
      <DashboardBackground />`n      <div className="relative min-h-[100dvh]">
        <div className="min-w-0">
          <header className="flex h-20 items-center border-b border-white/[0.06] px-5 sm:px-8 lg:px-10">
            <Link
              to="/sessions"
              className="mr-4 flex h-9 w-9 items-center justify-center rounded-xl border border-white/[0.07] bg-white/[0.03] text-white/35 transition hover:text-white"
              aria-label="Back to sessions"
            >
              <ArrowLeftIcon />
            </Link>

            <div>
              <p className="text-[10px] uppercase tracking-[0.15em] text-white/25">
                Sessions
              </p>

              <h1 className="mt-1 text-sm font-medium text-white/80">
                Request a session
              </h1>
            </div>
          </header>

          <section className="mx-auto max-w-3xl px-5 py-8 sm:px-8 lg:px-10 lg:py-12">
            <div className="dashboard-intro mb-8">
              <p className="text-sm text-white/30">
                Start a new request
              </p>

              <h2 className="mt-1 text-3xl font-semibold tracking-tight">
                Request a drink session
              </h2>

              <p className="mt-3 max-w-xl text-sm leading-6 text-white/35">
                Choose the people who will participate in the
                session. An administrator will review your request
                before the session becomes active.
              </p>
            </div>

            {/* Admin notice */}
            <div className="mb-6 flex gap-4 rounded-2xl border border-violet-400/10 bg-violet-400/[0.035] p-5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-violet-400/10 bg-violet-400/[0.05] text-violet-300">
                <ShieldIcon />
              </div>

              <div>
                <p className="text-sm font-medium text-white/65">
                  Admin approval required
                </p>

                <p className="mt-1 text-xs leading-5 text-white/30">
                  The participant list you submit will be reviewed
                  by an administrator before the session is created.
                </p>
              </div>
            </div>

            {/* Error */}
            {error && (
              <div
                role="alert"
                className="mb-6 rounded-xl border border-red-400/10 bg-red-400/[0.06] px-4 py-3 text-sm leading-5 text-red-300"
              >
                {error}
              </div>
            )}

            <form
              onSubmit={handleSubmit}
              className="dashboard-panel min-w-0 rounded-3xl border border-white/[0.07] bg-white/[0.025] p-4 backdrop-blur-xl sm:p-8"
            >
              <div className="grid min-w-0 gap-5 sm:grid-cols-2 sm:gap-6">
                {/* Date */}
                <div className="min-w-0">
                  <label
                    htmlFor="session-date"
                    className="mb-2 block text-xs font-medium text-white/55"
                  >
                    Session date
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
                    className="block min-h-12 w-full min-w-0 max-w-full rounded-xl border border-white/[0.08] bg-black/20 px-3 py-3 text-base text-white outline-none transition focus:border-white/20 disabled:opacity-50 sm:px-4 sm:text-sm"
                  />
                </div>

                {/* Packets */}
                <div className="min-w-0">
                  <label
                    htmlFor="packets"
                    className="mb-2 block text-xs font-medium text-white/55"
                  >
                    Estimated packets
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
                    className="block min-h-12 w-full min-w-0 max-w-full rounded-xl border border-white/[0.08] bg-black/20 px-3 py-3 text-base text-white outline-none transition focus:border-white/20 disabled:opacity-50 sm:px-4 sm:text-sm"
                  />

                  <p className="mt-2 text-[10px] text-white/20">
                    The final cost is calculated by the backend.
                  </p>
                </div>

                {/* Participants */}
                <div className="min-w-0 sm:col-span-2">
                  <label htmlFor="session-handler" className="mb-2 block text-xs font-medium text-white/55">
                    Session handler
                  </label>
                  <select
                    id="session-handler"
                    value={handlerId}
                    onChange={(event) => setHandlerId(event.target.value)}
                    disabled={submitting}
                    className="block min-h-12 w-full min-w-0 max-w-full rounded-xl border border-white/[0.08] bg-[#0b0d15] px-3 text-base text-white outline-none focus:border-white/20 disabled:opacity-50 sm:text-sm"
                  >
                    <option value="">Unassigned</option>
                    {handlers.map((handler) => (
                      <option key={handler.id} value={handler.id}>{handler.name}</option>
                    ))}
                  </select>
                  <p className="mt-2 text-[10px] text-white/30">
                    Choose an active administrator to handle the request.
                  </p>
                </div>

                <div className="min-w-0 sm:col-span-2">
                  <div className="mb-3 flex items-center justify-between">
                    <label className="block text-xs font-medium text-white/55">
                      Participants
                    </label>

                    <span className="text-[10px] text-white/25">
                      {selectedUserIds.length} selected
                    </span>
                  </div>

                  <div className="max-h-[min(22rem,42dvh)] min-w-0 overflow-y-auto overscroll-contain rounded-2xl border border-white/[0.07] bg-black/10 p-2 sm:p-3">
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

                          const isCurrentUser =
                            account.id === user?.id

                          return (
                            <button
                              key={account.id}
                              type="button"
                              onClick={() =>
                                toggleParticipant(account.id)
                              }
                              disabled={
                                submitting ||
                                isCurrentUser
                              }
                              className={`flex min-h-12 w-full min-w-0 items-center justify-between gap-3 rounded-xl border px-3 py-3 text-left transition sm:px-4 ${
                                selected
                                  ? 'border-white/20 bg-white/[0.07]'
                                  : 'border-white/[0.05] bg-white/[0.015] hover:bg-white/[0.04]'
                              } ${
                                isCurrentUser
                                  ? 'cursor-default'
                                  : ''
                              } disabled:opacity-70`}
                            >
                              <div className="flex min-w-0 items-center gap-3">
                                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/[0.06] text-xs font-semibold text-white/60">
                                  {account.name
                                    .charAt(0)
                                    .toUpperCase()}
                                </div>

                                <div className="min-w-0">
                                  <p className="break-words text-sm text-white/70">
                                    {account.name}
                                  </p>

                                  <p className="mt-0.5 text-[10px] text-white/25">
                                    User ID: #{account.id}
                                    {isCurrentUser
                                      ? ' · You'
                                      : ''}
                                  </p>
                                </div>
                              </div>

                              <div
                                className={`flex h-5 w-5 items-center justify-center rounded-md border ${
                                  selected
                                    ? 'border-white/30 bg-white text-black'
                                    : 'border-white/15 bg-transparent'
                                }`}
                              >
                                {selected && (
                                  <CheckSmallIcon />
                                )}
                              </div>
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </div>

                  <p className="mt-2 text-[10px] text-white/20">
                    Select everyone who will drink during this
                    session. User IDs distinguish accounts with the
                    same name.
                  </p>
                </div>

                {/* Note */}
                <div className="sm:col-span-2">
                  <label
                    htmlFor="note"
                    className="mb-2 block text-xs font-medium text-white/55"
                  >
                    Note
                    <span className="ml-1 text-white/20">
                      Optional
                    </span>
                  </label>

                  <textarea
                    id="note"
                    value={note}
                    onChange={(event) =>
                      setNote(event.target.value)
                    }
                    rows={4}
                    placeholder="Add any useful information for the administrator..."
                    disabled={submitting}
                    className="block min-h-28 w-full min-w-0 max-w-full resize-none rounded-xl border border-white/[0.08] bg-black/20 px-3 py-3 text-base text-white placeholder:text-white/15 outline-none transition focus:border-white/20 disabled:opacity-50 sm:px-4 sm:text-sm"
                  />
                </div>
              </div>

              <div className="my-7 border-t border-white/[0.06]" />

              {/* Summary */}
              <div className="rounded-2xl border border-white/[0.06] bg-black/10 p-5">
                <p className="text-[10px] uppercase tracking-[0.15em] text-white/20">
                  Request summary
                </p>

                <div className="mt-4 space-y-3">
                  <SummaryRow
                    label="Requester"
                    value={
                      user
                        ? `${user.name} · ID #${user.id}`
                        : 'You'
                    }
                  />

                  <SummaryRow
                    label="Date"
                    value={date || 'Not selected'}
                  />

                  <SummaryRow
                    label="Estimated packets"
                    value={packets}
                  />

                  <SummaryRow
                    label="Participants"
                    value={
                      selectedUserIds.length > 0
                        ? `${selectedUserIds.length} people`
                        : 'None selected'
                    }
                  />

                  <div className="my-3 border-t border-white/[0.05]" />

                  <div className="flex items-center justify-between gap-4">
                    <span className="text-xs text-white/25">
                      Status after submission
                    </span>

                    <span className="rounded-full border border-amber-400/10 bg-amber-400/[0.06] px-2.5 py-1 text-[9px] text-amber-300">
                      Pending approval
                    </span>
                  </div>
                </div>
              </div>

              {/* Actions */}
              <div className="mt-6 flex flex-col-reverse gap-3 pb-[env(safe-area-inset-bottom)] sm:flex-row sm:justify-end sm:pb-0">
                <Link
                  to="/sessions"
                  className="rounded-xl border border-white/[0.08] bg-white/[0.02] px-5 py-3 text-center text-xs font-medium text-white/45 transition hover:bg-white/[0.05] hover:text-white"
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
                  className="rounded-xl bg-white px-6 py-3 text-xs font-semibold text-black transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {submitting
                    ? 'Submitting request...'
                    : 'Submit request'}
                </button>
              </div>
            </form>
          </section>
        </div>
      </div>
    </main>
  )
}

/* -------------------------------------------------------------------------- */
/* Components                                                                 */
/* -------------------------------------------------------------------------- */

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

/* -------------------------------------------------------------------------- */
/* Icons                                                                      */
/* -------------------------------------------------------------------------- */

function ArrowLeftIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
    >
      <path d="M19 12H5" />
      <path d="m11 18-6-6 6-6" />
    </svg>
  )
}

function ShieldIcon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
    >
      <path d="M12 3 19 6v5c0 4.5-2.7 8-7 10-4.3-2-7-5.5-7-10V6z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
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
