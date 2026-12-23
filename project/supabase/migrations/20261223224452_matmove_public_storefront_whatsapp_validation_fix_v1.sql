alter table public.merchant_storefronts
  drop constraint merchant_storefronts_whatsapp_format;

alter table public.merchant_storefronts
  add constraint merchant_storefronts_whatsapp_format
  check (whatsapp_number is null or whatsapp_number ~ '^\+[1-9][0-9]{6,14}

notify pgrst, 'reload schema';
);

notify pgrst, 'reload schema';
