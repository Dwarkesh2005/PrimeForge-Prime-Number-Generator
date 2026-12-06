/**
 * Checks whether a single integer is prime using 6k +/- 1 trial division up to sqrt(n).
 */
function isPrime(n) {
  if (n < 2) {
    return false;
  }
  if (n === 2 || n === 3) {
    return true;
  }
  if (n % 2 === 0 || n % 3 === 0) {
    return false;
  }

  const limit = Math.floor(Math.sqrt(n));
  for (let i = 5; i <= limit; i += 6) {
    if (n % i === 0 || n % (i + 2) === 0) {
      return false;
    }
  }

  return true;
}

/**
 * Generates all prime numbers in [from, to] inclusive using trial division.
 */
export function trialDivision(from, to) {
  if (to < 2) {
    return [];
  }

  const start = Math.max(from, 2);
  const primes = [];

  if (start <= 2 && to >= 2) {
    primes.push(2);
  }

  // Advance to the first odd candidate >= 3 so even numbers are skipped.
  const firstOdd = start <= 2 ? 3 : start % 2 === 0 ? start + 1 : start;
  for (let n = firstOdd; n <= to; n += 2) {
    if (isPrime(n)) {
      primes.push(n);
    }
  }

  return primes;
}
