import { MongoClient } from 'mongodb';
import { buildApp, ensureIndexes } from './app.js';
import { loadConfig, loadDotEnvIfPresent } from './config.js';

async function main(): Promise<void> {
  loadDotEnvIfPresent();
  const config = loadConfig();

  const client = new MongoClient(config.mongodbUri, { serverSelectionTimeoutMS: 5000 });
  try {
    await client.connect();
  } catch (error) {
    console.error(
      `Could not connect to MongoDB at ${config.mongodbUri}. Is it running? (see README)\n`,
      error,
    );
    process.exit(1);
  }
  const db = client.db(config.mongodbDb);
  await ensureIndexes(db);

  const app = await buildApp({ config, db });

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'shutting down');
    await app.close();
    await client.close();
    process.exit(0);
  };
  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));

  await app.listen({ port: config.port, host: config.host });
  app.log.info(`Swagger UI: http://localhost:${config.port}/docs`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
