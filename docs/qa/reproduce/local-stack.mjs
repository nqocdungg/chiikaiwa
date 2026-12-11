import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const root = resolve(process.argv[2] ?? process.cwd());
const output = resolve(process.argv[3] ?? '.cache/qa007');
await mkdir(output, { recursive: true });
const runId = randomUUID();
const build = execFileSync(
  'git',
  ['-c', 'safe.directory=*', 'rev-parse', 'HEAD'],
  { cwd: root, encoding: 'utf8' },
).trim();
// This evidence is for the archived application source at c604fbc.
execFileSync(
  'git',
  [
    '-c',
    'safe.directory=*',
    'diff',
    '--exit-code',
    'c604fbc',
    '--',
    'client/src',
    'server',
    'package.json',
    'package-lock.json',
  ],
  { cwd: root },
);
const require = createRequire(`${root}/package.json`);
const load = (path) => import(pathToFileURL(`${root}/${path}`).href);
const { MongoMemoryReplSet } = require('mongodb-memory-server-core');
const replica = await MongoMemoryReplSet.create({
  binary: { version: '8.2.7' },
  replSet: { count: 1, storageEngine: 'wiredTiger' },
});
process.env.NODE_ENV = 'development';
// Keep Vite alive when the runner is executed with piped stdin.
process.env.CI = 'true';
process.env.MONGODB_URI = replica.getUri();
process.env.MONGODB_DB_NAME = 'chiikaiwa_qa007_test';
process.env.APP_ORIGIN = 'http://127.0.0.1:5189';
process.env.PORT = '3019';
const { connectDatabase, disconnectDatabase } = await load(
  'server/persistence/database.js',
);
const db = await connectDatabase();
const { up: indexes } = await load(
  'server/persistence/migrations/20261103000100-add-design-indexes.js',
);
const { up: scheduler } = await load(
  'server/persistence/migrations/20261115000100-register-fsrs-six-config.js',
);
await indexes(db);
await scheduler(db);
const { up: lifetime } = await load(
  'server/persistence/migrations/20261124000100-ensure-lifetime-statistics.js',
);
await lifetime(db);
await db.collection('_qa007_run').insertOne({ _id: runId, build });
const { hashPassword } = await load('server/modules/identity/crypto.js');
const {
  Types: { ObjectId },
} = require('mongoose');
const passwordHash = await hashPassword('Qa007TestPass2026!');
const users = [];
for (const [name, role] of [
  ['learner', 'learner'],
  ['partner', 'learner'],
  ['admin', 'admin'],
]) {
  const user = {
    _id: new ObjectId(),
    email: `${name}@qa007.example.test`,
    emailKey: `${name}@qa007.example.test`,
    passwordHash,
    role,
    status: 'active',
    displayName: `QA007 ${name}`,
    avatarKey: 'chiikawa',
    authVersion: 0,
    version: 0,
    profile: { level: 'N5', interests: [], nativeLanguageCode: 'vi' },
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  await db.collection('users').insertOne(user);
  await db
    .collection('actor_states')
    .insertOne({ _id: `user:${user._id}`, mode: 'idle', version: 0 });
  users.push({ name, id: String(user._id), email: user.email });
}
await db
  .collection('statistics')
  .updateOne(
    { _id: 'lifetime' },
    { $set: { registeredAccounts: users.length } },
  );
const { seedContentDataset } = await load(
  'server/persistence/seed/seed-content.js',
);
const { sampleDataset } = await load(
  'server/persistence/seed/sample-content.js',
);
const seed = await seedContentDataset(db, sampleDataset, {
  adminId: new ObjectId(users[2].id),
  datasetName: 'qa007-sample',
});
if (!seed.success) throw new Error(JSON.stringify(seed.errors));
const { createApp } = await load('server/app.js');
const http = createApp().listen(3019, '127.0.0.1');
const { createServer } = await load('node_modules/vite/dist/node/index.js');
const vite = await createServer({
  root: `${root}/client`,
  configFile: `${root}/client/vite.config.js`,
  cacheDir: join(output, 'vite-cache'),
  server: { host: '127.0.0.1', port: 5189, strictPort: true },
});
await vite.listen();
await writeFile(
  join(output, 'stack-state.json'),
  JSON.stringify(
    {
      runId,
      build,
      apiOrigin: 'http://127.0.0.1:3019',
      uri: replica.getUri(),
      database: db.databaseName,
      users,
      origin: process.env.APP_ORIGIN,
      topicVersionId: sampleDataset.decks[0].versionId,
      knowledgeId: sampleDataset.knowledges[0].contentId,
      knowledgeVersionId: sampleDataset.knowledges[0].versionId,
      root,
    },
    null,
    2,
  ),
);
console.info(
  'QA007_READY http://127.0.0.1:5189; disposable local replica set; three test accounts; sample content',
);
async function stop() {
  await vite.close();
  await new Promise((resolve) => http.close(resolve));
  await disconnectDatabase();
  await replica.stop();
  process.exit(process.exitCode ?? 0);
}
process.stdin.setEncoding('utf8');
process.stdin.on('data', (data) => {
  if (data.trim() === 'stop') void stop();
});
process.once('SIGINT', stop);
process.once('SIGTERM', stop);

if (process.argv.includes('--http')) {
  const originalArgs = process.argv;
  process.argv = [process.execPath, 'http-qa.mjs', output];
  try {
    await import(new URL('./http-qa.mjs', import.meta.url));
  } finally {
    process.argv = originalArgs;
    await stop();
  }
}
