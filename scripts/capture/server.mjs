// Receives frames posted by browser.js and writes them to disk.
//
//   node scripts/capture/server.mjs <outDir>
//
// Listens on 127.0.0.1:5199 only. Each POST /<name> carries a canvas data
// URL; the decoded image is written to <outDir>/<name>.
import { createServer } from 'node:http';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const PORT = 5199;
const outDir = resolve(process.argv[2] ?? 'capture-out');
mkdirSync(outDir, { recursive: true });

const SAFE_NAME = /^[\w.-]+$/;

createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') return res.end();

  const name = decodeURIComponent((req.url ?? '').slice(1));
  if (req.method !== 'POST' || !SAFE_NAME.test(name)) {
    res.statusCode = 400;
    return res.end('POST /<file-name>');
  }

  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const dataUrl = Buffer.concat(chunks).toString();
    const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
    writeFileSync(join(outDir, name), Buffer.from(base64, 'base64'));
    res.end('ok');
  });
}).listen(PORT, '127.0.0.1', () => console.log(`capture server → ${outDir}`));
