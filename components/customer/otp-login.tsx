"use client";

import { startTransition, useActionState, useEffect, useState, type FormEvent } from "react";
import { requestOtpAction, verifyOtpAction, type OtpState } from "@/actions/customer/auth";
import { formatMobile } from "@/lib/customer/validation";

const field =
  "h-12 w-full rounded-xl border border-border bg-surface px-3 text-base text-foreground transition-colors focus:border-accent-strong focus:outline-2 focus:outline-offset-0 focus:outline-accent/40 disabled:opacity-60";
const primary =
  "inline-flex h-12 w-full items-center justify-center rounded-xl bg-primary px-6 text-base font-bold text-white transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60";
const linkButton =
  "inline-flex min-h-11 items-center font-bold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-60";

const persian = new Intl.NumberFormat("fa-IR");

function submitWith(action: (data: FormData) => void) {
  return (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => action(data));
  };
}

function useSecondsLeft(until: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return Math.max(0, Math.ceil((until - now) / 1000));
}

type CodeState = Extract<OtpState, { step: "code" }>;

function CodeStep({
  state,
  next,
  onChangeNumber,
  onFailed,
  resend,
  resendPending,
}: {
  state: CodeState;
  next: string;
  onChangeNumber: () => void;
  /** The server sent the customer back to the phone step (too many wrong codes, or a number that cannot be used). */
  onFailed: (phone: string, error: string) => void;
  resend: (data: FormData) => void;
  resendPending: boolean;
}) {
  const [verifyState, verify, verifying] = useActionState(async (previous: OtpState, data: FormData) => {
    const result = await verifyOtpAction(previous, data);
    if (result.step === "phone") onFailed(state.phone, result.error ?? "دوباره تلاش کنید.");
    return result;
  }, state as OtpState);
  const shown = verifyState.step === "code" ? verifyState : state;
  const secondsLeft = useSecondsLeft(shown.resendAt);
  const codeError = verifyState.step === "code" ? verifyState.error : undefined;

  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm leading-7 text-muted">
        کد ۶ رقمی به شمارهٔ{" "}
        <bdi dir="ltr" className="font-bold text-foreground">
          {formatMobile(state.phone)}
        </bdi>{" "}
        پیامک شد.
        {state.notice && <span className="block text-foreground">{state.notice}</span>}
      </p>

      <form onSubmit={submitWith(verify)} className="flex flex-col gap-4">
        <input type="hidden" name="phone" value={state.phone} />
        <input type="hidden" name="resendAt" value={shown.resendAt} />
        <input type="hidden" name="next" value={next} />
        <label className="flex flex-col gap-1.5 text-sm font-semibold text-muted">
          کد تأیید
          <input
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            dir="ltr"
            maxLength={8}
            required
            autoFocus
            disabled={verifying}
            aria-invalid={codeError ? true : undefined}
            aria-describedby="otp-error"
            className={`${field} text-center text-xl tracking-[0.5em]`}
          />
        </label>
        <div id="otp-error" aria-live="polite" className="min-h-5 text-sm">
          {codeError && <span role="alert" className="text-red-800">{codeError}</span>}
        </div>
        <button type="submit" disabled={verifying} className={primary}>
          {verifying ? "در حال بررسی…" : "ورود"}
        </button>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <button type="button" onClick={onChangeNumber} disabled={verifying} className={linkButton}>
          تغییر شماره
        </button>
        {secondsLeft > 0 ? (
          <span className="text-muted">ارسال دوباره تا {persian.format(secondsLeft)} ثانیهٔ دیگر</span>
        ) : (
          <form onSubmit={submitWith(resend)}>
            <input type="hidden" name="phone" value={state.phone} />
            <button type="submit" disabled={resendPending || verifying} className={linkButton}>
              {resendPending ? "در حال ارسال…" : "ارسال دوبارهٔ کد"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

export function OtpLogin({ next }: { next: string }) {
  const [state, request, requesting] = useActionState(requestOtpAction, { step: "phone" } as OtpState);
  // The phone form is shown while the customer edits the number, and stays on screen until the server answers the new
  // request: `editingSince` remembers which result was on screen when editing started, so any new result ends editing.
  const [editingSince, setEditingSince] = useState<OtpState | null>(null);
  const [failure, setFailure] = useState<{ since: OtpState; phone: string; error: string } | null>(null);
  const [typedPhone, setTypedPhone] = useState("");

  const editing = editingSince === state;
  const failed = failure !== null && failure.since === state;

  if (state.step === "code" && !editing && !failed) {
    return (
      <CodeStep
        key={state.resendAt}
        state={state}
        next={next}
        onChangeNumber={() => setEditingSince(state)}
        onFailed={(phone, error) => {
          setTypedPhone(phone);
          setFailure({ since: state, phone, error });
        }}
        resend={(data) => request(data)}
        resendPending={requesting}
      />
    );
  }

  const error = failed ? failure.error : state.step === "phone" && !requesting ? state.error : undefined;

  return (
    <form
      onSubmit={(event) => {
        const data = new FormData(event.currentTarget);
        setTypedPhone(String(data.get("phone") ?? ""));
        // Keep this form up until the new answer replaces `state` (no flash of the old number's code step).
        setEditingSince(state);
        setFailure(null);
        submitWith(request)(event);
      }}
      className="flex flex-col gap-4"
    >
      <label className="flex flex-col gap-1.5 text-sm font-semibold text-muted">
        شمارهٔ موبایل
        <input
          name="phone"
          type="tel"
          inputMode="numeric"
          autoComplete="tel"
          dir="ltr"
          required
          placeholder="09123456789"
          defaultValue={typedPhone || (state.step === "code" ? state.phone : "")}
          autoFocus={editing || failed}
          disabled={requesting}
          aria-invalid={error ? true : undefined}
          aria-describedby="phone-help phone-error"
          className={`${field} text-start`}
        />
      </label>
      <p id="phone-help" className="text-xs leading-6 text-muted">
        یک کد ۶ رقمی برایتان پیامک می‌شود. اگر حساب ندارید، با همین کد ساخته می‌شود.
      </p>
      <div id="phone-error" aria-live="polite" className="min-h-5 text-sm">
        {error && <span role="alert" className="text-red-800">{error}</span>}
      </div>
      <button type="submit" disabled={requesting} className={primary}>
        {requesting ? "در حال ارسال کد…" : "دریافت کد ورود"}
      </button>
    </form>
  );
}
