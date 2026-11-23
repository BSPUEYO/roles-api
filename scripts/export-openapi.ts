/**
 * Writes the OpenAPI document to docs/openapi.json without a database connection
 * (MongoClient only connects on the first operation, which never happens here).
 *
 *   npm run openapi:export
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { MongoClient } from 'mongodb';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';

async function main(): Promise<void> {
  const config = loadConfig({});
  const client = new MongoClient(config.mongodbUri);
  const app = await buildApp({ config, db: client.db(config.mongodbDb), logger: false });
  await app.ready();
  const spec = app.swagger();
  mkdirSync('docs', { recursive: true });
  writeFileSync('docs/openapi.json', `${JSON.stringify(spec, null, 2)}\n`);
  await app.close();
  await client.close();
  console.log('OpenAPI written to docs/openapi.json');
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
