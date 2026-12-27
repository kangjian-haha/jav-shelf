import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createAppServer } from '../server/app.js';

describe('browser userscript integration APIs', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const d of dirs) {
      fs.rmSync(d, { recursive: true, force: true });
    }
    dirs.length = 0;
  });

  it('batch-checks owned codes with hyphen/casing/FC2 normalization and serves downloadable userscript', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jav-shelf-userscript-'));
    dirs.push(tmp);
    const dataDir = path.join(tmp, 'data');
    const mediaDrive = path.join(tmp, 'driveA');
    fs.mkdirSync(mediaDrive, { recursive: true });

    const srv = createAppServer({ defaultDataDir: dataDir });
    try {
      const drive = srv.repo.createDrive({ name: '移动硬盘A', rootPath: mediaDrive });
      srv.repo.createMovie({
        driveId: drive.id,
        code: 'JUR-897',
        title: 'Test Movie',
        hasSubtitle: true,
        isLtx: true,
        is4k: true,
        totalSizeBytes: 5_000_000_000,
      });
      srv.repo.createMovie({
        driveId: drive.id,
        code: 'FC2-PPV-1234567',
        title: 'FC2 Movie',
        totalSizeBytes: 2_000_000_000,
      });

      const checkRes = await srv.app.inject({
        method: 'POST',
        url: '/api/integration/check-codes',
        payload: { codes: ['jur-897', 'FC2-1234567', 'SSIS-999'] },
      });
      expect(checkRes.statusCode).toBe(200);
      const checkJson = checkRes.json() as {
        matches: Record<string, { code: string; driveName: string; isLtx: boolean; hasSubtitle: boolean; is4k: boolean }>;
      };

      expect(checkJson.matches['JUR897']).toBeDefined();
      expect(checkJson.matches['JUR897'].driveName).toBe('移动硬盘A');
      expect(checkJson.matches['JUR897'].isLtx).toBe(true);
      expect(checkJson.matches['JUR897'].hasSubtitle).toBe(true);
      expect(checkJson.matches['JUR897'].is4k).toBe(true);
      expect(checkJson.matches['FC21234567']?.code).toBe('FC2-PPV-1234567');
      expect(checkJson.matches['SSIS999']).toBeUndefined();

      const scriptRes = await srv.app.inject({
        method: 'GET',
        url: '/api/integration/userscript.user.js?download=1',
      });
      expect(scriptRes.statusCode).toBe(200);
      expect(scriptRes.headers['content-disposition']).toContain('jav-shelf-helper.user.js');
      expect(scriptRes.body).toContain('// ==UserScript==');
      expect(scriptRes.body).toContain('http://127.0.0.1:9821');
      expect(scriptRes.body).toContain('/api/integration/check-codes');
    } finally {
      await srv.stop();
    }
  });
});
