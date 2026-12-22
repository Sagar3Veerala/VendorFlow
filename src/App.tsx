import { useEffect, useState } from 'react';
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
import { BrandMark } from './components/BrandMark';
import {
  FirstRunAdminSetup,
  InternalLoginView,
  PasswordResetView,
  StaffActivationView,
  VendorAuthView,
} from './components/AuthViews';
import { OverviewView } from './components/OverviewView';
import { VendorRecordsView } from './components/VendorRecordsView';
import { InviteVendorsView } from './components/InviteVendorsView';
import { UsersView } from './components/UsersView';
import { AuditView } from './components/AuditView';
import { RulesView } from './components/RulesView';
import { VendorPortalView } from './components/VendorPortalView';
import { apiFetch, setAuthToken } from './lib/api';
import type {
  DashboardResponse,
  NavSection,
  SafeInternalUser,
  SubmittedVendorView,
  VendorAccountInfo,
  VendorFormValues,
  VendorPortalInvitation,
} from './types';

function readParams() {
  const params = new URLSearchParams(window.location.search);
  return {
    staffInvite: params.get('staff_invite') || '',
    resetPassword: params.get('reset_password') || '',
    inviteToken: params.get('invite') || '',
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
    subtitle: 'Manage internal Admin and Approver accounts and access links.',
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
  const [bootLoading, setBootLoading] = useState(true);
  const [hasActiveAdmin, setHasActiveAdmin] = useState(true);
  const [internalUser, setInternalUser] = useState<SafeInternalUser | null>(null);

  // Vendor portal state (either invite link OR vendor account login)
  const [vendorAccount, setVendorAccount] = useState<VendorAccountInfo | null>(null);
  const [vendorInvitation, setVendorInvitation] = useState<VendorPortalInvitation | null>(null);
  const [vendorDraft, setVendorDraft] = useState<{
    updatedAt: string;
    data: Partial<VendorFormValues>;
  } | null>(null);
  const [submittedVendor, setSubmittedVendor] = useState<SubmittedVendorView | null>(null);
  const [inviteError, setInviteError] = useState('');

  // Internal navigation state
  const [section, setSection] = useState<NavSection>('overview');
  const [selectedVendorId, setSelectedVendorId] = useState<string | null>(null);
  const [pendingCount, setPendingCount] = useState<number>(0);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  async function refreshPendingCount() {
    try {
      const res = await apiFetch<DashboardResponse>('/api/dashboard');
      setPendingCount(res.counts.pending);
    } catch {
      // ignore if signed out
    }
  }

  async function loadVendorSession() {
    const me = await apiFetch<{
      kind: 'vendor';
      vendorAccount: VendorAccountInfo;
      invitation: VendorPortalInvitation | null;
      draft: { updatedAt: string; data: Partial<VendorFormValues> } | null;
      submittedVendor: SubmittedVendorView | null;
    }>('/api/auth/me');
    setVendorAccount(me.vendorAccount);
    setVendorInvitation(me.invitation);
    setVendorDraft(me.draft);
    setSubmittedVendor(me.submittedVendor);
  }

  async function refreshBootstrapStatus() {
    try {
      const status = await apiFetch<{ hasActiveAdmin: boolean }>(
        '/api/bootstrap/status',
        { cache: 'no-store' },
      );
      setHasActiveAdmin(status.hasActiveAdmin);
    } catch {
      // ignore transient network errors
    }
  }

  useEffect(() => {
    async function init() {
      try {
        await refreshBootstrapStatus();

        if (params.inviteToken) {
          try {
            const lookup = await apiFetch<{
              invitation: VendorPortalInvitation;
              draft: { updatedAt: string; data: Partial<VendorFormValues> } | null;
              submittedVendor: SubmittedVendorView | null;
            }>(`/api/invite/lookup?token=${encodeURIComponent(params.inviteToken)}`, {
              cache: 'no-store',
            });
            setVendorInvitation(lookup.invitation);
            setVendorDraft(lookup.draft);
            setSubmittedVendor(lookup.submittedVendor);
          } catch (err) {
            setInviteError(
              err instanceof Error ? err.message : 'This invitation link is invalid or expired.',
            );
          }
        }
      } finally {
        setBootLoading(false);
      }
    }
    init();
  }, [params.inviteToken]);

  useEffect(() => {
    function handleFocus() {
      if (!internalUser) {
        refreshBootstrapStatus();
      }
    }
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleFocus);
    return () => {
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleFocus);
    };
  }, [internalUser]);

  useEffect(() => {
    if (internalUser) {
      refreshPendingCount();
    }
  }, [internalUser]);

  async function handleSignOut() {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore network error on logout
    }
    setAuthToken(null);
    setInternalUser(null);
    setVendorAccount(null);
    setVendorInvitation(null);
    setVendorDraft(null);
    setSubmittedVendor(null);
    setSelectedVendorId(null);
    setSection('overview');
    await refreshBootstrapStatus();
  }

  function openPublicVendorPortal() {
    window.history.pushState({}, '', `${window.location.pathname}?vendor=1`);
    setParams(readParams());
  }

  function returnToStaffLogin() {
    clearQueryParams();
    setInviteError('');
    setVendorAccount(null);
    setVendorInvitation(null);
    setVendorDraft(null);
    setSubmittedVendor(null);
    setParams(readParams());
    refreshBootstrapStatus();
  }

  if (bootLoading) {
    return (
      <div className="min-h-screen bg-[#F6F7F9] flex items-center justify-center">
        <div className="flex items-center gap-3 text-[14px] text-[#64748B]">
          <BrandMark size={26} />
          <span>Loading VendorFlow AI…</span>
        </div>
      </div>
    );
  }

  // 1. One-time staff account activation
  if (params.staffInvite) {
    return <StaffActivationView token={params.staffInvite} onDone={returnToStaffLogin} />;
  }

  // 2. One-time password reset
  if (params.resetPassword) {
    return <PasswordResetView token={params.resetPassword} onDone={returnToStaffLogin} />;
  }

  // 3. Invalid invite link
  if (params.inviteToken && inviteError) {
    return (
      <div className="min-h-screen bg-[#F6F7F9] flex items-center justify-center px-4">
        <div className="bg-white border border-[#E2E8F0] rounded-xl p-8 max-w-md w-full space-y-4 text-center">
          <div className="flex justify-center">
            <BrandMark size={32} />
          </div>
          <h1 className="text-[18px] font-semibold text-[#111827]">Invitation unavailable</h1>
          <p className="text-[14px] text-[#64748B]">{inviteError}</p>
          <button
            type="button"
            onClick={returnToStaffLogin}
            className="h-9 px-4 rounded-lg bg-[#4338CA] text-white text-[13px] font-medium cursor-pointer"
          >
            Go to sign in
          </button>
        </div>
      </div>
    );
  }

  // 4. Direct vendor invitation or authenticated vendor account portal
  if (vendorInvitation && (params.inviteToken || vendorAccount)) {
    return (
      <VendorPortalView
        invitation={vendorInvitation}
        initialDraft={vendorDraft}
        initialSubmittedVendor={submittedVendor}
        inviteToken={params.inviteToken || null}
        isAccountSession={Boolean(vendorAccount)}
        accountName={vendorAccount?.name || vendorInvitation.contactName}
        onSignOut={() => {
          handleSignOut();
          returnToStaffLogin();
        }}
        onSubmitted={(vendor) => {
          setSubmittedVendor(vendor);
          setVendorInvitation((prev) =>
            prev ? { ...prev, status: 'Submitted', vendorId: vendor.id } : prev,
          );
        }}
      />
    );
  }

  // 5. Public vendor portal signup / signin
  if (params.vendorPortal && !vendorAccount) {
    return (
      <VendorAuthView
        onAuthenticated={async (acct) => {
          setVendorAccount(acct);
          await loadVendorSession();
        }}
        onBackToStaff={returnToStaffLogin}
      />
    );
  }

  // 6. First-run Admin bootstrap (when no active Admin exists)
  if (!internalUser && !hasActiveAdmin) {
    return (
      <FirstRunAdminSetup
        onAuthenticated={(user) => {
          setHasActiveAdmin(true);
          setInternalUser(user);
        }}
        onOpenVendorPortal={openPublicVendorPortal}
      />
    );
  }

  // 7. Internal staff sign in
  if (!internalUser) {
    return (
      <InternalLoginView
        onAuthenticated={(user) => setInternalUser(user)}
        onOpenVendorPortal={openPublicVendorPortal}
      />
    );
  }

  // 8. Internal Workspace Shell (Admin & Approver)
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
              selectedVendorId={selectedVendorId}
              onSelectVendor={setSelectedVendorId}
              onOpenInvite={() => navigate('invite')}
              onCountsChanged={refreshPendingCount}
            />
          )}
          {section === 'invite' && isAdmin && (
            <InviteVendorsView onOpenVendorPortal={openPublicVendorPortal} />
          )}
          {section === 'users' && isAdmin && <UsersView currentUser={internalUser} />}
          {section === 'audit' && <AuditView />}
          {section === 'rules' && <RulesView isAdmin={isAdmin} />}
        </main>
      </div>
    </div>
  );
}
