/**
 * Reviewable CLI runner for Hall of Makers MongoDB migration (no mock/seed data).
 *
 * Usage:
 *   pnpm --filter=@ttrc/web exec tsx scripts/migrate-hall-of-makers.ts --dry-run
 *   pnpm --filter=@ttrc/web exec tsx scripts/migrate-hall-of-makers.ts --apply
 */
import fs from 'fs';
import path from 'path';

function loadEnvFile(filePath: string) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, 'utf8');
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

async function main() {
  loadEnvFile(path.resolve(__dirname, '../.env.local'));
  loadEnvFile(path.resolve(__dirname, '../.env'));
  loadEnvFile(path.resolve(process.cwd(), 'apps/web/.env.local'));
  loadEnvFile(path.resolve(process.cwd(), '.env.local'));
  loadEnvFile(path.resolve(process.cwd(), '.env'));

  const { runHallOfMakersMigration } = await import(
    '../src/lib/mongodb/migrations/001-hall-of-makers'
  );
  const apply = process.argv.includes('--apply');
  const dryRun = !apply;

  console.log(
    dryRun
      ? '[Migration DRY RUN] Inspecting Hall of Makers schema changes without writing...'
      : '[Migration APPLY] Running idempotent Hall of Makers migration...'
  );

  const report = await runHallOfMakersMigration({ dryRun });
  console.log(JSON.stringify(report, null, 2));
  process.exit(0);
}

main().catch((err) => {
  console.error('[Migration Failed]', err);
  process.exit(1);
});
