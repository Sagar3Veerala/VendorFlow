import { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, Loader2 } from 'lucide-react';
import { BrandMark } from './BrandMark';
import { apiFetch, setAuthToken } from '../lib/api';
import type { SafeInternalUser, VendorAccountInfo } from '../types';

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

const inputCls =
  'w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white text-[14px] text-[#111827] placeholder:text-[#94A3B8] focus:border-[#4338CA] focus:ring-2 focus:ring-[#4338CA]/15 focus:outline-none transition';
const labelCls = 'block text-[13px] font-medium text-[#334155] mb-1.5';
const primaryBtnCls =
  'w-full h-10 px-4 rounded-lg bg-[#4338CA] hover:bg-[#3730A3] disabled:opacity-60 text-white text-[14px] font-medium inline-flex items-center justify-center gap-2 transition cursor-pointer whitespace-nowrap';

export function FirstRunAdminSetup({
  onAuthenticated,
  onOpenVendorPortal,
}: {
  onAuthenticated: (user: SafeInternalUser) => void;
  onOpenVendorPortal: () => void;
}) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (password.length < 12) {
      setError('Choose a password with at least 12 characters.');
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: SafeInternalUser }>(
        '/api/bootstrap/claim',
        {
          method: 'POST',
          body: JSON.stringify({ name, email, password }),
        },
      );
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create Admin account.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthShell
      title="Set up your workspace Admin"
      subtitle="Create the first Admin account to access your preloaded vendor onboarding register and review workspace."
      footer={
        <button
          type="button"
          onClick={onOpenVendorPortal}
          className="text-[#4338CA] hover:text-[#3730A3] font-medium inline-flex items-center gap-1 cursor-pointer"
        >
          <span>Open vendor self-registration portal</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className={labelCls} htmlFor="setup-name">
            Full name
          </label>
          <input
            id="setup-name"
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Alex Rivera"
            className={inputCls}
          />
        </div>
        <div>
          <label className={labelCls} htmlFor="setup-email">
            Work email
          </label>
          <input
            id="setup-email"
            type="email"
            required
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="admin@company.com"
            className={inputCls}
          />
        </div>
        <div>
          <label className={labelCls} htmlFor="setup-password">
            Password (12+ characters)
          </label>
          <input
            id="setup-password"
            type="password"
            required
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="At least 12 characters"
            className={inputCls}
          />
        </div>
        <div>
          <label className={labelCls} htmlFor="setup-confirm">
            Confirm password
          </label>
          <input
            id="setup-confirm"
            type="password"
            required
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            placeholder="Repeat your password"
            className={inputCls}
          />
        </div>
        {error && (
          <p className="text-[13px] text-[#BE123C] bg-[#FFF1F2] border border-[#FECDD3] rounded-lg px-3 py-2">
            {error}
          </p>
        )}
        <button type="submit" disabled={loading} className={primaryBtnCls}>
          {loading && <Loader2 className="w-4 h-4 animate-spin" />}
          <span>Create Admin account</span>
        </button>
      </form>
    </AuthShell>
  );
}

export function InternalLoginView({
  onAuthenticated,
  onOpenVendorPortal,
}: {
  onAuthenticated: (user: SafeInternalUser) => void;
  onOpenVendorPortal: () => void;
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: SafeInternalUser }>(
        '/api/auth/internal/login',
        {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        },
      );
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthShell
      title="Sign in to your workspace"
      subtitle="Enter your staff credentials to review submissions, manage invitations, and view audit history."
      footer={
        <button
          type="button"
          onClick={onOpenVendorPortal}
          className="text-[#4338CA] hover:text-[#3730A3] font-medium inline-flex items-center gap-1 cursor-pointer"
        >
          <span>Registering as a vendor? Open the vendor portal</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className={labelCls} htmlFor="login-email">
            Work email
          </label>
          <input
            id="login-email"
            type="email"
            required
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@company.com"
            className={inputCls}
          />
        </div>
        <div>
          <label className={labelCls} htmlFor="login-password">
            Password
          </label>
          <input
            id="login-password"
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Your password"
            className={inputCls}
          />
        </div>
        {error && (
          <p className="text-[13px] text-[#BE123C] bg-[#FFF1F2] border border-[#FECDD3] rounded-lg px-3 py-2">
            {error}
          </p>
        )}
        <button type="submit" disabled={loading} className={primaryBtnCls}>
          {loading && <Loader2 className="w-4 h-4 animate-spin" />}
          <span>Sign in</span>
        </button>
      </form>
    </AuthShell>
  );
}

export function StaffActivationView({
  token,
  onDone,
}: {
  token: string;
  onDone: () => void;
}) {
  const [info, setInfo] = useState<{ name: string; email: string; role: string } | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    apiFetch<{ name: string; email: string; role: string }>(
      `/api/auth/staff/invite-info?token=${encodeURIComponent(token)}`,
    )
      .then(setInfo)
      .catch((err) => setLoadErr(err instanceof Error ? err.message : 'Invalid activation link.'));
  }, [token]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (password.length < 12) {
      setError('Choose a password with at least 12 characters.');
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      await apiFetch('/api/auth/staff/activate', {
        method: 'POST',
        body: JSON.stringify({ token, password }),
      });
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not activate account.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthShell
      title="Activate your account"
      subtitle="Set a password to join your team's VendorFlow workspace."
    >
      {loadErr ? (
        <div className="space-y-4">
          <p className="text-[13px] text-[#BE123C] bg-[#FFF1F2] border border-[#FECDD3] rounded-lg px-3 py-2.5">
            {loadErr}
          </p>
          <button type="button" onClick={onDone} className={primaryBtnCls}>
            Return to sign in
          </button>
        </div>
      ) : done ? (
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 text-[14px] text-[#15803D] bg-[#F0FDF4] border border-[#BBF7D0] rounded-lg px-3.5 py-3">
            <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
            <span>Your account is active. You can now sign in with your work email.</span>
          </div>
          <button type="button" onClick={onDone} className={primaryBtnCls}>
            Go to sign in
          </button>
        </div>
      ) : !info ? (
        <div className="flex items-center gap-2 text-[14px] text-[#64748B]">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Checking invitation link…</span>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <p className="text-[13px] text-[#475569] bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-3 py-2.5">
            Welcome, <span className="font-semibold text-[#111827]">{info.name}</span>. Role:{' '}
            <span className="font-medium text-[#111827]">{info.role}</span> · {info.email}
          </p>
          <div>
            <label className={labelCls} htmlFor="act-password">
              Create password (12+ characters)
            </label>
            <input
              id="act-password"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls} htmlFor="act-confirm">
              Confirm password
            </label>
            <input
              id="act-confirm"
              type="password"
              required
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              className={inputCls}
            />
          </div>
          {error && (
            <p className="text-[13px] text-[#BE123C] bg-[#FFF1F2] border border-[#FECDD3] rounded-lg px-3 py-2">
              {error}
            </p>
          )}
          <button type="submit" disabled={submitting} className={primaryBtnCls}>
            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>Activate account</span>
          </button>
        </form>
      )}
    </AuthShell>
  );
}

export function PasswordResetView({
  token,
  onDone,
}: {
  token: string;
  onDone: () => void;
}) {
  const [info, setInfo] = useState<{ name: string; email: string } | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    apiFetch<{ name: string; email: string }>(
      `/api/auth/staff/reset-info?token=${encodeURIComponent(token)}`,
    )
      .then(setInfo)
      .catch((err) => setLoadErr(err instanceof Error ? err.message : 'Invalid reset link.'));
  }, [token]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (password.length < 12) {
      setError('Choose a password with at least 12 characters.');
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      await apiFetch('/api/auth/staff/reset', {
        method: 'POST',
        body: JSON.stringify({ token, password }),
      });
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update password.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthShell
      title="Reset your password"
      subtitle="Choose a new password for your staff account."
    >
      {loadErr ? (
        <div className="space-y-4">
          <p className="text-[13px] text-[#BE123C] bg-[#FFF1F2] border border-[#FECDD3] rounded-lg px-3 py-2.5">
            {loadErr}
          </p>
          <button type="button" onClick={onDone} className={primaryBtnCls}>
            Return to sign in
          </button>
        </div>
      ) : done ? (
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 text-[14px] text-[#15803D] bg-[#F0FDF4] border border-[#BBF7D0] rounded-lg px-3.5 py-3">
            <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
            <span>Your password has been updated. Return to sign in to continue.</span>
          </div>
          <button type="button" onClick={onDone} className={primaryBtnCls}>
            Go to sign in
          </button>
        </div>
      ) : !info ? (
        <div className="flex items-center gap-2 text-[14px] text-[#64748B]">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Verifying reset link…</span>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <p className="text-[13px] text-[#475569]">
            Resetting password for <span className="font-medium text-[#111827]">{info.email}</span>.
          </p>
          <div>
            <label className={labelCls} htmlFor="reset-password">
              New password (12+ characters)
            </label>
            <input
              id="reset-password"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls} htmlFor="reset-confirm">
              Confirm new password
            </label>
            <input
              id="reset-confirm"
              type="password"
              required
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              className={inputCls}
            />
          </div>
          {error && (
            <p className="text-[13px] text-[#BE123C] bg-[#FFF1F2] border border-[#FECDD3] rounded-lg px-3 py-2">
              {error}
            </p>
          )}
          <button type="submit" disabled={submitting} className={primaryBtnCls}>
            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>Update password</span>
          </button>
        </form>
      )}
    </AuthShell>
  );
}

export function VendorAuthView({
  onAuthenticated,
  onBackToStaff,
}: {
  onAuthenticated: (account: VendorAccountInfo) => void;
  onBackToStaff: () => void;
}) {
  const [mode, setMode] = useState<'signup' | 'login'>('signup');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (mode === 'signup') {
      if (password.length < 12) {
        setError('Choose a password with at least 12 characters.');
        return;
      }
      if (password !== confirm) {
        setError('Passwords do not match.');
        return;
      }
    }
    setLoading(true);
    try {
      const endpoint =
        mode === 'signup' ? '/api/auth/vendor/signup' : '/api/auth/vendor/login';
      const payload = mode === 'signup' ? { name, email, password } : { email, password };
      const res = await apiFetch<{ token: string; vendorAccount: VendorAccountInfo }>(
        endpoint,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
      );
      setAuthToken(res.token);
      onAuthenticated(res.vendorAccount);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to continue.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthShell
      title="Vendor registration portal"
      subtitle="Create a vendor account or sign in to submit and track your private registration."
      footer={
        <button
          type="button"
          onClick={onBackToStaff}
          className="text-[#475569] hover:text-[#111827] font-medium cursor-pointer"
        >
          Internal team member? Sign in here
        </button>
      }
    >
      <div className="flex items-center gap-1 p-1 bg-[#F1F5F9] rounded-lg mb-5">
        <button
          type="button"
          onClick={() => {
            setMode('signup');
            setError('');
          }}
          className={`flex-1 py-1.5 text-[13px] font-medium rounded-md transition cursor-pointer whitespace-nowrap ${
            mode === 'signup'
              ? 'bg-white text-[#111827] shadow-xs'
              : 'text-[#64748B] hover:text-[#111827]'
          }`}
        >
          Create account
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('login');
            setError('');
          }}
          className={`flex-1 py-1.5 text-[13px] font-medium rounded-md transition cursor-pointer whitespace-nowrap ${
            mode === 'login'
              ? 'bg-white text-[#111827] shadow-xs'
              : 'text-[#64748B] hover:text-[#111827]'
          }`}
        >
          Sign in
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        {mode === 'signup' && (
          <div>
            <label className={labelCls} htmlFor="v-name">
              Contact name
            </label>
            <input
              id="v-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Jane Doe"
              className={inputCls}
            />
          </div>
        )}
        <div>
          <label className={labelCls} htmlFor="v-email">
            Email address
          </label>
          <input
            id="v-email"
            type="email"
            required
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@vendor.com"
            className={inputCls}
          />
        </div>
        <div>
          <label className={labelCls} htmlFor="v-password">
            {mode === 'signup' ? 'Create password (12+ characters)' : 'Password'}
          </label>
          <input
            id="v-password"
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={inputCls}
          />
        </div>
        {mode === 'signup' && (
          <div>
            <label className={labelCls} htmlFor="v-confirm">
              Confirm password
            </label>
            <input
              id="v-confirm"
              type="password"
              required
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              className={inputCls}
            />
          </div>
        )}
        {error && (
          <p className="text-[13px] text-[#BE123C] bg-[#FFF1F2] border border-[#FECDD3] rounded-lg px-3 py-2">
            {error}
          </p>
        )}
        <button type="submit" disabled={loading} className={primaryBtnCls}>
          {loading && <Loader2 className="w-4 h-4 animate-spin" />}
          <span>{mode === 'signup' ? 'Create account and continue' : 'Sign in'}</span>
        </button>
      </form>
    </AuthShell>
  );
}
