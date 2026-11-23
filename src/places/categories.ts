/** RN-01 — category ↔ environment compatibility table (normative, see scope §2.3). */
export const ENVIRONMENTS = ['nature', 'urban'] as const;
export type Environment = (typeof ENVIRONMENTS)[number];

export const CATEGORY_ENVIRONMENTS = {
  trail: ['nature'],
  waterfall: ['nature'],
  peak: ['nature'],
  camp_site: ['nature'],
  viewpoint: ['nature', 'urban'],
  beach: ['nature', 'urban'],
  nature_reserve: ['nature', 'urban'],
  lake: ['nature', 'urban'],
  park: ['urban'],
  botanical_garden: ['urban'],
} as const satisfies Record<string, readonly Environment[]>;

export type Category = keyof typeof CATEGORY_ENVIRONMENTS;

export const CATEGORIES = Object.keys(CATEGORY_ENVIRONMENTS) as [Category, ...Category[]];

export function allowedEnvironments(category: Category): readonly Environment[] {
  return CATEGORY_ENVIRONMENTS[category];
}

export function isEnvironmentAllowed(category: Category, environment: Environment): boolean {
  return allowedEnvironments(category).includes(environment);
}
