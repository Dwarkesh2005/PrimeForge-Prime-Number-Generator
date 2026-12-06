import { parentPort, workerData } from 'node:worker_threads';
import { generatePrimes } from './generator.js';

if (!parentPort) {
  throw new Error('worker.js must be executed inside a worker thread.');
}

try {
  const result = generatePrimes(workerData.from, workerData.to, workerData.algorithm);
  parentPort.postMessage({ ok: true, result });
} catch (error) {
  parentPort.postMessage({
    ok: false,
    error: error instanceof Error ? error.message : 'Worker execution failed.',
    statusCode: error?.statusCode || 500,
  });
}
