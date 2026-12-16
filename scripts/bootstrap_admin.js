const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');
const { execFileSync } = require('child_process');

const PBKDF2_ITERATIONS = 100000;

function normalizeUsername(raw) {
  return String(raw || '').trim().toLowerCase();
}

function validateUsername(username) {
  return /^[a-z0-9._-]{3,32}$/.test(username);
}

async function hashPassword(password) {
  const subtle = crypto.webcrypto.subtle;
  const salt = crypto.randomBytes(16);
  const keyMaterial = await subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derived = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256'
    },
    keyMaterial,
    256
  );
  const saltHex = Buffer.from(salt).toString('hex');
  const hashHex = Buffer.from(derived).toString('hex');
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${saltHex}$${hashHex}`;
}

function sqlString(val) {
  return `'${String(val).replace(/'/g, "''")}'`;
}

function promptLine(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(resolve => {
    rl.question(question, ans => {
      rl.close();
      resolve(ans.trim());
    });
  });
}

function promptHidden(question) {
  return new Promise(resolve => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const onData = (char) => {
      const s = char.toString('utf8');
      if (s === '\n' || s === '\r' || s === '\u0004') {
        process.stdout.write('\n');
      } else {
        process.stdout.write('\x1B[2K\x1B[200D' + question + '*'.repeat(rl.line.length));
      }
    };
    process.stdin.on('data', onData);
    rl.question(question, ans => {
      process.stdin.removeListener('data', onData);
      rl.close();
      resolve(ans);
    });
  });
}

(async () => {
  const isRemote = process.argv.includes('--remote');
  const dbName = process.env.D1_DATABASE_NAME || 'cobe-staff-db';

  let username = normalizeUsername(process.env.ADMIN_BOOTSTRAP_USERNAME);
  if (!username) {
    username = normalizeUsername(await promptLine('Ten dang nhap Admin (vd: admin_cobe): '));
  }
  if (!validateUsername(username)) {
    console.error('Ten dang nhap khong hop le (3-32 ky tu: a-z, 0-9, ., _, -).');
    process.exit(1);
  }

  let displayName = String(process.env.ADMIN_BOOTSTRAP_DISPLAY_NAME || '').trim();
  if (!displayName) {
    displayName = (await promptLine('Ten hien thi Admin (vd: Quan tri Cobe): ')).trim();
  }
  if (!displayName || displayName.length > 64) {
    console.error('Ten hien thi khong hop le (1-64 ky tu).');
    process.exit(1);
  }

  let password = process.env.ADMIN_BOOTSTRAP_PASSWORD || '';
  if (!password) {
    password = await promptHidden('Mat khau Admin (>= 6 ky tu): ');
    const confirm = await promptHidden('Nhap lai mat khau Admin: ');
    if (password !== confirm) {
      console.error('Mat khau xac nhan khong khop.');
      process.exit(1);
    }
  }
  if (password.length < 6 || password.length > 128) {
    console.error('Mat khau phai tu 6 den 128 ky tu.');
    process.exit(1);
  }

  const passwordHash = await hashPassword(password);
  const nowIso = new Date().toISOString();
  const userId = crypto.randomUUID();
  const auditId = crypto.randomUUID();

  const sql = `
INSERT INTO staff_users (
  id, username, display_name, password_hash, role, status,
  must_change_password, token_version, created_at, updated_at, created_by
) VALUES (
  ${sqlString(userId)},
  ${sqlString(username)},
  ${sqlString(displayName)},
  ${sqlString(passwordHash)},
  'admin',
  'active',
  0,
  1,
  ${sqlString(nowIso)},
  ${sqlString(nowIso)},
  'bootstrap_cli'
);

INSERT INTO staff_audit_logs (
  id, actor_id, actor_username, target_user_id, target_username, action, details, created_at
) VALUES (
  ${sqlString(auditId)},
  'bootstrap_cli',
  'bootstrap_cli',
  ${sqlString(userId)},
  ${sqlString(username)},
  'bootstrap_admin',
  '{"role":"admin"}',
  ${sqlString(nowIso)}
);
`.trim();

  const tmpFile = path.join(os.tmpdir(), `cobe-bootstrap-${crypto.randomUUID()}.sql`);
  fs.writeFileSync(tmpFile, sql, { encoding: 'utf8', mode: 0o600 });

  try {
    const args = ['wrangler', 'd1', 'execute', dbName, isRemote ? '--remote' : '--local', '--file', tmpFile];
    console.log(`Dang tao tai khoan Admin "${username}" vao D1 (${isRemote ? 'REMOTE' : 'LOCAL'})...`);
    execFileSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', args, {
      stdio: 'inherit',
      shell: process.platform === 'win32'
    });
    console.log(`Hoan tat! Da tao tai khoan Admin "${username}" (id: ${userId}).`);
  } finally {
    try { fs.unlinkSync(tmpFile); } catch (e) {}
  }
})().catch(err => {
  console.error('Loi bootstrap admin:', err.message);
  process.exit(1);
});
