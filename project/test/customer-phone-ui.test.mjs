import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('customer role selection accepts international phone numbers before account setup',async()=>{
 const src=await readFile('src/pages/OnboardingPages.tsx','utf8');
 const page=src.slice(src.indexOf('export function RoleSelectionPage'),src.indexOf('export function PersonalInfoPage'));
 assert.match(src,/import \{ normalizeCustomerPhone \} from '\.\.\/\.\.\/shared\/customer-access\.js'/);
 assert.match(page,/normalizeCustomerPhone\(phone\)/);
 assert.match(page,/disabled=\{!selected \|\| \(!phoneLocked && \(!phone\.trim\(\) \|\| !phoneIsValid\)\) \|\| busy \|\| loading/);
 assert.match(page,/onBlur=\{\(\) => \{ setPhoneTouched\(true\); setPhone\(current => formatInternationalPhone\(current\)\); \}\}/);
 assert.match(page,/Use your international mobile number with its country calling code/);
 assert.match(page,/aria-invalid=\{!!phoneValidationMessage\}/);
 assert.match(src,/This phone number is already linked to another MatMove account/);
});

test('customer phone error messages are translated from backend codes into clear actions',async()=>{
 const src=await readFile('src/pages/OnboardingPages.tsx','utf8');
 assert.match(src,/Enter a valid international mobile number with its country code/);
 assert.match(src,/This phone number is already linked to another MatMove account/);
 assert.match(src,/message\.replace\(\/\^\(INVALID\|FORBIDDEN\|CONFLICT\|LOCKED\)/);
});

test('shared customer phone normalization accepts international E.164 numbers and Sierra Leone local input',async()=>{
 const { normalizeCustomerPhone } = await import('../shared/customer-access.js');
 assert.equal(normalizeCustomerPhone('+1 (202) 555-0100'),'+12025550100');
 assert.equal(normalizeCustomerPhone('+44 20 7946 0958'),'+442079460958');
 assert.equal(normalizeCustomerPhone('+233 24 123 4567'),'+233241234567');
 assert.equal(normalizeCustomerPhone('+91 98765 43210'),'+919876543210');
 assert.equal(normalizeCustomerPhone('+61 2 9374 4000'),'+61293744000');
 assert.equal(normalizeCustomerPhone('76 000 000'),'+23276000000');
 assert.throws(()=>normalizeCustomerPhone('+123'));
});
