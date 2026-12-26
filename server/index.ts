import { createAppServer } from './app.js';
import { getLanAddresses } from './utils/network.js';

async function main() {
  const portEnv = process.env.PORT ? Number.parseInt(process.env.PORT, 10) : undefined;
  const server = createAppServer({ port: portEnv });
  const activePort = await server.start();
  const lan = getLanAddresses(activePort);

  console.log(`\n  JAV Shelf Server running:`);
  console.log(`  ➜ Local:  http://127.0.0.1:${activePort}`);
  for (const entry of lan) {
    console.log(`  ➜ LAN:    ${entry.url} (${entry.interfaceName})`);
  }
  console.log(`  ➜ Data:   ${server.paths.dataDir}\n`);

  const shutdown = async () => {
    await server.stop();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Failed to start JAV Shelf server:', err);
  process.exit(1);
});
