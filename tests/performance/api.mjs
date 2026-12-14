import { writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import mongoose from 'mongoose';
import {
  AUTH_SESSION_FIXTURES,
  USER_FIXTURES,
  DEFAULT_JWT_SECRET,
  createFixtureJwt,
} from '../fixtures/auth-fixtures.js';

const instance = process.env.INSTANCE;
if (!['api1', 'api2'].includes(instance))
  throw Error('Invalid benchmark instance');
Object.assign(process.env, {
  NODE_ENV: 'test',
  APP_ORIGIN: 'http://localhost:3000',
  JWT_SECRET: DEFAULT_JWT_SECRET,
  MONGODB_URI: 'mongodb://mongo:27017/?replicaSet=rs0&directConnection=true',
  MONGODB_DB_NAME: 'chiikaiwa_bench_test',
});
const { default: app } = await import('../../server/app.js');
const { connectDatabase } =
  await import('../../server/persistence/database.js');
const db = await connectDatabase();
if (instance === 'api1') {
  const accounts = [];
  for (let i = 1; i <= 50; i++) {
    const email = 'bench' + i + '@example.test';
    const userId = new mongoose.Types.ObjectId(
      i.toString(16).padStart(24, '0'),
    );
    const sid = new mongoose.Types.ObjectId(
      (100 + i).toString(16).padStart(24, '0'),
    );
    await db
      .collection('users')
      .replaceOne(
        { _id: userId },
        { ...USER_FIXTURES.learnerA, _id: userId, email, emailKey: email },
        { upsert: true },
      );
    await db
      .collection('auth_sessions')
      .replaceOne(
        { _id: sid },
        { ...AUTH_SESSION_FIXTURES.learnerA, _id: sid, userId },
        { upsert: true },
      );
    accounts.push({
      email,
      token: createFixtureJwt({ sub: String(userId), sid: String(sid) }),
    });
  }
  await writeFile('/accounts/users.json', JSON.stringify(accounts));
}
createServer((req, res) => {
  res.setHeader('X-Bench-Instance', instance);
  app(req, res);
}).listen(3000);
