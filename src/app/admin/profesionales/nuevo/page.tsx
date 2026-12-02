import React from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { AdminAssistedProfileForm } from "@/features/admin/components/AdminAssistedProfileForm";
import { getActiveLocalitiesGrouped } from "@/services/locations";

export const dynamic = "force-dynamic";

export default async function AdminNuevoProfesionalPage() {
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

  // 2. Obtener categorías activas y localidades de Anzoátegui
  const adminClient = createAdminClient();

  const [{ data: categories = [] }, groupedLocalities] = await Promise.all([
    adminClient
      .from("categories")
      .select("id, name")
      .eq("is_active", true)
      .order("sort_order", { ascending: true }),
    getActiveLocalitiesGrouped(),
  ]);

  const flatLocalities = groupedLocalities.flatMap((group) =>
    group.localities.map((loc) => ({
      id: loc.id,
      name: loc.name,
      municipality_name: group.municipalityName,
    }))
  );

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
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
          <span className="text-slate-200">Nuevo Perfil Asistido</span>
        </div>

        <div>
          <h1 className="text-2xl font-black text-white flex items-center gap-2">
            <span>✨</span>
            <span>Crear Perfil Asistido</span>
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Registra una nueva ficha técnica a nombre de un técnico o negocio que te autorizó a publicar sus servicios.
          </p>
        </div>
      </div>

      {/* Contenedor del formulario */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl">
        <AdminAssistedProfileForm
          categories={categories || []}
          localities={flatLocalities}
        />
      </div>
    </div>
  );
}
