import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { createAppServer } from '../server/app.js';

it('persists actor favorites independently of movies and filters before pagination', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shelf-favorites-'));
  let server = createAppServer({ dataDir });
  try {
    const { app, repo } = server;
    const drive = repo.createDrive({ name: 'test', rootPath: dataDir, autoWatch: false });
    const movie = repo.createMovie({ driveId: drive.id, code: 'TEST-101', title: 'Test' });
    repo.setMovieActors(movie, ['Ada', 'Ben', 'Clio', 'Dana'], {
      Ada: 'female', Ben: 'male', Clio: 'female', Dana: 'female',
    });
    const [ada, ben, clio] = repo.listActors();
    expect(ada).toMatchObject({ isFavorite: false, favoritedAt: null });
    const favorite = async (id: string, isFavorite: boolean) => {
      const res = await app.inject({ method: 'PATCH', url: `/api/actors/${id}`, payload: { isFavorite } });
      expect(res.statusCode).toBe(200);
      return res.json();
    };
    vi.setSystemTime(new Date('2025-03-01T10:00:00Z'));
    const saved = await favorite(ada.id, true);
    expect(saved.favoritedAt).toBe('2025-03-01T10:00:00.000Z');
    await favorite(ben.id, true);
    vi.setSystemTime(new Date('2025-03-02T10:00:00Z'));
    const latest = await favorite(clio.id, true);
    expect((await favorite(ada.id, true)).favoritedAt).toBe(saved.favoritedAt);
    vi.useRealTimers();
    expect(repo.getMovie(movie)?.isFavorite).toBe(false);
    repo.updateMovieMetadata(movie, { isFavorite: true });
    repo.updateActorProfile(ada.id, { name: 'Ada New', aliases: ['Former name'] });
    const page = await app.inject('/api/actors?page=1&pageSize=1&gender=female&favoriteOnly=true');
    expect(page.json()).toMatchObject({
      items: [{ id: clio.id }], favoriteCount: 2, genderCounts: { female: 2, male: 1, all: 3 },
    });
    const second = await app.inject('/api/actors?page=2&pageSize=1&gender=female&favoriteOnly=true');
    expect(second.json().items[0].id).toBe(ada.id);
    const search = await app.inject('/api/actors?page=1&search=Former&gender=female&favoriteOnly=true');
    expect(search.json()).toMatchObject({ favoriteCount: 1, items: [{ id: ada.id, name: 'Ada New' }] });
    expect(await favorite(ben.id, false)).toMatchObject({ isFavorite: false, favoritedAt: null });
    expect(repo.getMovie(movie)?.isFavorite).toBe(true);
    const { target } = repo.mergeActors(ada.id, [clio.id]);
    expect(target.favoritedAt).toBe(latest.favoritedAt);
    await server.stop();
    server = createAppServer({ dataDir });
    expect(server.repo.getActor(ada.id)).toMatchObject({ isFavorite: true, favoritedAt: latest.favoritedAt });
    expect(server.repo.getActor(ben.id)).toMatchObject({ isFavorite: false, favoritedAt: null });
  } finally {
    vi.useRealTimers();
    await server.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
