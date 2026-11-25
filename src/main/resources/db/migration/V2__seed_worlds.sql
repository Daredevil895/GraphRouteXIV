insert into data_center (id, name, physical_dc, region)
values ('chaos', 'Chaos', 'europe', 'Europe'),
       ('light', 'Light', 'europe', 'Europe'),
       ('materia', 'Materia', 'oceania', 'Oceania')
on conflict (id) do nothing;

insert into world (id, name, data_center_id)
values (80, 'Cerberus', 'chaos'),
       (83, 'Louisoix', 'chaos'),
       (71, 'Moogle', 'chaos'),
       (39, 'Omega', 'chaos'),
       (401, 'Phantom', 'chaos'),
       (97, 'Ragnarok', 'chaos'),
       (400, 'Sagittarius', 'chaos'),
       (85, 'Spriggan', 'chaos'),
       (402, 'Alpha', 'light'),
       (36, 'Lich', 'light'),
       (66, 'Odin', 'light'),
       (56, 'Phoenix', 'light'),
       (403, 'Raiden', 'light'),
       (67, 'Shiva', 'light'),
       (33, 'Twintania', 'light'),
       (42, 'Zodiark', 'light'),
       (22, 'Bismarck', 'materia'),
       (21, 'Ravana', 'materia'),
       (86, 'Sephirot', 'materia'),
       (87, 'Sophia', 'materia'),
       (88, 'Zurvan', 'materia')
on conflict (id) do nothing;
