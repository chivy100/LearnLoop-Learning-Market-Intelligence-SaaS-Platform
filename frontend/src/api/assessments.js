import { apiClient } from './client.js';
import { organizationResourcePath } from './contexts.js';
import { uploadFile } from './files.js';
import { listOf } from './list-response.js';

const dataOf = (response) => response.data.data;
const id = encodeURIComponent;

/** Questions, rubrics and assessments, under one organization or under the platform. */
export function createLibraryApi(base, client = apiClient) {
  const get = (path, { params, signal } = {}) => client.get(`${base}/${path}`, { params, signal });
  return Object.freeze({
    listAssessments: (options) => get('library', options).then(listOf),
    getAssessment: (assessmentId, options) => get(`library/${id(assessmentId)}`, options).then(dataOf),
    createAssessment: (input) => client.post(`${base}/library`, input).then(dataOf),
    saveDraft: (assessmentId, input) => client.put(`${base}/library/${id(assessmentId)}/draft`, input).then(dataOf),
    /** action: publish, retire or restore. */
    act: (assessmentId, action, revision) => client.post(`${base}/library/${id(assessmentId)}/${action}`, { revision }).then(dataOf),
    copyAssessment: (assessmentId) => client.post(`${base}/library/${id(assessmentId)}/copy`, {}).then(dataOf),
    listQuestions: (options) => get('questions', options).then(listOf),
    saveQuestion: (questionId, input) => (questionId ? client.put(`${base}/questions/${id(questionId)}`, input) : client.post(`${base}/questions`, input)).then(dataOf),
    setQuestionStatus: (questionId, input) => client.patch(`${base}/questions/${id(questionId)}/status`, input).then(dataOf),
    listRubrics: (options) => get('rubrics', options).then(listOf),
    saveRubric: (rubricId, input) => (rubricId ? client.put(`${base}/rubrics/${id(rubricId)}`, input) : client.post(`${base}/rubrics`, input)).then(dataOf),
    setRubricStatus: (rubricId, input) => client.patch(`${base}/rubrics/${id(rubricId)}/status`, input).then(dataOf),
  });
}

export function createOrgAssessmentsApi(organizationPublicId, client = apiClient) {
  const base = organizationResourcePath(organizationPublicId, 'assessments');
  const get = (path, { params, signal } = {}) => client.get(`${base}/${path}`, { params, signal });
  return Object.freeze({
    ...createLibraryApi(base, client),
    listTemplates: (options) => get('templates', options).then(listOf),
    assigningChoices: (options) => get('assigning-choices', options).then(dataOf),
    cohortLearners: (cohortId, options) => get(`cohorts/${id(cohortId)}/learners`, options).then(dataOf),
    listAssignments: (options) => get('assignments', options).then(listOf),
    getAssignment: (assignmentId, options) => get(`assignments/${id(assignmentId)}`, options).then(dataOf),
    assign: (input) => client.post(`${base}/assignments`, input).then(dataOf),
    changeAssignment: (assignmentId, input) => client.patch(`${base}/assignments/${id(assignmentId)}`, input).then(dataOf),
    closeAssignment: (assignmentId) => client.post(`${base}/assignments/${id(assignmentId)}/close`, {}).then(dataOf),
    listReviews: (options) => get('reviews', options).then(listOf),
    getReview: (attemptId, options) => get(`reviews/${id(attemptId)}`, options).then(dataOf),
    review: (attemptId, input) => client.put(`${base}/reviews/${id(attemptId)}`, input).then(dataOf),
    listMine: (options) => get('mine', options).then(dataOf),
    getMine: (assignmentId, options) => get(`mine/${id(assignmentId)}`, options).then(dataOf),
    start: (assignmentId) => client.post(`${base}/mine/${id(assignmentId)}/start`, {}).then(dataOf),
    getAttempt: (attemptId, options) => get(`attempts/${id(attemptId)}`, options).then(dataOf),
    saveAnswer: (attemptId, itemId, answer) => client.put(`${base}/attempts/${id(attemptId)}/answers/${id(itemId)}`, { answer }).then(dataOf),
    submit: (attemptId) => client.post(`${base}/attempts/${id(attemptId)}/submit`, {}).then(dataOf),
    uploadAnswerFile: (attemptId, file, options) => uploadFile(`${base}/attempts/${id(attemptId)}/files`, file, options),
  });
}

export const platformLibraryApi = createLibraryApi('/platform-admin/assessments');
