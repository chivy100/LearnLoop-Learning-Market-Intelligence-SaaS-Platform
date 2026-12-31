/**
 * Every in-app notice: who gets it is decided where the event happens, what it may carry is decided here.
 * A notice never holds a personal name, a reason written by staff, or anything about who sent feedback.
 * `once` keeps one unread notice per subject, so that a busy group does not fill the list.
 */
const event = (params = [], { once = false } = {}) => Object.freeze({ params: Object.freeze(params), once });

export const NOTIFICATION_EVENTS = Object.freeze({
  // Organization membership and roles.
  ORG_MEMBER_ADDED: event(['roles']),
  ORG_ROLES_CHANGED: event(['added', 'removed', 'roles']),
  ORG_MEMBER_REMOVED: event(),
  ORG_SHARE_GRANTED: event(['shareCode']),
  ORG_SHARE_REVOKED: event(['shareCode']),
  ORG_APPROVED: event(),
  ORG_SUSPENDED: event(),
  ORG_REOPENED: event(),
  ORG_CLOSED: event(),
  // The person's own account, and what waits for a second Platform Admin.
  ACCOUNT_SUSPENDED: event(),
  ACCOUNT_REOPENED: event(),
  ACCOUNT_MFA_CHANGED: event(['status']),
  ACCOUNT_CLOSURE_WAITING: event([], { once: true }),
  ACCOUNT_CLOSURE_DECIDED: event(['status']),
  ACCOUNT_INCIDENT_WAITING: event([], { once: true }),
  // Cohorts.
  COHORT_JOINED: event(['cohortName']),
  COHORT_REMOVED: event(['cohortName']),
  COHORT_STAFF_ASSIGNED: event(['cohortName']),
  COHORT_STAFF_REMOVED: event(['cohortName']),
  // Improvement proposals and what the organization publishes back.
  PROPOSAL_WAITING: event(['title'], { once: true }),
  PROPOSAL_ASSIGNED: event(['title']),
  PROPOSAL_DECIDED: event(['title', 'status']),
  PROPOSAL_UPDATED: event(['title'], { once: true }),
  PROPOSAL_DONE: event(['title'], { once: true }),
  OUTCOME_PUBLISHED: event([], { once: true }),
  // Feedback handling, staff side only.
  SUPPORT_CASE_ASSIGNED: event(['caseRef']),
  SUPPORT_CASE_REASSIGNED: event(),
  SUPPORT_CASE_CLOSED: event(['caseRef']),
  // Asking who sent a feedback: to Platform Admins, and back to whoever asked.
  SUPPORT_IDENTITY_REQUEST_WAITING: event([], { once: true }),
  SUPPORT_IDENTITY_REQUEST_CLOSED: event(['caseRef', 'status']),
  // Skill evidence and shared journals.
  EVIDENCE_WAITING: event([], { once: true }),
  EVIDENCE_REVIEWED: event(['outcome']),
  JOURNAL_SHARED: event(['journalId']),
  // Assessments. The learner's name and score never travel in a notice.
  ASSESSMENT_ASSIGNED: event(['title', 'assignmentId']),
  ASSESSMENT_DUE_SOON: event(['title', 'assignmentId'], { once: true }),
  ASSESSMENT_WAITING_REVIEW: event(['title', 'assignmentId'], { once: true }),
  ASSESSMENT_RETURNED: event(['title', 'assignmentId', 'status']),
  // Learning materials shared with a class or with every learner.
  LEARNING_SHARED: event(['title', 'moduleId'], { once: true }),
  // Changes to the role and skill catalogue, between Platform Admins.
  TAXONOMY_PROPOSAL_WAITING: event([], { once: true }),
  TAXONOMY_PROPOSAL_DECIDED: event(['status', 'term']),
  // Community.
  MEMBER_FOLLOWED: event([], { once: true }),
  GROUP_JOIN_REQUESTED: event(['groupId', 'groupName'], { once: true }),
  GROUP_JOIN_APPROVED: event(['groupId', 'groupName']),
  GROUP_JOIN_REJECTED: event(['groupName']),
  GROUP_MODERATOR_GRANTED: event(['groupId', 'groupName']),
  GROUP_MODERATOR_REVOKED: event(['groupId', 'groupName']),
  GROUP_OWNER_RECEIVED: event(['groupId', 'groupName']),
  GROUP_OWNER_OFFERED: event(['groupId', 'groupName']),
  GROUP_OWNER_OFFER_DECIDED: event(['groupId', 'groupName', 'status']),
  GROUP_MEMBER_REMOVED: event(['groupName']),
  GROUP_MEMBER_BLOCKED: event(['groupName']),
  GROUP_MEMBER_UNBLOCKED: event(['groupName']),
  GROUP_ARCHIVED: event(['groupId', 'groupName']),
  GROUP_RESTORED: event(['groupId', 'groupName']),
  GROUP_COMMENT_RECEIVED: event(['groupId', 'groupName', 'target', 'postId'], { once: true }),
  GROUP_REPORT_WAITING: event(['groupId', 'groupName'], { once: true }),
  PLATFORM_REPORT_WAITING: event([], { once: true }),
  APPEAL_WAITING: event(['groupId', 'groupName'], { once: true }),
  APPEAL_DECIDED: event(['groupId', 'groupName', 'target', 'status']),
  REPORT_HANDLED: event(['groupName', 'result']),
  CONTENT_MODERATED: event(['groupId', 'groupName', 'target', 'action', 'reasonCategory', 'excerpt']),
  // Platform roles.
  PLATFORM_ROLE_DECISION_WAITING: event([], { once: true }),
  PLATFORM_ROLE_REQUEST_DECIDED: event(['roleCode', 'action', 'status']),
  PLATFORM_ROLE_GRANTED: event(['roleCode']),
  PLATFORM_ROLE_REVOKED: event(['roleCode']),
  // An invitation somebody sent was taken up or turned down.
  ORG_INVITATION_ACCEPTED: event(['roles']),
  ORG_INVITATION_DECLINED: event(),
});

/** Notices a person may turn off. Anything about the account, roles or a decision on their own work is not listed. */
export const OPTIONAL_CATEGORIES = Object.freeze({
  community_activity: Object.freeze(['MEMBER_FOLLOWED', 'GROUP_COMMENT_RECEIVED', 'GROUP_ARCHIVED', 'GROUP_RESTORED', 'REPORT_HANDLED']),
  organization_updates: Object.freeze(['PROPOSAL_UPDATED', 'PROPOSAL_DONE', 'OUTCOME_PUBLISHED']),
  learning_materials: Object.freeze(['LEARNING_SHARED']),
  assessment_reminders: Object.freeze(['ASSESSMENT_DUE_SOON']),
  review_queue: Object.freeze(['ASSESSMENT_WAITING_REVIEW', 'EVIDENCE_WAITING', 'PROPOSAL_WAITING']),
});

export const categoryOfEvent = (name) => Object.keys(OPTIONAL_CATEGORIES).find((code) => OPTIONAL_CATEGORIES[code].includes(name)) ?? null;
