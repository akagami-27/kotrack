import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { RefreshCw, ShieldCheck, Users, KeyRound } from 'lucide-react'

import { apiRequest } from '../api/client'
import { useAuth } from '../auth/useAuth'

type ManagedRole = 'USER' | 'ADMIN' | 'SUPER_ADMIN'

type ManagedUser = {
  id: number
  name: string
  role: ManagedRole
  is_active: boolean
  created_at: string
}

type ResetRequest = { id: number; user_id: number; username: string; created_at: string; status: string }

export default function SuperAdminUsers() {
  const { user, updateUser } = useAuth()
  const [users, setUsers] = useState<ManagedUser[]>([])
  const [loading, setLoading] = useState(true)
  const [savingId, setSavingId] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [resetRequests, setResetRequests] = useState<ResetRequest[]>([])
  const [decidingResetId, setDecidingResetId] = useState<number | null>(null)
  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState<'ALL' | ManagedRole>('ALL')
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL')

  const loadUsers = useCallback(async () => {
    setError('')
    try {
      const rows = await apiRequest<ManagedUser[]>('/api/users/super-admin/users')
      setUsers(rows)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to load users.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    const timer = window.setTimeout(() => void loadUsers(), 0)
    return () => window.clearTimeout(timer)
  }, [loadUsers])

  const loadResetRequests = useCallback(async () => {
    try {
      const rows = await apiRequest<ResetRequest[]>('/api/admin/password-reset-requests')
      setResetRequests(rows)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to load reset requests.')
    }
  }, [])

  useEffect(() => {
    const timer = window.setTimeout(() => void loadResetRequests(), 0)
    return () => window.clearTimeout(timer)
  }, [loadResetRequests])

  async function decideReset(request: ResetRequest, decision: 'approve' | 'reject') {
    if (decidingResetId !== null) return
    setDecidingResetId(request.id)
    setError('')
    setNotice('')
    try {
      await apiRequest(`/api/admin/password-reset-requests/${request.id}/${decision}`, { method: 'POST' })
      setResetRequests((current) => current.filter((item) => item.id !== request.id))
      setNotice(`Password-reset request ${decision}d. The requester can continue only in their original browser session.`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to update reset request.')
    } finally {
      setDecidingResetId(null)
    }
  }

  async function changeRole(account: ManagedUser, role: 'USER' | 'ADMIN') {
    if (account.role === role || savingId !== null) return
    setSavingId(account.id)
    setError('')
    setNotice('')
    try {
      const updated = await apiRequest<ManagedUser>(`/api/users/super-admin/users/${account.id}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      })
      setUsers((current) => current.map((item) => item.id === updated.id ? updated : item))
      if (updated.id === user?.id) updateUser(updated)
      setNotice(`${updated.name} is now ${role === 'ADMIN' ? 'an admin' : 'a user'}.`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to update this role.')
    } finally {
      setSavingId(null)
    }
  }

  const superAdminCount = users.filter((account) => account.role === 'SUPER_ADMIN').length
  const activeCount = users.filter((account) => account.is_active).length
  const adminCount = users.filter((account) => account.role === 'ADMIN' || account.role === 'SUPER_ADMIN').length
  const filteredUsers = useMemo(() => users.filter((account) => {
    const matchesSearch = account.name.toLowerCase().includes(search.trim().toLowerCase())
      || String(account.id).includes(search.trim())
    const matchesRole = roleFilter === 'ALL' || account.role === roleFilter
    const matchesStatus = statusFilter === 'ALL'
      || (statusFilter === 'ACTIVE' ? account.is_active : !account.is_active)
    return matchesSearch && matchesRole && matchesStatus
  }), [users, search, roleFilter, statusFilter])

  const panelClass = 'cyber-panel rounded-2xl border border-amber-300/[0.08] bg-black/20'
  const filterClass = 'min-h-11 rounded-xl border border-amber-300/[0.10] bg-[#0b0d15]/90 px-3 text-xs text-white/75 outline-none transition focus:border-amber-300/30'

  return (
    <main
      className="dashboard-surface dashboard-home relative min-h-[100dvh] overflow-x-hidden bg-[#070910] pb-[env(safe-area-inset-bottom)] text-white"
      style={{ paddingTop: 'env(safe-area-inset-top)' }}
    >
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute inset-0 opacity-[0.035]" style={{ backgroundImage: 'linear-gradient(rgba(245,158,11,.35) 1px, transparent 1px), linear-gradient(90deg, rgba(245,158,11,.35) 1px, transparent 1px)', backgroundSize: '32px 32px' }} />
        <div className="absolute left-1/2 top-[-180px] h-[520px] w-[520px] -translate-x-1/2 rounded-full bg-amber-400/[0.045] blur-[140px]" />
        <div className="absolute bottom-[-260px] right-[-160px] h-[520px] w-[520px] rounded-full bg-violet-500/[0.035] blur-[150px]" />
        <div className="absolute left-0 right-0 top-[96px] h-px bg-gradient-to-r from-transparent via-amber-300/10 to-transparent" />
      </div>

      <header className="relative z-10 border-b border-white/[0.06] bg-[#070910]/80 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 pb-4 pt-4 sm:px-6 sm:pb-5">
          <Link to="/admin" className="flex min-w-0 items-center gap-3">
            <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-amber-300/20 bg-amber-300/[0.035] shadow-[0_0_25px_rgba(245,158,11,0.06)]">
              <span className="font-bold text-amber-200">K</span>
              <span className="absolute -right-px -top-px h-2 w-2 rounded-full bg-amber-300/70 shadow-[0_0_8px_rgba(245,158,11,0.8)]" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold tracking-tight">KoTrack</p>
              <p className="mt-1 text-[9px] uppercase tracking-wider text-white/30">Admin control</p>
            </div>
          </Link>
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <span className="hidden text-xs text-white/45 sm:block">{user?.name ?? 'Admin'}</span>
            <Link to="/admin" className="inline-flex min-h-10 items-center rounded-xl border border-amber-300/[0.12] bg-amber-300/[0.035] px-3 text-[10px] text-amber-100/75 transition hover:border-amber-300/25 hover:bg-amber-300/[0.08] sm:px-4 sm:text-xs">Admin dashboard</Link>
          </div>
        </div>
      </header>

      <div className="relative z-10 mx-auto max-w-7xl px-3 py-5 sm:px-6 sm:py-9">
        <section className="dashboard-intro relative isolate overflow-hidden rounded-2xl p-4 sm:p-5">
          <div className="flex items-center gap-2">
            <span className="h-px w-7 bg-amber-300/50" />
            <p className="font-mono text-[9px] uppercase tracking-[0.28em] text-amber-300/55">ACCESS CONTROL / USER-01</p>
          </div>
          <div className="mt-3 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <h1 className="flex items-center gap-3 text-3xl font-semibold leading-none tracking-[-0.035em] sm:text-4xl"><span className="flex h-10 w-10 items-center justify-center rounded-xl border border-amber-300/15 bg-amber-300/[0.06] text-amber-200"><ShieldCheck size={21} strokeWidth={1.7} /></span>User management</h1>
              <p className="mt-3 max-w-2xl text-xs leading-5 text-white/40 sm:text-sm sm:leading-6">Manage account roles and review password-reset requests across KoTrack.</p>
            </div>
            <button type="button" onClick={() => { void loadUsers(); void loadResetRequests() }} disabled={loading} className="min-h-10 self-start rounded-xl border border-amber-300/[0.12] bg-amber-300/[0.035] px-4 font-mono text-[10px] uppercase tracking-wider text-amber-100/65 transition hover:border-amber-300/25 hover:bg-amber-300/[0.07] disabled:opacity-40 sm:self-auto">{loading ? 'Syncing...' : <><RefreshCw className="mr-2 inline" size={12} />Refresh</>}</button>
          </div>
        </section>

        <section aria-label="User statistics" className="dashboard-stats mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            { label: 'Registered accounts', value: loading ? '—' : users.length, code: 'USR-ALL' },
            { label: 'Active accounts', value: loading ? '—' : activeCount, code: 'USR-ACT' },
            { label: 'Admin accounts', value: loading ? '—' : adminCount, code: 'USR-ADM' },
            { label: 'Reset requests', value: resetRequests.length, code: 'AUTH-RST' },
          ].map((stat) => (
            <article key={stat.code} className="dashboard-stat rounded-2xl border border-amber-300/[0.10] bg-black/20 p-4 sm:p-5">
              <p className="font-mono text-[8px] uppercase tracking-[0.18em] text-amber-300/45">{stat.code}</p>
              <p className="mt-3 text-2xl font-semibold tracking-tight text-white/90 sm:text-3xl">{stat.value}</p>
              <p className="mt-1 text-[10px] text-white/35 sm:text-xs">{stat.label}</p>
            </article>
          ))}
        </section>

        {error && <p role="alert" className="mt-4 rounded-xl border border-red-400/15 bg-red-400/[0.05] px-4 py-3 text-xs text-red-300">{error}</p>}
        {notice && <p role="status" aria-live="polite" className="mt-4 rounded-xl border border-emerald-400/15 bg-emerald-400/[0.05] px-4 py-3 text-xs text-emerald-300">{notice}</p>}

        <section aria-label="Registered users" className={`${panelClass} mt-5 p-4 sm:p-5`}>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="font-mono text-[8px] uppercase tracking-[0.22em] text-amber-300/45">DIRECTORY / 01</p>
              <h2 className="mt-1 flex items-center gap-2 text-lg font-semibold text-white/90"><Users size={17} className="text-amber-200/70" />Account directory</h2>
              <p className="mt-1 text-[10px] text-white/35">Review account status and assign administrator access.</p>
            </div>
            <p className="font-mono text-[9px] uppercase tracking-wider text-white/30">{filteredUsers.length} of {users.length} accounts</p>
          </div>

          <div className="mt-4 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
            <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by name or user ID..." aria-label="Search users" className={`${filterClass} w-full placeholder:text-white/25`} />
            <select aria-label="Filter by role" value={roleFilter} onChange={(event) => setRoleFilter(event.target.value as typeof roleFilter)} className={filterClass}>
              <option value="ALL">All roles</option><option value="USER">Users</option><option value="ADMIN">Admins</option><option value="SUPER_ADMIN">Super admins</option>
            </select>
            <select aria-label="Filter by status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)} className={filterClass}>
              <option value="ALL">All statuses</option><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option>
            </select>
          </div>

          <div className="mt-4 space-y-2">
            {loading ? (
              <p role="status" className="rounded-xl border border-white/[0.06] bg-black/15 p-5 text-xs text-white/40">Loading account directory...</p>
            ) : filteredUsers.length === 0 ? (
              <div className="rounded-xl border border-white/[0.06] bg-black/15 p-6 text-center">
                <p className="text-sm text-white/65">No matching accounts</p>
                <p className="mt-1 text-[10px] text-white/30">Try changing your search or filters.</p>
              </div>
            ) : filteredUsers.map((account) => {
              const isLastSuperAdmin = account.role === 'SUPER_ADMIN' && superAdminCount <= 1
              const isSaving = savingId === account.id
              return (
                <article key={account.id} className="flex min-w-0 flex-col gap-3 rounded-xl border border-white/[0.055] bg-black/15 p-3 transition hover:border-amber-300/[0.14] hover:bg-amber-300/[0.018] sm:flex-row sm:items-center sm:justify-between sm:px-4">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-300/[0.12] bg-amber-300/[0.045] font-semibold text-amber-100/75">{account.name.charAt(0).toUpperCase()}</div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="break-words text-sm font-medium text-white/85">{account.name}</h3>
                        <span className={`rounded-full border px-2 py-0.5 font-mono text-[8px] uppercase tracking-[0.12em] ${account.role === 'SUPER_ADMIN' ? 'border-amber-300/20 bg-amber-300/[0.07] text-amber-200' : account.role === 'ADMIN' ? 'border-amber-300/10 bg-amber-300/[0.035] text-amber-100/65' : 'border-white/[0.08] bg-white/[0.025] text-white/40'}`}>{account.role.replace('_', ' ')}</span>
                      </div>
                      <p className="mt-1 font-mono text-[8px] text-white/25">NODE-{String(account.id).padStart(4, '0')} <span className="mx-1 text-white/15">/</span> {account.created_at ? `JOINED ${new Date(account.created_at).toLocaleDateString()}` : 'ACCOUNT'}</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                    <span className={`rounded-full border px-2.5 py-1 font-mono text-[8px] uppercase tracking-wider ${account.is_active ? 'border-emerald-400/15 bg-emerald-400/[0.045] text-emerald-300/80' : 'border-red-400/15 bg-red-400/[0.045] text-red-300/80'}`}>{account.is_active ? 'Active' : 'Inactive'}</span>
                    <label className="flex min-h-10 items-center gap-2 rounded-lg border border-amber-300/[0.08] bg-black/20 px-2.5">
                      <span className="font-mono text-[8px] uppercase tracking-wider text-white/30">Role</span>
                      <select aria-label={`Role for ${account.name}`} value={account.role} disabled={isSaving || isLastSuperAdmin} onChange={(event) => { const value = event.target.value; if (value === 'USER' || value === 'ADMIN') void changeRole(account, value) }} className="max-w-[130px] bg-transparent text-xs text-white/80 outline-none disabled:cursor-not-allowed disabled:opacity-40">
                        <option value="USER" className="bg-[#101018]">User</option><option value="ADMIN" className="bg-[#101018]">Admin</option><option value="SUPER_ADMIN" disabled className="bg-[#101018]">Super-admin</option>
                      </select>
                    </label>
                    {isSaving && <span role="status" className="font-mono text-[8px] text-amber-200/60">SAVING...</span>}
                    {isLastSuperAdmin && <span className="w-full text-right text-[9px] text-white/25">Last super-admin is protected.</span>}
                  </div>
                </article>
              )
            })}
          </div>
          <p className="mt-4 text-[9px] leading-4 text-white/25">Role changes take effect immediately. The final super-admin account cannot be demoted.</p>
        </section>

        <section aria-label="Password reset requests" className={`${panelClass} mt-5 p-4 sm:p-5`}>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-mono text-[8px] uppercase tracking-[0.22em] text-amber-300/45">AUTH / 02</p>
              <h2 className="mt-1 flex items-center gap-2 text-lg font-semibold text-white/90"><KeyRound size={17} className="text-amber-200/70" />Password reset requests</h2>
              <p className="mt-1 text-[10px] leading-5 text-white/35">Verify the requester’s identity using your established trusted process before approving.</p>
            </div>
            <button type="button" onClick={() => void loadResetRequests()} className="min-h-10 self-start rounded-xl border border-amber-300/[0.10] bg-amber-300/[0.025] px-4 font-mono text-[9px] uppercase tracking-wider text-amber-100/60 transition hover:border-amber-300/25 hover:bg-amber-300/[0.06] sm:self-auto">Refresh requests</button>
          </div>
          <div className="mt-4 space-y-2">
            {resetRequests.length === 0 ? (
              <p className="rounded-xl border border-white/[0.06] bg-black/15 p-5 text-xs text-white/35">No pending password reset requests.</p>
            ) : resetRequests.map((request) => (
              <article key={request.id} className="flex flex-col gap-3 rounded-xl border border-white/[0.055] bg-black/15 p-3 sm:flex-row sm:items-center sm:justify-between sm:px-4">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-white/85">{request.username}</p>
                  <p className="mt-1 font-mono text-[8px] text-white/30">REQUEST-{String(request.id).padStart(4, '0')} <span className="mx-1 text-white/15">/</span> {new Date(request.created_at).toLocaleString()}</p>
                </div>
                <div className="flex gap-2">
                  <button type="button" disabled={decidingResetId !== null} onClick={() => void decideReset(request, 'reject')} className="min-h-10 rounded-lg border border-red-300/15 bg-red-400/[0.035] px-4 text-[10px] font-medium text-red-200/80 transition hover:bg-red-400/[0.08] disabled:opacity-40">{decidingResetId === request.id ? 'Working...' : 'Reject'}</button>
                  <button type="button" disabled={decidingResetId !== null} onClick={() => void decideReset(request, 'approve')} className="min-h-10 rounded-lg border border-amber-300/20 bg-amber-300/[0.09] px-4 text-[10px] font-semibold text-amber-100 transition hover:bg-amber-300/[0.14] disabled:opacity-40">Approve</button>
                </div>
              </article>
            ))}
          </div>
          <p className="mt-3 text-[9px] leading-4 text-white/25">Approval does not itself prove real-world identity and is bound to the requester’s original browser session.</p>
        </section>
      </div>
    </main>
  )
}