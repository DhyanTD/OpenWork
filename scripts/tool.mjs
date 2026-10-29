import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
const root = resolve(import.meta.dirname, '..');
const local = resolve(root, '.toolchain');
const env = { ...process.env };
if (existsSync(resolve(local, 'cargo/bin/cargo'))) {
  env.CARGO_HOME = resolve(local, 'cargo');
  env.RUSTUP_HOME = resolve(local, 'rustup');
  env.PATH = `${resolve(local, 'cargo/bin')}:${env.PATH}`;
}
env.CARGO_BUILD_JOBS ??= '4';
const run = (cmd, args, cwd = root) => new Promise((ok) => {
  const child = spawn(cmd, args, { cwd, env, stdio: 'inherit' });
  child.on('error', (error) => { process.stderr.write(`${error.message}\n`); ok(1); });
  child.on('exit', (code) => ok(code ?? 1));
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => child.kill(signal));
});
const [mode, ...args] = process.argv.slice(2);
let code;
if (mode === 'cargo') code = await run('cargo', args, resolve(root, 'src-tauri'));
else if (mode === 'browser') {
  code = await run('cargo', ['build', '--no-default-features', '--bin', 'open-work-core'], resolve(root, 'src-tauri'));
  if (!code) { env.OPEN_WORK_BROWSER_DEV = '1'; code = await run('pnpm', ['web:dev']); }
} else code = await run('pnpm', ['exec', 'tauri', ...args]);
process.exit(code);
