import React from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { ProfessionalStatusButtons } from "@/features/admin/components/ProfessionalStatusButtons";

export const dynamic = "force-dynamic";

export default async function AdminProfesionalesPage({
  searchParams,
}: {
  searchParams: Promise<{
    estado?: string;
    modalidad?: string;
    categoria?: string;
    tipo?: string;
    q?: string;
  }>;
}) {
  const supabase = await createClient();
  const { estado, modalidad, categoria, tipo, q } = await searchParams;
  const searchTerm = q?.trim().toLowerCase() || "";

  // 1. Consultar categorías activas para el selector y profesionales con filtros SQL
  let query = supabase
    .from("professionals")
    .select(
      "id, owner_id, business_name, slug, provider_type, id_type, id_number, status, description, experience_years, locality_id, created_at, contact_person_name, is_assisted, claimed_at"
    )
    .order("created_at", { ascending: false });

  if (estado && ["pending", "approved", "rejected", "suspended"].includes(estado)) {
    query = query.eq("status", estado as "pending" | "approved" | "rejected" | "suspended");
  }

  if (modalidad === "assisted_unclaimed") {
    query = query.eq("is_assisted", true).is("claimed_at", null);
  } else if (modalidad === "claimed") {
    query = query.eq("is_assisted", true).not("claimed_at", "is", null);
  } else if (modalidad === "self_registered") {
    query = query.eq("is_assisted", false);
  }

  if (tipo === "individual" || tipo === "company") {
    query = query.eq("provider_type", tipo);
  }

  const [{ data: allCategories = [] }, { data: professionals = [] }] = await Promise.all([
    supabase
      .from("categories")
      .select("id, name")
      .eq("is_active", true)
      .order("sort_order", { ascending: true }),
    query,
  ]);

  const profList = professionals || [];

  // Extraer IDs para consultas complementarias
  const profIds = profList.map((p) => p.id);
  const ownerIds = profList.map((p) => p.owner_id);
  const localityIds = profList
    .map((p) => p.locality_id)
    .filter((id): id is string => Boolean(id));

  // 2. Consultar contactos
  const { data: contactsList = [] } = profIds.length > 0
    ? await supabase
        .from("professional_contacts")
        .select("professional_id, whatsapp_phone, phone")
        .in("professional_id", profIds)
    : { data: [] };

  const contactsMap = new Map(
    (contactsList || []).map((c) => [c.professional_id, c])
  );

  // 3. Consultar localidades
  const { data: localitiesList = [] } = localityIds.length > 0
    ? await supabase
        .from("localities")
        .select("id, name, slug")
        .in("id", localityIds)
    : { data: [] };

  const localitiesMap = new Map(
    (localitiesList || []).map((l) => [l.id, l])
  );

  // 4. Consultar categorías asociadas
  const { data: profCatsList = [] } = profIds.length > 0
    ? await supabase
        .from("professional_categories")
        .select("professional_id, category_id")
        .in("professional_id", profIds)
    : { data: [] };

  const catIds = (profCatsList || []).map((pc) => pc.category_id);
  const { data: categoriesList = [] } = catIds.length > 0
    ? await supabase
        .from("categories")
        .select("id, name")
        .in("id", catIds)
    : { data: [] };

  const categoriesMap = new Map(
    (categoriesList || []).map((cat) => [cat.id, cat])
  );

  const profToCategoryMap = new Map(
    (profCatsList || []).map((pc) => [pc.professional_id, categoriesMap.get(pc.category_id)])
  );

  // 5. Consultar perfiles de usuario (dueños)
  const { data: ownersList = [] } = ownerIds.length > 0
    ? await supabase
        .from("user_profiles")
        .select("id, full_name, email")
        .in("id", ownerIds)
    : { data: [] };

  const ownersMap = new Map(
    (ownersList || []).map((u) => [u.id, u])
  );

  // Filtros de estado
  const tabs = [
    { label: "Todos", value: undefined },
    { label: "Pendientes", value: "pending" },
    { label: "Aprobados", value: "approved" },
    { label: "Rechazados", value: "rejected" },
    { label: "Suspendidos", value: "suspended" },
  ];

  // Filtros de modalidad
  const modalityFilters = [
    { label: "Todas las modalidades", value: undefined },
    { label: "Asistidos sin reclamar", value: "assisted_unclaimed" },
    { label: "Reclamados", value: "claimed" },
    { label: "Auto-registrados", value: "self_registered" },
  ];

  const buildFilterHref = (newEstado?: string, newMod?: string) => {
    const params = new URLSearchParams();
    if (newEstado) params.set("estado", newEstado);
    if (newMod) params.set("modalidad", newMod);
    if (categoria) params.set("categoria", categoria);
    if (tipo) params.set("tipo", tipo);
    if (searchTerm) params.set("q", q!.trim());
    const qs = params.toString();
    return qs ? `/admin/profesionales?${qs}` : "/admin/profesionales";
  };

  // 6. Aplicar filtros de categoría y buscador de texto
  const filteredList = profList.filter((p) => {
    if (categoria) {
      const cat = profToCategoryMap.get(p.id);
      if (!cat || cat.id !== categoria) {
        return false;
      }
    }

    if (searchTerm) {
      const owner = ownersMap.get(p.owner_id);
      const contact = contactsMap.get(p.id);
      const locality = p.locality_id ? localitiesMap.get(p.locality_id) : null;
      const haystack = [
        p.business_name,
        p.contact_person_name,
        p.id_number,
        owner?.email,
        owner?.full_name,
        contact?.whatsapp_phone,
        contact?.phone,
        locality?.name,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      if (!haystack.includes(searchTerm)) {
        return false;
      }
    }

    return true;
  });

  const hasActiveFilters = Boolean(estado || modalidad || categoria || tipo || searchTerm);

  return (
    <div className="space-y-6">
      {/* Encabezado y Navegación interna */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <nav className="flex items-center gap-2 text-xs text-slate-400 mb-1">
            <Link href="/admin" className="hover:text-white">
              Administración
            </Link>
            <span>/</span>
            <span className="text-white font-medium">Profesionales</span>
          </nav>
          <h1 className="text-2xl font-black text-white tracking-tight">
            Gestión y Aprobación de Profesionales
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Evalúa la documentación, gestiona perfiles asistidos y activa fichas en el directorio público.
          </p>
        </div>

        {/* Botón para crear perfil asistido */}
        <Link
          href="/admin/profesionales/nuevo"
          className="inline-flex items-center gap-2 px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs rounded-xl shadow-md transition-all w-fit"
        >
          <span>✨</span>
          <span>+ Nuevo Perfil Asistido</span>
        </Link>
      </div>

      {/* Pestañas de filtrado (Estado y Modalidad) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-900/60 p-3 rounded-2xl border border-slate-800">
        {/* Pestañas de estado */}
        <div className="flex items-center gap-1 overflow-x-auto">
          {tabs.map((tab) => {
            const isActive = estado === tab.value;
            return (
              <Link
                key={tab.label}
                href={buildFilterHref(tab.value, modalidad)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                  isActive
                    ? "bg-red-600 text-white shadow-xs"
                    : "text-slate-400 hover:text-white hover:bg-slate-800"
                }`}
              >
                {tab.label}
              </Link>
            );
          })}
        </div>

        {/* Filtros de modalidad asistida / auto-registrada */}
        <div className="flex items-center gap-1 overflow-x-auto border-t sm:border-t-0 sm:border-l border-slate-800 pt-2 sm:pt-0 sm:pl-3">
          <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider mr-1">
            Modalidad:
          </span>
          {modalityFilters.map((mod) => {
            const isActive = modalidad === mod.value;
            return (
              <Link
                key={mod.label}
                href={buildFilterHref(estado, mod.value)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-colors ${
                  isActive
                    ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                    : "text-slate-400 hover:text-white hover:bg-slate-800/60"
                }`}
              >
                {mod.label}
              </Link>
            );
          })}
        </div>
      </div>

      {/* Buscador y Filtros por Categoría y Tipo de Prestador */}
      <form
        method="GET"
        action="/admin/profesionales"
        className="bg-slate-900/60 p-3 rounded-2xl border border-slate-800 flex flex-col lg:flex-row items-stretch lg:items-center gap-2.5"
      >
        {estado && <input type="hidden" name="estado" value={estado} />}
        {modalidad && <input type="hidden" name="modalidad" value={modalidad} />}

        <div className="flex-1 min-w-[200px]">
          <input
            type="text"
            name="q"
            defaultValue={q || ""}
            placeholder="Buscar por nombre, correo, WhatsApp, ciudad o cédula..."
            className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-700 rounded-xl text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-amber-500"
          />
        </div>

        <select
          name="categoria"
          defaultValue={categoria || ""}
          className="px-3 py-2 text-xs bg-slate-950 border border-slate-700 rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
        >
          <option value="">Todas las categorías</option>
          {(allCategories || []).map((cat) => (
            <option key={cat.id} value={cat.id}>
              {cat.name}
            </option>
          ))}
        </select>

        <select
          name="tipo"
          defaultValue={tipo || ""}
          className="px-3 py-2 text-xs bg-slate-950 border border-slate-700 rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
        >
          <option value="">Todos los prestadores</option>
          <option value="individual">Técnico Independiente</option>
          <option value="company">Empresa / Taller</option>
        </select>

        <div className="flex items-center gap-2">
          <button
            type="submit"
            className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold rounded-xl border border-slate-700 transition-colors cursor-pointer"
          >
            🔍 Buscar / Filtrar
          </button>

          {hasActiveFilters && (
            <Link
              href="/admin/profesionales"
              className="px-3 py-2 text-xs font-semibold text-slate-400 hover:text-white bg-slate-950 border border-slate-800 rounded-xl transition-colors whitespace-nowrap"
            >
              Limpiar
            </Link>
          )}
        </div>
      </form>

      <div className="flex items-center justify-between text-xs text-slate-400 px-1">
        <span>
          Mostrando <strong className="text-white">{filteredList.length}</strong>{" "}
          {filteredList.length === 1 ? "profesional" : "profesionales"}
        </span>
      </div>

      {/* Lista de Profesionales */}
      {filteredList.length === 0 ? (
        <div className="bg-slate-900 p-12 rounded-2xl border border-slate-800 text-center space-y-3">
          <span className="text-4xl">📭</span>
          <p className="text-sm font-bold text-white">
            No hay profesionales registrados con este criterio.
          </p>
          <p className="text-xs text-slate-400 max-w-sm mx-auto">
            {hasActiveFilters
              ? "Prueba cambiando el texto de búsqueda o los filtros seleccionados."
              : "Aún no se han registrado técnicos o empresas en el directorio."}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredList.map((p) => {
            const owner = ownersMap.get(p.owner_id);
            const locality = p.locality_id ? localitiesMap.get(p.locality_id) : null;
            const category = profToCategoryMap.get(p.id);
            const contact = contactsMap.get(p.id);

            return (
              <div
                key={p.id}
                className="bg-slate-900 rounded-2xl border border-slate-800 p-6 space-y-5"
              >
                {/* Cabecera de la Ficha */}
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-slate-800 pb-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center flex-wrap gap-2">
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-800 text-slate-300 border border-slate-700">
                        {p.provider_type === "company"
                          ? "🏢 Empresa / Taller"
                          : "👤 Técnico Independiente"}
                      </span>

                      {/* Insignia de Modalidad: Asistido / Reclamado / Auto-registrado */}
                      {p.is_assisted ? (
                        p.claimed_at ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-950/80 text-emerald-300 border border-emerald-800">
                            ✓ Reclamado
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-950/80 text-amber-300 border border-amber-800">
                            ⏳ Asistido (Sin reclamar)
                          </span>
                        )
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-800/80 text-slate-400 border border-slate-700">
                          Auto-registrado
                        </span>
                      )}

                      {/* Estado */}
                      {p.status === "pending" && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-950 text-amber-300 border border-amber-800">
                          ⏳ Pendiente de revisión
                        </span>
                      )}
                      {p.status === "approved" && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-950 text-emerald-300 border border-emerald-800">
                          ✓ Aprobado y Visible
                        </span>
                      )}
                      {p.status === "rejected" && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-red-950 text-red-300 border border-red-800">
                          ✕ Rechazado / Requiere correcciones
                        </span>
                      )}
                      {p.status === "suspended" && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-slate-800 text-slate-400 border border-slate-700">
                          ⏸ Suspendido
                        </span>
                      )}
                    </div>

                    <h2 className="text-xl font-black text-white">
                      {p.business_name}
                    </h2>
                    {p.contact_person_name && (
                      <p className="text-xs text-amber-400 font-medium">
                        👤 Persona de Contacto: <span className="text-white">{p.contact_person_name}</span>
                      </p>
                    )}
                    <p className="text-xs text-slate-400">
                      Slug identificador: <code className="text-slate-300 font-mono">{p.slug}</code>
                    </p>
                  </div>

                  {/* Documento y Dueño */}
                  <div className="text-left sm:text-right space-y-0.5 text-xs text-slate-400">
                    <p>
                      Documento:{" "}
                      <span className="text-white font-bold font-mono">
                        {p.id_type ? `${p.id_type}-${p.id_number}` : "No especificado"}
                      </span>
                    </p>
                    <p>
                      Usuario: <span className="text-white">{owner?.full_name || "Sin nombre"}</span>
                    </p>
                    <p className="text-[11px] text-slate-500 font-mono">{owner?.email}</p>
                  </div>
                </div>

                {/* Detalles Técnicos y Contactos */}
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 text-xs">
                  <div className="bg-slate-950 p-3 rounded-xl border border-slate-800/80 space-y-1">
                    <span className="text-slate-500 font-semibold block uppercase text-[10px]">
                      Especialidad Principal
                    </span>
                    <p className="font-bold text-white">
                      {category?.name || "Sin categoría"}
                    </p>
                  </div>

                  <div className="bg-slate-950 p-3 rounded-xl border border-slate-800/80 space-y-1">
                    <span className="text-slate-500 font-semibold block uppercase text-[10px]">
                      Ciudad Base
                    </span>
                    <p className="font-bold text-white">
                      {locality?.name || "No asignada"} (Anzoátegui)
                    </p>
                  </div>

                  <div className="bg-slate-950 p-3 rounded-xl border border-slate-800/80 space-y-1">
                    <span className="text-slate-500 font-semibold block uppercase text-[10px]">
                      WhatsApp Directo
                    </span>
                    <p className="font-bold text-emerald-400 font-mono">
                      {contact?.whatsapp_phone || "No configurado"}
                    </p>
                  </div>

                  <div className="bg-slate-950 p-3 rounded-xl border border-slate-800/80 space-y-1">
                    <span className="text-slate-500 font-semibold block uppercase text-[10px]">
                      Experiencia
                    </span>
                    <p className="font-bold text-white">
                      {p.experience_years ?? 0} años en el oficio
                    </p>
                  </div>
                </div>

                {/* Descripción / Bio */}
                {p.description && (
                  <div className="bg-slate-950/60 p-3.5 rounded-xl border border-slate-800 text-xs text-slate-300 space-y-1">
                    <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                      Descripción de Servicios
                    </span>
                    <p className="leading-relaxed">{p.description}</p>
                  </div>
                )}

                {/* Barra de Acciones Administrativas */}
                <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-t border-slate-800">
                  <span className="text-[11px] text-slate-500">
                    Registrado el {new Date(p.created_at).toLocaleDateString("es-VE", {
                      day: "2-digit",
                      month: "long",
                      year: "numeric",
                    })}
                  </span>

                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/admin/profesionales/${p.id}`}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-amber-300 bg-amber-950/40 hover:bg-amber-900/60 border border-amber-800/80 rounded-xl transition-colors"
                    >
                      <span>✏️</span>
                      <span>Gestionar Ficha Completa</span>
                    </Link>

                    <ProfessionalStatusButtons
                      professionalId={p.id}
                      currentStatus={p.status}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
