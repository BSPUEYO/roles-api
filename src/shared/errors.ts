export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'INVALID_ID'
  | 'PLACE_NOT_FOUND'
  | 'ROUTE_NOT_FOUND'
  | 'DUPLICATE_PLACE'
  | 'EDIT_LIMIT_REACHED'
  | 'WEATHER_PROVIDER_RATE_LIMITED'
  | 'WEATHER_PROVIDER_UNAVAILABLE'
  | 'WEATHER_PROVIDER_TIMEOUT'
  | 'WEATHER_PROVIDER_BAD_RESPONSE'
  | 'NOT_IMPLEMENTED'
  | 'INTERNAL_ERROR';

/** Domain/application error with an HTTP status and a stable, machine-readable code. */
export class AppError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: ErrorCode,
    message: string,
    readonly details?: Record<string, unknown>,
    readonly headers?: Record<string, string>,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export interface ErrorBody {
  error: {
    code: ErrorCode | string;
    message: string;
    details?: Record<string, unknown>;
  };
}
