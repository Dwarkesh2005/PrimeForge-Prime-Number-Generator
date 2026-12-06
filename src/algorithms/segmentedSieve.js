const SEGMENT_SIZE = 65_536;

/**
 * Generates base primes up to limit using a compact sieve.
 */
function generateBasePrimes(limit) {
  if (limit < 2) {
    return [];
  }

  const isComposite = new Uint8Array(limit + 1);
  const sqrtLimit = Math.floor(Math.sqrt(limit));

  for (let p = 2; p <= sqrtLimit; p++) {
    if (isComposite[p] === 0) {
      for (let multiple = p * p; multiple <= limit; multiple += p) {
        isComposite[multiple] = 1;
      }
    }
  }

  const primes = [];
  for (let p = 2; p <= limit; p++) {
    if (isComposite[p] === 0) {
      primes.push(p);
    }
  }

  return primes;
}

/**
 * Generates all prime numbers in [from, to] inclusive using a segmented sieve.
 * Allocates only O(sqrt(to) + segmentSize) memory instead of O(to).
 */
export function segmentedSieve(from, to) {
  if (to < 2) {
    return [];
  }

  const start = Math.max(from, 2);
  const basePrimes = generateBasePrimes(Math.floor(Math.sqrt(to)));
  const primes = [];

  for (let low = start; low <= to; low += SEGMENT_SIZE) {
    const high = Math.min(low + SEGMENT_SIZE - 1, to);
    const size = high - low + 1;
    const isComposite = new Uint8Array(size);

    for (let i = 0; i < basePrimes.length; i++) {
      const p = basePrimes[i];
      // Find the smallest multiple of p within [low, high], but never below p * p.
      const remainder = low % p;
      let firstMultiple = remainder === 0 ? low : low + (p - remainder);
      if (firstMultiple < p * p) {
        firstMultiple = p * p;
      }

      for (let multiple = firstMultiple; multiple <= high; multiple += p) {
        isComposite[multiple - low] = 1;
      }
    }

    for (let offset = 0; offset < size; offset++) {
      if (isComposite[offset] === 0) {
        primes.push(low + offset);
      }
    }
  }

  return primes;
}
