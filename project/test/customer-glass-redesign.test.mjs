import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const css = await readFile(new URL('../src/index.css', import.meta.url), 'utf8');
const wallet = await readFile(new URL('../src/components/WalletCards.tsx', import.meta.url), 'utf8');
const home = await readFile(new URL('../src/components/CustomerHome.tsx', import.meta.url), 'utf8');
const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');
const merchant = await readFile(new URL('../src/pages/MerchantDashboard.tsx', import.meta.url), 'utf8');
const announcements = await readFile(new URL('../src/components/CustomerHomePosts.tsx', import.meta.url), 'utf8');
const publicUpdates = await readFile(new URL('../src/components/PublicHomepagePosts.tsx', import.meta.url), 'utf8');

test('customer portal exposes the shared glass theme and green-blue palette', () => {
  assert.match(css, /--mm-glass:\s*rgba\(255, 255, 255,/);
  assert.match(css, /--green:\s*#109b71/);
  assert.match(css, /--blue:\s*#1769e0/);
  assert.match(css, /backdrop-filter:\s*blur\(17px\)/);
  assert.match(css, /family=Manrope/);
  assert.match(css, /family=Sora/);
});

test('customer home uses reusable glass hero and glass action tiles', () => {
  assert.match(home, /mm-glass-hero/);
  assert.ok((home.match(/mm-glass-tile/g) || []).length >= 3);
  assert.match(home, /accent:'bg-sky-50 text-sky-700'/);
  assert.match(home, /accent:'bg-blue-50 text-blue-700'/);
});

test('portal section changes use the blur-and-horizontal-shift transition', () => {
  assert.match(css, /mm-section-glass-in/);
  assert.match(css, /filter:\s*blur\(9px\)/);
  assert.match(css, /translate3d\(13px, 3px, 0\)/);
  assert.match(app, /sectionTransitioning/);
  assert.match(app, /mm-section-enter/);
});

test('glass motion and controls respect reduced-motion preferences', () => {
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(css, /mm-section-enter, \.portal-shell \.mm-portal-morph\s*\{\s*animation:\s*none/s);
  assert.match(css, /\.portal-shell \.mm-portal-nav/);
});


test('rounded white panels across account, wallet, trips and service sections use glass styling', () => {
  assert.match(css, /\.portal-shell :is\(div, section, article, aside, form\)\[class\*="rounded-"\]\[class~="bg-white"\]/);
  assert.match(css, /linear-gradient\(145deg, rgba\(255,255,255,\.88\), rgba\(242,249,255,\.72\)\)/);
  assert.match(css, /backdrop-filter: blur\(17px\) saturate\(145%\)/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
});


test('customer announcements and public homepage updates use dedicated glass surfaces', () => {
  assert.match(css, /mm-glass-announcements/);
  assert.match(css, /mm-glass-announcement-card/);
  assert.match(css, /mm-glass-public-updates/);
  assert.match(announcements, /mm-glass-announcements/);
  assert.match(announcements, /mm-glass-announcement-card/);
  assert.match(publicUpdates, /mm-glass-public-updates/);
  assert.match(publicUpdates, /mm-glass-announcement-card/);
});

test('customer app uses a polished glass sync screen instead of a bare loading spinner', () => {
  assert.match(app, /Syncing your MatMove experience/);
  assert.match(app, /backdrop-blur-2xl/);
  assert.match(app, /mm-sync-morph/);
  assert.doesNotMatch(app, /motion-safe:animate-spin/);
  assert.match(css, /@keyframes mm-glass-morph/);
  assert.match(app, /Securely reconnecting your account/);
  assert.match(app, /Syncing your account and onboarding progress/);
  assert.doesNotMatch(app, /w-10 h-10 border-4 border-blue-600 border-t-transparent/);
  assert.doesNotMatch(app, /Loading MatMove…/);
});

test('merchant workspace roots participate in the shared glass system', () => {
  assert.match(merchant, /mm-merchant-workspace/);
  assert.match(css, /\.portal-shell \.mm-merchant-workspace/);
  assert.match(css, /--mm-glass-depth-hover/);
});


test('wallet uses a compact centered snap carousel, private details and working expandable actions',()=>{
  assert.match(wallet,/mm-wallet-rail/);
  assert.match(wallet,/aria-roledescription="carousel"/);
  assert.match(wallet,/onScroll=\{syncActiveCard\}/);
  assert.match(wallet,/element\.scrollTo\(/);
  assert.match(wallet,/element\.scrollLeft \/ element\.clientWidth/);
  assert.match(wallet,/mm-wallet-pagination/);
  assert.match(wallet,/mm-wallet-dot/);
  assert.match(wallet,/aria-hidden=\{active !== index\}/);
  assert.match(wallet,/mm-wallet-details-dialog/);
  assert.match(wallet,/setDetailsCurrency\(currency\)/);
  assert.match(wallet,/Copy account ID/);
  assert.match(wallet,/Add Money/);
  assert.match(wallet,/Send/);\n  assert.equal((wallet.match(/className=\"mm-wallet-action-item\"/g)||[]).length,4);
  assert.match(wallet,/Withdraw/);
  assert.doesNotMatch(wallet,/Transactions|onTransactions|History/);
  assert.match(wallet,/aria-expanded=\{actionsExpanded\}/);
  assert.match(wallet,/aria-pressed=\{!!visible\[currency\]\}/);
  assert.match(wallet,/createUsd\(\)/);
  assert.match(wallet,/sleWallet/);
  assert.match(wallet,/usdWallet/);
  assert.match(wallet,/onAddMoney/);
  assert.match(wallet,/onSendMoney/);
  assert.match(wallet,/onWithdraw/);
  assert.doesNotMatch(wallet,/onTransactions/);
  assert.doesNotMatch(wallet,/SLE and USD account IDs|touchStartX|onTouchStart|is-behind-left|is-behind-right/);
  const set2 = css.slice(css.lastIndexOf('/* MatMove Set 2 —'));
  assert.match(set2,/display: flex !important/);
  assert.match(set2,/overflow-x: auto !important/);
  assert.match(set2,/scroll-snap-type: x mandatory !important/);
  assert.match(set2,/flex: 0 0 calc\(100% - 28px\) !important/);
  assert.match(set2,/margin: 4px 14px !important/);
  assert.match(set2,/perspective: none !important/);
  assert.match(set2,/\.mm-wallet-details-dialog/);
  assert.match(set2,/\.mm-wallet-action-grid/);
  assert.match(set2,/prefers-reduced-motion: reduce/);
  assert.match(css,/\.mm-wallet-transaction-anchor/);
});

test('shared portal navigation and customer cards do not use decorative outlines',()=>{
  assert.ok(css.includes('.portal-shell .mm-portal-nav-inner {\n  border: 0 !important;'));
  assert.match(css,/background: transparent !important/);
  assert.ok(css.includes('.portal-shell :is(\n  .service-card, .choice-card'));
});
