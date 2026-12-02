import React from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { AdminProfessionalEditForm } from "@/features/admin/components/AdminProfessionalEditForm";
import { AdminProfileInvitationCard } from "@/features/admin/components/AdminProfileInvitationCard";
import { ProfileLogoUploader } from "@/components/professionals/ProfileLogoUploader";
import { ProfileGalleryManager } from "@/components/professionals/ProfileGalleryManager";
import { ProfileServicesManager } from "@/components/professionals/ProfileServicesManager";
import { getProfessionalPhotoLimit } from "@/features/professionals/media-actions";
import { getActiveLocalitiesGrouped } from "@/services/locations";
import { isPlaceholderEmail } from "@/services/assisted-profiles";

export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ id: string }>;
}

export default async function AdminEditProfessionalPage({ params }: Props) {
  const { id } = await params;
  const supabase = await createClient();

  // 1. Verificar autenticación y rol de admin
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: userProfile } = await supabase
    .from("user_profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  if (!userProfile || userProfile.role !== "admin") {
    redirect("/admin");
  }

  // 2. Consultar datos del profesional con cliente administrador
  const adminClient = createAdminClient();

  const { data: professional, error: profErr } = await adminClient
    .from("professionals")
    .select(
      "id, owner_id, business_name, slug, provider_type, id_type, id_number, status, description, logo_path, experience_years, locality_id, created_at, updated_at, contact_person_name, instagram_handle, tiktok_handle, facebook_url, website_url, is_assisted, claimed_at, assisted_consent_at, assisted_consent_note, created_by_admin_id"
    )
    .eq("id", id)
    .single();

  if (profErr || !professional) {
    notFound();
  }

  // 3. Consultar contactos, categorías, fotos, servicios y límites en paralelo
  const [
    { data: contact },
    { data: currentCatRel },
    { data: categories = [] },
    groupedLocalities,
    { data: owner },
    photosRes,
    servicesRes,
    photoLimit,
  ] = await Promise.all([
    adminClient
      .from("professional_contacts")
      .select("whatsapp_phone, phone")
      .eq("professional_id", professional.id)
      .maybeSingle(),
    adminClient
      .from("professional_categories")
      .select("category_id")
      .eq("professional_id", professional.id)
      .maybeSingle(),
    adminClient
      .from("categories")
      .select("id, name, slug, listing_slug")
      .eq("is_active", true)
      .order("sort_order", { ascending: true }),
    getActiveLocalitiesGrouped(),
    adminClient
      .from("user_profiles")
      .select("full_name, email")
      .eq("id", professional.owner_id)
      .maybeSingle(),
    adminClient
      .from("professional_photos")
      .select("id, image_path, caption, sort_order")
      .eq("professional_id", professional.id)
      .order("sort_order", { ascending: true }),
    adminClient
      .from("professional_services")
      .select("id, name, service_id")
      .eq("professional_id", professional.id)
      .order("created_at", { ascending: true }),
    getProfessionalPhotoLimit(professional.id),
  ]);

  const currentCategoryId = currentCatRel?.category_id || null;

  // Consultar servicios del catálogo sugeridos para esta categoría
  let catalogServices: { id: string; name: string }[] = [];
  if (currentCategoryId) {
    const { data: catSvcs } = await adminClient
      .from("services")
      .select("id, name")
      .eq("category_id", currentCategoryId)
      .eq("is_active", true)
      .order("name", { ascending: true });
    catalogServices = catSvcs || [];
  }

  const flatLocalities = groupedLocalities.flatMap((group) =>
    group.localities.map((loc) => ({
      id: loc.id,
      name: loc.name,
      municipality_name: group.municipalityName,
      slug: loc.slug,
    }))
  );

  // Construir URL pública para previsualización
  const catObj = (categories || []).find((c) => c.id === currentCategoryId);
  const locObj = flatLocalities.find((l) => l.id === professional.locality_id);
  const publicPath =
    catObj?.listing_slug && locObj?.slug
      ? `/${catObj.listing_slug}/${locObj.slug}/${professional.slug}`
      : undefined;

  const isPlaceholder = isPlaceholderEmail(owner?.email);

  return (
    <div className="space-y-8 max-w-4xl mx-auto">
      {/* Navegación y encabezado */}
      <div className="space-y-2">
        <div className="flex items-center gap-2 text-xs text-slate-400">
          <Link href="/admin" className="hover:text-white transition-colors">
            Administración
          </Link>
          <span>/</span>
          <Link href="/admin/profesionales" className="hover:text-white transition-colors">
            Profesionales
          </Link>
          <span>/</span>
          <span className="text-slate-200">Editar Ficha</span>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-black text-white flex items-center gap-2">
              <span>✏️</span>
              <span>Editar: {professional.business_name}</span>
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              Modifica directamente datos, logo, servicios, galería fotográfica y gestión de invitaciones.
            </p>
          </div>

          {publicPath && (
            <Link
              href={publicPath}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-400 bg-amber-950/40 border border-amber-800/80 rounded-xl hover:bg-amber-900/50 hover:text-amber-300 transition-colors w-fit"
            >
              <span>Ver ficha pública ↗</span>
            </Link>
          )}
        </div>
      </div>

      {/* Tarjeta de Información Administrativa del Registro */}
      <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs text-slate-400">
        <div>
          <span className="text-slate-500 uppercase text-[10px] font-bold block">
            Usuario Propietario
          </span>
          <p className="font-semibold text-white mt-0.5">{owner?.full_name || "Sin nombre"}</p>
          <p className="text-slate-400 text-[11px] font-mono">
            {isPlaceholder ? (
              <span className="text-amber-400 font-semibold">Reserva interna ({owner?.email})</span>
            ) : (
              owner?.email || "Sin email"
            )}
          </p>
        </div>

        <div>
          <span className="text-slate-500 uppercase text-[10px] font-bold block">
            Modalidad y Documento
          </span>
          <p className="font-semibold text-white mt-0.5">
            {professional.is_assisted ? (
              <span className="text-amber-400 font-bold">Perfil Asistido</span>
            ) : (
              <span className="text-slate-300">Auto-registrado</span>
            )}
          </p>
          <p className="text-slate-400 text-[11px]">
            Doc: {professional.id_type ? `${professional.id_type}-${professional.id_number}` : "No especificado"}
          </p>
        </div>

        <div>
          <span className="text-slate-500 uppercase text-[10px] font-bold block">
            Fecha de Creación
          </span>
          <p className="font-semibold text-white mt-0.5">
            {new Date(professional.created_at).toLocaleDateString("es-VE", {
              day: "2-digit",
              month: "short",
              year: "numeric",
            })}
          </p>
          <p className="text-slate-400 text-[11px]">
            Estado: <span className="text-slate-300 font-bold uppercase">{professional.status}</span>
          </p>
        </div>
      </div>

      {/* GESTIÓN DE INVITACIÓN Y RECLAMO (Si es perfil asistido) */}
      {professional.is_assisted && (
        <AdminProfileInvitationCard
          professionalId={professional.id}
          isAssisted={professional.is_assisted}
          claimedAt={professional.claimed_at}
          consentAt={professional.assisted_consent_at}
          consentNote={professional.assisted_consent_note}
          currentEmail={owner?.email || null}
          isPlaceholder={isPlaceholder}
        />
      )}

      {/* 1. PARIDAD: FOTO DE PERFIL / LOGO */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
        <h3 className="text-base font-bold text-white flex items-center gap-2 border-b border-slate-800 pb-3">
          <span>🖼️</span> Foto de Perfil o Logo Comercial
        </h3>
        <ProfileLogoUploader
          initialLogoPath={professional.logo_path}
          businessName={professional.business_name}
          adminProfessionalId={professional.id}
        />
      </div>

      {/* 2. FORMULARIO DE CAMPOS DE TEXTO PRINCIPALES */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
        <h3 className="text-base font-bold text-white flex items-center gap-2 border-b border-slate-800 pb-3">
          <span>📋</span> Información General y de Contacto
        </h3>
        <AdminProfessionalEditForm
          professional={{
            id: professional.id,
            business_name: professional.business_name,
            slug: professional.slug,
            status: professional.status,
            experience_years: professional.experience_years,
            locality_id: professional.locality_id,
            description: professional.description,
            contact_person_name: professional.contact_person_name,
            instagram_handle: professional.instagram_handle,
            tiktok_handle: professional.tiktok_handle,
            facebook_url: professional.facebook_url,
            website_url: professional.website_url,
          }}
          contact={{
            whatsapp_phone: contact?.whatsapp_phone || null,
            phone: contact?.phone || null,
          }}
          currentCategoryId={currentCategoryId}
          categories={categories || []}
          localities={flatLocalities}
          publicPath={publicPath}
        />
      </div>

      {/* 3. PARIDAD: SERVICIOS ESPECIALIZADOS */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
        <h3 className="text-base font-bold text-white flex items-center gap-2 border-b border-slate-800 pb-3">
          <span>🛠️</span> Servicios Especializados
        </h3>
        <ProfileServicesManager
          initialServices={servicesRes.data || []}
          suggestedCatalogServices={catalogServices}
          categoryName={catObj?.name}
          adminProfessionalId={professional.id}
        />
      </div>

      {/* 4. PARIDAD: GALERÍA DE TRABAJOS CON LÍMITE DE FOTOS */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
        <h3 className="text-base font-bold text-white flex items-center gap-2 border-b border-slate-800 pb-3">
          <span>📸</span> Galería de Trabajos Realizados
        </h3>
        <ProfileGalleryManager
          initialPhotos={photosRes.data || []}
          maxPhotos={photoLimit.maxPhotos}
          planName={photoLimit.planName}
          businessName={professional.business_name}
          adminProfessionalId={professional.id}
        />
      </div>
    </div>
  );
}
