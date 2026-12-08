import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { readFile } from 'node:fs/promises';
import { zipEntry, validateDistrictFeatureCollection } from '../scripts/fetch-sierra-leone-districts.mjs';

const names=['Kambia','Karene','Koinadugu','Falaba','Bombali','Port Loko','Western Area Urban','Western Area Rural','Tonkolili','Kono','Kailahun','Moyamba','Bo','Bonthe','Pujehun','Kenema'];
function feature(name,index){
 const x=-13+(index%4)*.4,y=7+Math.floor(index/4)*.4;
 return {type:'Feature',properties:{adm2_name:name,adm2_pcode:'SL'+String(index).padStart(3,'0'),adm1_name:'Province '+(index%4)},geometry:{type:'Polygon',coordinates:[[[x,y],[x+.2,y],[x+.2,y+.2],[x,y+.2],[x,y]]]}};
}
function zipOne(name,data){
 const filename=Buffer.from(name),raw=Buffer.from(data),compressed=deflateRawSync(raw),crc=0;
 const local=Buffer.alloc(30+filename.length);
 local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(20,4);local.writeUInt16LE(8,8);local.writeUInt32LE(crc,14);
 local.writeUInt32LE(compressed.length,18);local.writeUInt32LE(raw.length,22);local.writeUInt16LE(filename.length,26);filename.copy(local,30);
 const central=Buffer.alloc(46+filename.length);
 central.writeUInt32LE(0x02014b50,0);central.writeUInt16LE(20,4);central.writeUInt16LE(20,6);central.writeUInt16LE(8,10);
 central.writeUInt32LE(crc,16);central.writeUInt32LE(compressed.length,20);central.writeUInt32LE(raw.length,24);central.writeUInt16LE(filename.length,28);central.writeUInt32LE(0,42);filename.copy(central,46);
 const offset=local.length+compressed.length,eocd=Buffer.alloc(22);
 eocd.writeUInt32LE(0x06054b50,0);eocd.writeUInt16LE(1,8);eocd.writeUInt16LE(1,10);eocd.writeUInt32LE(central.length,12);eocd.writeUInt32LE(offset,16);
 return Buffer.concat([local,compressed,central,eocd]);
}
test('pinned OCHA boundary archive and CC BY-IGO attribution are configured',async()=>{
 const script=await readFile(new URL('../scripts/fetch-sierra-leone-districts.mjs',import.meta.url),'utf8');
 assert.match(script,/data\.humdata\.org\/dataset\/a4816317-a913-4619-b1e9-d89e21c056b4/);
 assert.match(script,/33f5a966603937437ae39463b1196901ddccc3a10275bb25b7eda75878487816/);
 assert.match(script,/CC BY-IGO/);
 assert.match(script,/sle_admin2\.geojson/);
});
test('ZIP extractor reads the official GeoJSON entry without an external unzip command',()=>{
 const expected={type:'FeatureCollection',features:[feature('Kambia',0)]};
 const archive=zipOne('sle_admin2.geojson',JSON.stringify(expected));
 assert.deepEqual(JSON.parse(zipEntry(archive,'sle_admin2.geojson').toString('utf8')),expected);
 assert.throws(()=>zipEntry(archive,'missing.geojson'),/did not contain/);
});
test('district validator accepts exactly the sixteen named polygon features',()=>{
 const validated=validateDistrictFeatureCollection({type:'FeatureCollection',features:names.map(feature)});
 assert.equal(validated.features.length,16);
 assert.deepEqual(validated.features.map(f=>f.properties.district_name).sort(),[...names].sort());
 for(const item of validated.features){assert.ok(item.id);assert.ok(item.properties.district_code);assert.equal(item.geometry.type,'Polygon');}
});
test('source alias Fabala is normalized to Falaba and invalid or missing geometry is rejected',()=>{
 const source=names.map((name,index)=>feature(name==='Falaba'?'Fabala':name,index));
 const validated=validateDistrictFeatureCollection({type:'FeatureCollection',features:source});
 assert.ok(validated.features.some(f=>f.properties.district_name==='Falaba'));
 assert.throws(()=>validateDistrictFeatureCollection({type:'FeatureCollection',features:source.slice(1)}),/16-district/);
 assert.throws(()=>validateDistrictFeatureCollection({type:'FeatureCollection',features:source.map((f,i)=>i===0?{...f,geometry:null}:f)}),/invalid name or boundary/);
});


test('district validator accepts the already-normalized, verified public GeoJSON cache',()=>{
  const normalized=names.map((name,index)=>{
    const original=feature(name,index);
    return {...original,properties:{
      district_name:name,
      district_code:'SL-CACHE-'+index,
      province_name:'Cached Province '+index
    }};
  });
  const validated=validateDistrictFeatureCollection({
    type:'FeatureCollection',
    name:'Sierra Leone official Admin-2 districts',
    features:normalized
  });
  assert.equal(validated.features.length,16);
  assert.equal(validated.features[0].properties.province_name,'Cached Province 0');
});
