import { createRootRoute, createRoute, createRouter, Navigate, Outlet } from "@tanstack/react-router";
import { hasPermission } from "@sampada/shared";
import { ThemeToggle } from "./components/ThemeToggle";
import { LangToggle } from "./components/LangToggle";
import { NotificationBell } from "./features/dashboard/NotificationBell";
import { DeedEditPage } from "./features/deeds/DeedEditPage";
import { AllDeedsPage } from "./features/deeds/AllDeedsPage";
import { PublicDeedViewPage } from "./features/deeds/PublicDeedViewPage";
import { DataDeletionPage, PrivacyPolicyPage } from "./features/legal/LegalPages";
import { TeamPage } from "./features/employees/TeamPage";
import { GuidelinePage } from "./features/guideline/GuidelinePage";
import { ResetPasswordPage } from "./features/auth/ResetPasswordPage";
import { LoginPage } from "./features/auth/LoginPage";
import { AcceptInvitePage } from "./features/auth/AcceptInvitePage";
import { ConfirmOwnershipTransferPage } from "./features/auth/ConfirmOwnershipTransferPage";
import { OnboardingPage } from "./features/onboarding/OnboardingPage";
import { DashboardLayout } from "./features/dashboard/DashboardLayout";
import { SettingsPage } from "./features/dashboard/SettingsPage";
import { WelcomePage } from "./features/dashboard/WelcomePage";
import { PlatformOrganizationsPage } from "./features/platform/PlatformOrganizationsPage";
import { PlatformOrganizationDetailPage } from "./features/platform/PlatformOrganizationDetailPage";
import { PropertiesListPage } from "./features/properties/PropertiesListPage";
import { TasksPage } from "./features/tasks/TasksPage";
import { AttendancePage } from "./features/attendance/AttendancePage";
import { CallsPage } from "./features/calls/CallsPage";
import { ChatsPage } from "./features/chats/ChatsPage";
import { AiSettingsPage } from "./features/ai-draft/AiSettingsPage";
import { ColonyPage } from "./features/colony/ColonyPage";
import { HomePage } from "./features/home/HomePage";
import { WhatsappRequestDetailPage } from "./features/whatsapp/WhatsappRequestDetailPage";
import { WhatsappRequestsPage } from "./features/whatsapp/WhatsappRequestsPage";
import { PropertyFormPage } from "./features/properties/PropertyFormPage";
import { useActiveOrganization, useAuthStore, useIsStaff } from "./stores/authStore";

function TopControls() {
  // The bell only means anything once there's a session behind it.
  const token = useAuthStore((s) => s.token);
  return (
    <div className="top-controls-fab">
      <LangToggle />
      <ThemeToggle />
      {token && <NotificationBell />}
    </div>
  );
}

const rootRoute = createRootRoute({
  component: () => (
    <>
      <TopControls />
      <Outlet />
    </>
  ),
  notFoundComponent: () => <Navigate to="/" />,
});

// Deed drafting: own sample deed, or, for ADMIN/EMPLOYEE, anyone's. Full-page
// editor, deliberately outside the dashboard shell (focused, chromeless).
function GuardedDeedEditPage() {
  return useIsStaff() ? <DeedEditPage /> : <Navigate to="/login" />;
}

const deedEditRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/deeds/$slug/edit/$id",
  component: GuardedDeedEditPage,
});

// Party-facing share link: no auth, keyed by the deed's own id.
const publicDeedViewRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/d/$id",
  component: PublicDeedViewPage,
});

// Public legal pages (no auth) -- linked from the Meta WhatsApp app listing.
const privacyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/privacy",
  component: PrivacyPolicyPage,
});
const dataDeletionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/data-deletion",
  component: DataDeletionPage,
});

const onboardingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/onboarding",
  component: OnboardingPage,
});
const loginRoute = createRoute({ getParentRoute: () => rootRoute, path: "/login", component: LoginPage });
// Old org-signup URL — onboarding replaces it (every signup gets a personal workspace by default now).
const signupRedirectRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/signup",
  component: () => <Navigate to="/onboarding" />,
});
const resetPasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/reset-password",
  component: ResetPasswordPage,
});
const acceptInviteRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/accept-invite",
  component: AcceptInvitePage,
});
const confirmOwnershipTransferRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/confirm-ownership-transfer",
  component: ConfirmOwnershipTransferPage,
});
// One-time post-login splash (greeting + this org's deed stats), shown right
// after login/onboarding/accepting an invite -- deliberately outside the
// dashboard shell so it's a full-screen moment, not a page with a sidebar.
const welcomeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/welcome",
  component: WelcomePage,
});

// ---------------------------------------------------------------------------
// Authenticated app shell: sidebar + content, no header/footer. Every route
// below is a dashboard "page" — the deed editor above is deliberately outside
// this tree so it can be a focused, full-screen view.
// ---------------------------------------------------------------------------
const dashboardLayoutRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "dashboard",
  component: DashboardLayout,
});

function GuardedAllDeedsPage() {
  const role = useAuthStore((s) => s.user?.role);
  return role === "ADMIN" || role === "EMPLOYEE" ? <AllDeedsPage /> : <Navigate to="/deeds" />;
}
function GuardedGuidelinePage() {
  return useIsStaff() ? <GuidelinePage /> : <Navigate to="/deeds" />;
}
// Team management is gated by ORG role (members.invite+), not the global login tier —
// a user can be an OWNER of one org and a plain EMPLOYEE of another.
function GuardedTeamPage() {
  const activeOrganization = useActiveOrganization();
  const canManageTeam = !!activeOrganization && hasPermission(activeOrganization.role, "members.invite");
  return canManageTeam ? <TeamPage /> : <Navigate to="/deeds" />;
}

// Home (today's numbers) for staff with an office; everyone else lands on their deeds.
function HomeOrDeeds() {
  const isStaff = useIsStaff();
  const activeOrganization = useActiveOrganization();
  return isStaff && activeOrganization ? <HomePage /> : <Navigate to="/deeds" />;
}
const dashboardIndexRoute = createRoute({
  getParentRoute: () => dashboardLayoutRoute,
  path: "/",
  component: HomeOrDeeds,
});
const allDeedsRoute = createRoute({
  getParentRoute: () => dashboardLayoutRoute,
  path: "/deeds",
  component: GuardedAllDeedsPage,
});
// Old routes, superseded by the dashboard's /deeds home.
const allDeedDetailsRedirectRoute = createRoute({
  getParentRoute: () => dashboardLayoutRoute,
  path: "/all-deed-details",
  component: () => <Navigate to="/deeds" />,
});
const deedTypePickerRedirectRoute = createRoute({
  getParentRoute: () => dashboardLayoutRoute,
  path: "/deeds/$slug",
  component: () => <Navigate to="/deeds" />,
});
const teamRoute = createRoute({
  getParentRoute: () => dashboardLayoutRoute,
  path: "/team",
  component: GuardedTeamPage,
});
// Old route, superseded by the tabbed /team page.
const employeeRequestsRedirectRoute = createRoute({
  getParentRoute: () => dashboardLayoutRoute,
  path: "/employee-requests",
  component: () => <Navigate to="/team" />,
});
const guidelineRoute = createRoute({
  getParentRoute: () => dashboardLayoutRoute,
  path: "/guideline",
  component: GuardedGuidelinePage,
});
const settingsRoute = createRoute({
  getParentRoute: () => dashboardLayoutRoute,
  path: "/settings",
  component: SettingsPage,
});
// Old route, superseded by /settings (now open to every org role, not just employees).
const profileRedirectRoute = createRoute({
  getParentRoute: () => dashboardLayoutRoute,
  path: "/profile",
  component: () => <Navigate to="/settings" />,
});

// Platform back-office ("Sampada management" app) — platform-admin only,
// spans every organization, independent of the caller's own org/role.
function GuardedPlatformOrganizationsPage() {
  const isPlatformAdmin = useAuthStore((s) => !!s.user?.isPlatformAdmin);
  return isPlatformAdmin ? <PlatformOrganizationsPage /> : <Navigate to="/deeds" />;
}
function GuardedPlatformOrganizationDetailPage() {
  const isPlatformAdmin = useAuthStore((s) => !!s.user?.isPlatformAdmin);
  return isPlatformAdmin ? <PlatformOrganizationDetailPage /> : <Navigate to="/deeds" />;
}
const platformOrganizationsRoute = createRoute({
  getParentRoute: () => dashboardLayoutRoute,
  path: "/platform/organizations",
  component: GuardedPlatformOrganizationsPage,
});
const platformOrganizationDetailRoute = createRoute({
  getParentRoute: () => dashboardLayoutRoute,
  path: "/platform/organizations/$id",
  component: GuardedPlatformOrganizationDetailPage,
});

// Property upload app — any staff login (EMPLOYEE/ADMIN), feeds the public property site.
function GuardedPropertiesListPage() {
  return useIsStaff() ? <PropertiesListPage /> : <Navigate to="/deeds" />;
}
function GuardedPropertyCreatePage() {
  return useIsStaff() ? <PropertyFormPage mode="create" /> : <Navigate to="/deeds" />;
}
function GuardedPropertyEditPage() {
  return useIsStaff() ? <PropertyFormPage mode="edit" /> : <Navigate to="/deeds" />;
}
const propertiesListRoute = createRoute({
  getParentRoute: () => dashboardLayoutRoute,
  path: "/properties",
  component: GuardedPropertiesListPage,
});
const propertyCreateRoute = createRoute({
  getParentRoute: () => dashboardLayoutRoute,
  path: "/properties/new",
  component: GuardedPropertyCreatePage,
});
const propertyEditRoute = createRoute({
  getParentRoute: () => dashboardLayoutRoute,
  path: "/properties/$id/edit",
  component: GuardedPropertyEditPage,
});

// WhatsApp draft requests from the bot -- any staff member of the active org.
function GuardedWhatsappRequestsPage() {
  return useIsStaff() ? <WhatsappRequestsPage /> : <Navigate to="/deeds" />;
}
function GuardedWhatsappRequestDetailPage() {
  return useIsStaff() ? <WhatsappRequestDetailPage /> : <Navigate to="/deeds" />;
}
const whatsappRequestsRoute = createRoute({
  getParentRoute: () => dashboardLayoutRoute,
  path: "/whatsapp-requests",
  component: GuardedWhatsappRequestsPage,
});
const whatsappRequestDetailRoute = createRoute({
  getParentRoute: () => dashboardLayoutRoute,
  path: "/whatsapp-requests/$id",
  component: GuardedWhatsappRequestDetailPage,
});
function GuardedTasksPage() {
  return useIsStaff() ? <TasksPage /> : <Navigate to="/deeds" />;
}
const tasksRoute = createRoute({
  getParentRoute: () => dashboardLayoutRoute,
  path: "/tasks",
  component: GuardedTasksPage,
});

function GuardedAttendancePage() {
  return useIsStaff() ? <AttendancePage /> : <Navigate to="/deeds" />;
}
const attendanceRoute = createRoute({
  getParentRoute: () => dashboardLayoutRoute,
  path: "/attendance",
  component: GuardedAttendancePage,
});

function GuardedCallsPage() {
  return useIsStaff() ? <CallsPage /> : <Navigate to="/deeds" />;
}
const callsRoute = createRoute({
  getParentRoute: () => dashboardLayoutRoute,
  path: "/calls",
  component: GuardedCallsPage,
});

/** Who wrote to the bot and what was said: OWNER / ADMIN. */
function GuardedChatsPage() {
  const role = useActiveOrganization()?.role;
  return useIsStaff() && (role === "OWNER" || role === "ADMIN") ? <ChatsPage /> : <Navigate to="/" />;
}
const chatsRoute = createRoute({
  getParentRoute: () => dashboardLayoutRoute,
  path: "/chats",
  component: GuardedChatsPage,
});
const chatRoute = createRoute({
  getParentRoute: () => dashboardLayoutRoute,
  path: "/chats/$phone",
  component: GuardedChatsPage,
});

function GuardedAiSettingsPage() {
  return useIsStaff() ? <AiSettingsPage /> : <Navigate to="/deeds" />;
}
const aiSettingsRoute = createRoute({
  getParentRoute: () => dashboardLayoutRoute,
  path: "/ai-draft",
  component: GuardedAiSettingsPage,
});

function GuardedColonyPage() {
  return useIsStaff() ? <ColonyPage /> : <Navigate to="/deeds" />;
}
const colonyRoute = createRoute({
  getParentRoute: () => dashboardLayoutRoute,
  path: "/colony",
  component: GuardedColonyPage,
});

const dashboardRoute = dashboardLayoutRoute.addChildren([
  colonyRoute,
  aiSettingsRoute,
  tasksRoute,
  attendanceRoute,
  callsRoute,
  chatsRoute,
  chatRoute,
  dashboardIndexRoute,
  allDeedsRoute,
  allDeedDetailsRedirectRoute,
  deedTypePickerRedirectRoute,
  teamRoute,
  employeeRequestsRedirectRoute,
  guidelineRoute,
  settingsRoute,
  profileRedirectRoute,
  platformOrganizationsRoute,
  platformOrganizationDetailRoute,
  propertiesListRoute,
  propertyCreateRoute,
  propertyEditRoute,
  whatsappRequestsRoute,
  whatsappRequestDetailRoute,
]);

const routes = [
  deedEditRoute,
  publicDeedViewRoute,
  privacyRoute,
  dataDeletionRoute,
  onboardingRoute,
  loginRoute,
  signupRedirectRoute,
  resetPasswordRoute,
  acceptInviteRoute,
  confirmOwnershipTransferRoute,
  welcomeRoute,
  dashboardRoute,
];

export const router = createRouter({
  routeTree: rootRoute.addChildren(routes),
  scrollRestoration: true,
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
