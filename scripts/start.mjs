// Web modu başlatma: derlenmiş arayüzü ve API'yi tek porttan sunar.
// Masaüstü penceresi / .exe gerekmez. Kullanım: npm run build && npm start
// Ortam: PORT (varsayılan 8787), HOST (varsayılan 0.0.0.0), SERVER_SECRET (oturum imzası için zorunlu önerilir)
import { spawn } from 'node:child_process';
import path from 'node:path';

const server = spawn(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['--prefix', 'server', 'start'], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: { ...process.env },
});

function stop() {
  server.kill();
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
server.on('exit', code => {
  if (code && code !== 130) process.exit(code);
});
