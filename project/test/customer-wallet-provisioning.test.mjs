import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const cases = [
  ['RiderDashboard.tsx', 'canLoad'],
  ['DriverDashboard.tsx', 'canTransact'],
  ['MerchantDashboard.tsx', 'canTransact'],
];

test('eligible customer dashboards provision missing USD accounts once per signed-in user', async () => {
  for (const [file, gate] of cases) {
    const source = await readFile(new URL('../src/pages/' + file, import.meta.url), 'utf8');
    assert.match(source, /const usdSetupAttempted = useRef<string \\| null>\\(null\\);/, file + ' has a per-user setup guard');
    assert.match(source, new RegExp('if \\\\(!profile\\\\?\\\\.id \\\\|\\\\| !' + gate + ' \\\\|\\\\| accountId \\\\|\\\\| usdSetupAttempted\\\\.current === profile\\\\.id\\\\) return;'), file + ' respects wallet eligibility and existing account links');
    assert.match(source, /walletFetch\\('\\/api\\/create-usd-wallet'/, file + ' uses the authenticated USD provisioning endpoint');
    assert.match(source, /void handleCreateUsdWallet\\(\\);/, file + ' invokes the guarded setup path');
  }
});
