import { execFileSync } from 'node:child_process';
import type { ElectronApplication } from '@playwright/test';

/** Ends a process and everything it started (on Windows, Electron's GPU and worker processes). */
export function killTree(pid: number | undefined): void {
  if (!pid) return;
  try {
    if (process.platform === 'win32') {
      execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      process.kill(pid, 'SIGKILL');
    }
  } catch {
    // already gone
  }
}

/**
 * Closes the app after a test. Closing can hang on CI (e.g. while the voice worker shuts down),
 * and killing only the main process left its children holding the test worker open (a "worker
 * teardown timeout" after every test had passed). So: ask nicely for 10 s, then end the whole tree.
 */
export async function stopApp(app: ElectronApplication | undefined): Promise<void> {
  if (!app) return;
  let proc: ReturnType<ElectronApplication['process']>;
  try {
    proc = app.process();
  } catch {
    return; // restarted: the first process is gone already
  }
  if (proc.exitCode !== null) return;
  const closed = app.close().then(
    () => true,
    () => true,
  );
  const timedOut = new Promise<false>((r) => setTimeout(() => r(false), 10_000));
  if (!(await Promise.race([closed, timedOut]))) killTree(proc.pid);
}
