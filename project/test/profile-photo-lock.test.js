import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const uid = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';

async function withPicker(fn) {
  const dir = await mkdtemp(join(process.cwd(), '.photo-picker-'));
  const out = join(dir, 'test.mjs');
  const originals = { window: globalThis.window, document: globalThis.document, setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
  const realNow = Date.now;
  let now = 1000, nextId = 0;
  const timers = new Map();
  try {
    await build({
      stdin: { contents: "export * from './lib/profilePhotoPicker';", resolveDir: join(process.cwd(), 'src'), loader: 'ts' },
      outfile: out,
      tsconfig: 'tsconfig.app.json',
      bundle: true,
      platform: 'node',
      format: 'esm',
    });
    const picker = await import(pathToFileURL(out));
    const win = new EventTarget();
    const doc = new EventTarget();
    doc.visibilityState = 'visible';
    globalThis.window = win;
    globalThis.document = doc;
    Date.now = () => now;
    globalThis.setTimeout = (fn, ms) => {
      const id = ++nextId;
      timers.set(id, { fn, at: now + (ms || 0) });
      return id;
    };
    globalThis.clearTimeout = id => timers.delete(id);
    const makeInput = (disabled = false) => Object.assign(new EventTarget(), { type: 'file', disabled });
    const h = {
      picker, makeInput,
      hide() { doc.visibilityState = 'hidden'; doc.dispatchEvent(new Event('visibilitychange')); },
      show() { doc.visibilityState = 'visible'; doc.dispatchEvent(new Event('visibilitychange')); },
      focus() { win.dispatchEvent(new Event('focus')); },
      tick(ms = 0) {
        now += ms;
        for (let count = 0; count < 100; count++) {
          const due = [...timers].find(([, value]) => value.at <= now);
          if (!due) return;
          timers.delete(due[0]);
          due[1].fn();
        }
        throw new Error('Profile photo picker timer did not settle');
      },
      get timerCount() { return timers.size; },
    };
    try { await fn(h); }
    finally {
      picker.clearProfilePhotoPicker(uid);
      picker.clearProfilePhotoPicker(other);
      assert.equal(timers.size, 0, 'Profile photo picker timers should be released');
    }
  } finally {
    Date.now = realNow;
    for (const [key, value] of Object.entries(originals)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
    await rm(dir, { recursive: true, force: true });
  }
}

test('the profile photo chooser exception is scoped to its owner and its own file input', () => withPicker(h => {
  const input = h.makeInput();
  h.picker.beginProfilePhotoPicker(uid, input);
  assert.equal(h.picker.profilePhotoPickerOpen(uid), true);
  assert.equal(h.picker.profilePhotoPickerOpen(other), false);
  input.dispatchEvent(new Event('change'));
  assert.equal(h.picker.profilePhotoPickerOpen(uid), false);
}));

test('cancel and return-to-app events end the chooser without persisting any unlocked state', () => withPicker(h => {
  const cancelled = h.makeInput();
  h.picker.beginProfilePhotoPicker(uid, cancelled);
  cancelled.dispatchEvent(new Event('cancel'));
  assert.equal(h.picker.profilePhotoPickerOpen(uid), false);

  const returned = h.makeInput();
  h.picker.beginProfilePhotoPicker(uid, returned);
  h.hide();
  h.show();
  h.focus();
  h.tick(1000);
  assert.equal(h.picker.profilePhotoPickerOpen(uid), false);
}));

test('a disabled or hidden file input cannot start a profile photo chooser exception', () => withPicker(h => {
  h.picker.beginProfilePhotoPicker(uid, h.makeInput(true));
  assert.equal(h.picker.profilePhotoPickerOpen(uid), false);
  h.hide();
  h.picker.beginProfilePhotoPicker(uid, h.makeInput());
  assert.equal(h.picker.profilePhotoPickerOpen(uid), false);
}));

test('the chooser expires and can be explicitly cleared for its owning account', () => withPicker(h => {
  h.picker.beginProfilePhotoPicker(uid, h.makeInput());
  assert.equal(h.picker.profilePhotoPickerOpen(uid), true);
  h.tick(120000);
  assert.equal(h.picker.profilePhotoPickerOpen(uid), false);

  h.show();
  h.picker.beginProfilePhotoPicker(uid, h.makeInput());
  h.picker.clearProfilePhotoPicker(other);
  assert.equal(h.picker.profilePhotoPickerOpen(uid), true);
  h.picker.clearProfilePhotoPicker(uid);
  assert.equal(h.picker.profilePhotoPickerOpen(uid), false);
}));

test('profile photo uploads still use the chooser lifecycle without any app passcode gate', async () => {
  const photo = await (await import('node:fs/promises')).readFile('src/components/AccountProfile.tsx', 'utf8');
  const app = await (await import('node:fs/promises')).readFile('src/App.tsx', 'utf8');
  assert.match(photo, /beginProfilePhotoPicker\(userId,e\.currentTarget\)/);
  assert.match(photo, /onProfilePhotoPickerEnd/);
  assert.match(photo, /disabled=\{busy\|\|loading\|\|!!error\|\|!record\}/);
  assert.doesNotMatch(app, /CustomerPasscode|CustomerAppSecurity|onPrivacyLock/);
});
