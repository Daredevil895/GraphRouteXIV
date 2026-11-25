create table data_center
(
    id          varchar(32) primary key,
    name        varchar(64) not null,
    physical_dc varchar(32) not null,
    region      varchar(32) not null
);

create table world
(
    id             integer primary key,
    name           varchar(64) not null,
    data_center_id varchar(32) not null references data_center (id)
);

create unique index world_name_uq on world (name);

create table item
(
    id               integer primary key,
    name             text    not null,
    icon_id          integer,
    ui_category_id   integer,
    ui_category_name text,
    marketable       boolean not null default false,
    can_be_hq        boolean not null default false,
    untradable       boolean not null default false,
    stack_size       integer
);

create index item_name_trgm_idx on item using gin (name gin_trgm_ops);

create table recipe
(
    id                        integer primary key,
    result_item_id            integer not null references item (id),
    yield                     integer not null,
    craft_type_id             integer,
    craft_type_name           text,
    job_level                 integer,
    stars                     integer not null default 0,
    required_quality          integer not null default 0,
    can_hq                    boolean not null default false,
    can_quick_synth           boolean not null default false,
    is_expert                 boolean not null default false,
    specialization_required   boolean not null default false,
    secret_recipe_book_id     integer,
    status_required           integer,
    item_required             integer,
    patch_number              integer
);

create index recipe_result_item_idx on recipe (result_item_id);

create table recipe_ingredient
(
    recipe_id integer not null references recipe (id) on delete cascade,
    slot      integer not null,
    item_id   integer not null references item (id),
    amount    integer not null,
    primary key (recipe_id, slot)
);

create index recipe_ingredient_item_idx on recipe_ingredient (item_id);

create table recipe_book
(
    id      integer primary key,
    name    text not null,
    item_id integer references item (id)
);

create table vendor_offer
(
    item_id   integer primary key references item (id),
    price_gil bigint not null,
    npc_name  text,
    zone      text
);

create table import_run
(
    id            bigserial primary key,
    started_at    timestamptz not null,
    finished_at   timestamptz,
    patch         text,
    items         integer not null default 0,
    recipes       integer not null default 0,
    ingredients   integer not null default 0,
    books         integer not null default 0,
    vendor_offers integer not null default 0,
    status        text not null
);
