// Ultron audio regression test: the packaged legacy voice must stay available
// even when a cloud voice is configured, without making a network request.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import express from 'express';

// Legacy War-mode recordings remain the source even when a cloud voice is set.
process.env.ELEVENLABS_API_KEY = 'test-key';
process.env.ULTRON_VOICE_ID = 'test-ultron-voice';
process.env.MOCK = '1';

const { initUltron, ultronRouter } = await import('./ultron/index.js');
initUltron({ jarvisSes: () => ({ model: 'browser', voice: '', speed: 1 }) });

const app = express();
app.use(ultronRouter());
const server = app.listen(0, '127.0.0.1');
await new Promise<void>((resolve, reject) => {
  server.once('listening', resolve);
  server.once('error', reject);
});

try {
  const address = server.address() as AddressInfo;
  const base = `http://127.0.0.1:${address.port}`;
  const sceneResponse = await fetch(`${base}/api/ultron/sahne`);
  assert.equal(sceneResponse.status, 200);
  const scene = await sceneResponse.json() as { satirlar: { id: string; ses: string | null }[] };
  const line = scene.satirlar.find(item => item.id === 'u1');
  assert.ok(line?.ses, 'legacy Ultron line is advertised when ElevenLabs is configured');

  const clipResponse = await fetch(`${base}${line.ses}`);
  assert.equal(clipResponse.status, 200);
  assert.match(clipResponse.headers.get('content-type') ?? '', /audio\/mpeg/);
  const clip = Buffer.from(await clipResponse.arrayBuffer());
  const audioDirectory = path.resolve(process.cwd(), '../scenes/ultron/audio');
  const legacyName = fs.readdirSync(audioDirectory).find(name => /^u1-[a-f0-9]{10}\.mp3$/i.test(name));
  assert.ok(legacyName, 'packaged legacy voice clip exists');
  assert.deepEqual(clip, fs.readFileSync(path.join(audioDirectory, legacyName)), 'the original recording is served unchanged');
  console.log('✓ Eski Ultron Savaş Modu kaydı, bulut sesi ayarlı olsa da aynen çalınabilir');
} finally {
  await new Promise<void>(resolve => server.close(() => resolve()));
}
