import { randomUUID } from 'node:crypto';
import { AppError } from '../../shared/errors/app-error.js';
import { authorizeOrgMemberInTx } from '../education/education-authz.js';
import { describeFile } from '../files/file.service.js';

const AUTHORS = Object.freeze(['instructor', 'org_admin']);
const MINIMUM_GROUP = 10;
const PUBLIC_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
const COHORT_ID = /^[1-9]\d{0,18}$/u;

const refuse = (statusCode, code, message, details = undefined) => { throw new AppError({ statusCode, code, message, details }); };
const notFound = (message = 'Learning material not found') => refuse(404, 'RESOURCE_NOT_FOUND', message);
const checkedId = (value) => (PUBLIC_ID.test(String(value)) ? value : notFound());

function isWebAddress(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && url.hostname.includes('.') && !url.username && !url.password;
  } catch { return false; }
}

/** What a reader would miss. An empty list means the material can be published. */
export function learningProblems({ title, items }) {
  const problems = [];
  const add = (field, issue) => problems.push({ field, issue, message: issue });
  if (!title.trim()) add('title', 'TITLE_REQUIRED');
  if (items.length === 0) add('items', 'PART_REQUIRED');
  items.forEach((item, index) => {
    if (!item.title.trim()) add(`items.${index}.title`, 'PART_TITLE_REQUIRED');
    if (item.type === 'text' && !item.body) add(`items.${index}.body`, 'PART_TEXT_REQUIRED');
    if (item.type === 'link' && !isWebAddress(item.url)) add(`items.${index}.url`, 'PART_LINK_REQUIRED');
    if (item.type === 'file' && !item.fileId) add(`items.${index}.fileId`, 'PART_FILE_REQUIRED');
  });
  return problems;
}

/** Keeps only what belongs to the kind of part. */
const cleanItem = (item) => ({
  id: item.id, type: item.type, title: item.title.trim(), body: item.body?.trim() || null,
  ...(item.type === 'link' ? { url: item.url?.trim() || null } : {}),
  ...(item.type === 'file' ? { fileId: item.fileId ?? null } : {}),
});

/**
 * Reading, links and files that an organization prepares. Instructors and Org Admins see the whole shelf;
 * only the author or an Org Admin changes a module. An instructor shares with the classes they teach.
 */
export function createLearningService({ dbGateway, repository, assignmentRepository, fileService, auditWriter, notifications }) {
  const run = (authContext, organizationId, { roles = AUTHORS, isMutation = false }, work) => dbGateway.withTransaction(async (tx) => work(tx, { ...await authorizeOrgMemberInTx({ tx, authContext, organizationId, allowedRoles: roles, isMutation, AppError }), requestId: authContext.requestId ?? null }));
  const audit = (tx, access, actionCode, targetRef, metadata = null) => auditWriter.record({ tx, requestId: access.requestId, actorUserId: access.actorUserId, organizationId: access.organizationId, actionCode, targetType: 'learning_module', targetRef, metadata });
  const mayEdit = (access, row) => access.isOrgAdmin || String(row.createdBy) === access.actorUserId;
  const summary = (access, row) => ({ id: row.publicId, title: row.title, summary: row.summary, skillCode: row.skillCode, status: row.status, revision: Number(row.revision), authorName: row.authorName, updatedAt: row.updatedAt, canEdit: mayEdit(access, row) });

  async function withFiles(tx, row) {
    const files = new Map((await repository.files(tx, row.id)).map((file) => [file.publicId, describeFile(file)]));
    return row.items.map((item) => (item.type === 'file' ? { ...item, file: files.get(item.fileId) ?? null } : item));
  }
  async function details(tx, access, publicId) {
    const row = await repository.find(tx, access.organizationId, publicId);
    if (!row) notFound();
    return { ...summary(access, row), items: await withFiles(tx, row), problems: learningProblems(row), audiences: await repository.audiences(tx, row.id) };
  }
  async function editable(tx, access, moduleId, revision) {
    const row = await repository.find(tx, access.organizationId, checkedId(moduleId), { lock: true });
    if (!row) notFound();
    if (!mayEdit(access, row)) refuse(403, 'AUTHOR_ONLY', 'Only the author or an organization administrator can change this');
    if (row.revision !== revision) refuse(409, 'STALE_REVISION', 'Someone changed this after you opened it');
    return row;
  }
  const checkComplete = (row) => {
    const problems = learningProblems(row);
    if (problems.length) refuse(422, 'LEARNING_INCOMPLETE', 'Complete the material before learners can read it', problems);
  };
  /** "all" is every learner of the organization and belongs to its administrator. */
  async function audienceOf(tx, access, audience) {
    if (audience === 'all') {
      if (!access.isOrgAdmin) refuse(403, 'FORBIDDEN', 'Only an organization administrator can share with everyone');
      return null;
    }
    const cohort = COHORT_ID.test(audience) ? await assignmentRepository.findCohort(tx, access.organizationId, audience) : null;
    if (!cohort || (!access.isOrgAdmin && !await assignmentRepository.teachesCohort(tx, access.organizationId, audience, access.actorUserId))) notFound('Class not found');
    return String(cohort.id);
  }
  const countDone = (items, refs) => items.filter((item) => refs?.has(item.id)).length;
  const groupMarks = (marks, key) => marks.reduce((map, mark) => map.set(String(mark[key]), (map.get(String(mark[key])) ?? new Set()).add(mark.itemRef)), new Map());

  async function readable(tx, access, moduleId) {
    const row = await repository.find(tx, access.organizationId, checkedId(moduleId));
    if (!row || row.status !== 'published' || !await repository.isReader(tx, row.id, access.actorUserId)) notFound();
    return row;
  }
  async function learnerView(tx, access, row) {
    const done = groupMarks(await repository.marks(tx, { moduleId: row.id, userId: access.actorUserId }), 'moduleId').get(String(row.id));
    const items = (await withFiles(tx, row)).map((item) => ({ ...item, done: done?.has(item.id) ?? false }));
    return { id: row.publicId, title: row.title, summary: row.summary, skillCode: row.skillCode, authorName: row.authorName, updatedAt: row.updatedAt, items, itemCount: items.length, doneCount: items.filter((item) => item.done).length };
  }

  return Object.freeze({
    list: ({ authContext, organizationId, query }) => run(authContext, organizationId, {}, async (tx, access) => {
      const { rows, pagination } = await repository.list(tx, access.organizationId, query);
      return { items: rows.map((row) => ({ ...summary(access, row), itemCount: Number(row.itemCount), audienceCount: Number(row.audienceCount) })), pagination };
    }),
    get: ({ authContext, organizationId, moduleId }) => run(authContext, organizationId, {}, (tx, access) => details(tx, access, checkedId(moduleId))),
    create: ({ authContext, organizationId, input }) => run(authContext, organizationId, { isMutation: true }, async (tx, access) => {
      const publicId = randomUUID();
      await repository.insert(tx, { publicId, organizationId: access.organizationId, title: input.title.trim(), userId: access.actorUserId });
      return details(tx, access, publicId);
    }),
    save: ({ authContext, organizationId, moduleId, input }) => run(authContext, organizationId, { isMutation: true }, async (tx, access) => {
      const row = await editable(tx, access, moduleId, input.revision);
      if (input.skillCode && input.skillCode !== row.skillCode && !await repository.skillExists(tx, input.skillCode)) refuse(422, 'VALIDATION_ERROR', 'Unknown skill', [{ field: 'skillCode', issue: 'UNKNOWN_SKILL', message: 'Unknown skill' }]);
      const next = { title: input.title.trim(), summary: input.summary?.trim() || null, skillCode: input.skillCode, items: input.items.map(cleanItem) };
      if (row.status === 'published') checkComplete(next);
      const kept = new Map((await repository.files(tx, row.id)).map((file) => [file.publicId, file]));
      const wanted = new Set(next.items.map((item) => item.fileId).filter(Boolean));
      for (const fileId of wanted) {
        if (kept.has(fileId)) continue;
        const file = await fileService.attach(tx, { fileId, ownerUserId: access.actorUserId, purpose: 'learning_file', field: 'items' });
        if (String(file.organizationId) !== access.organizationId) refuse(422, 'FILE_NOT_USABLE', 'Upload the file again before saving');
        await repository.addFile(tx, row.id, file.id);
      }
      for (const [fileId, file] of kept) {
        if (wanted.has(fileId)) continue;
        await repository.removeFile(tx, row.id, file.id);
        await fileService.markDeleted(tx, file.id);
      }
      await repository.update(tx, row.id, next);
      return details(tx, access, moduleId);
    }),
    setStatus: ({ authContext, organizationId, moduleId, input }) => run(authContext, organizationId, { isMutation: true }, async (tx, access) => {
      const row = await editable(tx, access, moduleId, input.revision);
      if (row.status !== input.status) {
        if (input.status === 'published') checkComplete(row);
        await repository.setStatus(tx, row.id, input.status);
        await audit(tx, access, 'LEARNING_STATUS_CHANGED', moduleId, { from: row.status, to: input.status });
      }
      return details(tx, access, moduleId);
    }),

    /** Any published module of the shelf can be shared, so colleagues can use each other's work. */
    share: ({ authContext, organizationId, moduleId, audience }) => run(authContext, organizationId, { isMutation: true }, async (tx, access) => {
      const row = await repository.find(tx, access.organizationId, checkedId(moduleId), { lock: true });
      if (!row) notFound();
      const cohortId = await audienceOf(tx, access, audience);
      if (row.status !== 'published') refuse(409, 'LEARNING_NOT_PUBLISHED', 'Publish the material before sharing it');
      if (await repository.share(tx, { moduleId: row.id, cohortId, userId: access.actorUserId })) {
        const learners = await repository.learners(tx, access.organizationId, cohortId);
        await notifications.notify(tx, { event: 'LEARNING_SHARED', to: learners.map((learner) => learner.id), actorUserId: access.actorUserId, organizationId: access.organizationId, subjectRef: moduleId, params: { title: row.title, moduleId } });
        await audit(tx, access, 'LEARNING_SHARED', moduleId, { audience, learners: learners.length });
      }
      return details(tx, access, moduleId);
    }),
    unshare: ({ authContext, organizationId, moduleId, audience }) => run(authContext, organizationId, { isMutation: true }, async (tx, access) => {
      const row = await repository.find(tx, access.organizationId, checkedId(moduleId), { lock: true });
      if (!row) notFound();
      const cohortId = await audienceOf(tx, access, audience);
      await repository.unshare(tx, { moduleId: row.id, cohortId });
      await audit(tx, access, 'LEARNING_UNSHARED', moduleId, { audience });
      return details(tx, access, moduleId);
    }),

    /** Instructors see each learner of a class they teach. An Org Admin sees totals, and only for ten learners or more. */
    progress: ({ authContext, organizationId, moduleId, audience }) => run(authContext, organizationId, {}, async (tx, access) => {
      const row = await repository.find(tx, access.organizationId, checkedId(moduleId));
      if (!row) notFound();
      const cohortId = await audienceOf(tx, access, audience);
      if (!(await repository.audiences(tx, row.id)).some((one) => one.cohortId === cohortId)) notFound('This material is not shared with that class');
      const learners = await repository.learners(tx, access.organizationId, cohortId);
      const marks = groupMarks(await repository.marks(tx, { moduleId: row.id }), 'userId');
      const rows = learners.map((learner) => ({ learnerId: learner.publicId, learnerName: learner.displayName, doneCount: countDone(row.items, marks.get(String(learner.id))) }));
      const teaches = cohortId !== null && await assignmentRepository.teachesCohort(tx, access.organizationId, cohortId, access.actorUserId);
      const totalsShown = teaches || rows.length >= MINIMUM_GROUP;
      return {
        itemCount: row.items.length, learnerCount: rows.length, totalsHidden: !totalsShown,
        finishedCount: totalsShown ? rows.filter((one) => row.items.length > 0 && one.doneCount === row.items.length).length : null,
        startedCount: totalsShown ? rows.filter((one) => one.doneCount > 0).length : null,
        learners: teaches ? rows : null,
      };
    }),

    listMine: ({ authContext, organizationId }) => run(authContext, organizationId, { roles: ['learner'] }, async (tx, access) => {
      const rows = await repository.listForLearner(tx, access.organizationId, access.actorUserId);
      const marks = groupMarks(await repository.marks(tx, { userId: access.actorUserId }), 'moduleId');
      return rows.map((row) => ({ id: row.publicId, title: row.title, summary: row.summary, skillCode: row.skillCode, updatedAt: row.updatedAt, itemCount: row.items.length, doneCount: countDone(row.items, marks.get(String(row.id))) }));
    }),
    getMine: ({ authContext, organizationId, moduleId }) => run(authContext, organizationId, { roles: ['learner'] }, async (tx, access) => learnerView(tx, access, await readable(tx, access, moduleId))),
    mark: ({ authContext, organizationId, moduleId, itemId, input }) => run(authContext, organizationId, { roles: ['learner'], isMutation: true }, async (tx, access) => {
      const row = await readable(tx, access, moduleId);
      if (!row.items.some((item) => item.id === itemId)) notFound('Part not found');
      await repository.mark(tx, { moduleId: row.id, userId: access.actorUserId, itemRef: itemId, done: input.done });
      return learnerView(tx, access, row);
    }),

    /** Checked before the bytes are read, so that only authors can send files on behalf of the organization. */
    checkUpload: ({ authContext, organizationId }) => run(authContext, organizationId, { isMutation: true }, async (_tx, access) => ({ organizationId: access.organizationId })),
    async mayOpenFile(tx, { viewerUserId, file }) {
      const owner = await repository.moduleOfFile(tx, file.id);
      if (!owner) return false;
      try {
        const access = await authorizeOrgMemberInTx({ tx, authContext: { userId: viewerUserId }, organizationId: owner.organizationPublicId, allowedRoles: ['learner', ...AUTHORS], AppError });
        return access.roles.some((role) => AUTHORS.includes(role)) || (owner.status === 'published' && await repository.isReader(tx, owner.id, access.actorUserId));
      } catch { return false; }
    },
  });
}
