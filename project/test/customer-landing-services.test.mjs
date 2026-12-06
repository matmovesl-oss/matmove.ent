import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=path=>readFile(new URL(path,import.meta.url),'utf8');

test('public MatMove landing is a seven-slide horizontal experience with map, rides, delivery, shop, wallet and join content',async()=>{
 const source=await read('../src/pages/LandingPage.tsx');
 assert.match(source,/MOVEMENT MADE EASY\./);
 assert.match(source,/Move Across Sierra Leone/);
 assert.match(source,/Your trusted platform for transportation, delivery, logistics and travel services/);
 assert.match(source,/SierraLeoneMap/);
 assert.match(source,/mm-landing-slides/);
 assert.match(source,/aria-roledescription="carousel"/);
 assert.equal((source.match(/className="mm-landing-slide mm-landing-slide-/g)||[]).length,7);
 assert.match(source,/mm-landing-slide-controls/);
 assert.match(source,/mm-landing-slide-dots/);
 assert.match(source,/Previous slide/);
 assert.match(source,/Next slide/);
 assert.match(source,/FREETOWN → BO/);
 assert.match(source,/MAKENI → KONO/);
 assert.match(source,/mm-landing-popular-routes/);
 assert.match(source,/mm-landing-slide-rides/);
 assert.match(source,/mm-landing-slide-delivery/);
 assert.match(source,/mm-landing-slide-shop/);
 assert.match(source,/mm-landing-slide-wallet/);
 assert.match(source,/mm-landing-slide-discover/);
 assert.match(source,/mm-landing-slide-join/);
 assert.match(source,/openVehicleBooking\(selectedVehicle\.key\)/);
 assert.match(source,/mm-vehicle-choice-tabs/);
 assert.match(source,/PublicHomepagePosts/);
 assert.match(source,/GalaRegistration/);
 assert.match(source,/Android/);
 assert.match(source,/Add MatMove to your Home Screen/);
 assert.match(source,/new IntersectionObserver/);
 assert.ok(source.includes('text-[#16364b]'));
 assert.doesNotMatch(source,/mm-landing-content/);
});

test('public landing preserves live services, merchant sign-up, sports competitions and official Android and iPhone install paths',async()=>{
 const source=await read('../src/pages/LandingPage.tsx');
 for(const name of ["name:'Rides'","name:'Delivery'","name:'Shop local'","name:'Travel to Ghana'","name:'Events'","name:'Concierge'","name:'Drive with MatMove'","name:'Merchant partners'"]) assert.ok(source.includes(name));
 assert.match(source,/sportsCompetitions\.slice\(0,2\)/);
 assert.match(source,/setSelectedCompetitionId\(competition\.id\)/);
 assert.match(source,/navigate\('\/signup'\)/);
 assert.match(source,/navigate\(session \?/);
 assert.match(source,/androidDownloadUrl/);
 assert.match(source,/matmove\.space/);
 assert.doesNotMatch(source,/name:'Rental'|name:'Package'/);
});

test('landing horizontal navigation snaps across seven slides and respects reduced motion and safe areas',async()=>{
 const css=await read('../src/index.css');
 assert.match(css,/\.mm-landing-slides[\s\S]*scroll-snap-type:x mandatory/);
 assert.match(css,/\.mm-landing-slide-controls/);
 assert.match(css,/\.mm-landing-slide-dots/);
 assert.match(css,/scroll-snap-stop:always/);
 assert.match(css,/env\(safe-area-inset-bottom/);
 assert.match(css,/@media \(max-width:760px\)/);
 assert.match(css,/@media \(orientation:landscape\) and \(max-height:620px\)/);
 assert.match(css,/prefers-reduced-motion:reduce/);
});
