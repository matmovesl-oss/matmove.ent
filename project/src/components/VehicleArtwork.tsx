import type { HTMLAttributes } from 'react';

export type MatMoveVehicleKind = 'keke'|'bike'|'car'|'van';
type Props = {
  type:MatMoveVehicleKind;
  variant?:'compact'|'card'|'hero'|'map';
  alt?:string;
  animate?:boolean;
  className?:string;
};

const assets:Record<MatMoveVehicleKind,string>={
  keke:'/matmove-keke.svg',
  bike:'/matmove-bike.svg',
  car:'/matmove-car.svg',
  van:'/matmove-van.svg'
};
const labels:Record<MatMoveVehicleKind,string>={keke:'Keke',bike:'Bike',car:'Car',van:'Van'};

export function resolveVehicleKind(value:unknown):MatMoveVehicleKind {
  const normalized=String(value||'').trim().toLowerCase().replace(/[_ -]+/g,'');
  if(normalized.includes('keke')||normalized.includes('tricycle')||normalized.includes('rickshaw'))return 'keke';
  if(normalized.includes('bike')||normalized.includes('motorcycle')||normalized.includes('okada'))return 'bike';
  if(normalized.includes('van')||normalized.includes('cargo')||normalized.includes('delivery'))return 'van';
  return 'car';
}

export default function VehicleArtwork({type,variant='card',alt,animate=true,className=''}:Props){
  return <span className={`mm-vehicle-art mm-vehicle-art-${variant} ${animate?'is-animated':''} ${className}`.trim()} data-vehicle={type}>
    <img src={assets[type]} alt={alt||`MatMove ${labels[type]} vehicle`} loading="lazy" decoding="async" draggable={false}/>
  </span>;
}
