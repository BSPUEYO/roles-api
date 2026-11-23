import { ObjectId, type Collection, type Db, type Filter } from 'mongodb';
import type { Category, Environment } from './categories.js';

export const PLACES_COLLECTION = 'places';

export interface GeoPoint {
  type: 'Point';
  /** GeoJSON order: [longitude, latitude]. */
  coordinates: [number, number];
}

export interface PlaceDocument {
  _id: ObjectId;
  name: string;
  /** Output of `normalizeName(name)`, kept for auditability of RN-03. */
  nameNormalized: string;
  category: Category;
  environment: Environment;
  location: GeoPoint;
  description: string;
  createdAt: Date;
  updatedAt: Date;
  /** RN-05: instant of the last successful edit (null until the first edit). */
  lastEditedAt: Date | null;
  /** RN-05: calendar day (YYYY-MM-DD, in EDIT_LIMIT_TIMEZONE) of the last edit. */
  lastEditDay: string | null;
}

export type NewPlaceDocument = Omit<PlaceDocument, '_id'>;

export type PlaceChanges = Partial<
  Pick<
    PlaceDocument,
    'name' | 'nameNormalized' | 'category' | 'environment' | 'location' | 'description'
  >
>;

export interface NearbyPlace {
  place: PlaceDocument;
  distanceMeters: number;
}

export function toGeoPoint(lat: number, lon: number): GeoPoint {
  return { type: 'Point', coordinates: [lon, lat] };
}

export function parseObjectId(id: string): ObjectId | null {
  return /^[0-9a-fA-F]{24}$/.test(id) ? new ObjectId(id) : null;
}

export class PlacesRepository {
  private readonly collection: Collection<PlaceDocument>;

  constructor(db: Db) {
    this.collection = db.collection<PlaceDocument>(PLACES_COLLECTION);
  }

  async ensureIndexes(): Promise<void> {
    await this.collection.createIndexes([
      // RN-01/RN-03: geospatial index required by $geoNear.
      { key: { location: '2dsphere' }, name: 'location_2dsphere' },
      // RN-02: listing with optional filters, deterministic order.
      { key: { category: 1, createdAt: -1, _id: -1 }, name: 'category_createdAt' },
      { key: { createdAt: -1, _id: -1 }, name: 'createdAt' },
    ]);
  }

  async insert(doc: NewPlaceDocument): Promise<PlaceDocument> {
    const result = await this.collection.insertOne(doc as PlaceDocument);
    return { ...doc, _id: result.insertedId };
  }

  async findById(id: ObjectId): Promise<PlaceDocument | null> {
    return this.collection.findOne({ _id: id });
  }

  async list(params: {
    category?: Category;
    environment?: Environment;
    skip: number;
    limit: number;
  }): Promise<{ items: PlaceDocument[]; total: number }> {
    const filter: Filter<PlaceDocument> = {};
    if (params.category) filter.category = params.category;
    if (params.environment) filter.environment = params.environment;
    const [items, total] = await Promise.all([
      this.collection
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(params.skip)
        .limit(params.limit)
        .toArray(),
      this.collection.countDocuments(filter),
    ]);
    return { items, total };
  }

  /**
   * RN-03 — places of the same category within `radiusMeters`, closest first.
   * Uses $geoNear (2dsphere index) and returns the computed distance.
   */
  async findNearbySameCategory(params: {
    category: Category;
    point: GeoPoint;
    radiusMeters: number;
    excludeId?: ObjectId;
  }): Promise<NearbyPlace[]> {
    const query: Filter<PlaceDocument> = { category: params.category };
    if (params.excludeId) query._id = { $ne: params.excludeId };
    const rows = await this.collection
      .aggregate<PlaceDocument & { distanceMeters: number }>([
        {
          $geoNear: {
            near: params.point,
            distanceField: 'distanceMeters',
            maxDistance: params.radiusMeters,
            spherical: true,
            key: 'location',
            query,
          },
        },
        // Deterministic order for ties.
        { $sort: { distanceMeters: 1, _id: 1 } },
        { $limit: 100 },
      ])
      .toArray();
    return rows.map(({ distanceMeters, ...place }) => ({ place, distanceMeters }));
  }

  /**
   * RN-04/RN-05 — atomic conditional update: only succeeds if the place was not edited yet on
   * `today`. This closes the race window between "check limit" and "write".
   */
  async updateIfNotEditedOn(
    id: ObjectId,
    today: string,
    changes: PlaceChanges,
    now: Date,
  ): Promise<PlaceDocument | null> {
    return this.collection.findOneAndUpdate(
      { _id: id, lastEditDay: { $ne: today } },
      { $set: { ...changes, updatedAt: now, lastEditedAt: now, lastEditDay: today } },
      { returnDocument: 'after' },
    );
  }

  async deleteById(id: ObjectId): Promise<boolean> {
    const result = await this.collection.deleteOne({ _id: id });
    return result.deletedCount === 1;
  }
}
