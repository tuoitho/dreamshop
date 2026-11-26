insert into auth_items (name, type, description, system_item, created_at, updated_at)
values
    ('category.view', 'PERMISSION', 'View catalog categories in the admin console', true, now(), now()),
    ('category.create', 'PERMISSION', 'Create catalog categories', true, now(), now()),
    ('category.update', 'PERMISSION', 'Update catalog categories, display order, and visibility', true, now(), now()),
    ('category.delete', 'PERMISSION', 'Delete unused catalog categories', true, now(), now())
on conflict (name) do update set
    type = excluded.type,
    description = excluded.description,
    system_item = true,
    updated_at = now();

insert into auth_item_children (parent_name, child_name)
values
    ('ADMIN', 'category.view'),
    ('ADMIN', 'category.create'),
    ('ADMIN', 'category.update'),
    ('ADMIN', 'category.delete')
on conflict do nothing;
