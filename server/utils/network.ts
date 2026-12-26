import os from 'node:os';
import QRCode from 'qrcode';

export interface LanAddressInfo {
  interfaceName: string;
  ip: string;
  url: string;
}

export function getLanAddresses(port: number): LanAddressInfo[] {
  const interfaces = os.networkInterfaces();
  const results: LanAddressInfo[] = [];

  for (const [name, entries] of Object.entries(interfaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family === 'IPv4' && !entry.internal) {
        results.push({
          interfaceName: name,
          ip: entry.address,
          url: `http://${entry.address}:${port}`,
        });
      }
    }
  }

  // Prefer typical private LAN subnets (192.168.x.x, 10.x.x.x, 172.16-31.x.x)
  results.sort((a, b) => scoreIp(b.ip) - scoreIp(a.ip));
  return results;
}

function scoreIp(ip: string): number {
  if (ip.startsWith('192.168.')) return 30;
  if (ip.startsWith('10.')) return 20;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(ip)) return 15;
  return 5;
}

export async function generateQrDataUrl(text: string): Promise<string> {
  return QRCode.toDataURL(text, {
    width: 240,
    margin: 2,
    color: {
      dark: '#141416',
      light: '#f5f2eb',
    },
  });
}
