import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppServer } from '../server/app.js';

describe('batch library operations', () => {
  let tmp: string;
  let server: ReturnType<typeof createAppServer>;
  let driveId: string;
  let scraped: string[];

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'shelf-batch-'));
    scraped = [];
    server = createAppServer({
      dataDir: path.join(tmp, 'db'),
      minVideoBytes: 1,
      customProviders: [{
        id: 'custom',
        name: 'Local fixture',
        async scrape(code) {
          scraped.push(code);
          return { source: 'custom', code, title: code, actors: [], tags: [], extrafanartUrls: [] };
        },
      }],
    });
    server.repo.updateSettings({ autoScrapeOnScan: false, scraperOrder: ['custom'], scraperDelayMs: 300 });
    const rootPath = path.join(tmp, 'media');
    fs.mkdirSync(rootPath);
    driveId = server.repo.createDrive({ name: 'test', rootPath, autoWatch: false }).id;
  });

  afterEach(async () => {
    await server.stop();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('queues each real movie once in request order, even during a running scrape', async () => {
    const { repo, scraper } = server;
    const ids = ['ABC-001', 'ABC-002', 'ABC-003'].map((code) => repo.createMovie({ driveId, code, title: code }));
    expect(scraper.enqueue([ids[2], ids[0], ids[2], 'missing'])).toBe(2);
    expect(scraper.enqueue([ids[0], ids[2], ids[1]])).toBe(1);
    expect(scraper.getStatus().queuedCount).toBe(2);
    expect(repo.getMovie(ids[0])?.scrapeStatus).toBe('queued');
    await vi.waitFor(() => expect(scraper.getStatus().running).toBe(false), { timeout: 3000 });
    expect(scraped).toEqual(['ABC-003', 'ABC-001', 'ABC-002']);
    expect(repo.getPendingScrapeMovieIds()).toEqual([]);
  });

  it('keeps actor counts and movie associations correct across pages and searches', async () => {
    const { repo, app } = server;
    const first = repo.createMovie({ driveId, code: 'ABC-001', title: 'first' });
    const other = repo.createMovie({ driveId, code: 'ABC-002', title: 'other' });
    repo.setMovieActors(first, ['Ada', 'Ben', 'Clio'], { Ada: 'female', Ben: 'male', Clio: 'female' });
    repo.setMovieActors(other, ['Ada']);
    const ada = repo.listActors('Ada')[0];
    repo.updateActorProfile(ada.id, { aliases: ['Alias A'] });
    repo.updateActorAvatar(ada.id, 'actors/ada.png');
    repo.addTagToMovie(first, 'Blue');
    repo.addTagToMovie(other, 'Green');
    const page = await app.inject({ method: 'GET', url: '/api/actors?gender=female&page=2&pageSize=1' });
    expect(page.json()).toMatchObject({
      items: [{ name: 'Clio' }], genderCounts: { all: 3, female: 2, male: 1 },
      withAvatarCount: 1, totalWithAvatarCount: 1,
    });
    const actors = repo.getActorPage('Alias A', 'all', 1, 1);
    expect(actors.genderCounts.all).toBe(1);
    expect(actors.items[0].movieCount).toBe(2);
    const movies = repo.queryMovies({ search: 'Alias A', sortBy: 'code_asc' });
    expect(movies.items.map(m => m.tags.map(t => t.name))).toEqual([['Blue'], ['Green']]);
    expect(movies.items.map(m => m.actors.length)).toEqual([3, 1]);
    expect(repo.queryMovies({ search: 'Green' }).items.map(m => m.id)).toEqual([other]);
    expect(repo.queryMovies({ search: 'ABC-00', page: 2, pageSize: 1, sortBy: 'code_asc' }).items[0].id).toBe(other);
  });

  it('paginates duplicate groups without changing global totals or mixing files', async () => {
    const { repo, app } = server;
    for (const code of ['ABC-001', 'ABC-002']) {
      const movieId = repo.createMovie({ driveId, code, title: code });
      for (const size of [100, code === 'ABC-001' ? 20 : 30]) {
        const fileName = `${code}-${size}.mp4`;
        repo.upsertMovieFile({
          movieId, driveId, relativePath: fileName, fileName, extension: '.mp4',
          partNumber: 1, partLabel: null, sizeBytes: size, mtimeMs: 1,
        });
      }
    }
    const res = await app.inject({ method: 'GET', url: '/api/movies/duplicates?page=2&pageSize=1' });
    expect(res.json()).toMatchObject({
      totalGroups: 2, totalDuplicateMovies: 4, reclaimableBytes: 50,
      groups: [{ displayCode: 'ABC-001', movies: [{ totalSizeBytes: 100 }, { totalSizeBytes: 20 }] }],
    });
    expect(repo.getAnalytics().summary).toMatchObject({ duplicateGroupsCount: 2, reclaimableBytes: 50 });
    expect(repo.getDuplicateMovieGroups().groups).toHaveLength(2);
  });

  it('keeps indexed files when traversal fails, then prunes only missing files on a complete scan', async () => {
    const root = path.join(tmp, 'media');
    fs.writeFileSync(path.join(root, 'ABC-001.mp4'), 'test');
    fs.writeFileSync(path.join(root, 'ABC-001.nfo'), '<movie><title>First</title></movie>');
    expect((await server.scanner.scanDrive(driveId)).addedMovies).toBe(1);
    expect(server.repo.queryMovies().items[0].title).toBe('First');
    expect((await server.scanner.scanDrive(driveId)).updatedFiles).toBe(0);
    fs.renameSync(root, path.join(tmp, 'original'));
    fs.writeFileSync(root, 'not a directory');
    expect((await server.scanner.scanDrive(driveId)).error).toBeTruthy();
    expect(server.repo.queryMovies().total).toBe(1);
    fs.unlinkSync(root);
    fs.mkdirSync(root);
    expect((await server.scanner.scanDrive(driveId)).removedFiles).toBe(1);
    expect(server.repo.queryMovies().total).toBe(0);
  });
});
