/**
 * Generates all prime numbers in [from, to] inclusive using the Sieve of Eratosthenes.
 */
export function sieveOfEratosthenes(from, to) {
  if (to < 2) {
    return [];
  }

  // 0 indicates a prime candidate; 1 marks a composite number.
  const isComposite = new Uint8Array(to + 1);
  isComposite[0] = 1;
  isComposite[1] = 1;

  const limit = Math.floor(Math.sqrt(to));
  for (let p = 2; p <= limit; p++) {
    if (isComposite[p] === 0) {
      for (let multiple = p * p; multiple <= to; multiple += p) {
        isComposite[multiple] = 1;
      }
    }
  }

  const primes = [];
  const start = Math.max(from, 2);
  for (let n = start; n <= to; n++) {
    if (isComposite[n] === 0) {
      primes.push(n);
    }
  }

  return primes;
}
