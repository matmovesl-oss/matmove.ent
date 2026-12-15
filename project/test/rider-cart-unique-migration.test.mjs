import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('rider cart migration consolidates repeat taps and prevents a second row for the same product', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create table public.cart_items (
        id uuid primary key,
        rider_id uuid,
        product_id uuid,
        quantity integer default 1,
        created_at timestamptz default now()
      );

      insert into public.cart_items (id, rider_id, product_id, quantity, created_at) values
        ('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001',1,'2026-12-01T10:00:00Z'),
        ('10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001',1,'2026-12-01T10:01:00Z'),
        ('10000000-0000-4000-8000-000000000003','20000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001',1,'2026-12-01T10:02:00Z'),
        ('10000000-0000-4000-8000-000000000004','20000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000002',2,'2026-12-01T10:03:00Z'),
        ('10000000-0000-4000-8000-000000000005','20000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000001',1,'2026-12-01T10:04:00Z');
    `);

    const migration = await readFile(
      new URL('../supabase/migrations/20261215133825_matmove_rider_cart_unique_product_v1.sql', import.meta.url),
      'utf8'
    );
    await db.exec(migration);

    const rows = await db.query(`
      select id, rider_id, product_id, quantity
      from public.cart_items
      order by rider_id, product_id
    `);
    assert.equal(rows.rows.length, 3, 'one row remains for each rider/product pair');
    assert.equal(rows.rows.find(row => row.product_id === '30000000-0000-4000-8000-000000000001' && row.rider_id === '20000000-0000-4000-8000-000000000001').quantity, 3,
      'the three previous Add to Cart actions become one row with the same total quantity');
    assert.equal(rows.rows.reduce((total, row) => total + row.quantity, 0), 6,
      'no selected quantity is discarded during consolidation');

    const uniqueIndex = await db.query(`
      select indexname from pg_indexes
      where schemaname='public' and tablename='cart_items'
        and indexname='cart_items_rider_product_key'
    `);
    assert.equal(uniqueIndex.rows.length, 1);

    await assert.rejects(
      db.query(`insert into public.cart_items(id,rider_id,product_id,quantity)
        values ('10000000-0000-4000-8000-000000000006','20000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001',1)`),
      /duplicate key|unique/i,
      'a second cart row for the same rider/product pair is rejected'
    );
    await assert.rejects(
      db.query(`update public.cart_items set quantity=0 where id='10000000-0000-4000-8000-000000000001'`),
      /check constraint|cart_items_quantity_positive/i,
      'cart quantities must remain positive'
    );
  } finally {
    await db.close();
  }
});
