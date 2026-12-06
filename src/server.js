import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import express from 'express';
import { createDatabase } from './database.js';
import { validateGenerationInput, validatePagination } from './validator.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_WORKER_PATH = path.join(__dirname, 'worker.js');
const DEFAULT_PORT = 3000;
const DEFAULT_MAX_WORKERS = Math.max(2, Math.min(os.availableParallelism(), 4));
const DEFAULT_WORKER_TIMEOUT_MS = 10_000;
const JSON_BODY_LIMIT = '16kb';

function createHttpError(statusCode, message, exposeMessage = undefined) {
  const error = new Error(message);
  error.statusCode = statusCode;
  if (exposeMessage) {
    error.exposeMessage = exposeMessage;
  }
  return error;
}

/**
 * Creates the Express application, worker manager, and SQLite connection.
 * Accepts overrides for isolated integration testing.
 */
export function createPrimeServer(options = {}) {
  const {
    dbPath,
    maxConcurrentWorkers = DEFAULT_MAX_WORKERS,
    workerTimeoutMs = DEFAULT_WORKER_TIMEOUT_MS,
    workerPath = DEFAULT_WORKER_PATH,
    database = createDatabase(dbPath),
  } = options;

  const app = express();
  const activeWorkers = new Set();
  let activeSlots = 0;
  let shuttingDown = false;
  let closed = false;

  app.use(express.json({ limit: JSON_BODY_LIMIT }));

  function runInWorker(payload) {
    if (shuttingDown) {
      return Promise.reject(
        createHttpError(503, 'Server is shutting down and cannot accept new computations.'),
      );
    }

    if (activeSlots >= maxConcurrentWorkers) {
      return Promise.reject(
        createHttpError(503, 'Server is at computation capacity. Please retry shortly.'),
      );
    }

    activeSlots += 1;

    return new Promise((resolve, reject) => {
      let settled = false;
      let timer = null;
      let worker;

      function releaseSlot() {
        activeSlots = Math.max(0, activeSlots - 1);
      }

      function settleSuccess(result) {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        releaseSlot();
        resolve(result);
      }

      function settleFailure(error) {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        releaseSlot();
        reject(error);
      }

      try {
        worker = new Worker(workerPath, { workerData: payload });
      } catch (error) {
        releaseSlot();
        reject(error);
        return;
      }

      activeWorkers.add(worker);

      timer = setTimeout(() => {
        worker.terminate().catch(() => {});
        settleFailure(
          createHttpError(500, 'Worker execution timed out.', 'Prime generation timed out.'),
        );
      }, workerTimeoutMs);

      worker.on('message', (message) => {
        if (message && message.ok) {
          settleSuccess(message.result);
          return;
        }

        const statusCode = message?.statusCode === 400 ? 400 : 500;
        const msg =
          statusCode === 400
            ? message.error
            : 'An internal server error occurred.';
        settleFailure(createHttpError(statusCode, message?.error || msg, msg));
      });

      worker.on('error', (error) => {
        settleFailure(error);
      });

      worker.on('exit', (code) => {
        activeWorkers.delete(worker);
        if (!settled) {
          settleFailure(new Error(`Worker exited unexpectedly with code ${code}.`));
        }
      });
    });
  }

  app.get('/health', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  app.post('/api/primes', async (req, res, next) => {
    try {
      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
        throw createHttpError(400, 'Request body must be a JSON object.');
      }

      const { from, to, algorithm } = req.body;
      const validated = validateGenerationInput(from, to, algorithm);
      const result = await runInWorker(validated);

      database.recordExecution({
        from: result.from,
        to: result.to,
        algorithm: result.algorithm,
        elapsedMs: result.elapsedMs,
        count: result.count,
      });

      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/executions', (req, res, next) => {
    try {
      const { limit, offset } = validatePagination(req.query.limit, req.query.offset);
      const history = database.getExecutions(limit, offset);
      res.status(200).json(history);
    } catch (error) {
      next(error);
    }
  });

  app.use((_req, res) => {
    res.status(404).json({ error: 'Route not found.' });
  });

  app.use((err, _req, res, _next) => {
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
      res.status(400).json({ error: 'Malformed JSON in request body.' });
      return;
    }

    if (err?.type === 'entity.too.large') {
      res.status(413).json({ error: 'Request body exceeds the maximum allowed size.' });
      return;
    }

    if (err?.name === 'ValidationError' || err?.statusCode === 400) {
      res.status(400).json({ error: err.message });
      return;
    }

    if (err?.statusCode === 503) {
      res.status(503).json({ error: err.message });
      return;
    }

    if (err?.statusCode === 500 && err?.exposeMessage) {
      res.status(500).json({ error: err.exposeMessage });
      return;
    }

    res.status(500).json({ error: 'An internal server error occurred.' });
  });

  let httpServer = null;

  function listen(port = DEFAULT_PORT) {
    return new Promise((resolve, reject) => {
      httpServer = app.listen(port, () => resolve(httpServer));
      httpServer.on('error', reject);
    });
  }

  async function shutdown() {
    if (closed) {
      return;
    }
    closed = true;
    shuttingDown = true;

    if (httpServer) {
      await new Promise((resolve) => {
        httpServer.close(() => resolve());
        httpServer.closeIdleConnections();
      });
    }

    if (activeWorkers.size > 0) {
      await Promise.allSettled([...activeWorkers].map((worker) => worker.terminate()));
      activeWorkers.clear();
    }

    database.close();
  }

  return {
    app,
    database,
    listen,
    shutdown,
  };
}

const isDirectRun =
  Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  const rawPort = process.env.PORT;
  const port = rawPort ? Number(rawPort) : DEFAULT_PORT;

  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error(`Invalid PORT environment variable: "${rawPort}".`);
    process.exit(1);
  }

  const instance = createPrimeServer();

  const handleSignal = async (signal) => {
    console.log(`\nReceived ${signal}. Shutting down gracefully...`);
    try {
      await instance.shutdown();
      process.exit(0);
    } catch (error) {
      console.error('Error during shutdown:', error);
      process.exit(1);
    }
  };

  process.once('SIGINT', () => handleSignal('SIGINT'));
  process.once('SIGTERM', () => handleSignal('SIGTERM'));

  instance
    .listen(port)
    .then((server) => {
      const address = server.address();
      const boundPort = typeof address === 'object' && address ? address.port : port;
      console.log(`PrimeForge API server listening on port ${boundPort}`);
    })
    .catch((error) => {
      console.error('Failed to start server:', error);
      instance.database.close();
      process.exit(1);
    });
}
