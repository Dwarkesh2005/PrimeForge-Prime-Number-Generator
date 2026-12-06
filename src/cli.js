import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { generatePrimes } from './generator.js';
import { DEFAULT_ALGORITHM, SUPPORTED_ALGORITHMS, parseCliInteger } from './validator.js';

const HELP_TEXT = `Usage: node src/cli.js --from <int> --to <int> [--algorithm <name>]

Options:
  --from <int>        Lower bound of the range (inclusive, required)
  --to <int>          Upper bound of the range (inclusive, required)
  --algorithm <name>  Algorithm to use: ${SUPPORTED_ALGORITHMS.join(', ')} (default: ${DEFAULT_ALGORITHM})
  --help, -h          Show this help message

Examples:
  node src/cli.js --from 1 --to 100 --algorithm trial
  node src/cli.js --from 1 --to 100 --algorithm sieve
  node src/cli.js --from 1000000 --to 1010000 --algorithm segmented
  node src/cli.js --from=-10 --to 10`;

/**
 * Normalizes negative numeric values following --from or --to so parseArgs
 * does not misinterpret them as short flags.
 */
function normalizeNegativeNumericArgs(args) {
  const normalized = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (
      (arg === '--from' || arg === '--to') &&
      i + 1 < args.length &&
      /^-\d+(\.\d+)?$/.test(args[i + 1])
    ) {
      normalized.push(`${arg}=${args[i + 1]}`);
      i++;
    } else {
      normalized.push(arg);
    }
  }
  return normalized;
}

function formatResult(result) {
  const primeList = result.primes.length > 0 ? result.primes.join(', ') : 'None';
  return [
    'PrimeForge',
    '',
    `Range     : ${result.from} - ${result.to}`,
    `Algorithm : ${result.algorithm}`,
    `Count     : ${result.count}`,
    `Time      : ${result.elapsedMs.toFixed(2)} ms`,
    '',
    'Primes:',
    primeList,
  ].join('\n');
}

export function runCli(argv = process.argv.slice(2)) {
  try {
    const { values } = parseArgs({
      args: normalizeNegativeNumericArgs(argv),
      options: {
        from: { type: 'string' },
        to: { type: 'string' },
        algorithm: { type: 'string', default: DEFAULT_ALGORITHM },
        help: { type: 'boolean', short: 'h', default: false },
      },
      strict: true,
      allowPositionals: false,
    });

    if (values.help) {
      console.log(HELP_TEXT);
      return 0;
    }

    const from = parseCliInteger(values.from, 'lower');
    const to = parseCliInteger(values.to, 'upper');
    const result = generatePrimes(from, to, values.algorithm);

    console.log(formatResult(result));
    return 0;
  } catch (error) {
    console.error(`Error: ${error.message}`);
    return 1;
  }
}

// Run only when executed directly as a CLI script.
const isDirectRun =
  Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  process.exitCode = runCli();
}
