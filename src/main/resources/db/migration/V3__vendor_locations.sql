drop table vendor_offer;

create table vendor_npc
(
    id        integer primary key,
    name      text,
    title     text,
    zone_id   integer not null default 0,
    zone_name text,
    map_id    integer,
    x         numeric(7, 2),
    y         numeric(7, 2)
);

create table vendor_offer
(
    id        bigserial primary key,
    item_id   integer not null references item (id),
    npc_id    integer references vendor_npc (id),
    zone_id   integer not null default 0,
    price_gil bigint  not null,
    unique (item_id, zone_id)
);

create index vendor_offer_item_idx on vendor_offer (item_id);
