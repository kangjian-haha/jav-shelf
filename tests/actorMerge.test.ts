import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase } from '../server/db/database.js';
import { LibraryRepository } from '../server/db/repository.js';

describe('actor alias deduplication & merge', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const d of dirs) {
      fs.rmSync(d, { recursive: true, force: true });
    }
    dirs.length = 0;
  });

  it('merges duplicate actors, migrates movies without duplicates, and prevents future duplicate creation via aliases', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jav-shelf-actor-merge-'));
    dirs.push(tmp);
    const db = openDatabase(path.join(tmp, 'test.sqlite'));
    try {
      const repo = new LibraryRepository(db);
      const drive = repo.createDrive({ name: 'Test', rootPath: tmp });

      const m1 = repo.createMovie({ driveId: drive.id, code: 'SSIS-001', title: 'Movie 1' });
      const m2 = repo.createMovie({ driveId: drive.id, code: 'SONE-002', title: 'Movie 2' });
      const m3 = repo.createMovie({ driveId: drive.id, code: 'SSIS-003', title: 'Movie 3' });

      // Two movies with old name vs new name initially create 2 actor records
      repo.setMovieActors(m1, ['河北彩花']);
      repo.setMovieActors(m2, ['河北彩伽']);

      const beforeActors = repo.listActors();
      expect(beforeActors).toHaveLength(2);
      const oldActor = beforeActors.find((a) => a.name === '河北彩花')!;
      const newActor = beforeActors.find((a) => a.name === '河北彩伽')!;
      const saved = repo.updateActorProfile(oldActor.id, { heightCm: 169, birthplace: '千叶县', isFavorite: true })!;

      // Merge oldActor into newActor
      const merged = repo.mergeActors(newActor.id, [oldActor.id]);
      expect(merged.mergedCount).toBe(1);
      expect(merged.target.name).toBe('河北彩伽');
      expect(merged.target.aliases).toContain('河北彩花');
      expect(merged.target.movieCount).toBe(2);
      expect(merged.target.isFavorite).toBe(true);
      expect(merged.target.favoritedAt).toBe(saved.favoritedAt);
      // Profile fields backfilled from source
      expect(merged.target.heightCm).toBe(169);
      expect(merged.target.birthplace).toBe('千叶县');

      expect(repo.listActors()).toHaveLength(1);

      // Future movie scraped under old name "河北彩花" automatically resolves to "河北彩伽"!
      repo.setMovieActors(m3, ['河北彩花']);
      const afterActors = repo.listActors();
      expect(afterActors).toHaveLength(1);
      expect(afterActors[0].id).toBe(newActor.id);
      expect(afterActors[0].movieCount).toBe(3);
      expect(afterActors[0].isFavorite).toBe(true);

      // Conflict detection works when another actor tries to add an existing alias
      const m4 = repo.createMovie({ driveId: drive.id, code: 'IPX-100', title: 'Movie 4' });
      repo.setMovieActors(m4, ['测试重复名']);
      const other = repo.listActors().find((a) => a.name === '测试重复名')!;
      const conflicts = repo.findActorConflicts(other.id, ['河北彩花']);
      expect(conflicts).toHaveLength(1);
      expect(conflicts[0].id).toBe(newActor.id);
    } finally {
      db.close();
    }
  });
});
