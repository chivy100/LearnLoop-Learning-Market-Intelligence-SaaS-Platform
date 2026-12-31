import { useMemo } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { createOrgAssessmentsApi, platformLibraryApi } from '../../api/assessments.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import PageHeader from '../../components/ui/page-header.jsx';
import Tabs from '../../components/ui/tabs.jsx';
import { t } from '../../i18n/locale.js';
import AssessmentEditor from './AssessmentEditor.jsx';
import { pathOf } from './assessment-model.js';
import BankSection from './BankSection.jsx';
import LibrarySection from './LibrarySection.jsx';
import { AssignmentsSection, ReviewQueueSection } from './StaffSections.jsx';

const AUTHORS = ['instructor', 'org_admin'];
const GRADERS = ['instructor', 'mentor'];

function useTab(tabs) {
  const [search, setSearch] = useSearchParams();
  const wanted = search.get('tab');
  const tab = tabs.some(([id]) => id === wanted) ? wanted : tabs[0]?.[0];
  return [tab, (next) => setSearch({ tab: next }, { replace: true })];
}

/** Where instructors, mentors and Org Admins write, assign and grade. */
export default function AssessmentsPage() {
  const { orgId } = useParams();
  const { orgContexts = [] } = useAuth();
  const roles = orgContexts.find((context) => context.organizationPublicId === orgId)?.roles ?? [];
  const api = useMemo(() => createOrgAssessmentsApi(orgId), [orgId]);
  const base = pathOf(orgId, 'assessments');
  const author = roles.some((role) => AUTHORS.includes(role));
  const grader = roles.some((role) => GRADERS.includes(role));
  const tabs = [
    grader && ['reviews', t('Chấm bài')],
    ['assignments', t('Bài đã giao')],
    author && ['library', t('Kho đề')],
    author && ['questions', t('Ngân hàng câu hỏi')],
    author && ['rubrics', t('Tiêu chí chấm')],
  ].filter(Boolean);
  const [tab, setTab] = useTab(tabs);
  return (
    <div className="grid gap-5 ll-enter">
      <PageHeader title={t('Bài đánh giá')} description={t('Soạn đề, giao cho người học, theo dõi và chấm bài.')} helpTo="/help" />
      <Tabs label={t('Bài đánh giá')} items={tabs} value={tab} onChange={setTab} />
      <div key={tab} className="ll-enter">
        {tab === 'reviews' && <ReviewQueueSection api={api} base={base} />}
        {tab === 'assignments' && <AssignmentsSection api={api} base={base} />}
        {tab === 'library' && <LibrarySection api={api} base={base} />}
        {tab === 'questions' && <BankSection api={api} kind="questions" />}
        {tab === 'rubrics' && <BankSection api={api} kind="rubrics" />}
      </div>
    </div>
  );
}

export function AssessmentEditorPage() {
  const { orgId, assessmentId } = useParams();
  const api = useMemo(() => createOrgAssessmentsApi(orgId), [orgId]);
  const base = pathOf(orgId, 'assessments');
  return <AssessmentEditor api={api} base={base} assignmentsPath={`${base}/assignments`} assessmentId={assessmentId} />;
}

const PLATFORM_BASE = '/platform-admin/assessments';

/** LearnLoop's own templates and the practice quizzes every learner can take. */
export function PlatformAssessmentsPage() {
  const tabs = [['library', t('Đề mẫu và bài tự luyện')], ['questions', t('Ngân hàng câu hỏi')], ['rubrics', t('Tiêu chí chấm')]];
  const [tab, setTab] = useTab(tabs);
  return (
    <div className="grid gap-5 ll-enter">
      <PageHeader title={t('Đề mẫu và bài tự luyện')} description={t('Đề mẫu để tổ chức chép về dùng, và bài tự luyện cho mọi người học.')} helpTo="/help" />
      <Tabs label={t('Đề mẫu và bài tự luyện')} items={tabs} value={tab} onChange={setTab} />
      <div key={tab} className="ll-enter">
        {tab === 'library' && <LibrarySection api={platformLibraryApi} base={PLATFORM_BASE} platform />}
        {tab === 'questions' && <BankSection api={platformLibraryApi} kind="questions" />}
        {tab === 'rubrics' && <BankSection api={platformLibraryApi} kind="rubrics" />}
      </div>
    </div>
  );
}

export function PlatformAssessmentEditorPage() {
  const { assessmentId } = useParams();
  return <AssessmentEditor api={platformLibraryApi} base={PLATFORM_BASE} platform assessmentId={assessmentId} />;
}
