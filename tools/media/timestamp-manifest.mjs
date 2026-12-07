#!/usr/bin/env node
/**
 * RFC 3161 Trusted Timestamping helper for PhysicsVizLab build receipts (ADR-054).
 *
 * Anchors `deliverables/PhysicsVizLab合集/许可与校验/BUILD_SHA256.json` to an external
 * RFC 3161 Time Stamping Authority (TSA) so authorship & release timing can be
 * cryptographically verified years later even offline.
 *
 * Usage:
 *   corepack pnpm provenance:timestamp -- --check-env
 *   corepack pnpm provenance:timestamp -- --request [--in <file>] [--out-dir <dir>]
 *   corepack pnpm provenance:timestamp -- --stamp [--tsa <url>] [--in <file>] [--out-dir <dir>]
 *   corepack pnpm provenance:timestamp -- --verify --ca <tsa-ca.pem> [--untrusted <tsa.crt>] [--in <file>] [--tsr <file>]
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgv } from '../storyboard/lib/cli.mjs';

const DEFAULT_MANIFEST = 'deliverables/PhysicsVizLab合集/许可与校验/BUILD_SHA256.json';
const DEFAULT_TSA_URL = process.env.PVL_TSA_URL?.trim() || 'https://freetsa.org/tsr';

function findOpenSsl() {
  const candidates = [process.env.OPENSSL_BIN, 'openssl'].filter(Boolean);
  for (const bin of candidates) {
    try {
      const version = execFileSync(bin, ['version'], { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
      return { bin, version };
    } catch {
      // try next candidate
    }
  }
  return null;
}

const { hasFlag, flagValue } = parseArgv(process.argv.slice(2), {
  flagsWithValue: ['--in', '--out-dir', '--tsa', '--tsr', '--ca', '--untrusted'],
});

const inputFile = resolve(flagValue('--in', DEFAULT_MANIFEST));
const outDir = resolve(flagValue('--out-dir', dirname(inputFile)));
const tsaUrl = flagValue('--tsa', DEFAULT_TSA_URL);
const tsqPath = join(outDir, 'BUILD_SHA256.tsq');
const tsrPath = resolve(flagValue('--tsr', join(outDir, 'BUILD_SHA256.tsr')));
const caPath = flagValue('--ca', '');
const untrustedPath = flagValue('--untrusted', '');

const openssl = findOpenSsl();

if (hasFlag('--check-env') || (!hasFlag('--request') && !hasFlag('--stamp') && !hasFlag('--verify'))) {
  console.log(
    JSON.stringify(
      {
        opensslAvailable: Boolean(openssl),
        opensslVersion: openssl?.version ?? null,
        manifestExists: existsSync(inputFile),
        manifestPath: inputFile,
        defaultTsaUrl: tsaUrl,
      },
      null,
      2,
    ),
  );
  process.exit(0);
}

if (!openssl) {
  console.error('[TIMESTAMP] OpenSSL CLI (`openssl`) not found in PATH. Install OpenSSL or set OPENSSL_BIN.');
  process.exit(1);
}

if (!existsSync(inputFile)) {
  console.error(`[TIMESTAMP] Target manifest not found: ${inputFile}. Run \`corepack pnpm build:deliverables\` first.`);
  process.exit(1);
}

mkdirSync(outDir, { recursive: true });
const inputSha256 = createHash('sha256').update(readFileSync(inputFile)).digest('hex');

if (hasFlag('--request') || hasFlag('--stamp')) {
  execFileSync(
    openssl.bin,
    ['ts', '-query', '-data', inputFile, '-sha256', '-cert', '-no_nonce', '-out', tsqPath],
    { stdio: 'inherit' },
  );
  console.log(`[TIMESTAMP] Generated RFC 3161 query: ${tsqPath} (data sha256=${inputSha256})`);
}

if (hasFlag('--stamp')) {
  const queryBytes = readFileSync(tsqPath);
  const res = await fetch(tsaUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/timestamp-query' },
    body: queryBytes,
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    console.error(`[TIMESTAMP] TSA HTTP error ${res.status} from ${tsaUrl}`);
    process.exit(1);
  }
  const replyBuf = Buffer.from(await res.arrayBuffer());
  writeFileSync(tsrPath, replyBuf);

  // Inspect token text via OpenSSL to confirm valid ASN.1 RFC 3161 response
  const summary = execFileSync(openssl.bin, ['ts', '-reply', '-in', tsrPath, '-text'], { encoding: 'utf-8' });
  const tsrSha256 = createHash('sha256').update(replyBuf).digest('hex');
  const receiptPath = join(outDir, 'BUILD_SHA256.tsr.json');
  writeFileSync(
    receiptPath,
    `${JSON.stringify({
      stampedAt: new Date().toISOString(),
      tsaUrl,
      manifestSha256: inputSha256,
      tsrBytes: replyBuf.byteLength,
      tsrSha256,
      opensslVersion: openssl.version,
    }, null, 2)}\n`,
    'utf-8',
  );
  console.log(`[TIMESTAMP] Saved RFC 3161 token: ${tsrPath} (${replyBuf.byteLength} B, sha256=${tsrSha256.slice(0, 16)}…)`);
  const timeLine = summary.split(/\r?\n/).find((l) => l.includes('Time stamp:'))?.trim();
  if (timeLine) console.log(`[TIMESTAMP] ${timeLine}`);
}

if (hasFlag('--verify')) {
  if (!existsSync(tsrPath)) {
    console.error(`[TIMESTAMP] Timestamp response file not found: ${tsrPath}`);
    process.exit(1);
  }
  if (!caPath || !existsSync(resolve(caPath))) {
    console.error('[TIMESTAMP] Verification requires `--ca <tsa-ca.pem>` pointing to the TSA CA certificate.');
    process.exit(1);
  }
  const args = ['ts', '-verify', '-data', inputFile, '-in', tsrPath, '-CAfile', resolve(caPath)];
  if (untrustedPath) {
    args.push('-untrusted', resolve(untrustedPath));
  }
  execFileSync(openssl.bin, args, { stdio: 'inherit' });
  console.log(`[TIMESTAMP] RFC 3161 verification PASSED for ${inputFile}`);
}
