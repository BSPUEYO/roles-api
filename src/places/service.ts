import type { ObjectId } from 'mongodb';
import { AppError } from '../shared/errors.js';
import { calendarDay, nextCalendarDay, type Clock } from '../shared/clock.js';
import { isEnvironmentAllowed } from './categories.js';
import {
  parseObjectId,
  toGeoPoint,
  type PlaceChanges,
  type PlaceDocument,
  type PlacesRepository,
} from './repository.js';
import type {
  CreatePlaceInput,
  ListPlacesQuery,
  PlaceDto,
  PlaceListDto,
  UpdatePlaceInput,
} from './schemas.js';
import { compatibilityMessage } from './schemas.js';
import { areNormalizedNamesSimilar, normalizeName } from './similarity.js';

export interface PlacesServiceOptions {
  duplicateRadiusMeters: number;
  editLimitTimeZone: string;
  clock: Clock;
}

export function toPlaceDto(doc: PlaceDocument): PlaceDto {
  const [lon, lat] = doc.location.coordinates;
  return {
    id: doc._id.toHexString(),
    name: doc.name,
    category: doc.category,
    environment: doc.environment,
    location: { lat, lon },
    description: doc.description,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
    lastEditedAt: doc.lastEditedAt ? doc.lastEditedAt.toISOString() : null,
  };
}

export class PlacesService {
  constructor(
    private readonly repository: PlacesRepository,
    private readonly options: PlacesServiceOptions,
  ) {}

  /** Resolves a path id, or throws 400 (malformed) / 404 (missing). */
  async getDocument(id: string): Promise<PlaceDocument> {
    const objectId = parseObjectId(id);
    if (!objectId) {
      throw new AppError(400, 'INVALID_ID', 'id must be a 24-character hexadecimal string', {
        id,
      });
    }
    const place = await this.repository.findById(objectId);
    if (!place) {
      throw new AppError(404, 'PLACE_NOT_FOUND', 'place not found', { id });
    }
    return place;
  }

  /** RN-01 (+ RN-03). */
  async create(input: CreatePlaceInput): Promise<PlaceDto> {
    const nameNormalized = normalizeName(input.name);
    const location = toGeoPoint(input.location.lat, input.location.lon);
    await this.assertNoDuplicate({ category: input.category, nameNormalized, location });

    const now = this.options.clock();
    const created = await this.repository.insert({
      name: input.name,
      nameNormalized,
      category: input.category,
      environment: input.environment,
      location,
      description: input.description,
      createdAt: now,
      updatedAt: now,
      lastEditedAt: null,
      lastEditDay: null,
    });
    return toPlaceDto(created);
  }

  /** RN-02. */
  async getById(id: string): Promise<PlaceDto> {
    return toPlaceDto(await this.getDocument(id));
  }

  /** RN-02. */
  async list(query: ListPlacesQuery): Promise<PlaceListDto> {
    const { items, total } = await this.repository.list({
      category: query.category,
      environment: query.environment,
      skip: (query.page - 1) * query.limit,
      limit: query.limit,
    });
    return {
      data: items.map(toPlaceDto),
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    };
  }

  /** RN-04 (+ RN-05 daily limit, RN-01 validations, RN-03 duplicate check). */
  async update(id: string, input: UpdatePlaceInput): Promise<PlaceDto> {
    const current = await this.getDocument(id);
    const now = this.options.clock();
    const today = calendarDay(now, this.options.editLimitTimeZone);

    if (current.lastEditDay === today) {
      throw this.editLimitError(id, today);
    }

    // RN-01 on the merged result.
    const category = input.category ?? current.category;
    const environment = input.environment ?? current.environment;
    if (!isEnvironmentAllowed(category, environment)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'request validation failed', {
        issues: [
          {
            path: ['environment'],
            message: compatibilityMessage(category, environment),
          },
        ],
      });
    }

    const changes: PlaceChanges = {};
    if (input.name !== undefined) {
      changes.name = input.name;
      changes.nameNormalized = normalizeName(input.name);
    }
    if (input.category !== undefined) changes.category = input.category;
    if (input.environment !== undefined) changes.environment = input.environment;
    if (input.description !== undefined) changes.description = input.description;
    if (input.location !== undefined) {
      changes.location = toGeoPoint(input.location.lat, input.location.lon);
    }

    // RN-03 also protects edits: changing name/category/location must not create a duplicate.
    if (changes.name !== undefined || changes.category !== undefined || changes.location) {
      await this.assertNoDuplicate({
        category,
        nameNormalized: changes.nameNormalized ?? current.nameNormalized,
        location: changes.location ?? current.location,
        excludeId: current._id,
      });
    }

    const updated = await this.repository.updateIfNotEditedOn(current._id, today, changes, now);
    if (!updated) {
      // Either deleted meanwhile or edited concurrently on the same day.
      const stillExists = await this.repository.findById(current._id);
      if (!stillExists) throw new AppError(404, 'PLACE_NOT_FOUND', 'place not found', { id });
      throw this.editLimitError(id, today);
    }
    return toPlaceDto(updated);
  }

  /** RN-06 — hard delete. */
  async delete(id: string): Promise<void> {
    const place = await this.getDocument(id);
    const deleted = await this.repository.deleteById(place._id);
    if (!deleted) throw new AppError(404, 'PLACE_NOT_FOUND', 'place not found', { id });
  }

  private editLimitError(id: string, today: string): AppError {
    return new AppError(
      409,
      'EDIT_LIMIT_REACHED',
      'this place was already edited today; each place can be edited at most once per day',
      {
        id,
        day: today,
        timeZone: this.options.editLimitTimeZone,
        nextEditAllowedOn: nextCalendarDay(today),
      },
    );
  }

  private async assertNoDuplicate(params: {
    category: PlaceDocument['category'];
    nameNormalized: string;
    location: PlaceDocument['location'];
    excludeId?: ObjectId;
  }): Promise<void> {
    const nearby = await this.repository.findNearbySameCategory({
      category: params.category,
      point: params.location,
      radiusMeters: this.options.duplicateRadiusMeters,
      excludeId: params.excludeId,
    });
    const conflict = nearby.find(({ place }) =>
      areNormalizedNamesSimilar(params.nameNormalized, place.nameNormalized),
    );
    if (conflict) {
      throw new AppError(
        409,
        'DUPLICATE_PLACE',
        `a similar place of the same category already exists within ${this.options.duplicateRadiusMeters} m`,
        {
          conflictingPlace: {
            id: conflict.place._id.toHexString(),
            name: conflict.place.name,
            category: conflict.place.category,
          },
          distanceMeters: Math.round(conflict.distanceMeters * 10) / 10,
          radiusMeters: this.options.duplicateRadiusMeters,
        },
      );
    }
  }
}
