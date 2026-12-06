import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generatePrimes } from '../src/generator.js';
import { RESOURCE_LIMITS, SUPPORTED_ALGORITHMS } from '../src/validator.js';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLI_PATH = path.resolve(__dirname, '..', 'src', 'cli.js');

const REQUIRED_CASES = [
  { from: 1, to: 10, expected: [2, 3, 5, 7] },
  { from: 0, to: 1, expected: [] },
  { from: -10, to: 5, expected: [2, 3, 5] },
  { from: -20, to: -1, expected: [] },
  { from: 2, to: 2, expected: [2] },
  { from: 4, to: 4, expected: [] },
  { from: 14, to: 16, expected: [] },
  { from: 100, to: 110, expected: [101, 103, 107, 109] },
  { from: 49, to: 49, expected: [] },
];

describe('Prime generation engine', () => {
  for (const algorithm of SUPPORTED_ALGORITHMS) {
    describe(`algorithm: ${algorithm}`, () => {
      for (const testCase of REQUIRED_CASES) {
        it(`generates expected primes for ${testCase.from} to ${testCase.to}`, () => {
          const result = generatePrimes(testCase.from, testCase.to, algorithm);
          assert.equal(result.from, testCase.from);
          assert.equal(result.to, testCase.to);
          assert.equal(result.algorithm, algorithm);
          assert.deepEqual(result.primes, testCase.expected);
          assert.equal(result.count, testCase.expected.length);
          assert.equal(typeof result.elapsedMs, 'number');
          assert.ok(result.elapsedMs >= 0);
        });
      }

      it('handles perfect-square boundaries accurately', () => {
        const res1 = generatePrimes(4, 25, algorithm);
        assert.deepEqual(res1.primes, [5, 7, 11, 13, 17, 19, 23]);

        const res2 = generatePrimes(25, 49, algorithm);
        assert.deepEqual(res2.primes, [29, 31, 37, 41, 43, 47]);

        const res3 = generatePrimes(121, 169, algorithm);
        assert.deepEqual(res3.primes, [127, 131, 137, 139, 149, 151, 157, 163, 167]);
      });
    });
  }

  it('defaults to the sieve algorithm when algorithm is omitted', () => {
    const result = generatePrimes(1, 10);
    assert.equal(result.algorithm, 'sieve');
    assert.deepEqual(result.primes, [2, 3, 5, 7]);
  });

  it('produces identical results across all three algorithms on larger ranges', () => {
    const ranges = [
      [-5, 200],
      [1, 10_000],
      [10_000, 20_000],
    ];

    for (const [from, to] of ranges) {
      const trial = generatePrimes(from, to, 'trial').primes;
      const sieve = generatePrimes(from, to, 'sieve').primes;
      const segmented = generatePrimes(from, to, 'segmented').primes;

      assert.deepEqual(sieve, trial);
      assert.deepEqual(segmented, sieve);
    }
  });

  it('handles segmented sieve segment boundaries accurately', () => {
    // 65,536 is the internal segment size; test ranges spanning single and multiple boundaries.
    const boundaryRanges = [
      [65_500, 65_600],
      [131_000, 131_150],
      [1_000_000, 1_010_000],
    ];

    for (const [from, to] of boundaryRanges) {
      const sieve = generatePrimes(from, to, 'sieve').primes;
      const segmented = generatePrimes(from, to, 'segmented').primes;
      assert.deepEqual(segmented, sieve);
    }
  });

  it('supports large upper bounds with segmented sieve without large allocations', () => {
    const result = generatePrimes(1_000_000_000_000, 1_000_000_000_050, 'segmented');
    assert.deepEqual(result.primes, [1_000_000_000_039]);
    assert.equal(result.count, 1);
  });

  it('handles larger ranges for sieve and segmented algorithms', () => {
    const sieve = generatePrimes(1, 100_000, 'sieve');
    const segmented = generatePrimes(1, 100_000, 'segmented');
    assert.equal(sieve.count, 9592);
    assert.equal(segmented.count, 9592);
    assert.deepEqual(segmented.primes, sieve.primes);
  });
});

describe('Input validation and resource limits', () => {
  it('rejects reversed ranges', () => {
    assert.throws(() => generatePrimes(10, 1, 'sieve'), /lower bound must not exceed/i);
  });

  it('rejects missing inputs', () => {
    assert.throws(() => generatePrimes(undefined, 10, 'sieve'), /lower boundary is required/i);
    assert.throws(() => generatePrimes(1, undefined, 'sieve'), /upper boundary is required/i);
    assert.throws(() => generatePrimes(null, 10, 'sieve'), /lower boundary is required/i);
    assert.throws(() => generatePrimes(1, null, 'sieve'), /upper boundary is required/i);
  });

  it('rejects decimal values', () => {
    assert.throws(() => generatePrimes(1.5, 10, 'sieve'), /safe integer/i);
    assert.throws(() => generatePrimes(1, 10.25, 'sieve'), /safe integer/i);
  });

  it('rejects unsafe integers, NaN, Infinity, and non-numbers', () => {
    assert.throws(() => generatePrimes(Number.MAX_SAFE_INTEGER + 1, Number.MAX_SAFE_INTEGER + 5, 'segmented'), /safe integer/i);
    assert.throws(() => generatePrimes(Number.MIN_SAFE_INTEGER - 1, 10, 'sieve'), /safe integer/i);
    assert.throws(() => generatePrimes(NaN, 10, 'sieve'), /safe integer/i);
    assert.throws(() => generatePrimes(1, Infinity, 'sieve'), /safe integer/i);
    assert.throws(() => generatePrimes(-Infinity, 10, 'sieve'), /safe integer/i);
    assert.throws(() => generatePrimes('1', 10, 'sieve'), /safe integer/i);
  });

  it('rejects unsupported algorithms', () => {
    assert.throws(() => generatePrimes(1, 10, 'miller'), /unsupported algorithm/i);
    assert.throws(() => generatePrimes(1, 10, ''), /unsupported algorithm/i);
    assert.throws(() => generatePrimes(1, 10, null), /unsupported algorithm/i);
  });

  it('enforces resource limits on range width and upper bounds', () => {
    const trialMaxWidth = RESOURCE_LIMITS.algorithms.trial.maxRangeWidth;
    assert.throws(() => generatePrimes(1, trialMaxWidth + 1, 'trial'), /range width exceeds/i);

    const trialMaxUpper = RESOURCE_LIMITS.algorithms.trial.maxUpperBound;
    assert.throws(() => generatePrimes(trialMaxUpper, trialMaxUpper + 1, 'trial'), /upper bound exceeds/i);

    const sieveMaxUpper = RESOURCE_LIMITS.algorithms.sieve.maxUpperBound;
    assert.throws(() => generatePrimes(sieveMaxUpper, sieveMaxUpper + 1, 'sieve'), /upper bound exceeds/i);

    const segmentedMaxWidth = RESOURCE_LIMITS.algorithms.segmented.maxRangeWidth;
    assert.throws(() => generatePrimes(1, segmentedMaxWidth + 1, 'segmented'), /range width exceeds/i);

    const segmentedMaxUpper = RESOURCE_LIMITS.algorithms.segmented.maxUpperBound;
    assert.throws(() => generatePrimes(segmentedMaxUpper, segmentedMaxUpper + 1, 'segmented'), /upper bound exceeds/i);
  });
});

describe('CLI execution', () => {
  it('prints expected formatted output for valid arguments', async () => {
    const { stdout } = await execFileAsync(process.execPath, [
      CLI_PATH,
      '--from',
      '1',
      '--to',
      '10',
      '--algorithm',
      'sieve',
    ]);
    assert.match(stdout, /^PrimeForge/);
    assert.match(stdout, /Range\s+:\s+1 - 10/);
    assert.match(stdout, /Algorithm\s+:\s+sieve/);
    assert.match(stdout, /Count\s+:\s+4/);
    assert.match(stdout, /2, 3, 5, 7/);
  });

  it('supports negative bounds and --help flag', async () => {
    const negRes = await execFileAsync(process.execPath, [CLI_PATH, '--from', '-10', '--to', '5']);
    assert.match(negRes.stdout, /Algorithm\s+:\s+sieve/);
    assert.match(negRes.stdout, /2, 3, 5/);

    const helpRes = await execFileAsync(process.execPath, [CLI_PATH, '--help']);
    assert.match(helpRes.stdout, /Usage:/);
  });

  it('exits with non-zero code on invalid input', async () => {
    await assert.rejects(
      execFileAsync(process.execPath, [CLI_PATH, '--from', '10', '--to', '1']),
      (err) => err.code === 1 && /lower bound must not exceed/i.test(err.stderr),
    );
  });
});
