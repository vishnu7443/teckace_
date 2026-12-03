import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createRequestHandler } from './appHandler.ts';
import { createPostgresGateway, initializePostgresSchema, type PostgresGateway } from './db.ts';

const PORT = Number.parseInt(process.env.PORT ?? '8787', 10) || 8787;
const HOST = process.env.HOST ?? (process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1');

async function main(): Promise<void> {
  let gateway: PostgresGateway | null = null;
  let requestHandler: ((req: IncomingMessage, res: ServerResponse) => Promise<void>) | null = null;
  let readyPromise: Promise<void> | null = null;

  const server = createServer((req, res) => {
    if (requestHandler) {
      void requestHandler(req, res);
      return;
    }
    if (readyPromise) {
      void readyPromise
        .then(() => {
          if (requestHandler) {
            return requestHandler(req, res);
          }
          res.statusCode = 503;
          res.end('Database initializing');
          return undefined;
        })
        .catch(() => {
          res.statusCode = 500;
          res.end('Database initialization failed');
        });
      return;
    }
    res.statusCode = 503;
    res.end('Server initializing');
  });

  // Acquire exclusive TCP port BEFORE opening PGlite dataDir so a duplicate start
  // fails fast with EADDRINUSE instead of touching/corrupting an active WAL directory.
  await new Promise<void>((resolve, reject) => {
    const onErr = (err: Error) => {
      reject(err);
    };
    server.once('error', onErr);
    server.listen(PORT, HOST, () => {
      server.off('error', onErr);
      resolve();
    });
  });

  readyPromise = (async () => {
    const gw = createPostgresGateway();
    gateway = gw;
    await initializePostgresSchema(gw);
    const serveStatic =
      process.env.TEKACE_DEV_PROXY !== '1' &&
      (process.env.NODE_ENV === 'production' || process.env.SERVE_STATIC === 'true');
    requestHandler = createRequestHandler(gw, { serveStatic });
    process.stdout.write(
      `[TEKACE PGSQL API] Listening on http://${HOST}:${String(PORT)} (engine=${gw.engine}, static=${String(serveStatic)})\n`,
    );
  })();

  await readyPromise;

  let shuttingDown = false;
  const shutdown = (): void => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    server.close(() => {
      const closeDb = gateway ? gateway.close() : Promise.resolve();
      void closeDb.finally(() => {
        process.exit(0);
      });
    });
    if (typeof server.closeAllConnections === 'function') {
      server.closeAllConnections();
    }
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err: unknown) => {
  console.error('[TEKACE PGSQL API] Failed to start:', err);
  process.exit(1);
});
