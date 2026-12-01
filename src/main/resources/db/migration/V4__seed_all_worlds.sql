-- Complete the 4 physical / 11 logical data centers and the global Worlds.
-- Additive: V2 already seeds Chaos, Light, Materia and their 21 Worlds.

insert into data_center (id, name, physical_dc, region) values
    ('aether', 'Aether', 'north-america', 'North America'),
    ('crystal', 'Crystal', 'north-america', 'North America'),
    ('dynamis', 'Dynamis', 'north-america', 'North America'),
    ('primal', 'Primal', 'north-america', 'North America'),
    ('elemental', 'Elemental', 'japan', 'Japan'),
    ('gaia', 'Gaia', 'japan', 'Japan'),
    ('mana', 'Mana', 'japan', 'Japan'),
    ('meteor', 'Meteor', 'japan', 'Japan')
on conflict (id) do nothing;

insert into world (id, name, data_center_id) values
    -- Aether
    (73, 'Adamantoise', 'aether'),
    (79, 'Cactuar', 'aether'),
    (54, 'Faerie', 'aether'),
    (63, 'Gilgamesh', 'aether'),
    (40, 'Jenova', 'aether'),
    (65, 'Midgardsormr', 'aether'),
    (99, 'Sargatanas', 'aether'),
    (57, 'Siren', 'aether'),
    -- Crystal
    (91, 'Balmung', 'crystal'),
    (34, 'Brynhildr', 'crystal'),
    (74, 'Coeurl', 'crystal'),
    (62, 'Diabolos', 'crystal'),
    (81, 'Goblin', 'crystal'),
    (75, 'Malboro', 'crystal'),
    (37, 'Mateus', 'crystal'),
    (41, 'Zalera', 'crystal'),
    -- Dynamis
    (408, 'Cuchulainn', 'dynamis'),
    (411, 'Golem', 'dynamis'),
    (406, 'Halicarnassus', 'dynamis'),
    (409, 'Kraken', 'dynamis'),
    (407, 'Maduin', 'dynamis'),
    (404, 'Marilith', 'dynamis'),
    (410, 'Rafflesia', 'dynamis'),
    (405, 'Seraph', 'dynamis'),
    -- Primal
    (78, 'Behemoth', 'primal'),
    (93, 'Excalibur', 'primal'),
    (53, 'Exodus', 'primal'),
    (35, 'Famfrit', 'primal'),
    (95, 'Hyperion', 'primal'),
    (55, 'Lamia', 'primal'),
    (64, 'Leviathan', 'primal'),
    (77, 'Ultros', 'primal'),
    -- Elemental
    (90, 'Aegis', 'elemental'),
    (68, 'Atomos', 'elemental'),
    (45, 'Carbuncle', 'elemental'),
    (58, 'Garuda', 'elemental'),
    (94, 'Gungnir', 'elemental'),
    (49, 'Kujata', 'elemental'),
    (72, 'Tonberry', 'elemental'),
    (50, 'Typhon', 'elemental'),
    -- Gaia
    (43, 'Alexander', 'gaia'),
    (69, 'Bahamut', 'gaia'),
    (92, 'Durandal', 'gaia'),
    (46, 'Fenrir', 'gaia'),
    (59, 'Ifrit', 'gaia'),
    (98, 'Ridill', 'gaia'),
    (76, 'Tiamat', 'gaia'),
    (51, 'Ultima', 'gaia'),
    -- Mana
    (44, 'Anima', 'mana'),
    (23, 'Asura', 'mana'),
    (70, 'Chocobo', 'mana'),
    (47, 'Hades', 'mana'),
    (48, 'Ixion', 'mana'),
    (96, 'Masamune', 'mana'),
    (28, 'Pandaemonium', 'mana'),
    (61, 'Titan', 'mana'),
    -- Meteor
    (24, 'Belias', 'meteor'),
    (82, 'Mandragora', 'meteor'),
    (60, 'Ramuh', 'meteor'),
    (29, 'Shinryu', 'meteor'),
    (30, 'Unicorn', 'meteor'),
    (52, 'Valefor', 'meteor'),
    (31, 'Yojimbo', 'meteor'),
    (32, 'Zeromus', 'meteor')
on conflict (id) do nothing;
