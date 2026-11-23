import { z } from 'zod';
import {
  CATEGORIES,
  ENVIRONMENTS,
  allowedEnvironments,
  isEnvironmentAllowed,
  type Category,
  type Environment,
} from './categories.js';

// Content from API clients is untrusted (scope §1.4): validate, limit and treat as data.
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001F\u007F]/;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS_EXCEPT_NEWLINE = /[\u0000-\u0009\u000B-\u001F\u007F]/;

export const NAME_MIN = 2;
export const NAME_MAX = 100;
export const DESCRIPTION_MIN = 10;
export const DESCRIPTION_MAX = 280;

export const nameSchema = z
  .string()
  .trim()
  .min(NAME_MIN)
  .max(NAME_MAX)
  .refine((value) => !CONTROL_CHARS.test(value), 'must not contain control characters')
  .meta({
    description: `Place name (${NAME_MIN}–${NAME_MAX} characters after trimming)`,
    example: 'Parque da Aclimação',
  });

export const descriptionSchema = z
  .string()
  .trim()
  .min(DESCRIPTION_MIN)
  .max(DESCRIPTION_MAX)
  .refine(
    (value) => !CONTROL_CHARS_EXCEPT_NEWLINE.test(value),
    'must not contain control characters',
  )
  .meta({
    description: `Short description (${DESCRIPTION_MIN}–${DESCRIPTION_MAX} characters after trimming; line breaks allowed)`,
    example: 'Parque urbano com lago, pista de caminhada e muitas árvores.',
  });

export const categorySchema = z.enum(CATEGORIES).meta({ description: 'Place category code' });

export const environmentSchema = z.enum(ENVIRONMENTS).meta({
  description: 'Environment; must be compatible with the category (RN-01 table)',
});

export const locationSchema = z
  .strictObject({
    lat: z.number().min(-90).max(90).meta({ example: -23.5735 }),
    lon: z.number().min(-180).max(180).meta({ example: -46.6309 }),
  })
  .meta({ description: 'WGS84 coordinate in decimal degrees' });

export function compatibilityMessage(category: Category, environment: Environment): string {
  return `environment '${environment}' is not allowed for category '${category}' (allowed: ${allowedEnvironments(category).join(', ')})`;
}

/** RN-01 — create payload. */
export const createPlaceBodySchema = z
  .strictObject({
    name: nameSchema,
    category: categorySchema,
    environment: environmentSchema,
    location: locationSchema,
    description: descriptionSchema,
  })
  .superRefine((value, ctx) => {
    if (!isEnvironmentAllowed(value.category, value.environment)) {
      ctx.addIssue({
        code: 'custom',
        path: ['environment'],
        message: compatibilityMessage(value.category, value.environment),
        input: value.environment,
      });
    }
  });

/**
 * RN-04 — partial update. Every RN-01 field is editable; the id is immutable (unknown keys,
 * including `id`, are rejected). Category/environment compatibility is checked by the service
 * on the merged result, because the client may send only one of them.
 */
export const updatePlaceBodySchema = z
  .strictObject({
    name: nameSchema.optional(),
    category: categorySchema.optional(),
    environment: environmentSchema.optional(),
    location: locationSchema.optional(),
    description: descriptionSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'at least one field must be provided');

export const placeIdParamsSchema = z.object({
  id: z.string().meta({
    description: 'Place identifier (24-character hexadecimal)',
    example: '6740f1a2b3c4d5e6f7a8b9c0',
  }),
});

export const listPlacesQuerySchema = z.object({
  category: categorySchema.optional(),
  environment: environmentSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const placeSchema = z.object({
  id: z.string(),
  name: z.string(),
  category: categorySchema,
  environment: environmentSchema,
  location: z.object({ lat: z.number(), lon: z.number() }),
  description: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  lastEditedAt: z.iso.datetime().nullable(),
});

export const placeListSchema = z.object({
  data: z.array(placeSchema),
  page: z.number().int(),
  limit: z.number().int(),
  total: z.number().int(),
  totalPages: z.number().int(),
});

export const errorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.record(z.string(), z.unknown()).optional(),
  }),
});

export type CreatePlaceInput = z.infer<typeof createPlaceBodySchema>;
export type UpdatePlaceInput = z.infer<typeof updatePlaceBodySchema>;
export type ListPlacesQuery = z.infer<typeof listPlacesQuerySchema>;
export type PlaceDto = z.infer<typeof placeSchema>;
export type PlaceListDto = z.infer<typeof placeListSchema>;
