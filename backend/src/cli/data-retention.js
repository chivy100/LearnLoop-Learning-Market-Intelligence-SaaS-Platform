import { stdout, stderr } from 'node:process';
import { parseEnv } from '../config/env.js';
import { createDbGateway } from '../db/gateway.js';
import { applyRetention, planRetention, RETENTION } from '../modules/organization/data-retention.js';
import { createAuditWriter } from '../modules/trust-governance/audit-writer.js';

/**
 * Shows what is past its retention period. Erasing needs --apply, the name of the database and who runs it:
 *   node src/cli/data-retention.js --apply --confirm-database learnloop_prod --operator "Name"
 */
function option(name) {
  const at = process.argv.indexOf(name);
  return at === -1 ? null : process.argv[at + 1] ?? null;
}

async function main() {
  const config = parseEnv(process.env);
  const dbGateway = createDbGateway({ config });
  try {
    const plan = await dbGateway.withConnection(planRetention);
    stdout.write(`Organizations closed for more than ${RETENTION.closedOrganizationDays} days: ${plan.organizations.length}\n`);
    for (const organization of plan.organizations) stdout.write(`  ${organization.publicId}  ${organization.name}\n`);
    stdout.write(`Finished work older than ${RETENTION.attemptMonths} months: ${plan.attempts}\n`);
    if (!process.argv.includes('--apply')) {
      stdout.write('Nothing was changed. Take a backup first, then add --apply to erase; this cannot be undone.\n');
      return;
    }
    const [[{ name }]] = await dbGateway.withConnection((tx) => tx.execute('SELECT DATABASE() AS name'));
    const operator = option('--operator')?.trim() ?? '';
    if (option('--confirm-database') !== name || operator.length < 3) throw new Error(`Add --confirm-database ${name} and --operator "your name"`);
    const done = await applyRetention({ dbGateway, auditWriter: createAuditWriter(), operatorRef: operator });
    stdout.write(`Erased: ${done.organizations} organizations, ${done.attempts} pieces of work. Files go with the next hourly clean-up.\n`);
  } finally {
    await dbGateway.close();
  }
}

main().catch((error) => { stderr.write(`Stopped: ${error.message}\n`); process.exitCode = 1; });
