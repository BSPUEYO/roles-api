/**
 * Demo seed: inserts sample places through the same service used by the API, so every
 * RN-01/RN-03 validation applies. Re-running is safe: duplicates are skipped (409).
 *
 *   npm run seed            # insert sample places
 *   npm run seed -- --reset # delete all places first
 */
import { MongoClient } from 'mongodb';
import { ensureIndexes } from '../src/app.js';
import { loadConfig, loadDotEnvIfPresent } from '../src/config.js';
import { PlacesRepository } from '../src/places/repository.js';
import { createPlaceBodySchema, type CreatePlaceInput } from '../src/places/schemas.js';
import { PlacesService } from '../src/places/service.js';
import { systemClock } from '../src/shared/clock.js';
import { AppError } from '../src/shared/errors.js';

const SAMPLE_PLACES: unknown[] = [
  {
    name: 'Parque Ibirapuera',
    category: 'park',
    environment: 'urban',
    location: { lat: -23.5874, lon: -46.6576 },
    description: 'Maior parque urbano de São Paulo, com lagos, museus e pistas de corrida.',
  },
  {
    name: 'Jardim Botânico de São Paulo',
    category: 'botanical_garden',
    environment: 'urban',
    location: { lat: -23.6411, lon: -46.6206 },
    description: 'Jardim com estufas históricas, lago das ninfeias e trilha na mata atlântica.',
  },
  {
    name: 'Pico do Jaraguá',
    category: 'peak',
    environment: 'nature',
    location: { lat: -23.4567, lon: -46.7663 },
    description: 'Ponto mais alto da cidade de São Paulo, com vista panorâmica.',
  },
  {
    name: 'Trilha da Pedra Grande',
    category: 'trail',
    environment: 'nature',
    location: { lat: -23.4372, lon: -46.6069 },
    description: 'Trilha no Parque Estadual da Cantareira até um mirante de granito.',
  },
  {
    name: 'Cachoeira dos Frades',
    category: 'waterfall',
    environment: 'nature',
    location: { lat: -22.9411, lon: -43.2879 },
    description: 'Cachoeira no Maciço da Tijuca, acesso por trilha curta e sombreada.',
  },
  {
    name: 'Mirante Dona Marta',
    category: 'viewpoint',
    environment: 'urban',
    location: { lat: -22.9467, lon: -43.1953 },
    description: 'Mirante com vista para o Pão de Açúcar, a Baía de Guanabara e o Cristo.',
  },
  {
    name: 'Praia do Sono',
    category: 'beach',
    environment: 'nature',
    location: { lat: -23.3369, lon: -44.6242 },
    description: 'Praia selvagem em Paraty, acessível por trilha ou barco.',
  },
  {
    name: 'Lagoa da Conceição',
    category: 'lake',
    environment: 'urban',
    location: { lat: -27.5975, lon: -48.4721 },
    description: 'Lagoa em Florianópolis cercada por dunas, restaurantes e trilhas.',
  },
  {
    name: 'Reserva Biológica de Poço das Antas',
    category: 'nature_reserve',
    environment: 'nature',
    location: { lat: -22.5517, lon: -42.2833 },
    description: 'Reserva de mata atlântica, refúgio do mico-leão-dourado.',
  },
  {
    name: 'Camping Vale do Pati',
    category: 'camp_site',
    environment: 'nature',
    location: { lat: -12.8456, lon: -41.4117 },
    description: 'Área de camping na Chapada Diamantina, base para travessias.',
  },
];

async function main(): Promise<void> {
  loadDotEnvIfPresent();
  const config = loadConfig();
  const client = new MongoClient(config.mongodbUri, { serverSelectionTimeoutMS: 5000 });
  await client.connect();
  try {
    const db = client.db(config.mongodbDb);
    await ensureIndexes(db);
    if (process.argv.includes('--reset')) {
      const { deletedCount } = await db.collection('places').deleteMany({});
      console.log(`Removed ${deletedCount} existing place(s).`);
    }
    const service = new PlacesService(new PlacesRepository(db), {
      duplicateRadiusMeters: config.duplicateRadiusMeters,
      editLimitTimeZone: config.editLimitTimeZone,
      clock: systemClock,
    });

    let created = 0;
    for (const raw of SAMPLE_PLACES) {
      const input: CreatePlaceInput = createPlaceBodySchema.parse(raw);
      try {
        const place = await service.create(input);
        created++;
        console.log(`+ ${place.name} (${place.id})`);
      } catch (error) {
        if (error instanceof AppError && error.code === 'DUPLICATE_PLACE') {
          console.log(`= ${input.name} already exists, skipped`);
          continue;
        }
        throw error;
      }
    }
    console.log(`Seed finished: ${created} place(s) created in database "${config.mongodbDb}".`);
  } finally {
    await client.close();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
