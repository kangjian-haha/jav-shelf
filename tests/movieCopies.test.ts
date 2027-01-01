import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createAppServer } from '../server/app.js';

describe('Movie copies across library directories', () => {
  const restored = 'www.98T.la@SSNI-497_restored.mp4';
  const subtitled = 'SSNI-497-C.mp4';
  let tmp: string;
  let srv: ReturnType<typeof createAppServer>;

  function openLibrary() {
    srv = createAppServer({ dataDir: path.join(tmp, 'data'), minVideoBytes: 1 });
    srv.repo.updateSettings({ autoScrapeOnScan: false, autoThumbnailFallback: false });
  }

  function addDirectory(name: string, file: string) {
    const rootPath = path.join(tmp, name);
    fs.mkdirSync(rootPath);
    fs.writeFileSync(path.join(rootPath, file), name);
    return srv.repo.createDrive({ name, rootPath, autoWatch: false });
  }

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'shelf-copies-'));
    openLibrary();
  });

  afterEach(async () => {
    await srv.stop();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('stores searchable Chinese metadata independently of original and scraped fields', async () => {
    addDirectory('test', subtitled);
    await srv.scanner.scanAllOnlineDrives();
    const [movie] = srv.repo.queryMovies().items;
    srv.repo.updateMovieMetadata(movie.id, { title: 'Title', plot: 'Plot' });
    srv.repo.saveTranslation(movie.id, '中文标题', '中文简介');
    expect(srv.repo.getMovie(movie.id)).toMatchObject({ title: 'Title', plot: 'Plot' });
    srv.repo.updateMovieMetadata(movie.id, { title: 'Edited' });
    expect(srv.repo.queryMovies({ search: '中文标题' }).items[0]).toMatchObject({
      id: movie.id, title: 'Edited', titleZh: '中文标题', plotZh: '中文简介',
    });
    expect(JSON.stringify(srv.repo.getSettings())).not.toContain('中文标题');
  });

  it('keeps both files, filters by either drive, and survives removing the first drive', async () => {
    const a = addDirectory('original', restored);
    const b = addDirectory('sub', subtitled);
    await srv.scanner.scanAllOnlineDrives();
    const library = srv.repo.queryMovies();
    expect(library.total).toBe(1);
    const [movie] = library.items;
    expect(movie).toMatchObject({ code: 'SSNI-497', hasSubtitle: true, isLtx: true, isUncensored: false });
    expect(movie.files).toHaveLength(2);
    expect(srv.repo.getStats()).toMatchObject({ totalMovies: 1, totalSizeBytes: 11 });
    for (const drive of [a, b]) {
      const { items } = srv.repo.queryMovies({ driveId: drive.id });
      expect(items[0].id).toBe(movie.id);
      expect(items[0].files[0].driveId).toBe(drive.id);
      expect(srv.repo.browseFolders(drive.id).movies[0].files[0].driveId).toBe(drive.id);
      expect(srv.repo.getDrive(drive.id)).toMatchObject({ movieCount: 1, totalSizeBytes: drive.name.length });
      const file = movie.files.find((f) => f.driveId === drive.id)!;
      const res = await srv.app.inject({ method: 'GET', url: `/api/stream/${file.id}` });
      expect(res.body).toBe(drive.name);
    }
    const copies = srv.repo.getDuplicateMovieGroups();
    expect(copies.totalGroups).toBe(1);
    expect(copies.groups[0].movies.map(m => m.files[0].fileName).sort()).toEqual([subtitled, restored]);
    srv.repo.updateDrive(a.id, { isOnline: false });
    expect(srv.repo.getStats().onlineMovies).toBe(1);
    expect(srv.repo.queryMovies({ onlineOnly: true }).items[0].files[0].driveId).toBe(b.id);
    srv.repo.updateDrive(a.id, { isOnline: true });
    srv.repo.updateDrive(b.id, { isOnline: false });
    srv.repo.deleteDrive(a.id);
    expect(srv.repo.getMovie(movie.id)).toMatchObject({
      driveId: b.id, totalSizeBytes: 3, files: [{ driveId: b.id, fileName: subtitled }],
    });
    expect(fs.existsSync(path.join(a.rootPath, restored))).toBe(true);
  });

  it('does not assign a neighboring file’s NFO code to a different recognized movie', async () => {
    const a = addDirectory('A', subtitled);
    fs.writeFileSync(path.join(a.rootPath, 'SSNI-497-C.nfo'), '<movie><num>SSNI-497</num></movie>');
    fs.writeFileSync(path.join(a.rootPath, 'SSNI-498.mp4'), 'different movie');
    await srv.scanner.scanDrive(a.id);
    expect(srv.repo.queryMovies({ sortBy: 'code_asc' }).items.map(m => m.code)).toEqual(['SSNI-497', 'SSNI-498']);
  });

  it('distinguishes split parts from copies and keeps unrecognized filenames local', async () => {
    const a = addDirectory('A', 'movie.mp4');
    const b = addDirectory('B', 'movie.mp4');
    const first = path.join(a.rootPath, 'ipx00127-CD1.mp4');
    fs.writeFileSync(first, 'part one');
    fs.writeFileSync(path.join(b.rootPath, 'IPX-127-CD2.mp4'), 'part two');
    await srv.scanner.scanAllOnlineDrives();
    const { items } = srv.repo.queryMovies();
    expect(items.filter(m => m.code === 'movie')).toHaveLength(2);
    const movie = items.find(m => m.code === 'IPX-127')!;
    expect(movie.files.map(f => f.partNumber)).toEqual([1, 2]);
    expect(srv.repo.getDuplicateMovieGroups().totalGroups).toBe(0);
    fs.unlinkSync(first);
    await srv.scanner.scanDrive(a.id);
    expect(srv.repo.getMovie(movie.id)).toMatchObject({ driveId: b.id, files: [{ partNumber: 2 }] });
  });

  it('merges old records once and keeps manual edits, tags, actors and independent resume points', async () => {
    const a = addDirectory('A', restored);
    const b = addDirectory('B', subtitled);
    for (const [drive, fileName, code, pos] of [[a, restored, 'SSNI-497', 30], [b, subtitled, 'ssni497', 80]] as const) {
      const id = srv.repo.createMovie({ driveId: drive.id, code, title: code });
      const fileId = srv.repo.upsertMovieFile({
        movieId: id, driveId: drive.id, relativePath: fileName, fileName, extension: '.mp4',
        partNumber: 1, partLabel: null, sizeBytes: 1, mtimeMs: Date.now(), durationSec: 600,
      });
      srv.repo.updateFileProgress(id, fileId, pos);
      srv.repo.recordPlay(id);
      srv.repo.addTagToMovie(id, drive.name, 'custom');
      srv.repo.updateMovieMetadata(id, drive.id === a.id
        ? { isFavorite: true, actors: ['演员甲'], notes: 'A', isUncensored: true, isLeaked: true }
        : { manualLocked: true, title: '手动标题', notes: 'B', hasSubtitle: true });
    }
    await srv.stop();
    openLibrary();
    const { items, total } = srv.repo.queryMovies();
    expect(total).toBe(1);
    expect(items[0]).toMatchObject({
      title: '手动标题', isFavorite: true, manualLocked: true, playCount: 2, durationSec: 600,
      hasSubtitle: true, isUncensored: true, isLeaked: true, actors: [{ name: '演员甲' }],
    });
    expect(items[0].tags.map(t => t.name).sort()).toEqual(['A', 'B']);
    expect(items[0].notes).toContain('A');
    expect(items[0].notes).toContain('B');
    expect(items[0].files.map(f => f.resumeSec).sort()).toEqual([30, 80]);
    await srv.stop();
    openLibrary();
    await srv.scanner.scanAllOnlineDrives();
    expect(srv.repo.queryMovies().total).toBe(1);
    expect(srv.repo.getMovie(items[0].id)?.playCount).toBe(2);
  });
});
