export const DEFAULT_ALGORITHM = 'sieve';

export const SUPPORTED_ALGORITHMS = Object.freeze(['trial', 'sieve', 'segmented']);

/**
 * Centralized resource limits to prevent memory exhaustion and excessive CPU usage.
 * All bounds are safe integers and can be adjusted in one place.
 */
export const RESOURCE_LIMITS = Object.freeze({
  maxRangeWidth: 5_000_000,
  algorithms: Object.freeze({
    trial: Object.freeze({
      maxRangeWidth: 500_000,
      maxUpperBound: 1_000_000_000,
    }),
    sieve: Object.freeze({
      maxRangeWidth: 5_000_000,
      maxUpperBound: 50_000_000,
    }),
    segmented: Object.freeze({
      maxRangeWidth: 5_000_000,
      maxUpperBound: 100_000_000_000_000,
    }),
  }),
  pagination: Object.freeze({
    defaultLimit: 20,
    maxLimit: 100,
    defaultOffset: 0,
  }),
});

/**
 * Creates an Error marked as a client validation error (HTTP 400).
 */
export function createValidationError(message) {
  const error = new Error(message);
  error.name = 'ValidationError';
  error.statusCode = 400;
  return error;
}

/**
 * Validates that a value is a provided safe integer.
 */
function assertSafeInteger(value, label) {
  if (value === undefined || value === null) {
    throw createValidationError(`The ${label} boundary is required.`);
  }
  if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isSafeInteger(value)) {
    throw createValidationError(`The ${label} boundary must be a safe integer.`);
  }
}

/**
 * Parses a CLI string argument into a safe integer, rejecting decimals, text, NaN, and Infinity.
 */
export function parseCliInteger(rawValue, label) {
  if (rawValue === undefined || rawValue === null) {
    throw createValidationError(`The ${label} boundary is required.`);
  }

  const trimmed = String(rawValue).trim();
  if (!/^-?\d+$/.test(trimmed)) {
    throw createValidationError(`The ${label} boundary must be a valid integer.`);
  }

  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed)) {
    throw createValidationError(`The ${label} boundary must be a safe integer.`);
  }

  return parsed;
}

/**
 * Validates prime generation parameters and enforces global + algorithm-specific limits.
 */
export function validateGenerationInput(from, to, algorithm = DEFAULT_ALGORITHM) {
  assertSafeInteger(from, 'lower');
  assertSafeInteger(to, 'upper');

  if (from > to) {
    throw createValidationError('The lower bound must not exceed the upper bound.');
  }

  if (typeof algorithm !== 'string' || !SUPPORTED_ALGORITHMS.includes(algorithm)) {
    throw createValidationError(
      `Unsupported algorithm "${String(algorithm)}". Supported algorithms: ${SUPPORTED_ALGORITHMS.join(', ')}.`,
    );
  }

  const algoLimits = RESOURCE_LIMITS.algorithms[algorithm];
  const rangeWidth = to - from + 1;

  if (rangeWidth > RESOURCE_LIMITS.maxRangeWidth || rangeWidth > algoLimits.maxRangeWidth) {
    const effectiveMaxWidth = Math.min(RESOURCE_LIMITS.maxRangeWidth, algoLimits.maxRangeWidth);
    throw createValidationError(
      `Range width exceeds the maximum allowed (${effectiveMaxWidth.toLocaleString('en-US')}) for algorithm "${algorithm}".`,
    );
  }

  if (to > algoLimits.maxUpperBound) {
    throw createValidationError(
      `Upper bound exceeds the maximum allowed (${algoLimits.maxUpperBound.toLocaleString('en-US')}) for algorithm "${algorithm}".`,
    );
  }

  return { from, to, algorithm };
}

/**
 * Validates pagination query parameters for execution history retrieval.
 */
export function validatePagination(rawLimit, rawOffset) {
  const { defaultLimit, maxLimit, defaultOffset } = RESOURCE_LIMITS.pagination;

  let limit = defaultLimit;
  if (rawLimit !== undefined) {
    const trimmed = String(rawLimit).trim();
    if (!/^\d+$/.test(trimmed)) {
      throw createValidationError('The "limit" parameter must be a positive integer.');
    }
    limit = Number(trimmed);
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > maxLimit) {
      throw createValidationError(`The "limit" parameter must be between 1 and ${maxLimit}.`);
    }
  }

  let offset = defaultOffset;
  if (rawOffset !== undefined) {
    const trimmed = String(rawOffset).trim();
    if (!/^\d+$/.test(trimmed)) {
      throw createValidationError('The "offset" parameter must be a non-negative integer.');
    }
    offset = Number(trimmed);
    if (!Number.isSafeInteger(offset) || offset < 0) {
      throw createValidationError('The "offset" parameter must be a non-negative safe integer.');
    }
  }

  return { limit, offset };
}
