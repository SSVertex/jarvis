import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const desktopMode = !process.argv.includes('--web');
const webDir = path.join(root, 'web');
const serverDir = path.join(root, 'server');
const rustDir = path.join(root, 'rust');
const tsxCli = path.join(serverDir, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const tscCli = path.join(webDir, 'node_modules', 'typescript', 'bin', 'tsc');
const viteCli = path.join(webDir, 'node_modules', 'vite', 'bin', 'vite.js');
const rustBin = path.join(os.homedir(), '.cargo', 'bin');
const cargo = process.env.CARGO || (
  process.platform === 'win32' ? path.join(rustBin, 'cargo.exe') : 'cargo'
);
const toolEnv = { ...process.env };
const pathKey = Object.keys(toolEnv).find(key => key.toLowerCase() === 'path') || 'PATH';
toolEnv[pathKey] = `${rustBin}${path.delimiter}${toolEnv[pathKey] || ''}`;
const children = [];
let buildChild;
let stopping = false;

function prefixOutput(stream, target, tag, onLine) {
  const lines = createInterface({ input: stream });
  lines.on('line', line => {
    target.write(`${tag} ${line}\n`);
    onLine?.(line);
  });
}

function start(name, command, args, options = {}) {
  const child = spawn(command, args, {
    cwd: options.cwd || root,
    env: options.env || toolEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
    detached: process.platform !== 'win32',
  });
  const entry = { name, child, optional: options.optional || false, ready: false };
  children.push(entry);

  const trackReadiness = line => {
    if (name === 'sunucu' && line.includes('Jarvis sunucusu:')) entry.ready = true;
    if (name === 'arayüz' && line.includes('Local:')) entry.ready = true;
  };
  if (child.stdout) prefixOutput(child.stdout, process.stdout, `[${name}]`, trackReadiness);
  if (child.stderr) prefixOutput(child.stderr, process.stderr, `[${name}]`, trackReadiness);
  child.on('error', error => {
    console.error(`[${name}] Başlatılamadı: ${error.message}`);
    if (!entry.optional && !stopping) void shutdown(1);
  });
  child.on('exit', (code, signal) => {
    if (stopping) return;
    if (entry.optional) {
      if (code && code !== 130) console.warn(`[${name}] kapandı (${code ?? signal}); Jarvis çalışmaya devam edecek.`);
      return;
    }
    console.log(`[${name}] kapandı (${code ?? signal}).`);
    void shutdown(code || 0);
  });
  return entry;
}

function waitForReady(entry, timeoutMs = 120_000) {
  const startedAt = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      if (stopping) return reject(new Error('Başlatma durduruldu.'));
      if (entry.ready) return resolve();
      if (entry.child.exitCode !== null) {
        return reject(new Error(`${entry.name} hazır olmadan kapandı.`));
      }
      if (Date.now() - startedAt >= timeoutMs) {
        return reject(new Error(`${entry.name} ${Math.round(timeoutMs / 1000)} saniyede hazır olmadı.`));
      }
      setTimeout(check, 300);
    };
    check();
  });
}

function runBuild(label, script, args) {
  return new Promise((resolve, reject) => {
    console.log(`[derleme] ${label}`);
    buildChild = spawn(process.execPath, [script, ...args], {
      cwd: webDir,
      env: toolEnv,
      stdio: 'inherit',
      windowsHide: true,
    });
    buildChild.once('error', error => {
      buildChild = undefined;
      reject(error);
    });
    buildChild.once('exit', code => {
      buildChild = undefined;
      if (code === 0) resolve();
      else reject(new Error(`${label} başarısız oldu (kod ${code}).`));
    });
  });
}

function findEdge() {
  if (process.platform !== 'win32') {
    throw new Error('Masaüstü penceresi şu anda Windows için yapılandırıldı.');
  }
  const candidates = [
    process.env.EDGE_PATH,
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
  ].filter(Boolean);
  const edge = candidates.find(candidate => existsSync(candidate));
  if (!edge) throw new Error('Microsoft Edge bulunamadı. EDGE_PATH ile msedge.exe konumunu belirtebilirsin.');
  return edge;
}

function terminate(entry) {
  const { child } = entry;
  if (!child.pid || child.exitCode !== null) return Promise.resolve();
  if (process.platform !== 'win32') {
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {
      child.kill('SIGTERM');
    }
    return Promise.resolve();
  }
  return new Promise(resolve => {
    const killer = spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
    });
    const fallback = setTimeout(() => {
      child.kill();
      resolve();
    }, 3000);
    killer.once('error', () => {
      clearTimeout(fallback);
      child.kill();
      resolve();
    });
    killer.once('exit', () => {
      clearTimeout(fallback);
      resolve();
    });
  });
}

async function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  buildChild?.kill();
  await Promise.all([...children].reverse().map(terminate));
  process.exitCode = code;
}

process.on('SIGINT', () => void shutdown(0));
process.on('SIGTERM', () => void shutdown(0));

async function main() {
  for (const [label, file] of [
    ['Vite', viteCli],
    ['TypeScript', tscCli],
    ['TypeScript sunucusu', tsxCli],
  ]) {
    if (!existsSync(file)) throw new Error(`${label} bulunamadı. Önce "npm run setup" çalıştır.`);
  }

  if (desktopMode) {
    await runBuild('arayüz derlemesi', tscCli, ['-b']);
    await runBuild('arayüz paketlemesi', viteCli, ['build']);
  }
  if (stopping) return;

  const serverEnv = { ...toolEnv };
  if (desktopMode) serverEnv.HOST = '127.0.0.1';

  start('yerel TTS', cargo, ['run', '--locked', '-p', 'jarvis-server'], {
    cwd: rustDir,
    optional: true,
    env: {
      ...toolEnv,
      RUST_SERVER_ADDR: '127.0.0.1:8788',
      JARVIS_DATA_FILE: path.join(serverDir, 'data', 'rust-tts-state.json'),
    },
  });

  const api = start('sunucu', process.execPath, [
    tsxCli,
    ...(desktopMode ? [] : ['watch']),
    'src/index.ts',
  ], {
    cwd: serverDir,
    env: serverEnv,
  });

  const web = desktopMode
    ? undefined
    : start('arayüz', process.execPath, [viteCli], { cwd: webDir });

  await Promise.all([
    waitForReady(api),
    ...(web ? [waitForReady(web)] : []),
  ]);
  if (stopping) return;

  if (!desktopMode) {
    console.log('Web geliştirme sunucusu: http://localhost:5173');
    return;
  }

  const edge = findEdge();
  const profile = path.join(
    process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'),
    'Jarvis',
    'EdgeProfile',
  );
  mkdirSync(profile, { recursive: true });
  console.log('Jarvis masaüstü penceresi açılıyor. Kapatmak için pencereyi kapatın veya Ctrl+C kullanın.');
  start('Jarvis penceresi', edge, [
    '--app=http://127.0.0.1:8787',
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-mode',
    '--start-fullscreen',
  ], { cwd: root });
}

main().catch(async error => {
  console.error(error.message);
  await shutdown(1);
});
