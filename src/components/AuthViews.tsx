import { useState } from 'react';
import { ArrowRight, Loader2, MailCheck, ShieldAlert } from 'lucide-react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import { BrandMark } from './BrandMark';
import { auth, googleProvider } from '../firebase';

function GoogleGlyph() {
  return (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </svg>
  );
}

function AuthShell({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <div className="min-h-screen bg-[#F6F7F9] flex flex-col justify-center items-center px-4 py-12">
      <div className="w-full max-w-[440px]">
        <div className="flex items-center gap-2.5 mb-8">
          <BrandMark size={30} />
          <span className="text-[17px] font-bold tracking-tight text-[#111827] whitespace-nowrap">
            VendorFlow AI
          </span>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-xl p-8">
          <h1 className="text-[22px] font-semibold tracking-tight text-[#111827]">
            {title}
          </h1>
          <p className="mt-1.5 text-[14px] text-[#64748B] leading-relaxed">
            {subtitle}
          </p>
          <div className="mt-6">{children}</div>
        </div>
        {footer && <div className="mt-5 text-center text-[13px] text-[#64748B]">{footer}</div>}
      </div>
    </div>
  );
}

function mapFirebaseAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: string }).code)
      : '';
  if (code === 'auth/popup-closed-by-user') return 'Sign-in window was closed before completing.';
  if (code === 'auth/popup-blocked') {
    return 'Browser blocked the sign-in popup. Allow popups for this site and try again.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'This domain is not authorized for sign-in yet. Open the app from your authorized link.';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Email/Password sign-in is not enabled yet. Enable it in Firebase Console → Authentication → Sign-in method.';
  }
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return 'Incorrect email or password.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'An account already exists for this email. Switch to Sign in instead.';
  }
  if (code === 'auth/weak-password') {
    return 'Choose a stronger password (at least 8 characters).';
  }
  if (code === 'auth/invalid-email') {
    return 'Enter a valid email address.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many attempts. Please wait a few minutes and try again.';
  }
  return err instanceof Error ? err.message : 'Unable to sign in.';
}

export function GoogleWorkspaceSignInView({
  mode,
  inviteId,
  onSwitchMode,
}: {
  mode: 'staff' | 'vendor';
  inviteId?: string;
  onSwitchMode: () => void;
}) {
  const [authTab, setAuthTab] = useState<'signin' | 'signup'>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function handleGoogleSignIn() {
    setError('');
    setNotice('');
    setLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  }

  async function handleEmailSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      setError('Enter your email address and password.');
      return;
    }
    if (authTab === 'signup' && password.length < 8) {
      setError('Choose a password with at least 8 characters.');
      return;
    }

    setLoading(true);
    try {
      if (authTab === 'signup') {
        const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        if (name.trim()) {
          await updateProfile(cred.user, { displayName: name.trim() });
        }
        try {
          await sendEmailVerification(cred.user);
        } catch {
          // Best-effort verification email; dummy test addresses can still proceed for Vendor accounts.
        }
        setNotice(
          `Account created for ${cleanEmail}. You can sign in right away (verification email sent if this is a real inbox).`,
        );
      } else {
        await signInWithEmailAndPassword(auth, cleanEmail, password);
      }
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  }

  async function handleForgotPassword() {
    setError('');
    setNotice('');
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setError('Enter your email address above first, then click Forgot password.');
      return;
    }
    setLoading(true);
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
      setNotice(`Password reset email sent to ${cleanEmail}.`);
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  }

  const isVendor = mode === 'vendor';
  const title = isVendor
    ? inviteId
      ? 'Sign in to open your invitation'
      : 'Vendor registration portal'
    : 'Sign in to VendorFlow AI';
  const subtitle = isVendor
    ? inviteId
      ? 'Use any email matching your invited address (or Google) to complete or update your registration.'
      : 'Create an account or sign in with your email (or Google) to save drafts, upload documents, and track status.'
    : 'Sign in with your work email and password, or continue with Google.';

  return (
    <AuthShell
      title={title}
      subtitle={subtitle}
      footer={
        <button
          type="button"
          onClick={onSwitchMode}
          className="text-[#4338CA] hover:text-[#3730A3] font-medium inline-flex items-center gap-1 cursor-pointer"
        >
          <span>
            {isVendor
              ? 'Internal team member? Go to staff sign in'
              : 'Registering as a vendor? Open the vendor portal'}
          </span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#F1F5F9]">
          <button
            type="button"
            onClick={() => {
              setAuthTab('signin');
              setError('');
              setNotice('');
            }}
            className={`h-8 rounded-md text-[13px] font-medium transition cursor-pointer ${
              authTab === 'signin'
                ? 'bg-white text-[#111827] shadow-xs'
                : 'text-[#64748B] hover:text-[#111827]'
            }`}
          >
            Sign in
          </button>
          <button
            type="button"
            onClick={() => {
              setAuthTab('signup');
              setError('');
              setNotice('');
            }}
            className={`h-8 rounded-md text-[13px] font-medium transition cursor-pointer ${
              authTab === 'signup'
                ? 'bg-white text-[#111827] shadow-xs'
                : 'text-[#64748B] hover:text-[#111827]'
            }`}
          >
            Create account
          </button>
        </div>

        {error && (
          <p className="text-[13px] text-[#BE123C] bg-[#FFF1F2] border border-[#FECDD3] rounded-lg px-3 py-2.5">
            {error}
          </p>
        )}
        {notice && (
          <p className="text-[13px] text-[#15803D] bg-[#F0FDF4] border border-[#BBF7D0] rounded-lg px-3 py-2.5 flex items-start gap-2">
            <MailCheck className="w-4 h-4 mt-0.5 shrink-0" />
            <span>{notice}</span>
          </p>
        )}

        <form onSubmit={handleEmailSubmit} className="space-y-3">
          {authTab === 'signup' && (
            <div>
              <label className="block text-[12px] font-medium text-[#334155] mb-1">
                Full name
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Jane Doe"
                autoComplete="name"
                className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white text-[13px] text-[#111827] focus:border-[#4338CA] focus:outline-none"
              />
            </div>
          )}
          <div>
            <label className="block text-[12px] font-medium text-[#334155] mb-1">
              Email address
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={isVendor ? 'you@company.com' : 'name@company.com'}
              autoComplete="email"
              className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white text-[13px] text-[#111827] focus:border-[#4338CA] focus:outline-none"
            />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-[12px] font-medium text-[#334155]">
                Password
              </label>
              {authTab === 'signin' && (
                <button
                  type="button"
                  onClick={handleForgotPassword}
                  className="text-[12px] text-[#4338CA] hover:text-[#3730A3] font-medium cursor-pointer"
                >
                  Forgot password?
                </button>
              )}
            </div>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={authTab === 'signup' ? 'At least 8 characters' : 'Enter your password'}
              autoComplete={authTab === 'signup' ? 'new-password' : 'current-password'}
              className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white text-[13px] text-[#111827] focus:border-[#4338CA] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full h-10 px-4 rounded-lg bg-[#4338CA] hover:bg-[#3730A3] disabled:opacity-60 text-white text-[14px] font-medium inline-flex items-center justify-center gap-2 transition cursor-pointer"
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{authTab === 'signup' ? 'Create account' : 'Sign in with email'}</span>
          </button>
        </form>

        <div className="relative py-1">
          <div className="absolute inset-0 flex items-center">
            <div className="w-full border-t border-[#E2E8F0]" />
          </div>
          <div className="relative flex justify-center text-[11px] uppercase tracking-wider text-[#94A3B8]">
            <span className="bg-white px-2">or</span>
          </div>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={handleGoogleSignIn}
          className="w-full h-10 px-4 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] disabled:opacity-60 text-[#111827] text-[14px] font-medium inline-flex items-center justify-center gap-2.5 transition cursor-pointer whitespace-nowrap"
        >
          <GoogleGlyph />
          <span>Continue with Google</span>
        </button>

        <p className="text-[12px] text-[#64748B] leading-relaxed">
          {isVendor
            ? 'Your registration details and documents are private to your account and the procurement review team.'
            : 'Workspace Admin and Approver access is managed centrally in Users & roles and shared across all links.'}
        </p>
      </div>
    </AuthShell>
  );
}

export function EmailVerificationRequiredView({
  email,
  onCheckVerified,
  onResend,
  onSignOut,
}: {
  email: string;
  onCheckVerified: () => Promise<void>;
  onResend: () => Promise<void>;
  onSignOut: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  async function handleCheck() {
    setBusy(true);
    setMsg('');
    setErr('');
    try {
      await onCheckVerified();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to check verification status.');
    } finally {
      setBusy(false);
    }
  }

  async function handleResend() {
    setBusy(true);
    setMsg('');
    setErr('');
    try {
      await onResend();
      setMsg(`Verification email re-sent to ${email}.`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to resend verification email.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell
      title="Verify your email address"
      subtitle={`To protect workspace access, verify ${email} before continuing. Open the link in your inbox (or spam folder), then click below.`}
    >
      <div className="space-y-3">
        {msg && (
          <p className="text-[13px] text-[#15803D] bg-[#F0FDF4] border border-[#BBF7D0] rounded-lg px-3 py-2.5 flex items-start gap-2">
            <MailCheck className="w-4 h-4 mt-0.5 shrink-0" />
            <span>{msg}</span>
          </p>
        )}
        {err && (
          <p className="text-[13px] text-[#BE123C] bg-[#FFF1F2] border border-[#FECDD3] rounded-lg px-3 py-2.5">
            {err}
          </p>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={handleCheck}
          className="w-full h-10 px-4 rounded-lg bg-[#4338CA] hover:bg-[#3730A3] disabled:opacity-60 text-white text-[14px] font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          {busy && <Loader2 className="w-4 h-4 animate-spin" />}
          <span>I&apos;ve verified my email</span>
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={handleResend}
          className="w-full h-10 px-4 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] disabled:opacity-60 text-[#334155] text-[13px] font-medium cursor-pointer"
        >
          Resend verification email
        </button>
        <button
          type="button"
          onClick={onSignOut}
          className="w-full h-9 px-4 rounded-lg text-[#64748B] hover:text-[#111827] text-[13px] font-medium cursor-pointer"
        >
          Sign out
        </button>
      </div>
    </AuthShell>
  );
}

export function AccountInactiveView({
  email,
  onSignOut,
}: {
  email: string;
  onSignOut: () => void;
}) {
  return (
    <AuthShell
      title="Account deactivated"
      subtitle={`Your account (${email}) is currently inactive. Contact your workspace Admin to restore access.`}
    >
      <div className="space-y-4">
        <div className="flex items-start gap-2.5 text-[13px] text-[#B45309] bg-[#FFFBEB] border border-[#FDE68A] rounded-lg px-3.5 py-3">
          <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0" />
          <span>Sign out to switch to a different account.</span>
        </div>
        <button
          type="button"
          onClick={onSignOut}
          className="w-full h-10 px-4 rounded-lg bg-[#4338CA] hover:bg-[#3730A3] text-white text-[14px] font-medium cursor-pointer"
        >
          Sign out
        </button>
      </div>
    </AuthShell>
  );
}
