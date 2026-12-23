import { useState } from 'react';
import { ArrowRight, Loader2, ShieldAlert } from 'lucide-react';
import { signInWithPopup } from 'firebase/auth';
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
    return 'This domain is not authorized for Google Sign-In yet. Open the app from your authorized link.';
  }
  return err instanceof Error ? err.message : 'Unable to sign in with Google.';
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
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleGoogleSignIn() {
    setError('');
    setLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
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
      ? 'Sign in with the Google account matching your invited email address to complete or update your registration.'
      : 'Sign in with Google to create a private registration, save drafts, upload documents, and track status.'
    : 'Sign in with your Google work account to review vendor submissions, manage invitations, and view audit history.';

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
        {error && (
          <p className="text-[13px] text-[#BE123C] bg-[#FFF1F2] border border-[#FECDD3] rounded-lg px-3 py-2.5">
            {error}
          </p>
        )}
        <button
          type="button"
          disabled={loading}
          onClick={handleGoogleSignIn}
          className="w-full h-11 px-4 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] disabled:opacity-60 text-[#111827] text-[14px] font-medium inline-flex items-center justify-center gap-2.5 transition cursor-pointer whitespace-nowrap"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin text-[#4338CA]" /> : <GoogleGlyph />}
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
          <span>Sign out to switch to a different Google account.</span>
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
