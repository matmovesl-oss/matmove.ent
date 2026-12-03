import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=()=>readFile(new URL('../src/pages/LandingPage.tsx',import.meta.url),'utf8');

test('public landing only promotes live MatMove service areas and preserves the official tagline',async()=>{
 const source=await read();
 assert.match(source,/MOVEMENT MADE EASY\./);
 assert.match(source,/name:'Delivery',detail:'Move items across town/);
 assert.match(source,/name:'Shop local'/);
 assert.match(source,/name:'Travel to Ghana',detail:'Explore the Freetown–Accra direct bus service'/);
 assert.match(source,/name:'Events'/);
 assert.match(source,/name:'Concierge'/);
 assert.match(source,/name:'Drive with MatMove'/);
 assert.match(source,/name:'Merchant partners'/);
 assert.doesNotMatch(source,/name:'Rental'|name:'Package'/);
 assert.match(source,/navigate\('\/signup'\)/);
});
