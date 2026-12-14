import app from './app.js';
import { readEnv } from './config/env.js';
import { disconnectDatabase } from './persistence/database.js';

const config = readEnv();
const host = process.env.DEV_API_HOST ?? '127.0.0.1';
const server = app.listen(config.port, host, () => {
  console.info(`API listening at http://${host}:${config.port}`);
});

async function shutdown() {
  server.close(async () => {
    await disconnectDatabase();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
