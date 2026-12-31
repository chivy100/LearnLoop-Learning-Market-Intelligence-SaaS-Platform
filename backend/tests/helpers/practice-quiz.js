/** The practice quiz the skill-check tests answer: three questions, right answers a, b, c. */
export const PRACTICE_ID = '5ca1ab1e-0032-4000-8000-000000000001';
const item = (id, correct) => ({ id, type: 'single', prompt: `Question ${id}`, points: 1, options: ['a', 'b', 'c'].map((option) => ({ id: option, text: `Option ${option}` })), correct: [correct], explanation: `Study ${id}` });
const quiz = { publicId: PRACTICE_ID, status: 'published', versionNo: 1, title: 'Node.js Backend Fundamentals', skillCode: 'nodejs-backend', content: { instructions: null, passPct: 70, timeLimitMinutes: null, showAnswers: true, items: [item('node-q1', 'a'), item('node-q2', 'b'), item('node-q3', 'c')] } };

/** Answers the query for the newest published practice quiz; undefined for any other statement. */
export function practiceQuizRows(sql, [key] = []) {
  if (!sql.includes('FROM assessments a JOIN assessment_versions v')) return undefined;
  return [[PRACTICE_ID, 'nodejs-backend'].includes(key) ? [quiz] : [], []];
}
