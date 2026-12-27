import fs from 'node:fs';
import path from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import { openDatabase } from './db/database.js';
import { LibraryRepository } from './db/repository.js';
import { LibraryScanner } from './scanner/libraryScanner.js';
import { ScrapeQueue } from './scraper/scrapeQueue.js';
import { GfriendsAvatarService } from './scraper/gfriendsAvatar.js';
import type {
  ScraperProvider,
  SessionDownloadBinary,
  SessionFetchBuffer,
  SessionFetchText,
} from './scraper/types.js';
import { registerApiRoutes } from './routes/api.js';
import { registerStreamAndMediaRoutes } from './routes/stream.js';
import { initAppPaths, type AppPaths } from './utils/paths.js';
import { upgradeLowResPosters } from './utils/artworkUpgrade.js';

export interface ServerInstance {
  app: FastifyInstance;
  repo: LibraryRepository;
  scanner: LibraryScanner;
  scraper: ScrapeQueue;
  avatars: GfriendsAvatarService;
  paths: AppPaths;
  port: number;
  start: () => Promise<number>;
  stop: () => Promise<void>;
}

export interface CreateServerOptions {
  dataDir?: string;
  defaultDataDir?: string;
  bootstrapPath?: string;
  portableDir?: string | null;
  webDistDir?: string;
  port?: number;
  host?: string;
  customProviders?: ScraperProvider[];
  minVideoBytes?: number;
  javdbFetchText?: SessionFetchText;
  javdbDownloadBinary?: SessionDownloadBinary;
  javdbFetchBuffer?: SessionFetchBuffer;
}

export function createAppServer(opts: CreateServerOptions = {}): ServerInstance {
  const paths = initAppPaths({
    customDir: opts.dataDir,
    defaultDir: opts.defaultDataDir,
    bootstrapPath: opts.bootstrapPath,
    portableDir: opts.portableDir,
  });
  const db = openDatabase(paths.dbPath);
  upgradeLowResPosters(db, paths);
  const repo = new LibraryRepository(db);
  const avatars = new GfriendsAvatarService(repo, paths);
  const scraper = new ScrapeQueue(repo, paths, opts.customProviders, avatars, {
    javdbFetchText: opts.javdbFetchText,
    javdbDownloadBinary: opts.javdbDownloadBinary,
    javdbFetchBuffer: opts.javdbFetchBuffer,
  });
  const scanner = new LibraryScanner(
    repo,
    paths,
    (newIds) => scraper.enqueue(newIds),
    opts.minVideoBytes,
  );

  const settings = repo.getSettings();
  let activePort = opts.port ?? settings.lanPort;
  const host = opts.host ?? (settings.lanEnabled ? '0.0.0.0' : '127.0.0.1');

  const app = Fastify({ logger: false });
  void app.register(cors, { origin: true });

  registerApiRoutes(app, repo, scanner, scraper, avatars, paths);
  registerStreamAndMediaRoutes(app, repo, paths, () => activePort);

  // Serve built React frontend (for both Electron production & LAN mobile browsers)
  const webDistDir = opts.webDistDir ?? path.resolve(process.cwd(), 'dist-web');
  if (fs.existsSync(webDistDir)) {
    void app.register(fastifyStatic, {
      root: webDistDir,
      prefix: '/',
      wildcard: false,
    });

    app.setNotFoundHandler((request, reply) => {
      if (request.url.startsWith('/api/') || request.url.startsWith('/media/')) {
        return reply.code(404).send({ error: 'Not Found' });
      }
      const indexFile = path.join(webDistDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        reply.header('Content-Type', 'text/html; charset=utf-8');
        return reply.send(fs.createReadStream(indexFile));
      }
      return reply.code(404).send({ error: 'Frontend build not found' });
    });
  }

  return {
    app,
    repo,
    scanner,
    scraper,
    avatars,
    paths,
    get port() {
      return activePort;
    },
    async start() {
      await scanner.refreshAllDriveStatuses();
      await app.listen({ port: activePort, host });
      const addr = app.server.address();
      if (addr && typeof addr === 'object') {
        activePort = addr.port;
      }
      return activePort;
    },
    async stop() {
      scraper.stop();
      await scanner.closeAllWatchers();
      if (typeof app.server.closeAllConnections === 'function') {
        app.server.closeAllConnections();
      }
      await app.close();
      db.close();
    },
  };
}
