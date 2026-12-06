import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=()=>readFile(new URL('../src/pages/LandingPage.tsx',import.meta.url),'utf8');

test('public landing uses the requested hero copy, premium sections and four interactive service categories',async()=>{
 const source=await read();
 assert.match(source,/MOVEMENT MADE EASY\./);
 assert.match(source,/Move Across Sierra Leone\. <span className="text-\[#0f9f75\]">Everything Made Easy\./);
 assert.match(source,/Your trusted platform for transportation, delivery, logistics and travel services/);
 for(const name of ['Rides','Delivery','Cargo','Travel']) assert.ok(source.includes("name:'"+name+"'"));
 for(const action of ['Book a Ride','Explore vehicles','Become a Driver','Become a Merchant']) assert.ok(source.includes(action));
 for(const section of ['How MatMove works','Popular destinations','district-explorer','install-matmove']) assert.ok(source.includes(section));
 assert.match(source,/navigate\('\/signup'\)/);
 assert.match(source,/navigate\(session \?/);
 assert.match(source,/PublicHomepagePosts/);
 assert.match(source,/GalaRegistration/);
 assert.match(source,/FREETOWN → BO/);
 assert.match(source,/MAKENI → KONO/);
 assert.match(source,/mm-vehicle-scenes/);
 assert.match(source,/vehicleShowcase/);
 for(const key of ["key:'keke'","key:'bike'","key:'car'","key:'van'"]) assert.ok(source.includes(key));
 assert.match(source,/Previous vehicle scene/);
 assert.match(source,/Next vehicle scene/);
 assert.match(source,/openVehicleBooking\(vehicle\.key\)/);
 assert.doesNotMatch(source,/mm-landing-slide-controls|mm-landing-slide-dots/);
 assert.ok(source.includes('text-[#16364b]'));
});

test('public landing preserves existing live service and account entry features without advertising an unconfigured rental catalogue',async()=>{
 const source=await read();
 assert.match(source,/name:'Delivery',detail:'Move items across town/);
 assert.match(source,/name:'Shop local'/);
 assert.match(source,/name:'Travel to Ghana',detail:'Explore the Freetown–Accra direct bus service'/);
 assert.match(source,/name:'Events'/);
 assert.match(source,/name:'Concierge'/);
 assert.match(source,/name:'Drive with MatMove'/);
 assert.match(source,/name:'Merchant partners'/);
 assert.doesNotMatch(source,/name:'Rental'|name:'Package'/);
 assert.match(source,/androidDownloadUrl/);
 assert.match(source,/Add MatMove to your Home Screen/);
});
