import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Clock } from 'lucide-react';
import { createOrgAssessmentsApi } from '../../api/assessments.js';
import CanonicalErrorAlert from '../../components/CanonicalErrorAlert.jsx';
import Button from '../../components/ui/button.jsx';
import { Card } from '../../components/ui/card.jsx';
import PageHeader from '../../components/ui/page-header.jsx';
import { SkeletonCardList } from '../../components/ui/skeleton.jsx';
import { useUnsavedWarning } from '../../components/use-unsaved-warning.js';
import { intlLocale, t } from '../../i18n/locale.js';
import AnswerField, { GivenAnswer } from './AnswerField.jsx';
import { ATTEMPT_STATUS, formatClock, formatMoment, formatNumber, isAnswered, pathOf } from './assessment-model.js';
import { ConfirmDialog, Facts, StatusPill } from './parts.jsx';
import { useAction, useLoad } from './use-request.js';

const TYPING_PAUSE_MS = 800;
// A countdown of several days says nothing; until the last day the date is shown instead.
const DAY_SECONDS = 86_400;
const OVER = ['ATTEMPT_ALREADY_SUBMITTED', 'ATTEMPT_TIME_UP'];
const codeOf = (error) => error?.response?.data?.error?.code;

/**
 * Sends answers one after another as they change. Typing waits for a short pause; leaving the page
 * sends what is still waiting. An answer that could not be sent is kept and can be sent again.
 */
function useAutosave(api, attemptId, onOver) {
  const waiting = useRef(new Map());
  const failed = useRef(new Map());
  const chain = useRef(Promise.resolve());
  const [state, setState] = useState({ pending: 0, failed: 0, savedAt: null, error: null });
  const sending = useRef(0);

  const report = useCallback((patch = {}) => setState((current) => ({ ...current, ...patch, pending: waiting.current.size + sending.current, failed: failed.current.size })), []);

  const send = useCallback((itemId) => {
    const entry = waiting.current.get(itemId);
    if (!entry) return chain.current;
    clearTimeout(entry.timer);
    waiting.current.delete(itemId);
    sending.current += 1;
    chain.current = chain.current.then(async () => {
      try {
        const saved = await api.saveAnswer(attemptId, itemId, entry.answer);
        failed.current.delete(itemId);
        sending.current -= 1;
        report({ savedAt: saved.savedAt, ...(failed.current.size === 0 ? { error: null } : {}) });
      } catch (error) {
        sending.current -= 1;
        failed.current.set(itemId, entry.answer);
        report({ error });
        if (OVER.includes(codeOf(error))) onOver();
      }
    });
    report();
    return chain.current;
  }, [api, attemptId, report, onOver]);

  const queue = useCallback((itemId, answer, delay) => {
    clearTimeout(waiting.current.get(itemId)?.timer);
    failed.current.delete(itemId);
    waiting.current.set(itemId, { answer, timer: delay ? setTimeout(() => send(itemId), delay) : null });
    report();
    if (!delay) void send(itemId);
  }, [send, report]);

  /** Sends everything that waits or failed. Resolves to true when the server has it all. */
  const flush = useCallback(async () => {
    for (const [itemId, answer] of failed.current) if (!waiting.current.has(itemId)) waiting.current.set(itemId, { answer, timer: null });
    for (const itemId of [...waiting.current.keys()]) void send(itemId);
    await chain.current;
    return failed.current.size === 0 && waiting.current.size === 0;
  }, [send]);

  const sendRef = useRef(send);
  sendRef.current = send;
  useEffect(() => () => { for (const itemId of [...waiting.current.keys()]) void sendRef.current(itemId); }, []);

  return { ...state, queue, send, flush };
}

/** Seconds left by the server's clock, or null when the work has no time limit. */
function useCountdown(deadlineAt, serverNow) {
  const offset = useMemo(() => new Date(serverNow).getTime() - Date.now(), [serverNow]);
  const read = () => (deadlineAt ? Math.ceil((new Date(deadlineAt).getTime() - Date.now() - offset) / 1000) : null);
  const [left, setLeft] = useState(read);
  useEffect(() => {
    if (!deadlineAt) return undefined;
    setLeft(read());
    const timer = setInterval(() => setLeft(read()), 1000);
    return () => clearInterval(timer);
  }, [deadlineAt, offset]);
  return left;
}

function Taking({ api, attempt, onFinished, onOver }) {
  const [items, setItems] = useState(attempt.items);
  const [confirm, setConfirm] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const action = useAction();
  const save = useAutosave(api, attempt.id, onOver);
  const left = useCountdown(attempt.deadlineAt, attempt.now);
  const answered = items.filter(isAnswered).length;
  useUnsavedWarning(save.pending > 0 || save.failed > 0);

  function answer(item, value, extra) {
    setItems((current) => current.map((entry) => (entry.id !== item.id ? entry : item.type === 'file'
      ? { ...entry, answer: value?.url ? value : null, file: extra?.file ?? null }
      : { ...entry, answer: value })));
    const typed = item.type === 'essay' || item.type === 'short_answer';
    save.queue(item.id, value === '' ? null : value, typed ? TYPING_PAUSE_MS : 0);
  }

  async function submit({ force = false } = {}) {
    const done = await action.run(async () => {
      const allSaved = await save.flush();
      // Time over: hand in what the server has, rather than hold the work back for one answer.
      if (!allSaved && !force) throw new Error('UNSAVED');
      return api.submit(attempt.id);
    });
    setConfirm(false);
    if (done) onFinished(done);
  }

  useEffect(() => {
    if (left !== null && left <= 0 && !timedOut) {
      setTimedOut(true);
      void submit({ force: true });
    }
  }, [left, timedOut]);

  const warning = left !== null && left <= 60;
  const saveText = save.failed > 0 ? t('Có {count} câu chưa lưu được', { count: save.failed })
    : save.pending > 0 ? t('Đang lưu…')
      : save.savedAt ? t('Đã lưu lúc {value}', { value: new Date(save.savedAt).toLocaleTimeString(intlLocale()) }) : t('Câu trả lời tự lưu khi bạn làm');
  const unsavedRefusal = action.error?.message === 'UNSAVED';

  return (
    <>
      <div className="ll-attempt-bar" role="group" aria-label={t('Tiến độ làm bài')}>
        <span className="min-w-0">
          <strong className="tabular-nums">{t('Đã trả lời {done}/{total}', { done: answered, total: items.length })}</strong>
          <span className={`block text-xs ${save.failed > 0 ? 'field-error' : 'text-muted'}`} role="status">{saveText}</span>
        </span>
        {left !== null && left > DAY_SECONDS && <span className="text-sm text-muted">{t('Hạn {value}', { value: formatMoment(attempt.deadlineAt) })}</span>}
        {left !== null && left <= DAY_SECONDS && (
          <span className={`inline-flex items-center gap-1 text-lg font-bold tabular-nums ${warning ? 'field-error' : ''}`} role="timer" aria-label={t('Thời gian còn lại')}>
            <Clock size={18} aria-hidden="true" /> {formatClock(left)}
          </span>
        )}
        <span className="quiz-progress-track w-full" aria-hidden="true"><span style={{ width: `${items.length ? (answered / items.length) * 100 : 0}%` }} /></span>
      </div>
      {warning && left > 0 && <p className="field-error text-sm" role="alert">{t('Còn chưa đến một phút.')}</p>}
      {save.failed > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <CanonicalErrorAlert error={save.error} />
          <Button variant="secondary" onClick={() => void save.flush()}>{t('Lưu lại')}</Button>
        </div>
      )}

      {items.map((item, index) => (
        <Card key={item.id} className="content-card">
          <p className="quiz-number">{t('Câu {number}', { number: index + 1 })} · {t('{points} điểm', { points: formatNumber(item.points) })}</p>
          <h2 id={`question-${item.id}`} className="quiz-prompt mb-3 whitespace-pre-wrap">{item.prompt}</h2>
          {item.rubric && (
            <details className="mb-3 text-sm">
              <summary className="min-h-11 cursor-pointer py-2 font-semibold">{t('Cách chấm câu này')}</summary>
              <ul className="list-disc pl-5">
                {item.rubric.criteria.map((criterion) => <li key={criterion.id}><strong>{criterion.name}</strong>: {criterion.levels.map((level) => `${level.label} (${formatNumber(level.points)})`).join(', ')}</li>)}
              </ul>
            </details>
          )}
          <div onBlur={() => void save.send(item.id)}>
            <AnswerField item={item} labelId={`question-${item.id}`} disabled={timedOut} upload={(file, options) => api.uploadAnswerFile(attempt.id, file, options)} onChange={(value, extra) => answer(item, value, extra)} />
          </div>
        </Card>
      ))}

      <Card className="content-card grid gap-2">
        {timedOut && <p className="text-sm" role="status">{t('Đã hết giờ. Bài đang được nộp.')}</p>}
        {unsavedRefusal ? <p className="field-error text-sm" role="alert">{t('Chưa nộp được vì có câu trả lời chưa lưu. Kiểm tra mạng rồi thử lại.')}</p> : <CanonicalErrorAlert error={action.error} />}
        <div><Button disabled={action.busy} onClick={() => (timedOut ? void submit({ force: true }) : setConfirm(true))}>{action.busy ? t('Đang nộp bài…') : t('Nộp bài')}</Button></div>
      </Card>

      <ConfirmDialog
        open={confirm}
        title={t('Nộp bài?')}
        description={answered < items.length ? t('Còn {count} câu chưa trả lời. Nộp rồi thì không sửa được.', { count: items.length - answered }) : t('Nộp rồi thì không sửa được.')}
        confirmLabel={t('Nộp bài')}
        busy={action.busy}
        onConfirm={() => void submit()}
        onClose={() => setConfirm(false)}
      />
    </>
  );
}

function Result({ attempt }) {
  const returned = attempt.status === 'returned';
  return (
    <>
      <Card className="content-card quiz-result grid gap-3">
        <h2>{returned ? (attempt.passed ? t('Bạn đã đạt') : t('Chưa đạt')) : attempt.status === 'redo_requested' ? t('Người chấm yêu cầu làm lại') : t('Đã nộp, đang chờ chấm')}</h2>
        <Facts items={[
          [t('Nộp lúc'), formatMoment(attempt.submittedAt)],
          attempt.isLate && [t('Đúng hạn'), t('Nộp muộn')],
          returned && [t('Điểm'), `${formatNumber(attempt.points)} (${formatNumber(attempt.scorePct)}%)`],
          attempt.reviewerName && [t('Người chấm'), attempt.reviewerName],
        ]} />
        {attempt.feedback && <p className="whitespace-pre-wrap break-words"><strong>{t('Nhận xét:')}</strong> {attempt.feedback}</p>}
        {attempt.assessedSkill && (
          <p className="text-sm">
            {attempt.assessedSkill.inProfile
              ? t('Kỹ năng {name} trong hồ sơ của bạn đã được ghi là đã đánh giá.', { name: attempt.assessedSkill.name })
              : t('Bài này đánh giá kỹ năng {name}. Hãy thêm kỹ năng vào hồ sơ để kết quả được ghi ở đó.', { name: attempt.assessedSkill.name })}
            {' '}<Link className="ll-inline-action-link" to="/growth/skills">{t('Mở Kỹ năng & minh chứng')}</Link>
          </p>
        )}
        {returned && !attempt.answersShown && <p className="text-sm text-muted">{t('Đáp án đúng chỉ hiện khi đề cho phép và không còn ai nộp được nữa.')}</p>}
      </Card>
      {attempt.items.map((item, index) => (
        <Card key={item.id} className="content-card">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="quiz-number">{t('Câu {number}', { number: index + 1 })}</p>
            {returned && item.earned !== null && item.earned !== undefined && <span className="text-sm font-semibold tabular-nums">{t('{earned}/{total} điểm', { earned: formatNumber(item.earned), total: formatNumber(item.points) })}</span>}
          </div>
          <h2 className="quiz-prompt mb-3 whitespace-pre-wrap">{item.prompt}</h2>
          <GivenAnswer item={item} />
          {item.rubric && item.rubricScores && (
            <ul className="mt-3 list-disc pl-5 text-sm">
              {item.rubric.criteria.map((criterion) => <li key={criterion.id}><strong>{criterion.name}</strong>: {criterion.levels.find((level) => level.id === item.rubricScores[criterion.id])?.label ?? '—'}</li>)}
            </ul>
          )}
          {item.comment && <p className="mt-3 whitespace-pre-wrap break-words rounded-xl bg-subtle p-3 text-sm"><strong>{t('Nhận xét:')}</strong> {item.comment}</p>}
          {item.explanation && <p className="mt-2 whitespace-pre-wrap break-words text-sm text-muted"><strong>{t('Giải thích:')}</strong> {item.explanation}</p>}
        </Card>
      ))}
    </>
  );
}

export default function AttemptPage() {
  const { orgId, assignmentId, attemptId } = useParams();
  const api = useMemo(() => createOrgAssessmentsApi(orgId), [orgId]);
  const detail = useLoad((signal) => api.getAttempt(attemptId, { signal }), [api, attemptId]);
  const base = pathOf(orgId, 'my-assessments');
  const attempt = detail.data?.id === attemptId ? detail.data : null;
  const { reload, setData } = detail;
  const finished = useCallback((next) => { setData(next); window.scrollTo({ top: 0 }); }, [setData]);

  if (!attempt) {
    return (
      <div className="grid gap-5">
        <CanonicalErrorAlert error={detail.error} onRetry={detail.reload} />
        {!detail.error && <SkeletonCardList count={3} />}
      </div>
    );
  }
  return (
    <div className="grid gap-5 ll-enter">
      <PageHeader
        breadcrumbs={[{ label: t('Bài được giao'), to: base }, { label: attempt.assignment.title, to: `${base}/${encodeURIComponent(assignmentId)}` }, { label: t('Lần {number}', { number: attempt.attemptNo }) }]}
        title={attempt.assignment.title}
        actions={<StatusPill status={attempt.status} labels={ATTEMPT_STATUS} />}
      />
      {attempt.status === 'in_progress'
        ? <Taking key={attempt.id} api={api} attempt={attempt} onFinished={finished} onOver={reload} />
        : <Result attempt={attempt} />}
    </div>
  );
}
