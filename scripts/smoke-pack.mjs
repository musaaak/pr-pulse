import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');

function npmCmd() {
  return process.platform === 'win32' ? 'npm.cmd' : 'npm';
}

function run(command, args, options = {}) {
  return execFileSync(command, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    ...options,
  });
}

function runNpm(args, options = {}) {
  return run(npmCmd(), args, {
    shell: process.platform === 'win32',
    ...options,
  });
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function listTgzFiles(dir) {
  return fs.readdirSync(dir).filter((name) => name.endsWith('.tgz'));
}

function main() {
  const pkg = readJson(path.join(repoRoot, 'package.json'));
  const expectedVersion = pkg.version;
  const keepTemp = process.env.KEEP_SMOKE_TEMP === '1';
  const tempRoot = makeTempDir('pr-pulse-smoke-');
  const packDir = path.join(tempRoot, 'pack');
  const consumerDir = path.join(tempRoot, 'consumer');
  fs.mkdirSync(packDir, { recursive: true });
  fs.mkdirSync(consumerDir, { recursive: true });

  const beforeTgz = new Set(listTgzFiles(repoRoot));

  try {
    const packOut = runNpm(['pack', '--json', '--pack-destination', packDir], { cwd: repoRoot });
    let tarballName;
    try {
      const parsed = JSON.parse(packOut);
      const entry = Array.isArray(parsed) ? parsed[0] : parsed;
      tarballName = entry?.filename;
    } catch {
      // npm pack --json should work, but fall back to finding the tgz.
      const files = listTgzFiles(packDir);
      tarballName = files[0];
    }

    assert(tarballName, `npm pack did not produce a tarball name. Output:\n${packOut}`);
    const tarballPath = path.join(packDir, tarballName);
    assert(fs.existsSync(tarballPath), `Packed tarball not found: ${tarballPath}`);

    const consumerPkg = {
      name: 'pr-pulse-smoke-consumer',
      private: true,
      type: 'module',
    };
    fs.writeFileSync(path.join(consumerDir, 'package.json'), JSON.stringify(consumerPkg, null, 2) + '\n');

    runNpm(['install', '--no-audit', '--no-fund', tarballPath], { cwd: consumerDir });

    const installedBin = path.join(consumerDir, 'node_modules', 'pr-pulse', 'bin', 'pr-pulse.mjs');
    assert(fs.existsSync(installedBin), `Installed binary not found: ${installedBin}`);

    const versionOut = run(process.execPath, [installedBin, '--version'], { cwd: consumerDir }).trim();
    assert(versionOut === expectedVersion, `Expected --version to print ${expectedVersion}, got: ${versionOut}`);

    const helpOut = run(process.execPath, [installedBin, '--help'], { cwd: consumerDir });
    assert(helpOut.includes('pr-pulse'), `Expected --help output to contain "pr-pulse". Output:\n${helpOut}`);

    const afterTgz = listTgzFiles(repoRoot).filter((name) => !beforeTgz.has(name));
    assert(afterTgz.length === 0, `npm pack left tarball(s) in repo root: ${afterTgz.join(', ')}`);

    console.log(`smoke:pack ok (version ${expectedVersion})`);
  } finally {
    if (!keepTemp) {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    } else {
      console.log(`KEEP_SMOKE_TEMP=1; temp kept at ${tempRoot}`);
    }
  }
}

main();
