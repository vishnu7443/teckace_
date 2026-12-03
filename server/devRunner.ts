import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const viteBin = resolve(process.cwd(), 'node_modules', 'vite', 'bin', 'vite.js');
if (!existsSync(viteBin)) {
  process.stderr.write(`Vite binary not found at ${viteBin}. Run npm install first.\n`);
  process.exit(1);
}

const apiChild = spawn(
  process.execPath,
  ['--no-warnings', '--experimental-strip-types', 'server/index.ts'],
  {
    stdio: ['inherit', 'pipe', 'pipe'],
    env: { ...process.env, TEKACE_DEV_PROXY: '1' },
  },
);

let viteChild: ChildProcess | null = null;
let fallbackViteTimer: ReturnType<typeof setTimeout> | null = null;
let shuttingDown = false;
let viteStarted = false;

function startVite(): void {
  if (viteStarted || shuttingDown) {
    return;
  }
  viteStarted = true;
  if (fallbackViteTimer) {
    clearTimeout(fallbackViteTimer);
    fallbackViteTimer = null;
  }

  viteChild = spawn(process.execPath, [viteBin, ...process.argv.slice(2)], {
    stdio: 'inherit',
    env: process.env,
  });

  viteChild.on('exit', (code) => {
    shutdown(code ?? 0);
  });
}

function killTree(child: ChildProcess | null): void {
  if (child?.pid === undefined || child.killed) {
    return;
  }
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    return;
  }
  child.kill('SIGTERM');
}

function shutdown(exitCode = 0): void {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  if (fallbackViteTimer) {
    clearTimeout(fallbackViteTimer);
    fallbackViteTimer = null;
  }

  killTree(viteChild);

  if (apiChild.exitCode === null && !apiChild.killed) {
    apiChild.kill('SIGINT');
    setTimeout(() => {
      killTree(apiChild);
      process.exit(exitCode);
    }, 1200);
    return;
  }

  setTimeout(() => {
    process.exit(exitCode);
  }, 150);
}

apiChild.stdout.on('data', (chunk: Buffer) => {
  const text = chunk.toString('utf8');
  process.stdout.write(text);
  if (text.includes('[TEKACE PGSQL API] Listening')) {
    startVite();
  }
});

apiChild.stderr.on('data', (chunk: Buffer) => {
  process.stderr.write(chunk);
});

apiChild.on('exit', (code) => {
  if (!shuttingDown) {
    process.stderr.write(`[TEKACE PGSQL API] Exited unexpectedly with code ${String(code ?? 1)}\n`);
    shutdown(code ?? 1);
  }
});

// Safety fallback if API readiness line arrives late or custom PORT wrapper suppressed banner
fallbackViteTimer = setTimeout(() => {
  if (!shuttingDown && apiChild.exitCode === null) {
    startVite();
  }
}, 8000);

process.on('SIGINT', () => {
  shutdown(0);
});
process.on('SIGTERM', () => {
  shutdown(0);
});
