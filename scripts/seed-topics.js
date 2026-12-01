import { readFile, realpath, writeFile } from 'node:fs/promises';
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import {
  connectDatabase,
  disconnectDatabase,
  withTransaction,
} from '../server/persistence/database.js';
import {
  isProtectedDatabase,
  seedTestAccountFixtures,
} from '../server/persistence/seed/seed-content.js';
import {
  applyTopicSeedV3,
  assertAtlasDevTopicSeedDatabase,
  assertLocalTopicSeedDatabase,
  inspectTopicSeedV3,
  SeedMigrationError,
} from '../server/persistence/seed/topic-content-v3.js';

const { EJSON } = mongoose.mongo.BSON;
const usage =
  'npm run db:seed -- [<database>] [--backup <path> | --apply-demo --backup <path> | --apply-atlas-dev --backup <path> | --fixtures-only]';

class SeedUsageError extends Error {}

/** @param {string} path */
async function resolveBackupPath(path) {
  const repository = await realpath(
    fileURLToPath(new URL('..', import.meta.url)),
  );
  const requestedFile = resolve(path);
  const parent = await realpath(dirname(requestedFile));
  const file = join(parent, basename(requestedFile));
  const toParent = relative(repository, parent);
  if (
    toParent !== '..' &&
    !toParent.startsWith('..' + sep) &&
    !isAbsolute(toParent)
  ) {
    throw new SeedUsageError('Đường dẫn backup phải nằm ngoài repository.');
  }
  return file;
}

/** @param {string} path @param {unknown} snapshot */
async function saveBackup(path, snapshot) {
  const file = await resolveBackupPath(path);
  const body = EJSON.stringify(snapshot, { relaxed: false });
  await writeFile(file, body, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
  const saved = await readFile(file, 'utf8');
  if (
    saved !== body ||
    EJSON.stringify(EJSON.parse(saved, { relaxed: false }), {
      relaxed: false,
    }) !== body
  ) {
    throw new SeedUsageError('Không xác minh được bản backup BSON.');
  }
  return file;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) {
    console.info(usage);
    return;
  }
  const explicitName = args[0]?.startsWith('-') ? undefined : args.shift();
  const name = explicitName ?? process.env.MONGODB_DB_NAME;
  const fixtures = args.length === 1 && args[0] === '--fixtures-only';
  const atlasDev = args[0] === '--apply-atlas-dev';
  const apply =
    args.length === 3 &&
    (args[0] === '--apply-demo' || atlasDev) &&
    args[1] === '--backup' &&
    Boolean(args[2]);
  const backupOnly =
    args.length === 2 && args[0] === '--backup' && Boolean(args[1]);
  if (args.length && !fixtures && !apply && !backupOnly)
    throw new SeedUsageError(usage);
  if (
    !name ||
    name !== process.env.MONGODB_DB_NAME ||
    (apply && !explicitName)
  ) {
    throw new SeedUsageError(
      'Database phải trùng MONGODB_DB_NAME và được ghi rõ khi apply.',
    );
  }
  if (
    isProtectedDatabase(name) &&
    (fixtures || apply || backupOnly || !explicitName)
  ) {
    throw new SeedUsageError(
      'Database ngoài dev/demo/test chỉ hỗ trợ dry-run với tên database ghi rõ.',
    );
  }

  const db = await connectDatabase();
  if (db.databaseName !== name)
    throw new SeedUsageError('Database được kết nối khác database đã yêu cầu.');
  const atlasBackup =
    backupOnly && process.env.MONGODB_URI?.startsWith('mongodb+srv://');
  const deployment =
    (apply && atlasDev) || atlasBackup
      ? await assertAtlasDevTopicSeedDatabase(db)
      : undefined;
  if (!deployment && (fixtures || apply || backupOnly)) {
    await assertLocalTopicSeedDatabase(db);
  }
  if (fixtures) {
    console.info(
      await seedTestAccountFixtures(db, {
        adminPassword: process.env.SEED_ADMIN_PASSWORD,
      }),
    );
    return;
  }

  const hello = await db.command({ hello: 1 });
  const plan = await withTransaction((session) =>
    inspectTopicSeedV3(db, session),
  );
  console.info(
    JSON.stringify({
      mode: 'dry-run',
      target: {
        configuredNodeEnv: process.env.NODE_ENV ?? 'development',
        topology: hello.setName
          ? 'replicaSet'
          : hello.msg === 'isdbgrid'
            ? 'sharded'
            : 'standalone',
      },
      ...plan.summary,
      records: plan.actions,
    }),
  );
  const backupSnapshot = deployment
    ? { ...plan.snapshot, deployment }
    : plan.snapshot;
  if (backupOnly) {
    const backup = await saveBackup(args[1], backupSnapshot);
    console.info(JSON.stringify({ backup }));
  }
  if (apply) {
    if (!plan.summary.hasActiveAdmin || plan.summary.actions.conflict) {
      throw new SeedUsageError(
        'Dry-run phát hiện xung đột hoặc thiếu Admin hoạt động.',
      );
    }
    let backup;
    if (atlasDev) {
      backup = await resolveBackupPath(args[2]);
      const expected = EJSON.stringify(backupSnapshot, { relaxed: false });
      if ((await readFile(backup, 'utf8')) !== expected) {
        throw new SeedUsageError(
          'Cụm Atlas hoặc dữ liệu khác với backup. Hãy kiểm tra môi trường và tạo lại backup.',
        );
      }
    } else {
      backup = await saveBackup(args[2], plan.snapshot);
    }
    console.info(JSON.stringify({ backup }));
    const after = await applyTopicSeedV3(db, plan, { atlasDev });
    console.info(JSON.stringify({ mode: 'applied', ...after }));
  }
}

try {
  await main();
} catch (error) {
  const err = /** @type {{ name?: string, code?: string | number }} */ (error);
  console.error(
    '[seed:topics]',
    error instanceof SeedUsageError || error instanceof SeedMigrationError
      ? error.message
      : { error: err.name, code: err.code },
  );
  process.exitCode = 1;
} finally {
  await disconnectDatabase();
}
