import { performance } from 'node:perf_hooks';
import { trialDivision } from './algorithms/trialDivision.js';
import { sieveOfEratosthenes } from './algorithms/sieve.js';
import { segmentedSieve } from './algorithms/segmentedSieve.js';
import { DEFAULT_ALGORITHM, validateGenerationInput } from './validator.js';

const ALGORITHMS = {
  trial: trialDivision,
  sieve: sieveOfEratosthenes,
  segmented: segmentedSieve,
};

/**
 * Validates input bounds and algorithm, generates primes, and measures execution duration.
 */
export function generatePrimes(from, to, algorithm = DEFAULT_ALGORITHM) {
  const validated = validateGenerationInput(from, to, algorithm);
  const strategy = ALGORITHMS[validated.algorithm];

  const startTime = performance.now();
  const primes = strategy(validated.from, validated.to);
  const elapsedMs = Number((performance.now() - startTime).toFixed(2));

  return {
    from: validated.from,
    to: validated.to,
    algorithm: validated.algorithm,
    primes,
    count: primes.length,
    elapsedMs,
  };
}
