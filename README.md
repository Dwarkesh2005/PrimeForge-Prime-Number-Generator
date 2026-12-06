# PrimeForge

PrimeForge is a prime number generation engine with a command-line interface (CLI) and a lightweight REST API backed by Node.js worker threads and SQLite.

## Features

- Three prime generation strategies implemented from first principles:
  - **Trial Division** (`trial`) with $6k \pm 1$ optimization
  - **Sieve of Eratosthenes** (`sieve`) using `Uint8Array`
  - **Segmented Sieve** (`segmented`) for large upper bounds with bounded memory
- Shared validation and generation engine used by both the CLI and REST API
- Command-line interface built with `node:util` `parseArgs`
- Express REST API with execution history persisted in SQLite (`node:sqlite`)
- Worker thread offloading (`node:worker_threads`) with concurrency cap, request timeouts, and graceful shutdown

## Technology Stack

- **Runtime:** Node.js 24 LTS (`>=24.0.0`, ES modules)
- **Language:** JavaScript (ES6+)
- **HTTP Framework:** Express.js (sole external runtime dependency)
- **Database:** Built-in `node:sqlite` (`DatabaseSync`)
- **CLI Parsing:** Built-in `node:util` (`parseArgs`)
- **Concurrency:** Built-in `node:worker_threads`
- **Testing:** Built-in `node:test` and `node:assert/strict`

## Project Structure

```text
primeforge/
├── src/
│   ├── algorithms/
│   │   ├── trialDivision.js
│   │   ├── sieve.js
│   │   └── segmentedSieve.js
│   ├── generator.js
│   ├── validator.js
│   ├── database.js
│   ├── worker.js
│   ├── cli.js
│   └── server.js
├── tests/
│   ├── generator.test.js
│   └── server.test.js
├── .gitignore
├── package.json
├── package-lock.json
└── README.md
```

## Installation

Prerequisites: **Node.js 24 LTS** or newer.

```bash
npm install
```

## CLI Usage

```bash
node src/cli.js --from 1 --to 100 --algorithm trial
node src/cli.js --from 1 --to 100 --algorithm sieve
node src/cli.js --from 1000000 --to 1010000 --algorithm segmented
node src/cli.js --help
```

Or via npm script:

```bash
npm run cli -- --from 1 --to 10 --algorithm sieve
```

Note: `sieve` is used when `--algorithm` is omitted. Negative lower bounds work with either `--from -10 --to 5` or `--from=-10 --to 5`.

Example output:

```text
PrimeForge

Range     : 1 - 10
Algorithm : sieve
Count     : 4
Time      : 0.12 ms

Primes:
2, 3, 5, 7
```

Invalid arguments print a descriptive error to `stderr` and exit with status code `1`.

## REST API

Start the server (defaults to port `3000`, configurable via `PORT`):

```bash
npm start
```

### `POST /api/primes`

Generates primes in `[from, to]` inclusive and records execution metadata in SQLite before responding.

Request:

```json
{
  "from": 1,
  "to": 10,
  "algorithm": "sieve"
}
```

Response (`200 OK`):

```json
{
  "from": 1,
  "to": 10,
  "algorithm": "sieve",
  "primes": [2, 3, 5, 7],
  "count": 4,
  "elapsedMs": 0.03
}
```

Error responses:
- `400 Bad Request`: Invalid bounds, unsupported algorithm, resource limit exceeded, or malformed JSON.
- `413 Payload Too Large`: Request body exceeds `16kb`.
- `503 Service Unavailable`: Server is at concurrent worker capacity or shutting down.
- `500 Internal Server Error`: Worker failure, worker timeout, or database write failure (stack traces are never exposed).

### `GET /api/executions`

Returns execution history ordered from newest to oldest with pagination (`limit` default `20`, max `100`; `offset` default `0`).

```bash
curl "http://localhost:3000/api/executions?limit=20&offset=0"
```

Response (`200 OK`):

```json
{
  "executions": [
    {
      "id": 1,
      "timestamp": "2026-12-06T13:47:47.064Z",
      "from": 1,
      "to": 10,
      "algorithm": "sieve",
      "elapsedMs": 0.03,
      "count": 4
    }
  ],
  "limit": 20,
  "offset": 0,
  "total": 1
}
```

### `GET /health`

```json
{
  "status": "ok"
}
```

## Algorithms & Complexity

### 1. Trial Division (`trial`)

Tests each odd integer $n$ in the range by checking divisibility by $2$, $3$, and numbers of the form $6k \pm 1$ up to $\lfloor\sqrt{n}\rfloor$.

- **When to use:** Very small ranges or when minimal temporary memory overhead is desired.

### 2. Sieve of Eratosthenes (`sieve`)

Allocates a `Uint8Array(to + 1)` and marks multiples of each prime $p \le \lfloor\sqrt{\text{to}}\rfloor$ starting from $p^2$, then collects primes within `[from, to]`.

- **When to use:** Default choice for general-purpose ranges where `to` is small enough to fit comfortably in memory ($\le 50{,}000{,}000$).

### 3. Segmented Sieve (`segmented`)

Generates base primes up to $\lfloor\sqrt{\text{to}}\rfloor$, then sieves `[from, to]` in fixed `65,536`-element `Uint8Array` blocks. Memory scales with $\sqrt{\text{to}}$ rather than $\text{to}$.

- **When to use:** High ranges (e.g., `1,000,000,000,000` to `1,000,000,100,000`) where a standard sieve would allocate gigabytes of memory.

### Complexity Comparison

Let $N = \text{to}$ and $W = \text{to} - \text{from} + 1$ (excluding output array storage of $O(\pi(\text{to}) - \pi(\text{from}-1))$):

| Algorithm | Time Complexity | Auxiliary Space |
|---|---|---|
| `trial` | $O(W \sqrt{N})$ | $O(1)$ |
| `sieve` | $O(N \log \log N)$ | $O(N)$ |
| `segmented` | $O((\sqrt{N} + W) \log \log N)$ | $O(\sqrt{N} + S)$ where $S = 65{,}536$ |

### Measured Performance

Measured directly on Node.js `v24.11.1` (Windows) via `generatePrimes`:

| Range | `trial` | `sieve` | `segmented` |
|---|---|---|---|
| `1` – `100,000` (9,592 primes) | 3.39 ms | 2.85 ms | 2.66 ms |
| `1` – `500,000` (41,538 primes) | 14.25 ms | 5.35 ms | 5.64 ms |
| `1` – `1,000,000` (78,498 primes) | — (exceeds `trial` width cap) | 3.64 ms | 7.18 ms |
| `10^12` – `10^12 + 100,000` (3,614 primes) | — (exceeds `trial` bound) | — (exceeds `sieve` bound) | 18.06 ms |

## Database Schema

By default, the server persists metadata to `data/primeforge.db` (configurable via `DB_PATH`; tests use `:memory:`). Prime arrays are never stored.

```sql
CREATE TABLE IF NOT EXISTS executions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    timestamp TEXT NOT NULL,
    range_from INTEGER NOT NULL,
    range_to INTEGER NOT NULL,
    algorithm TEXT NOT NULL,
    elapsed_ms REAL NOT NULL,
    prime_count INTEGER NOT NULL
);
```

## Input Validation & Resource Limits

Limits are centralized in `src/validator.js`:

- Both `from` and `to` must be provided safe integers (`Number.isSafeInteger`). Decimals, `NaN`, `Infinity`, and strings are rejected; negative integers are allowed (never prime).
- `from <= to` is enforced.
- Global max range width: `5,000,000`.
- Algorithm-specific caps:
  - `trial`: max width `500,000`, max upper bound `1,000,000,000`
  - `sieve`: max width `5,000,000`, max upper bound `50,000,000`
  - `segmented`: max width `5,000,000`, max upper bound `100,000,000,000,000`
- Pagination caps: `limit` in `1..100` (default `20`), `offset >= 0` (default `0`).

## Error Handling & Resource Management

- **Worker thread isolation:** `POST /api/primes` validates inputs synchronously on the HTTP thread, then runs prime generation in a `node:worker_threads` worker so CPU-bound work does not block the Express event loop.
- **Bounded concurrency:** Active workers are capped at `Math.max(2, Math.min(os.availableParallelism(), 4))`. Excess requests fail fast with HTTP `503` instead of queuing indefinitely.
- **Timeouts & crashes:** Workers exceeding `10,000 ms` are terminated via `worker.terminate()`, and unexpected worker errors or exits release the concurrency slot and return HTTP `500`.
- **Payload & JSON protection:** Request bodies are capped at `16kb`, and malformed JSON is caught by centralized error-handling middleware returning HTTP `400`.
- **Graceful shutdown:** On `SIGINT` or `SIGTERM`, the server stops accepting connections, closes idle keep-alive sockets, terminates active workers, and closes the SQLite connection.

## Running Tests

```bash
npm test
```

Runs `node --test` across `tests/generator.test.js` (unit, validation, boundary, consistency, and CLI tests) and `tests/server.test.js` (REST API integration tests using an in-memory SQLite database).

## Known Limitations

- Results are returned in a single JSON array rather than streamed, which motivates the `5,000,000` range-width cap to keep HTTP responses and memory bounded.
- Inputs are constrained to JavaScript safe integers (`<= 2^53 - 1`), and `segmented` upper bounds are capped at `10^14` so base-prime sieving remains fast within the worker timeout.
- `node:sqlite` is marked experimental in Node.js 24 LTS, emitting a standard runtime warning on startup.
