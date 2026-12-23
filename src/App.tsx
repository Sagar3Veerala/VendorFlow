import { useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  sendEmailVerification,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  ClipboardCheck,
  FileSpreadsheet,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  ShieldCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { auth, formatUserFriendlyError } from './firebase';
import {
  fetchDashboardData,
  loadVendorPortalContext,
  syncSignedInUser,
  type WorkspaceUserProfile,
} from './lib/firestoreStore';
import { BrandMark } from './components/BrandMark';
import {
  AccountInactiveView,
  EmailVerificationRequiredView,
  GoogleWorkspaceSignInView,
} from './components/AuthViews';
import { OverviewView } from './components/OverviewView';
import { VendorRecordsView } from './components/VendorRecordsView';
import { InviteVendorsView } from './components/InviteVendorsView';
import { UsersView } from './components/UsersView';
import { AuditView } from './components/AuditView';
import { RulesView } from './components/RulesView';
import { VendorPortalView } from './components/VendorPortalView';
import type {
  NavSection,
  SafeInternalUser,
  SubmittedVendorView,
  VendorFormValues,
  VendorPortalInvitation,
  VendorRecord,
} from './types';

function readParams() {
  const params = new URLSearchParams(window.location.search);
  return {
    inviteId: params.get('invite') || '',
    vendorPortal: params.get('vendor') === '1',
  };
}

function clearQueryParams() {
  window.history.replaceState({}, '', window.location.pathname);
}

const SECTION_META: Record<NavSection, { title: string; subtitle: string }> = {
  overview: {
    title: 'Overview',
    subtitle: 'Track vendor onboarding progress, pending SLAs, and recent activity.',
  },
  queue: {
    title: 'Review queue',
    subtitle: 'Pending submissions requiring reviewer verification or vendor updates.',
  },
  records: {
    title: 'Vendor records',
    subtitle: 'Full register of submitted vendors, documents, checks, and decisions.',
  },
  invite: {
    title: 'Invite vendors',
    subtitle: 'Send single invitations, bulk Excel batches, or share the universal portal link.',
  },
  users: {
    title: 'Users & roles',
    subtitle: 'Manage internal Admin and Approver access across your workspace.',
  },
  audit: {
    title: 'Audit trail',
    subtitle: 'Immutable log of submissions, decisions, updates, and account actions.',
  },
  rules: {
    title: 'Rules & scope',
    subtitle: 'Deterministic compliance rules, risk routing, and live rule testing.',
  },
};

export default function App() {
  const [params, setParams] = useState(readParams);
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<WorkspaceUserProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState('');

  // Vendor portal state
  const [vendorLoading, setVendorLoading] = useState(false);
  const [vendorInvitation, setVendorInvitation] = useState<VendorPortalInvitation | null>(null);
  const [vendorDraft, setVendorDraft] = useState<{
    updatedAt: string;
    data: Partial<VendorFormValues>;
  } | null>(null);
  const [submittedVendor, setSubmittedVendor] = useState<SubmittedVendorView | null>(null);
  const [rawSubmittedVendor, setRawSubmittedVendor] = useState<VendorRecord | null>(null);
  const [vendorError, setVendorError] = useState('');

  // Internal navigation state
  const [section, setSection] = useState<NavSection>('overview');
  const [selectedVendorId, setSelectedVendorId] = useState<string | null>(null);
  const [pendingCount, setPendingCount] = useState<number>(0);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Listen to Firebase Auth state (single source of truth)
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      setFirebaseUser(fbUser);
      setAuthReady(true);
      setProfileError('');
      setVendorError('');

      if (!fbUser) {
        setProfile(null);
        setVendorInvitation(null);
        setVendorDraft(null);
        setSubmittedVendor(null);
        setRawSubmittedVendor(null);
        return;
      }

      if (!fbUser.emailVerified) {
        setProfile(null);
        setProfileLoading(false);
        return;
      }

      setProfileLoading(true);
      try {
        const synced = await syncSignedInUser(fbUser);
        setProfile(synced);
      } catch (err) {
        setProfileError(
          formatUserFriendlyError(err, 'Unable to initialize your workspace profile.'),
        );
      } finally {
        setProfileLoading(false);
      }
    });
    return unsubscribe;
  }, []);

  const isInternalStaff =
    profile !== null &&
    profile.status === 'Active' &&
    (profile.role === 'Admin' || profile.role === 'Approver');

  const wantsVendorPortal =
    Boolean(params.inviteId) ||
    params.vendorPortal ||
    (profile !== null && profile.status === 'Active' && profile.role === 'Vendor');

  async function refreshPendingCount() {
    if (!isInternalStaff) return;
    try {
      const res = await fetchDashboardData();
      setPendingCount(res.counts.pending);
    } catch {
      // ignore background count failure
    }
  }

  useEffect(() => {
    if (isInternalStaff && !wantsVendorPortal) {
      refreshPendingCount();
    }
  }, [isInternalStaff, wantsVendorPortal]);

  // Load vendor portal context whenever in vendor portal mode & signed in
  useEffect(() => {
    if (!authReady || !firebaseUser || !profile || profile.status !== 'Active') return;
    if (!wantsVendorPortal) return;

    let active = true;
    setVendorLoading(true);
    setVendorError('');
    loadVendorPortalContext(firebaseUser, params.inviteId)
      .then((ctx) => {
        if (!active) return;
        setVendorInvitation(ctx.invitation);
        setVendorDraft(ctx.draft);
        setSubmittedVendor(ctx.submittedVendor);
        setRawSubmittedVendor(ctx.rawSubmittedVendor);
      })
      .catch((err) => {
        if (active) {
          setVendorError(
            formatUserFriendlyError(err, 'Unable to open your vendor registration.'),
          );
        }
      })
      .finally(() => {
        if (active) setVendorLoading(false);
      });

    return () => {
      active = false;
    };
  }, [authReady, firebaseUser, profile, wantsVendorPortal, params.inviteId]);

  async function handleSignOut() {
    await signOut(auth);
    setSelectedVendorId(null);
    setSection('overview');
  }

  function openPublicVendorPortal() {
    window.history.pushState({}, '', `${window.location.pathname}?vendor=1`);
    setParams(readParams());
  }

  function returnToStaffWorkspace() {
    clearQueryParams();
    setVendorError('');
    setVendorInvitation(null);
    setVendorDraft(null);
    setSubmittedVendor(null);
    setRawSubmittedVendor(null);
    setParams(readParams());
  }

  // 1. Waiting for Firebase Auth & user profile sync
  if (!authReady || profileLoading) {
    return (
      <div className="min-h-screen bg-[#F6F7F9] flex items-center justify-center">
        <div className="flex items-center gap-3 text-[14px] text-[#64748B]">
          <BrandMark size={26} />
          <span>Loading VendorFlow AI…</span>
        </div>
      </div>
    );
  }

  // 2. Profile sync error
  if (profileError && firebaseUser) {
    return (
      <div className="min-h-screen bg-[#F6F7F9] flex items-center justify-center px-4">
        <div className="bg-white border border-[#E2E8F0] rounded-xl p-8 max-w-md w-full space-y-4 text-center">
          <div className="flex justify-center">
            <BrandMark size={32} />
          </div>
          <h1 className="text-[18px] font-semibold text-[#111827]">Unable to load account</h1>
          <p className="text-[14px] text-[#64748B]">{profileError}</p>
          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="h-9 px-4 rounded-lg bg-[#4338CA] hover:bg-[#3730A3] text-white text-[13px] font-medium cursor-pointer"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="h-9 px-4 rounded-lg border border-[#E2E8F0] text-[#475569] text-[13px] font-medium cursor-pointer"
            >
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 2b. Signed in via Email/Password, awaiting email verification
  if (firebaseUser && !firebaseUser.emailVerified) {
    return (
      <EmailVerificationRequiredView
        email={firebaseUser.email || 'your email'}
        onCheckVerified={async () => {
          await firebaseUser.reload();
          const refreshed = auth.currentUser;
          if (!refreshed?.emailVerified) {
            throw new Error('Email is not verified yet. Click the link in your inbox, then try again.');
          }
          setFirebaseUser(refreshed);
          setProfileLoading(true);
          try {
            const synced = await syncSignedInUser(refreshed);
            setProfile(synced);
            setProfileError('');
          } catch (err) {
            setProfileError(
              formatUserFriendlyError(err, 'Unable to initialize your workspace profile.'),
            );
          } finally {
            setProfileLoading(false);
          }
        }}
        onResend={async () => {
          await sendEmailVerification(firebaseUser);
        }}
        onSignOut={handleSignOut}
      />
    );
  }

  // 3. Not signed in -> Sign-in screen (Staff or Vendor mode)
  if (!firebaseUser || !profile) {
    const mode = params.vendorPortal || params.inviteId ? 'vendor' : 'staff';
    return (
      <GoogleWorkspaceSignInView
        mode={mode}
        inviteId={params.inviteId || undefined}
        onSwitchMode={mode === 'vendor' ? returnToStaffWorkspace : openPublicVendorPortal}
      />
    );
  }

  // 4. Account deactivated by Admin
  if (profile.status === 'Inactive') {
    return <AccountInactiveView email={profile.email} onSignOut={handleSignOut} />;
  }

  // 5. Vendor Registration Portal (either Vendor role, ?vendor=1, or ?invite=<id>)
  if (wantsVendorPortal) {
    if (vendorLoading) {
      return (
        <div className="min-h-screen bg-[#F6F7F9] flex items-center justify-center">
          <div className="flex items-center gap-3 text-[14px] text-[#64748B]">
            <BrandMark size={26} />
            <span>Loading vendor portal…</span>
          </div>
        </div>
      );
    }

    if (vendorError || !vendorInvitation) {
      return (
        <div className="min-h-screen bg-[#F6F7F9] flex items-center justify-center px-4">
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-8 max-w-md w-full space-y-4 text-center">
            <div className="flex justify-center">
              <BrandMark size={32} />
            </div>
            <h1 className="text-[18px] font-semibold text-[#111827]">Invitation unavailable</h1>
            <p className="text-[14px] text-[#64748B]">
              {vendorError || 'Unable to load this vendor invitation.'}
            </p>
            <div className="flex items-center justify-center gap-3">
              {isInternalStaff && (
                <button
                  type="button"
                  onClick={returnToStaffWorkspace}
                  className="h-9 px-4 rounded-lg bg-[#4338CA] text-white text-[13px] font-medium cursor-pointer"
                >
                  Back to workspace
                </button>
              )}
              <button
                type="button"
                onClick={handleSignOut}
                className="h-9 px-4 rounded-lg border border-[#E2E8F0] text-[#475569] text-[13px] font-medium cursor-pointer"
              >
                Switch Google account
              </button>
            </div>
          </div>
        </div>
      );
    }

    return (
      <VendorPortalView
        firebaseUser={firebaseUser}
        invitation={vendorInvitation}
        initialDraft={vendorDraft}
        initialSubmittedVendor={submittedVendor}
        rawSubmittedVendor={rawSubmittedVendor}
        accountName={profile.name}
        canReturnToStaff={isInternalStaff}
        onReturnToStaff={returnToStaffWorkspace}
        onSignOut={handleSignOut}
        onSubmitted={(vendor) => {
          setSubmittedVendor(vendor);
          setVendorInvitation((prev) =>
            prev ? { ...prev, status: 'Submitted', vendorId: vendor.id } : prev,
          );
        }}
      />
    );
  }

  // 6. Internal Workspace Shell (Admin & Approver)
  const internalUser: SafeInternalUser = {
    id: profile.uid,
    name: profile.name,
    email: profile.email,
    role: profile.role === 'Admin' ? 'Admin' : 'Approver',
    status: profile.status,
    createdAt: profile.createdAt,
    lastLogin: profile.lastLogin,
  };

  const isAdmin = internalUser.role === 'Admin';
  const navItems: Array<{
    id: NavSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    adminOnly?: boolean;
    count?: number;
  }> = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'queue', label: 'Review queue', icon: ClipboardCheck, count: pendingCount },
    { id: 'records', label: 'Vendor records', icon: FileSpreadsheet },
    { id: 'invite', label: 'Invite vendors', icon: UserPlus, adminOnly: true },
    { id: 'users', label: 'Users & roles', icon: Users, adminOnly: true },
    { id: 'audit', label: 'Audit trail', icon: History },
    { id: 'rules', label: 'Rules & scope', icon: ShieldCheck },
  ];

  const visibleNav = navItems.filter((item) => !item.adminOnly || isAdmin);
  const meta = SECTION_META[section];
  const initials = internalUser.name
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

  function navigate(target: NavSection, vendorId: string | null = null) {
    setSection(target);
    setSelectedVendorId(vendorId);
    setMobileMenuOpen(false);
  }

  return (
    <div className="min-h-screen bg-[#F6F7F9] flex">
      {/* Mobile overlay */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-30 bg-[#0F172A]/40 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Left Sidebar */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-40 h-screen w-[244px] bg-white border-r border-[#E2E8F0] flex flex-col transition-transform duration-200 lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-16 px-5 border-b border-[#F1F5F9] flex items-center justify-between">
          <button
            type="button"
            onClick={() => navigate('overview')}
            className="flex items-center gap-2.5 cursor-pointer whitespace-nowrap"
          >
            <BrandMark size={26} />
            <span className="text-[15px] font-bold tracking-tight text-[#111827]">
              VendorFlow AI
            </span>
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1 text-[#64748B] hover:text-[#111827] cursor-pointer"
            aria-label="Close navigation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.id)}
                className={`w-full h-9 px-3 rounded-lg flex items-center justify-between gap-2 text-[13px] font-medium transition cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#EEF2FF] text-[#3730A3]'
                    : 'text-[#475569] hover:bg-[#F8FAFC] hover:text-[#111827]'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {typeof item.count === 'number' && item.count > 0 && (
                  <span className="text-[12px] font-semibold tabular-nums text-[#B45309]">
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[#F1F5F9]">
          <div className="px-2 py-2 flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-[#EEF2FF] text-[#3730A3] text-[12px] font-semibold flex items-center justify-center shrink-0">
              {initials || 'VF'}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium text-[#111827] truncate">
                {internalUser.name}
              </div>
              <div className="text-[12px] text-[#64748B] truncate">
                {internalUser.role} · {internalUser.email}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="mt-1 w-full h-8 px-2 rounded-lg text-[12px] font-medium text-[#64748B] hover:text-[#111827] hover:bg-[#F8FAFC] flex items-center gap-2 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 bg-white border-b border-[#E2E8F0] px-6 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 rounded-md border border-[#E2E8F0] text-[#475569] cursor-pointer"
              aria-label="Open navigation"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="text-[17px] font-semibold tracking-tight text-[#111827] truncate">
                {selectedVendorId ? `${meta.title} / ${selectedVendorId}` : meta.title}
              </h1>
            </div>
          </div>
          {isAdmin && section !== 'invite' && (
            <button
              type="button"
              onClick={() => navigate('invite')}
              className="h-9 px-3.5 rounded-lg bg-[#4338CA] hover:bg-[#3730A3] text-white text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>Invite vendor</span>
            </button>
          )}
        </header>

        <main className="flex-1 px-6 py-6 max-w-[1280px] w-full mx-auto">
          {!selectedVendorId && (
            <p className="text-[14px] text-[#64748B] mb-5">{meta.subtitle}</p>
          )}

          {section === 'overview' && (
            <OverviewView
              isAdmin={isAdmin}
              onNavigate={(target) => navigate(target)}
              onOpenVendor={(id) => navigate('records', id)}
            />
          )}
          {section === 'queue' && (
            <VendorRecordsView
              mode="queue"
              isAdmin={isAdmin}
              currentUser={internalUser}
              selectedVendorId={selectedVendorId}
              onSelectVendor={setSelectedVendorId}
              onOpenInvite={() => navigate('invite')}
              onCountsChanged={refreshPendingCount}
            />
          )}
          {section === 'records' && (
            <VendorRecordsView
              mode="all"
              isAdmin={isAdmin}
              currentUser={internalUser}
              selectedVendorId={selectedVendorId}
              onSelectVendor={setSelectedVendorId}
              onOpenInvite={() => navigate('invite')}
              onCountsChanged={refreshPendingCount}
            />
          )}
          {section === 'invite' && isAdmin && (
            <InviteVendorsView
              currentUser={internalUser}
              onOpenVendorPortal={openPublicVendorPortal}
            />
          )}
          {section === 'users' && isAdmin && <UsersView currentUser={internalUser} />}
          {section === 'audit' && <AuditView />}
          {section === 'rules' && <RulesView isAdmin={isAdmin} currentUser={internalUser} />}
        </main>
      </div>
    </div>
  );
}
