-- =====================================================================
-- HIRAM DIRECTORY - MIGRACIÓN: PERFILES ASISTIDOS Y PARIDAD ADMIN
-- =====================================================================
-- 1. Nuevas columnas en professionals para perfiles asistidos y consentimiento.
-- 2. Índices de rendimiento para filtros administrativos.
-- 3. Actualización de trigger protect_professional para blindar los nuevos campos.
-- 4. Permisos por columna: no permitir a usuarios no-admin alterar datos asistidos.
-- 5. Recreación de la vista pública professionals_public (seguridad garantizada).
-- =====================================================================

-- 1. Nuevas columnas en la tabla professionals
alter table public.professionals
  add column if not exists is_assisted boolean not null default false,
  add column if not exists claimed_at timestamptz,
  add column if not exists assisted_consent_at timestamptz,
  add column if not exists assisted_consent_note text,
  add column if not exists created_by_admin_id uuid references public.user_profiles(id) on delete set null;

-- Comentarios explicativos en el catálogo de PostgreSQL
comment on column public.professionals.is_assisted is 'Indica si el perfil fue creado por un administrador en modalidad asistida';
comment on column public.professionals.claimed_at is 'Fecha en la que el profesional aceptó la invitación y tomó control de su perfil';
comment on column public.professionals.assisted_consent_at is 'Fecha y hora en la que el administrador verificó el consentimiento del técnico';
comment on column public.professionals.assisted_consent_note is 'Evidencia o detalle de la autorización dada por el técnico (ej: WhatsApp)';
comment on column public.professionals.created_by_admin_id is 'ID del usuario administrador que creó el perfil asistido';

-- 2. Índices para filtros rápidos en el panel de administración
create index if not exists idx_professionals_assisted_claimed 
  on public.professionals(is_assisted, claimed_at);

create index if not exists idx_professionals_created_by_admin 
  on public.professionals(created_by_admin_id) 
  where created_by_admin_id is not null;

-- 3. Actualizar función y trigger de protección de profesionales
-- REGLA CLAUDE.md: Un usuario normal no puede manipular campos administrativos ni fingir consentimiento.
create or replace function private.protect_professional()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- auth.uid() es null en service_role (contexto de confianza del servidor)
  if (select auth.uid()) is not null and not private.is_admin() then
    if tg_op = 'INSERT' then
      -- Un usuario regular que se auto-registra no puede auto-marcarse como asistido ni aprobado
      new.status := 'pending';
      new.approved_at := null;
      new.approved_by := null;
      new.is_assisted := false;
      new.claimed_at := null;
      new.assisted_consent_at := null;
      new.assisted_consent_note := null;
      new.created_by_admin_id := null;
    else
      -- En actualización, proteger todos los campos administrativos
      if new.owner_id is distinct from old.owner_id
         or new.status is distinct from old.status
         or new.approved_at is distinct from old.approved_at
         or new.approved_by is distinct from old.approved_by
         or new.is_assisted is distinct from old.is_assisted
         or new.created_by_admin_id is distinct from old.created_by_admin_id
         or new.assisted_consent_at is distinct from old.assisted_consent_at
         or new.assisted_consent_note is distinct from old.assisted_consent_note
         or new.claimed_at is distinct from old.claimed_at then
        raise exception 'No autorizado: campos administrativos protegidos'
          using errcode = '42501';
      end if;

      -- La URL pública no cambia una vez que el perfil salió de "pending"
      if new.slug is distinct from old.slug and old.status <> 'pending' then
        raise exception 'No autorizado: la URL del perfil no puede cambiarse'
          using errcode = '42501';
      end if;
    end if;
  end if;
  return new;
end;
$$;

-- 4. Reafirmar permisos por columna
-- REGLA CLAUDE.md: Permisos cerrados por defecto; un usuario autenticado normal NO tiene grant sobre columnas asistidas
revoke insert (is_assisted, claimed_at, assisted_consent_at, assisted_consent_note, created_by_admin_id)
  on public.professionals from authenticated, anon, public;

revoke update (is_assisted, claimed_at, assisted_consent_at, assisted_consent_note, created_by_admin_id)
  on public.professionals from authenticated, anon, public;

-- 5. Recrear la vista pública professionals_public
-- REGLA DE SEGURIDAD (CLAUDE.md):
-- La vista NUNCA debe exponer owner_id, cédula/RIF, correo, ni los datos internos de consentimiento/asistencia.
drop view if exists public.professionals_public;

create view public.professionals_public as
select
  p.id,
  p.slug,
  p.business_name,
  p.description,
  p.logo_path,
  p.locality_id,
  p.service_areas,
  p.experience_years,
  p.working_hours,
  p.availability,
  p.created_at,
  p.provider_type,
  p.contact_person_name,
  p.instagram_handle,
  p.tiktok_handle,
  p.facebook_url,
  p.website_url,
  private.contacts_enabled(p.id) as contacts_enabled,
  exists (
    select 1 from public.featured_listings f
    where f.professional_id = p.id
      and f.starts_at <= now() and f.ends_at > now()
  ) as is_featured
from public.professionals p
where p.status = 'approved';

grant select on public.professionals_public to anon, authenticated;
