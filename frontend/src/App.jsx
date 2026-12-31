import { Suspense, lazy, useEffect } from 'react';
import ScrollKeeper from './components/ScrollKeeper.jsx';
import { Link, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { isMockApi } from './api/client.js';
import { useAuth } from './auth/AuthProvider.jsx';
import GuestOnlyRoute from './auth/GuestOnlyRoute.jsx';
import RequireAuth, { LoadingState, SessionRecoveryState } from './auth/RequireAuth.jsx';
import { PageGate } from './components/AccessDenied.jsx';
import AppShell from './components/AppShell.jsx';
import AuthBrandPanel from './components/AuthBrandPanel.jsx';
import PublicShell from './components/PublicShell.jsx';
import OnboardingExperience from './components/onboarding/OnboardingExperience.jsx';
import RenderErrorBoundary from './components/RenderErrorBoundary.js';
import { Card } from './components/ui/card.jsx';
import { buttonStyles } from './components/ui/button.jsx';
import { t } from './i18n/locale.js';
import { ahead, preloadPages } from './components/lazy-pages.js';

const WorkspaceDashboardPage = lazy(ahead(() => import('./pages/WorkspaceDashboardPage.jsx')));
const EducationStructurePage = lazy(ahead(() => import('./pages/EducationStructurePage.jsx')));
const LoginPage = lazy(ahead(() => import('./pages/LoginPage.jsx')));
const RegisterPage = lazy(ahead(() => import('./pages/RegisterPage.jsx')));
const VerifyEmailPage = lazy(ahead(() => import('./pages/VerifyEmailPage.jsx')));
const ForgotPasswordPage = lazy(ahead(() => import('./pages/ForgotPasswordPage.jsx')));
const ResetPasswordPage = lazy(ahead(() => import('./pages/ResetPasswordPage.jsx')));
const AccountSettingsPage = lazy(ahead(() => import('./pages/AccountSettingsPage.jsx')));
const AccountSuspendedPage = lazy(ahead(() => import('./pages/AccountSuspendedPage.jsx')));
const OrgMemberAssignmentPage = lazy(ahead(() => import('./pages/OrgMemberAssignmentPage.jsx')));
const OrganizationSettingsPage = lazy(ahead(() => import('./pages/OrganizationSettingsPage.jsx')));
const InvitationPage = lazy(ahead(() => import('./pages/InvitationPage.jsx')));
const PlatformOrganizationsPage = lazy(ahead(() => import('./pages/PlatformOrganizationsPage.jsx')));
const PlatformUsersPage = lazy(ahead(() => import('./pages/PlatformUsersPage.jsx')));
const AuditLogViewerPage = lazy(ahead(() => import('./pages/AuditLogViewerPage.jsx')));
const CommunityPage = lazy(ahead(() => import('./pages/CommunityPage.jsx')));
const ModerationQueuePage = lazy(ahead(() => import('./pages/ModerationQueuePage.jsx')));
const LearningPulsePage = lazy(ahead(() => import('./pages/LearningPulsePage.jsx')));
const FeedbackSubmitPage = lazy(ahead(() => import('./pages/FeedbackSubmitPage.jsx')));
const CaseHandlerQueuePage = lazy(ahead(() => import('./pages/CaseHandlerQueuePage.jsx')));
const FeedbackCasesPage = lazy(ahead(() => import('./pages/FeedbackCasesPage.jsx')));
const ExceptionalAccessPage = lazy(ahead(() => import('./pages/ExceptionalAccessPage.jsx')));
const EducationDashboardPage = lazy(ahead(() => import('./pages/EducationDashboardPage.jsx')));
const ImprovementProposalsPage = lazy(ahead(() => import('./pages/ImprovementProposalsPage.jsx')));
const OutcomesPage = lazy(ahead(() => import('./pages/OutcomesPage.jsx')));
const MarketSourcesAdminPage = lazy(ahead(() => import('./pages/MarketSourcesAdminPage.jsx')));
const MarketImportsAdminPage = lazy(ahead(() => import('./pages/MarketImportsAdminPage.jsx')));
const MarketJobsPage = lazy(ahead(() => import('./pages/MarketJobsPage.jsx')));
const MarketReportsPage = lazy(ahead(() => import('./pages/MarketReportsPage.jsx')));
const PublicTaxonomyPage = lazy(ahead(() => import('./pages/PublicTaxonomyPage.jsx')));
const TaxonomyPage = lazy(ahead(() => import('./pages/TaxonomyPage.jsx')));
const WatchlistsPage = lazy(ahead(() => import('./pages/WatchlistsPage.jsx')));
const NotificationsPage = lazy(ahead(() => import('./pages/NotificationsPage.jsx')));
const HelpReplayPage = lazy(ahead(() => import('./pages/HelpReplayPage.jsx')));
const PersonalGrowthPage = lazy(ahead(() => import('./pages/PersonalGrowthPage.jsx')));
const EvidenceReviewPage = lazy(ahead(() => import('./pages/EvidenceReviewPage.jsx')));
const PublicProfilePage = lazy(ahead(() => import('./pages/PublicProfilePage.jsx')));
const MyAppealsPage = lazy(ahead(() => import('./features/community/MyAppealsPage.jsx')));
const PeoplePage = lazy(ahead(() => import('./features/community/PeoplePage.jsx')));
const SavedPostsPage = lazy(ahead(() => import('./pages/SavedPostsPage.jsx')));
const SharedJournalPage = lazy(ahead(() => import('./pages/SharedJournalPage.jsx')));
const SharedJournalsInboxPage = lazy(ahead(() => import('./pages/SharedJournalsInboxPage.jsx')));
const assessmentPages = () => import('./features/assessment/AssessmentsPage.jsx');
const AssessmentsPage = lazy(ahead(assessmentPages));
const AssessmentEditorPage = lazy(() => assessmentPages().then((module) => ({ default: module.AssessmentEditorPage })));
const PlatformAssessmentsPage = lazy(() => assessmentPages().then((module) => ({ default: module.PlatformAssessmentsPage })));
const PlatformAssessmentEditorPage = lazy(() => assessmentPages().then((module) => ({ default: module.PlatformAssessmentEditorPage })));
const AssignmentPage = lazy(ahead(() => import('./features/assessment/AssignmentPage.jsx')));
const ReviewPage = lazy(ahead(() => import('./features/assessment/ReviewPage.jsx')));
const myAssessmentPages = () => import('./features/assessment/MyAssessmentsPage.jsx');
const MyAssessmentsPage = lazy(ahead(myAssessmentPages));
const MyAssignmentPage = lazy(() => myAssessmentPages().then((module) => ({ default: module.MyAssignmentPage })));
const LearningLibraryPage = lazy(ahead(() => import('./features/learning/LearningLibraryPage.jsx')));
const LearningEditorPage = lazy(ahead(() => import('./features/learning/LearningEditorPage.jsx')));
const myLearningPages = () => import('./features/learning/MyLearningPages.jsx');
const MyLearningPage = lazy(() => myLearningPages().then((module) => ({ default: module.MyLearningPage })));
const LearningReaderPage = lazy(() => myLearningPages().then((module) => ({ default: module.LearningReaderPage })));
const AttemptPage = lazy(ahead(() => import('./features/assessment/AttemptPage.jsx')));

function RootRedirect() {
  const { status } = useAuth();
  if (status === 'initializing') return <LoadingState label={t('Đang tải không gian học tập…')} />;
  if (status === 'suspended') return <Navigate to="/account-suspended" replace />;
  if (status === 'recovery') return <SessionRecoveryState />;
  return <Navigate to={status === 'authenticated' ? '/app' : '/login'} replace />;
}

function AuthLayout() {
  return (
    <div className="auth-shell">
      <AuthBrandPanel />
      <main className="auth-form-stage">
        <div className="auth-form-inner ll-enter ll-enter-1">
          <RenderErrorBoundary region={t('màn hình xác thực')}>
            <Outlet />
          </RenderErrorBoundary>
        </div>
      </main>
    </div>
  );
}

/**
 * One frame for every signed-in page. Public and private pages share it, so moving between them
 * keeps the menu on screen instead of building the whole workspace again.
 */
function SignedInShell() {
  const { status } = useAuth();
  if (status === 'initializing') return <LoadingState />;
  return status === 'authenticated' ? <AppShell /> : <Outlet />;
}

/** Market and community pages are public; a visitor gets the public header around them. */
function PublicWhenGuest() {
  const { status } = useAuth();
  return status === 'authenticated' ? <Outlet /> : <PublicShell />;
}

function NotFound() {
  return (
    <main className="center-state">
      <Card className="state-card text-left">
        <p className="eyebrow">404</p>
        <h1>{t('Không tìm thấy trang')}</h1>
        <p className="muted-copy mb-5">{t('Địa chỉ này không thuộc không gian làm việc LearnLoop hiện tại.')}</p>
        <Link className={buttonStyles({ variant: 'primary' })} to="/">
          {t('Về trang chủ')}
        </Link>
      </Card>
    </main>
  );
}

function RouteTree() {
  const location = useLocation();
  useEffect(() => preloadPages(), []);
  return (
    <>
      <Suspense fallback={<LoadingState label={t('Đang tải giao diện…')} />}>
        <Routes location={location}>
        <Route path="/" element={<RootRedirect />} />
        <Route path="/account-suspended" element={<AccountSuspendedPage />} />
        {/* Outside both guards: the invited person may or may not have an account yet. */}
        <Route path="/invitations" element={<InvitationPage />} />
        <Route element={<GuestOnlyRoute />}>
          <Route element={<AuthLayout />}>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/verify-email" element={<VerifyEmailPage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
          </Route>
        </Route>
        <Route element={<SignedInShell />}>
         <Route element={<PublicWhenGuest />}>
          <Route path="/community" element={<CommunityPage />} />
          <Route path="/community/charter" element={<CommunityPage />} />
          <Route path="/community/groups" element={<CommunityPage />} />
          <Route path="/community/groups/:groupId" element={<CommunityPage />} />
          <Route path="/market" element={<Navigate to="/market/jobs" replace />} />
          <Route path="/market/jobs" element={<MarketJobsPage />} />
          <Route path="/market/jobs/:jobId" element={<MarketJobsPage />} />
          <Route path="/market/reports" element={<MarketReportsPage />} />
         </Route>
         <Route element={<RequireAuth />}>
           {/* The skill list helps someone plan their own learning, so it sits behind sign-in. */}
           <Route path="/market/taxonomy" element={<PublicTaxonomyPage />} />
           <Route element={<PageGate />}>
            <Route path="/app" element={<WorkspaceDashboardPage />} />
            <Route path="/notifications" element={<NotificationsPage />} />
            <Route path="/settings/account" element={<AccountSettingsPage />} />
            <Route path="/profiles/:publicUserRef" element={<PublicProfilePage />} />
            <Route path="/community/appeals" element={<MyAppealsPage />} />
            <Route path="/community/people" element={<PeoplePage />} />
            <Route path="/community/saved" element={<SavedPostsPage />} />
            <Route path="/orgs/:orgId/shared-journals" element={<SharedJournalsInboxPage />} />
            <Route path="/orgs/:orgId/shared-journals/:journalId" element={<SharedJournalPage />} />
            <Route path="/orgs/:orgId/admin/members" element={<OrgMemberAssignmentPage />} />
            <Route path="/orgs/:orgId/admin/settings" element={<OrganizationSettingsPage />} />
            <Route path="/orgs/:orgId/admin/audit-logs" element={<AuditLogViewerPage scope="organization" />} />
            <Route path="/platform-admin/orgs" element={<PlatformOrganizationsPage />} />
            <Route path="/platform-admin/users" element={<PlatformUsersPage />} />
            <Route path="/platform-admin/audit-logs" element={<AuditLogViewerPage scope="platform" />} />
            <Route path="/community/groups/:groupId/moderation" element={<ModerationQueuePage />} />
            <Route path="/platform-admin/moderation" element={<ModerationQueuePage />} />
            <Route path="/growth/pulses" element={<LearningPulsePage />} />
            <Route path="/growth/*" element={<PersonalGrowthPage />} />
            <Route path="/orgs/:orgId/reviews/evidence" element={<EvidenceReviewPage />} />
            <Route path="/orgs/:orgId/assessments" element={<AssessmentsPage />} />
            <Route path="/orgs/:orgId/assessments/library/:assessmentId" element={<AssessmentEditorPage />} />
            <Route path="/orgs/:orgId/assessments/assignments/:assignmentId" element={<AssignmentPage />} />
            <Route path="/orgs/:orgId/assessments/reviews/:attemptId" element={<ReviewPage />} />
            <Route path="/orgs/:orgId/my-assessments" element={<MyAssessmentsPage />} />
            <Route path="/orgs/:orgId/my-assessments/:assignmentId" element={<MyAssignmentPage />} />
            <Route path="/orgs/:orgId/my-assessments/:assignmentId/attempts/:attemptId" element={<AttemptPage />} />
            <Route path="/orgs/:orgId/learning" element={<LearningLibraryPage />} />
            <Route path="/orgs/:orgId/learning/:moduleId" element={<LearningEditorPage />} />
            <Route path="/orgs/:orgId/my-learning" element={<MyLearningPage />} />
            <Route path="/orgs/:orgId/my-learning/:moduleId" element={<LearningReaderPage />} />
            <Route path="/platform-admin/assessments" element={<PlatformAssessmentsPage />} />
            <Route path="/platform-admin/assessments/library/:assessmentId" element={<PlatformAssessmentEditorPage />} />
            <Route path="/orgs/:orgId/support/pulses" element={<LearningPulsePage />} />
            <Route path="/orgs/:orgId/support/feedback" element={<FeedbackSubmitPage />} />
            <Route path="/orgs/:orgId/support/feedback/new" element={<FeedbackSubmitPage />} />
            <Route path="/orgs/:orgId/support/cases" element={<CaseHandlerQueuePage />} />
            <Route path="/orgs/:orgId/support/cases/:caseRef" element={<CaseHandlerQueuePage />} />
            <Route path="/me/feedback-cases" element={<FeedbackCasesPage />} />
            <Route path="/platform-admin/support-audit" element={<ExceptionalAccessPage />} />
            <Route path="/orgs/:orgId/admin/education-structure" element={<EducationStructurePage />} />
            <Route path="/orgs/:orgId/education/analytics" element={<EducationDashboardPage />} />
            <Route path="/orgs/:orgId/education/reports" element={<EducationDashboardPage />} />
            <Route path="/orgs/:orgId/education/proposals" element={<ImprovementProposalsPage />} />
            <Route path="/orgs/:orgId/education/you-said-we-did" element={<OutcomesPage />} />
            <Route path="/market/watchlists" element={<WatchlistsPage />} />
            <Route path="/platform-admin/market/sources" element={<MarketSourcesAdminPage />} />
            <Route path="/platform-admin/market/imports" element={<MarketImportsAdminPage />} />
            <Route path="/platform-admin/market/taxonomy" element={<TaxonomyPage />} />
            <Route path="/help" element={<HelpReplayPage />} />
           </Route>
          </Route>
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
      </Suspense>
      <OnboardingExperience />
      <ScrollKeeper />
    </>
  );
}

export default function App() {
  return (
    <div className={isMockApi ? 'has-mock-banner' : undefined}>
      {isMockApi && (
        <div className="mock-banner" role="status">
          {t('Chế độ dữ liệu mẫu. Nội dung hiển thị chỉ dùng để minh họa giao diện.')}
        </div>
      )}
      <RouteTree />
    </div>
  );
}
