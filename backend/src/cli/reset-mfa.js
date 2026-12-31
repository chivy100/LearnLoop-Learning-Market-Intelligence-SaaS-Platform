import { createInterface } from 'node:readline/promises';
import { stdin, stdout, stderr } from 'node:process';
import { pathToFileURL } from 'node:url';
import { parseEnv } from '../config/env.js';
import { createDbGateway } from '../db/gateway.js';
import { removeSecondStep } from '../modules/identity/mfa/mfa.service.js';
import { createAuditWriter } from '../modules/trust-governance/audit-writer.js';

/**
 * Turns two-step sign-in off for an account with a platform role whose owner lost their device and
 * recovery codes. Run on the server by an operator who has checked that person's identity another way.
 */
export const RESET_CONFIRMATION = 'RESET_SECOND_STEP';

export async function resetSecondStepAsOperator(tx, { auditWriter, email, operatorRef }) {
  const [[user]] = await tx.execute('SELECT id, public_id AS publicId FROM users WHERE email_normalized = ? LIMIT 1 FOR UPDATE', [email.trim().toLowerCase()]);
  if (!user || !await removeSecondStep(tx, { userId: user.id })) return false;
  await tx.execute("UPDATE auth_sessions SET status = 'revoked', revoked_at = UTC_TIMESTAMP(3), revoke_reason = 'second_step_reset' WHERE user_id = ? AND status IN ('active', 'rotated')", [user.id]);
  await auditWriter.record({ tx, actorUserId: null, actionCode: 'CLI_ACCOUNT_MFA_RESET', targetType: 'user', targetRef: user.publicId, outcome: 'success', reasonText: operatorRef.slice(0, 200), metadata: {} });
  return true;
}

async function main() {
  if (!stdin.isTTY) throw new Error('An interactive terminal is required');
  const readline = createInterface({ input: stdin, output: stdout });
  const dbGateway = createDbGateway({ config: parseEnv(process.env) });
  try {
    const email = await readline.question('Email of the account: ');
    const operator = (await readline.question('Your name: ')).trim();
    const evidence = (await readline.question('Where the identity check is recorded: ')).trim();
    const confirmation = await readline.question(`Type ${RESET_CONFIRMATION} to continue: `);
    if (operator.length < 3 || evidence.length < 3 || confirmation.trim() !== RESET_CONFIRMATION) throw new Error('Name, record and confirmation are required');
    const done = await dbGateway.withTransaction((tx) => resetSecondStepAsOperator(tx, { auditWriter: createAuditWriter(), email, operatorRef: `${operator} | ${evidence}` }));
    stdout.write(done ? 'Two-step sign-in is off and every session of the account has ended.\n' : 'Nothing was changed: no such account, or two-step sign-in is not on.\n');
  } finally {
    readline.close();
    await dbGateway.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => { stderr.write(`Stopped: ${error.message}\n`); process.exitCode = 1; });
}
