const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

function sqlString(val) {
  return `'${String(val).replace(/'/g, "''")}'`;
}

function sha256Hex(str) {
  return crypto.createHash('sha256').update(String(str)).digest('hex');
}

function runD1Sql(dbName, isRemote, sql) {
  const tmpFile = path.join(os.tmpdir(), `cobe-worker-${crypto.randomUUID()}.sql`);
  fs.writeFileSync(tmpFile, sql, { encoding: 'utf8', mode: 0o600 });
  try {
    const args = ['wrangler', 'd1', 'execute', dbName, isRemote ? '--remote' : '--local', '--file', tmpFile];
    execFileSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', args, {
      stdio: 'inherit',
      shell: process.platform === 'win32'
    });
  } finally {
    try { fs.unlinkSync(tmpFile); } catch (e) {}
  }
}

function usage() {
  console.log('Su dung:');
  console.log('  node scripts/manage_worker.js create <workerId> <name> [--remote]');
  console.log('  node scripts/manage_worker.js rotate <workerId> [--remote]');
  console.log('  node scripts/manage_worker.js revoke <workerId> [--remote]');
}

const args = process.argv.slice(2).filter(a => a !== '--remote');
const isRemote = process.argv.includes('--remote');
const dbName = process.env.D1_DATABASE_NAME || 'cobe-staff-db';
const cmd = args[0];
const workerId = String(args[1] || '').trim();

if (!cmd || !workerId || !/^[a-z0-9_-]{3,40}$/i.test(workerId)) {
  usage();
  process.exit(1);
}

const nowIso = new Date().toISOString();

if (cmd === 'create') {
  const name = String(args[2] || workerId).trim().slice(0, 64);
  const rawToken = `cobe_wrk_${crypto.randomBytes(24).toString('hex')}`;
  const tokenHash = sha256Hex(rawToken);
  const sql = `
INSERT INTO reconciliation_workers (id, name, token_hash, status, created_at, created_by)
VALUES (${sqlString(workerId)}, ${sqlString(name)}, ${sqlString(tokenHash)}, 'active', ${sqlString(nowIso)}, 'cli_manage_worker');
`.trim();
  runD1Sql(dbName, isRemote, sql);
  console.log(`Da tao worker "${workerId}" (${isRemote ? 'REMOTE' : 'LOCAL'}).`);
  console.log(`WORKER_TOKEN (luu vao data/sync-config.json -> workerToken hoac bien moi truong RECONCILIATION_WORKER_TOKEN):`);
  console.log(rawToken);
} else if (cmd === 'rotate') {
  const rawToken = `cobe_wrk_${crypto.randomBytes(24).toString('hex')}`;
  const tokenHash = sha256Hex(rawToken);
  const sql = `
UPDATE reconciliation_workers
SET token_hash = ${sqlString(tokenHash)}, status = 'active', revoked_at = NULL
WHERE id = ${sqlString(workerId)};
`.trim();
  runD1Sql(dbName, isRemote, sql);
  console.log(`Da xoay vong token cho worker "${workerId}" (${isRemote ? 'REMOTE' : 'LOCAL'}).`);
  console.log(`NEW_WORKER_TOKEN:`);
  console.log(rawToken);
} else if (cmd === 'revoke') {
  const sql = `
UPDATE reconciliation_workers
SET status = 'revoked', revoked_at = ${sqlString(nowIso)}
WHERE id = ${sqlString(workerId)};
`.trim();
  runD1Sql(dbName, isRemote, sql);
  console.log(`Da thu hoi worker "${workerId}" (${isRemote ? 'REMOTE' : 'LOCAL'}).`);
} else {
  usage();
  process.exit(1);
}
