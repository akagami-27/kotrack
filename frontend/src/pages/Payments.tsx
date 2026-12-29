import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react'
import { Link } from 'react-router-dom'

import { apiRequest } from '../api/client'
import { useAuth } from '../auth/useAuth'
import ReceiptPreviewButton from '../components/ReceiptPreviewButton'

type Balance = {
  user_id: number
  total_owed: string | number
  total_confirmed_payments: string | number
  balance: string | number
  outstanding_by_admin: AdminOutstanding[]
}

type AdminOutstanding = {
  admin_id: number | null
  admin_name: string
  outstanding: string | number
}

type SessionHandler = {
  id: number
  name: string
}

type PaymentStatus =
  | 'PENDING'
  | 'CONFIRMED'
  | 'REJECTED'

type Payment = {
  id: number
  user_id: number
  handler_id: number | null
  amount: string | number
  status: PaymentStatus
  created_at: string
  confirmed_at: string | null
  confirmed_by: number | null
  receipt_filename?: string | null
  receipt_url?: string | null
  receipt_content_type?: string | null
}

type ReceiptKind = 'image' | 'pdf' | 'heic'

type SelectedReceipt = {
  file: File
  kind: ReceiptKind
  previewUrl: string | null
}

const MAX_RECEIPT_SIZE = 25 * 1024 * 1024

export default function Payments() {
  const { user, logout } = useAuth()

  const [balance, setBalance] =
    useState<Balance | null>(null)

  const [payments, setPayments] =
    useState<Payment[]>([])

  const [sessionHandlers, setSessionHandlers] =
    useState<SessionHandler[]>([])

  const [handlerId, setHandlerId] =
    useState('')

  const [amount, setAmount] =
    useState('')

  const [receipt, setReceipt] =
    useState<SelectedReceipt | null>(null)
  const receiptInputRef =
    useRef<HTMLInputElement | null>(null)

  const [loading, setLoading] =
    useState(true)

  const [submitting, setSubmitting] =
    useState(false)

  const [error, setError] =
    useState('')

  const [success, setSuccess] =
    useState('')

  useEffect(() => {
    const previewUrl = receipt?.previewUrl
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl)
    }
  }, [receipt])

  const loadPaymentPage = useCallback(
    async (isCurrent: () => boolean = () => true) => {
      try {
        if (isCurrent()) setError('')

        const [
          balanceData,
          paymentData,
          handlerData,
        ] = await Promise.all([
          apiRequest<Balance>('/api/balance/me'),
          apiRequest<Payment[]>('/api/payments/me'),
          apiRequest<SessionHandler[]>(
            '/api/users/session-handlers',
          ),
        ])

        if (isCurrent()) {
          setBalance(balanceData)
          setPayments(paymentData)
          setSessionHandlers(handlerData)
        }
      } catch (err) {
        if (isCurrent()) {
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to load payment information.',
          )
        }
      } finally {
        if (isCurrent()) setLoading(false)
      }
    },
    [],
  )

  useEffect(() => {
    let active = true
    const timer = window.setTimeout(() => {
      void loadPaymentPage(() => active)
    }, 0)

    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [loadPaymentPage])

  function handleReceiptChange(
    event: ChangeEvent<HTMLInputElement>,
  ) {
    const file =
      event.target.files?.[0] ?? null

    setError('')
    setSuccess('')

    if (!file) {
      return
    }

    if (file.size <= 0) {
      setError(
        'The selected receipt file is empty.',
      )
      event.target.value = ''
      return
    }

    if (file.size > MAX_RECEIPT_SIZE) {
      setError(
        'Receipt file must not exceed 25 MB.',
      )
      event.target.value = ''
      return
    }

    const kind = getReceiptKind(file)
    if (!kind) {
      setError(
        'Choose a JPEG, PNG, WebP, HEIC/HEIF, or PDF receipt.',
      )
      event.target.value = ''
      return
    }

    const previewType = getReceiptPreviewType(file)
    const previewUrl = previewType
      ? URL.createObjectURL(
          new Blob([file], { type: previewType }),
        )
      : null

    setReceipt({ file, kind, previewUrl })
  }

  function clearReceipt() {
    setReceipt(null)
    setError('')
    if (receiptInputRef.current) {
      receiptInputRef.current.value = ''
    }
  }

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault()

    const form = event.currentTarget

    setError('')
    setSuccess('')

    const paymentAmount = Number(amount)

    if (!handlerId) {
      setError('Please select an Admin responsible for this payment.')
      return
    }

    const selectedOutstanding = payableAdmins.find(
      (admin) => String(admin.admin_id) === handlerId,
    )

    if (!selectedOutstanding) {
      setError('Select an Admin with an outstanding assigned-session balance.')
      return
    }

    if (
      !Number.isFinite(paymentAmount) ||
      paymentAmount <= 0
    ) {
      setError(
        'Payment amount must be greater than RM 0.',
      )
      return
    }

    if (paymentAmount > Number(selectedOutstanding.outstanding)) {
      setError(
        `Payment amount cannot exceed ${selectedOutstanding.admin_name}'s outstanding balance.`,
      )
      return
    }

    if (!receipt) {
      setError(
        'Please upload your payment receipt.',
      )
      return
    }

    setSubmitting(true)

    try {
      const formData = new FormData()

      formData.append(
        'amount',
        paymentAmount.toFixed(2),
      )

      formData.append(
        'handler_id',
        handlerId,
      )

      formData.append(
        'receipt',
        receipt.file,
      )

      await apiRequest<Payment>(
        '/api/payments',
        {
          method: 'POST',
          body: formData,
        },
      )

      setAmount('')
      setHandlerId('')
      setReceipt(null)
      form.reset()

      setSuccess(
        'Payment submitted successfully. It is now pending confirmation.',
      )

      await loadPaymentPage()
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to submit payment.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  const totalPending = payments
    .filter(
      (payment) =>
        payment.status === 'PENDING',
    )
    .reduce(
      (total, payment) =>
        total + Number(payment.amount),
      0,
    )

  const totalConfirmed = payments
    .filter(
      (payment) =>
        payment.status === 'CONFIRMED',
    )
    .reduce(
      (total, payment) =>
        total + Number(payment.amount),
      0,
    )

  const currentBalance = Number(
    balance?.balance ?? 0,
  )

  const outstandingAdmins =
    balance?.outstanding_by_admin ?? []

  const payableAdmins = outstandingAdmins.filter(
    (admin) =>
      admin.admin_id !== null &&
      Number(admin.outstanding) > 0 &&
      sessionHandlers.some(
        (handler) => handler.id === admin.admin_id,
      ),
  )

  const selectedAdmin = payableAdmins.find(
    (admin) => String(admin.admin_id) === handlerId,
  )

  const displayName =
    user?.name ?? 'Account'

  const avatar =
    user?.avatar_data ?? null

  return (
    <main
      className="dashboard-surface dashboard-page min-h-[100dvh] bg-[#070910] pt-[env(safe-area-inset-top)] text-white"
    >
      {/* HEADER */}

      <header className="border-b border-white/[0.06]">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:h-20 sm:px-8">
          <Link
            to="/dashboard"
            className="flex min-w-0 items-center gap-2.5"
          >
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] sm:h-9 sm:w-9">
              <span className="text-sm font-bold">
                K
              </span>
            </div>

            <div className="min-w-0">
              <p className="text-xs font-semibold sm:text-sm">
                KoTrack
              </p>

              <p className="text-[8px] uppercase tracking-[0.14em] text-white/25 sm:text-[10px]">
                Payments
              </p>
            </div>
          </Link>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <Link
              to="/profile"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.03] transition hover:bg-white/[0.07] sm:h-9 sm:w-auto sm:gap-2 sm:px-3"
              aria-label="Profile"
            >
              {avatar ? (
                <img
                  src={avatar}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  className="h-6 w-6 rounded-lg object-cover"
                />
              ) : (
                <span className="text-[10px] font-semibold text-white/60 sm:flex sm:h-6 sm:w-6 sm:items-center sm:justify-center sm:rounded-lg sm:bg-white/[0.08]">
                  {displayName
                    .charAt(0)
                    .toUpperCase()}
                </span>
              )}

              <span className="hidden max-w-[100px] truncate text-xs text-white/55 sm:block">
                {displayName}
              </span>
            </Link>

            <Link
              to="/dashboard"
              className="hidden h-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.03] px-3 text-xs text-white/50 transition hover:bg-white/[0.07] hover:text-white sm:inline-flex"
            >
              Dashboard
            </Link>

            <button
              type="button"
              onClick={logout}
              className="inline-flex h-11 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.03] px-3 text-xs leading-none text-white/50 transition hover:border-red-400/20 hover:bg-red-400/[0.06] hover:text-red-300 sm:h-9 sm:min-h-0"
            >
              Logout
            </button>
          </div>
        </div>
      </header>

      {/* PAGE */}

      <div className="mx-auto max-w-6xl px-4 py-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:px-8 sm:py-8 sm:pb-8">
        {/* TITLE */}

        <section className="dashboard-intro">
          <p className="text-[9px] uppercase tracking-[0.15em] text-white/25 sm:text-[10px]">
            Account
          </p>

          <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:mt-2 sm:text-4xl">
            Payments
          </h1>

          <p className="mt-1.5 max-w-xl text-[10px] leading-4 text-white/30 sm:mt-2 sm:text-xs sm:leading-5">
            Submit payments and monitor their
            confirmation status.
          </p>
        </section>

        {/* LOADING */}

        {loading && (
          <section className="dashboard-panel mt-4 rounded-xl border border-white/[0.07] bg-white/[0.025] p-6 text-center">
            <p className="text-xs text-white/35">
              Loading payments...
            </p>
          </section>
        )}

        {!loading && (
          <>
            {/* ======================================================
                BALANCE SUMMARY
                MOBILE: 2 x 2
                DESKTOP: 4 x 1
               ====================================================== */}

            <section className="dashboard-stats mt-4 grid grid-cols-2 gap-2.5 sm:mt-6 sm:gap-3 lg:grid-cols-4">
              <SummaryCard
                label="Current balance"
                value={`RM ${currentBalance.toFixed(2)}`}
                description={
                  currentBalance > 0
                    ? 'Still owed'
                    : 'No outstanding balance'
                }
                emphasis={
                  currentBalance > 0
                    ? 'warning'
                    : 'normal'
                }
              />

              <OutstandingSummaryCard
                total={currentBalance}
                admins={outstandingAdmins}
              />

              <SummaryCard
                label="Confirmed"
                value={`RM ${totalConfirmed.toFixed(2)}`}
                description="Payments confirmed"
                emphasis={
                  totalConfirmed > 0
                    ? 'positive'
                    : 'normal'
                }
              />

              <SummaryCard
                label="Pending"
                value={`RM ${totalPending.toFixed(2)}`}
                description="Awaiting confirmation"
              />
            </section>

            {/* ERROR */}

            {error && (
              <section role="alert" className="mt-3 rounded-xl border border-red-400/10 bg-red-400/[0.04] px-3 py-2.5">
                <p className="text-[10px] text-red-300 sm:text-xs">
                  {error}
                </p>
              </section>
            )}

            {/* ======================================================
                SUBMIT PAYMENT
               ====================================================== */}

            <section className="dashboard-panel mt-4 rounded-xl border border-white/[0.07] bg-white/[0.025] p-3 sm:mt-5 sm:rounded-2xl sm:p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[8px] uppercase tracking-[0.14em] text-white/25 sm:text-[10px]">
                    New payment
                  </p>

                  <h2 className="mt-1 text-sm font-semibold sm:text-base">
                    Submit a payment
                  </h2>

                  <p className="mt-1 text-[9px] leading-4 text-white/30 sm:text-[10px] sm:leading-5">
                    Choose the Admin who owns the sessions you are paying,
                    then upload your receipt.
                  </p>
                </div>

                <div className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.07] bg-white/[0.03] sm:flex">
                  <ReceiptIcon />
                </div>
              </div>

              <form
                onSubmit={handleSubmit}
                className="mt-4"
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  {/* ADMIN */}

                  <div className="sm:col-span-2">
                    <label
                      htmlFor="payment-handler"
                      className="mb-1.5 block text-[10px] font-medium text-white/45 sm:text-[11px]"
                    >
                      Admin
                    </label>

                    <select
                      id="payment-handler"
                      value={handlerId}
                      onChange={(event) =>
                        setHandlerId(event.target.value)
                      }
                      disabled={
                        submitting ||
                        payableAdmins.length === 0
                      }
                      className="min-h-10 w-full rounded-xl border border-white/[0.08] bg-black/20 px-3 py-2 text-xs text-white outline-none transition focus:border-white/20 disabled:opacity-50 sm:text-sm [&>option]:bg-[#0b0d15] [&>option]:text-white"
                    >
                      <option value="">Select an Admin</option>
                      {payableAdmins.map((admin) => (
                        <option
                          key={admin.admin_id}
                          value={admin.admin_id ?? ''}
                        >
                          {admin.admin_name} — RM {Number(admin.outstanding).toFixed(2)} outstanding
                        </option>
                      ))}
                    </select>
                    {selectedAdmin ? (
                      <p className="mt-1.5 text-[9px] text-cyan-200/70">
                        Outstanding with {selectedAdmin.admin_name}:{' '}
                        RM {Number(selectedAdmin.outstanding).toFixed(2)}
                      </p>
                    ) : payableAdmins.length === 0 && currentBalance > 0 ? (
                      <p className="mt-1.5 text-[9px] text-amber-300/70">
                        Your remaining balance is assigned to an unavailable or unassigned handler. Please contact an administrator.
                      </p>
                    ) : null}
                  </div>

                  {/* AMOUNT */}

                  <label className="block">
                    <span className="mb-1.5 block text-[10px] font-medium text-white/45 sm:text-[11px]">
                      Payment amount
                    </span>

                    <div className="relative">
                      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-white/25">
                        RM
                      </span>

                      <input
                        id="payment-amount"
                        type="number"
                        min="0.01"
                        step="0.01"
                        max={selectedAdmin ? Number(selectedAdmin.outstanding).toFixed(2) : undefined}
                        value={amount}
                        onChange={(event) =>
                          setAmount(
                            event.target.value,
                          )
                        }
                        placeholder="0.00"
                        disabled={submitting}
                        className="min-h-10 w-full rounded-xl border border-white/[0.08] bg-black/20 py-2.5 pl-10 pr-3 text-xs text-white outline-none transition placeholder:text-white/15 focus:border-white/20 disabled:opacity-50 sm:text-sm"
                      />
                    </div>
                  </label>

                  {/* RECEIPT */}

                  <div>
                    <label
                      htmlFor="payment-receipt"
                      className="mb-1.5 block text-[10px] font-medium text-white/45 sm:text-[11px]"
                    >
                      Payment receipt
                    </label>

                    <label
                      htmlFor="payment-receipt"
                      className={`flex min-h-10 cursor-pointer items-center justify-between gap-2 rounded-xl border border-dashed border-white/[0.10] bg-black/20 px-3 py-2 transition hover:border-white/[0.20] hover:bg-white/[0.03] ${
                        submitting
                          ? 'cursor-not-allowed opacity-50'
                          : ''
                      } focus-within:ring-2 focus-within:ring-amber-300/60`}
                    >
                      <div className="min-w-0">
                        <p className="truncate text-[10px] text-white/65 sm:text-xs">
                          {receipt
                            ? receipt.file.name
                            : 'Choose receipt'}
                        </p>

                        <p className="mt-0.5 truncate text-[8px] text-white/20 sm:text-[9px]">
                          {receipt
                            ? formatFileSize(
                                receipt.file.size,
                              )
                            : 'Maximum 25 MB'}
                        </p>
                      </div>

                      <span className="shrink-0 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-[9px] text-white/50 sm:text-[10px]">
                        Browse
                      </span>

                      <input
                        ref={receiptInputRef}
                        id="payment-receipt"
                        name="receipt"
                        type="file"
                        accept=".jpg,.jpeg,.png,.webp,.heic,.heif,.pdf,image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf"
                        aria-describedby="payment-receipt-help"
                        onChange={
                          handleReceiptChange
                        }
                        disabled={submitting}
                        className="sr-only"
                      />
                    </label>

                    <p
                      id="payment-receipt-help"
                      className="mt-1.5 text-[9px] leading-4 text-white/30"
                    >
                      JPEG, PNG, WebP, HEIC/HEIF, or PDF - up to 25 MB
                    </p>

                    {receipt && (
                      <div className="mt-3 rounded-xl border border-white/[0.07] bg-black/15 p-3">
                        <div className="flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="truncate text-xs font-medium text-white/75">
                              {receipt.file.name}
                            </p>
                            <p className="mt-1 text-[10px] text-white/35">
                              {receipt.kind === 'pdf'
                                ? 'PDF document'
                                : receipt.kind === 'heic'
                                  ? 'HEIC/HEIF image'
                                  : 'Image'}
                              {' / '}
                              {formatFileSize(receipt.file.size)}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={clearReceipt}
                            className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-lg border border-white/10 px-3 py-2 text-xs text-white/60 hover:bg-white/[0.06]"
                          >
                            Remove
                          </button>
                        </div>

                        {receipt.previewUrl && receipt.kind === 'image' && (
                          <img
                            src={receipt.previewUrl}
                            alt={`Preview of ${receipt.file.name}`}
                            className="mt-3 max-h-52 w-full rounded-lg bg-black/20 object-contain"
                          />
                        )}
                        {receipt.previewUrl && receipt.kind === 'pdf' && (
                          <a
                            href={receipt.previewUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-3 inline-flex min-h-11 items-center rounded-lg border border-white/10 px-3 py-2 text-xs text-white/70 underline underline-offset-4"
                          >
                            Preview PDF
                          </a>
                        )}
                        {receipt.kind === 'heic' && (
                          <p className="mt-2 text-[10px] leading-4 text-white/35">
                            HEIC/HEIF preview depends on browser support. The original file will be attached.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* SUBMIT */}

                <button
                  type="submit"
                  disabled={
                    submitting ||
                    !amount ||
                    !receipt ||
                    !handlerId ||
                    !selectedAdmin
                  }
                  className="mt-3 min-h-10 w-full rounded-xl bg-white px-4 py-2.5 text-xs font-semibold text-black transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto sm:px-5 sm:text-sm"
                >
                  {submitting
                    ? 'Submitting...'
                    : 'Submit payment'}
                </button>
              </form>

              {/* SUCCESS */}

              {success && (
                <div role="status" aria-live="polite" className="mt-3 rounded-xl border border-emerald-400/10 bg-emerald-400/[0.05] px-3 py-2.5">
                  <p className="text-[10px] text-emerald-300 sm:text-xs">
                    {success}
                  </p>
                </div>
              )}
            </section>

            {/* ======================================================
                PAYMENT HISTORY
                MOBILE: 2 COLUMNS
               ====================================================== */}

            <section className="dashboard-panel mt-4 rounded-xl border border-white/[0.07] bg-white/[0.025] p-3 sm:mt-5 sm:rounded-2xl sm:p-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-[8px] uppercase tracking-[0.14em] text-white/25 sm:text-[10px]">
                    History
                  </p>

                  <h2 className="mt-1 text-sm font-semibold sm:text-base">
                    Your payments
                  </h2>
                </div>

                <span className="text-[9px] text-white/25">
                  {payments.length}{' '}
                  {payments.length === 1
                    ? 'record'
                    : 'records'}
                </span>
              </div>

              {payments.length === 0 ? (
                <div className="mt-3 rounded-xl border border-white/[0.06] bg-black/10 p-5 text-center">
                  <p className="text-xs text-white/45">
                    No payments yet.
                  </p>

                  <p className="mt-1 text-[9px] text-white/20">
                    Submitted payments will appear here.
                  </p>
                </div>
              ) : (
                <div className="mt-3 grid grid-cols-2 gap-2 sm:mt-4 sm:gap-3 lg:grid-cols-3">
                  {payments.map((payment) => (
                    <PaymentCard
                      key={payment.id}
                      payment={payment}
                      handlerName={
                        sessionHandlers.find(
                          (handler) => handler.id === payment.handler_id,
                        )?.name
                      }
                    />
                  ))}
                </div>
              )}
            </section>

            {/* INFORMATION */}

            <section className="dashboard-panel mt-4 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3 sm:mt-5 sm:rounded-2xl sm:p-4">
              <div className="flex items-start gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.07] bg-white/[0.03] text-[10px] text-white/45">
                  i
                </div>

                <div className="min-w-0">
                  <p className="text-[10px] font-medium text-white/55 sm:text-xs">
                    Payment confirmation
                  </p>

                  <p className="mt-1 text-[8px] leading-4 text-white/25 sm:text-[10px] sm:leading-5">
                    New payments start as pending.
                    Only an administrator can confirm
                    or reject them. Confirmed payments
                    reduce outstanding only after allocation to your sessions.
                  </p>
                </div>
              </div>
            </section>
          </>
        )}
      </div>
    </main>
  )
}

/* ================================================================
   SUMMARY CARD
   ================================================================ */

function SummaryCard({
  label,
  value,
  description,
  emphasis = 'normal',
}: {
  label: string
  value: string
  description: string
  emphasis?: 'normal' | 'warning' | 'positive'
}) {
  return (
    <div className="dashboard-stat min-w-0 rounded-xl border border-white/[0.07] bg-white/[0.025] p-3 sm:rounded-2xl sm:p-4">
      <div className="flex min-w-0 items-center justify-between gap-1">
        <p className="truncate text-[8px] uppercase tracking-[0.1em] text-white/25 sm:text-[10px]">
          {label}
        </p>

        {emphasis === 'warning' && (
          <span className="shrink-0 rounded-full border border-amber-400/10 bg-amber-400/[0.06] px-1.5 py-0.5 text-[7px] text-amber-300 sm:text-[8px]">
            Due
          </span>
        )}

        {emphasis === 'positive' && (
          <span className="shrink-0 rounded-full border border-emerald-400/10 bg-emerald-400/[0.06] px-1.5 py-0.5 text-[7px] text-emerald-300 sm:text-[8px]">
            Paid
          </span>
        )}
      </div>

      <p className="mt-2 truncate text-xl font-semibold tracking-tight text-white sm:mt-3 sm:text-2xl">
        {value}
      </p>

      <p className="mt-0.5 truncate text-[9px] text-white/25 sm:text-[10px]">
        {description}
      </p>
    </div>
  )
}

function OutstandingSummaryCard({
  total,
  admins,
}: {
  total: number
  admins: AdminOutstanding[]
}) {
  return (
    <section className="dashboard-stat flex min-h-[118px] flex-col rounded-xl border border-violet-300/30 bg-violet-400/[0.045] p-3 sm:min-h-[132px] sm:rounded-2xl sm:p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[9px] uppercase tracking-wider text-violet-200/75">
          Your outstanding
        </p>
        {total > 0 && (
          <span className="rounded-full bg-red-400/10 px-2 py-0.5 text-[8px] font-semibold text-red-300">
            To Pay
          </span>
        )}
      </div>
      <p className="mt-2 text-xl font-semibold tracking-tight tabular-nums sm:text-2xl">
        RM {total.toFixed(2)}
      </p>
      {admins.length ? (
        <div className="mt-2 max-h-14 space-y-1 overflow-y-auto pr-1" aria-label="Outstanding by admin">
          {admins.map((admin) => (
            <div key={admin.admin_id ?? 'unassigned'} className="flex items-center justify-between gap-2 rounded-lg border border-violet-200/[0.08] bg-violet-300/[0.035] px-2 py-1">
              <span className="truncate text-[10px] text-white/70">{admin.admin_name}</span>
              <span className="shrink-0 text-[10px] font-semibold tabular-nums">RM {Number(admin.outstanding).toFixed(2)}</span>
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-1 text-[10px] text-white/40">No outstanding balance</p>
      )}
    </section>
  )
}

/* ================================================================
   PAYMENT CARD
   ================================================================ */

function PaymentCard({
  payment,
  handlerName,
}: {
  payment: Payment
  handlerName?: string
}) {
  const createdDate = new Date(
    payment.created_at,
  ).toLocaleDateString('en-MY', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })

  const createdTime = new Date(
    payment.created_at,
  ).toLocaleTimeString('en-MY', {
    hour: '2-digit',
    minute: '2-digit',
  })

  const hasReceipt =
    Boolean(payment.receipt_filename) ||
    Boolean(payment.receipt_url)

  return (
    <article className="dashboard-stat min-w-0 rounded-xl border border-white/[0.06] bg-black/10 p-2.5 sm:rounded-2xl sm:p-3.5">
      {/* TOP */}

      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-[9px] font-medium text-white/55 sm:text-[10px]">
            Payment #{payment.id}
          </p>

          <p className="mt-0.5 truncate text-[7px] text-white/20 sm:text-[8px]">
            {createdDate} · {createdTime}
          </p>
        </div>

        <StatusBadge
          status={payment.status}
        />
      </div>

      {/* AMOUNT */}

      <div className="mt-2.5 border-t border-white/[0.05] pt-2.5">
        <p className="text-[7px] uppercase tracking-[0.1em] text-white/20 sm:text-[8px]">
          Amount
        </p>

        <p className="mt-0.5 truncate text-sm font-semibold text-white/80 sm:text-base">
          RM {Number(payment.amount).toFixed(2)}
        </p>
      </div>

      {payment.handler_id !== null && (
        <p className="mt-1.5 truncate text-[8px] text-white/35 sm:text-[9px]">
          Recipient: {handlerName ?? `Admin #${payment.handler_id}`}
        </p>
      )}

      {/* RECEIPT */}

      <div className="mt-2 flex min-w-0 items-center gap-1.5">
        <ReceiptIcon />

        {hasReceipt ? (
          <p
            className="truncate text-[8px] text-white/35 sm:text-[9px]"
            title={
              payment.receipt_filename ??
              'Receipt available'
            }
          >
            {payment.receipt_filename ??
              'Receipt available'}
          </p>
        ) : (
          <p className="truncate text-[8px] text-white/20 sm:text-[9px]">
            No receipt
          </p>
        )}
      </div>

      {payment.receipt_filename && (
        <div className="mt-2">
          <ReceiptPreviewButton
            paymentId={payment.id}
            filename={payment.receipt_filename}
          />
        </div>
      )}

      {/* REVIEWED */}

      {payment.confirmed_at && (
        <p className="mt-1.5 truncate text-[7px] text-white/20 sm:text-[8px]">
          Reviewed{' '}
          {new Date(
            payment.confirmed_at,
          ).toLocaleDateString('en-MY', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
          })}
        </p>
      )}
    </article>
  )
}

/* ================================================================
   STATUS BADGE
   ================================================================ */

function StatusBadge({
  status,
}: {
  status: PaymentStatus
}) {
  const classes =
    status === 'CONFIRMED'
      ? 'border-emerald-400/10 bg-emerald-400/[0.06] text-emerald-300'
      : status === 'REJECTED'
        ? 'border-red-400/10 bg-red-400/[0.06] text-red-300'
        : 'border-yellow-400/10 bg-yellow-400/[0.06] text-yellow-300'

  return (
    <span
      className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[7px] ${classes} sm:px-2 sm:py-1 sm:text-[8px]`}
    >
      {status}
    </span>
  )
}

/* ================================================================
   FILE SIZE
   ================================================================ */

function formatFileSize(
  bytes: number,
) {
  if (bytes < 1024) {
    return `${bytes} B`
  }

  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`
  }

  return `${(
    bytes /
    (1024 * 1024)
  ).toFixed(1)} MB`
}

function getReceiptKind(
  file: File,
): ReceiptKind | null {
  const type = file.type.toLowerCase()
  const name = file.name.toLowerCase()
  const extension = name.slice(name.lastIndexOf('.'))

  if (
    type === 'application/pdf' ||
    extension === '.pdf'
  ) {
    return 'pdf'
  }

  if (
    type === 'image/heic' ||
    type === 'image/heif' ||
    type === 'image/heic-sequence' ||
    type === 'image/heif-sequence' ||
    extension === '.heic' ||
    extension === '.heif'
  ) {
    return 'heic'
  }

  if (
    ['image/jpeg', 'image/png', 'image/webp'].includes(type) ||
    ['.jpg', '.jpeg', '.png', '.webp'].includes(extension)
  ) {
    return 'image'
  }

  return null
}

function getReceiptPreviewType(
  file: File,
): string | null {
  const type = file.type.toLowerCase()
  return [
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp',
  ].includes(type)
    ? type
    : null
}

/* ================================================================
   RECEIPT ICON
   ================================================================ */

function ReceiptIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      aria-hidden="true"
      className="shrink-0 text-white/30"
    >
      <path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" />
      <path d="M9 7h6" />
      <path d="M9 11h6" />
      <path d="M9 15h4" />
    </svg>
  )
}
