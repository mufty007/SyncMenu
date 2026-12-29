-- SyncMenu migration 0032 — send calories to TVs and public menus again.
-- Production had the version of this function from 0002, which leaves them out.
-- Changes nothing where 0003 was the last to run. Permissions stay as they are.

create or replace function public.menu_payload(m public.menus)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', m.id,
    'name', m.name,
    'template_id', m.template_id,
    'template_config', m.template_config,
    'orientation', m.orientation,
    'sections', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'menu_id', s.menu_id, 'name', s.name, 'sort_order', s.sort_order,
        'items', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', i.id, 'section_id', i.section_id, 'name', i.name,
            'description', i.description, 'price', i.price,
            'image_url', i.image_url, 'available', i.available,
            'featured', i.featured, 'tags', i.tags, 'calories', i.calories,
            'sort_order', i.sort_order
          ) order by i.sort_order, i.name)
          from public.menu_items i where i.section_id = s.id
        ), '[]'::jsonb)
      ) order by s.sort_order, s.name)
      from public.menu_sections s where s.menu_id = m.id
    ), '[]'::jsonb)
  )
$$;
