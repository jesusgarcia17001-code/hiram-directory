"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  processAndOptimizeImage,
  getPublicMediaUrl,
} from "@/lib/storage";
import {
  photoCaptionSchema,
  professionalServiceSchema,
  MAX_SERVICES_PER_PROFESSIONAL,
} from "@/lib/validations/media";

import type { User } from "@supabase/supabase-js";

export interface MediaActionResult {
  success: boolean;
  message?: string;
  reachedLimit?: boolean;
  maxPhotos?: number;
  currentCount?: number;
  data?: {
    logoPath?: string;
    publicUrl?: string | null;
  };
}

interface ProfessionalAccessContext {
  supabase: Awaited<ReturnType<typeof createClient>> | ReturnType<typeof createAdminClient>;
  user: User;
  professional: { id: string; slug: string; logo_path: string | null };
  isAdmin: boolean;
}

function getErrorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

/**
 * Valida el acceso al perfil profesional:
 * - Si se especifica adminProfessionalId: el usuario DEBE ser administrador ('admin').
 * - Si no se especifica: el usuario debe ser el propietario del perfil (owner_id).
 */
async function assertProfessionalAccess(
  adminProfessionalId?: string
): Promise<ProfessionalAccessContext> {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    throw new Error("Debes iniciar sesión para realizar esta acción.");
  }

  if (adminProfessionalId) {
    const { data: userProfile } = await supabase
      .from("user_profiles")
      .select("role")
      .eq("id", user.id)
      .single();

    if (!userProfile || userProfile.role !== "admin") {
      throw new Error("No autorizado: solo los administradores pueden gestionar perfiles ajenos.");
    }

    const adminClient = createAdminClient();
    const { data: prof, error } = await adminClient
      .from("professionals")
      .select("id, slug, logo_path")
      .eq("id", adminProfessionalId)
      .single();

    if (error || !prof) {
      throw new Error("No se encontró el perfil profesional especificado.");
    }

    return { supabase: adminClient, user, professional: prof, isAdmin: true };
  }

  // Flujo normal: el usuario gestiona su propio perfil
  const { data: prof, error } = await supabase
    .from("professionals")
    .select("id, slug, logo_path")
    .eq("owner_id", user.id)
    .maybeSingle();

  if (error || !prof) {
    throw new Error("No tienes un perfil profesional creado para gestionar.");
  }

  return { supabase, user, professional: prof, isAdmin: false };
}

/**
 * Consulta el plan vigente del profesional y extrae su límite de fotos dinámico (max_photos).
 * REGLA: Si tiene suscripción activa (status='active' y ends_at > now()), se toma ese plan.
 * De lo contrario, se toma el plan 'gratuito'.
 * Nunca escribir números en duro; siempre leer de plans.features.max_photos.
 */
export async function getProfessionalPhotoLimit(professionalId: string): Promise<{
  maxPhotos: number;
  planName: string;
}> {
  const adminClient = createAdminClient();
  const nowIso = new Date().toISOString();

  // 1. Buscar suscripción activa vigente
  const { data: sub } = await adminClient
    .from("subscriptions")
    .select("plan_id, plans (name, features)")
    .eq("professional_id", professionalId)
    .eq("status", "active")
    .gt("ends_at", nowIso)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (sub && sub.plans) {
    const planRaw = sub.plans as { name?: string; features?: { max_photos?: number } } | { name?: string; features?: { max_photos?: number } }[];
    const plan = Array.isArray(planRaw) ? planRaw[0] : planRaw;
    const maxPhotos = Number(plan?.features?.max_photos ?? 3);
    return { maxPhotos, planName: plan?.name || "Profesional" };
  }

  // 2. Si no tiene suscripción activa, consultar el plan gratuito
  const { data: freePlan } = await adminClient
    .from("plans")
    .select("name, features")
    .eq("slug", "gratuito")
    .single();

  const freeFeatures = freePlan?.features as { max_photos?: number } | null;
  const maxPhotos = Number(freeFeatures?.max_photos ?? 3);
  return { maxPhotos, planName: freePlan?.name || "Gratuito" };
}

/**
 * Revalida las rutas afectadas tras una mutación de medios.
 */
function revalidateMediaPaths(professionalId: string, isAdmin: boolean) {
  if (isAdmin) {
    revalidatePath(`/admin/profesionales/${professionalId}`);
  }
  revalidatePath("/panel/perfil");
  revalidatePath("/");
}

// =====================================================================
// 1. FOTO DE PERFIL / LOGO
// =====================================================================

export async function uploadLogoAction(
  formData: FormData,
  adminProfessionalId?: string
): Promise<MediaActionResult> {
  try {
    const effectiveAdminId = (formData.get("adminProfessionalId") as string) || adminProfessionalId;
    const { supabase, professional, isAdmin, user } = await assertProfessionalAccess(effectiveAdminId);

    const file = formData.get("logo") as File;
    if (!file || file.size === 0) {
      return { success: false, message: "Por favor selecciona un archivo de imagen." };
    }

    // Procesar y optimizar a WebP
    const processed = await processAndOptimizeImage(file, professional.id);

    // Subir a Supabase Storage en 'professional-media'
    const { error: uploadError } = await supabase.storage
      .from("professional-media")
      .upload(processed.path, processed.buffer, {
        contentType: "image/webp",
        upsert: true,
      });

    if (uploadError) {
      return { success: false, message: `Error al subir logo: ${uploadError.message}` };
    }

    // Si ya existía un logo anterior distinto, borrarlo del bucket
    const oldPath = professional.logo_path;
    if (oldPath && oldPath !== processed.path) {
      await supabase.storage.from("professional-media").remove([oldPath]);
    }

    // Actualizar professionals.logo_path
    const { error: updateError } = await supabase
      .from("professionals")
      .update({ logo_path: processed.path })
      .eq("id", professional.id);

    if (updateError) {
      return { success: false, message: `Error al guardar logo: ${updateError.message}` };
    }

    if (isAdmin) {
      const adminClient = createAdminClient();
      await adminClient.from("audit_logs").insert({
        actor_id: user.id,
        action: "admin_upload_logo",
        entity_type: "professional",
        entity_id: professional.id,
        details: { logo_path: processed.path },
      });
    }

    revalidateMediaPaths(professional.id, isAdmin);

    return {
      success: true,
      message: "¡Foto de perfil / logo actualizado exitosamente!",
      data: {
        logoPath: processed.path,
        publicUrl: getPublicMediaUrl(processed.path),
      },
    };
  } catch (err: unknown) {
    return { success: false, message: getErrorMessage(err, "Error al subir logo.") };
  }
}

export async function deleteLogoAction(
  adminProfessionalId?: string
): Promise<MediaActionResult> {
  try {
    const { supabase, professional, isAdmin, user } = await assertProfessionalAccess(adminProfessionalId);

    const oldPath = professional.logo_path;
    if (oldPath) {
      await supabase.storage.from("professional-media").remove([oldPath]);
    }

    const { error } = await supabase
      .from("professionals")
      .update({ logo_path: null })
      .eq("id", professional.id);

    if (error) {
      return { success: false, message: `Error al eliminar logo: ${error.message}` };
    }

    if (isAdmin) {
      const adminClient = createAdminClient();
      await adminClient.from("audit_logs").insert({
        actor_id: user.id,
        action: "admin_delete_logo",
        entity_type: "professional",
        entity_id: professional.id,
        details: { old_logo_path: oldPath },
      });
    }

    revalidateMediaPaths(professional.id, isAdmin);

    return { success: true, message: "Foto de perfil eliminada. Se mostrará el avatar neutro." };
  } catch (err: unknown) {
    return { success: false, message: getErrorMessage(err, "Error al eliminar logo.") };
  }
}

// =====================================================================
// 2. GALERÍA DE TRABAJOS (professional_photos)
// =====================================================================

export async function uploadGalleryPhotoAction(
  formData: FormData,
  adminProfessionalId?: string
): Promise<MediaActionResult> {
  try {
    const effectiveAdminId = (formData.get("adminProfessionalId") as string) || adminProfessionalId;
    const { supabase, professional, isAdmin, user } = await assertProfessionalAccess(effectiveAdminId);

    const file = formData.get("photo") as File;
    const captionRaw = formData.get("caption") as string;

    if (!file || file.size === 0) {
      return { success: false, message: "Por favor selecciona un archivo de imagen." };
    }

    const captionParsed = photoCaptionSchema.safeParse(captionRaw);
    if (!captionParsed.success) {
      return {
        success: false,
        message: captionParsed.error.issues[0]?.message || "Pie de foto inválido.",
      };
    }

    // 1. Validar límite de fotos en el SERVIDOR según el plan del perfil
    // REGLA CLAUDE.md: Tanto técnico como admin respetan el límite del plan
    const { maxPhotos, planName } = await getProfessionalPhotoLimit(professional.id);

    const { count, error: countErr } = await supabase
      .from("professional_photos")
      .select("*", { count: "exact", head: true })
      .eq("professional_id", professional.id);

    if (countErr) {
      return { success: false, message: "No fue posible verificar las fotos actuales." };
    }

    const currentCount = count || 0;
    if (currentCount >= maxPhotos) {
      return {
        success: false,
        reachedLimit: true,
        maxPhotos,
        currentCount,
        message: `Se alcanzó el límite de fotos del plan (${maxPhotos} fotos con el Plan ${planName}).`,
      };
    }

    // 2. Procesar y optimizar a WebP
    const processed = await processAndOptimizeImage(file, professional.id);

    // 3. Subir a Supabase Storage
    const { error: uploadError } = await supabase.storage
      .from("professional-media")
      .upload(processed.path, processed.buffer, {
        contentType: "image/webp",
        upsert: false,
      });

    if (uploadError) {
      return { success: false, message: `Error al subir imagen: ${uploadError.message}` };
    }

    // 4. Insertar fila en professional_photos
    const sortOrder = currentCount + 1;
    const { error: insertError } = await supabase
      .from("professional_photos")
      .insert({
        professional_id: professional.id,
        image_path: processed.path,
        caption: captionParsed.data || null,
        sort_order: sortOrder,
      });

    if (insertError) {
      await supabase.storage.from("professional-media").remove([processed.path]);
      return { success: false, message: `Error al registrar foto: ${insertError.message}` };
    }

    if (isAdmin) {
      const adminClient = createAdminClient();
      await adminClient.from("audit_logs").insert({
        actor_id: user.id,
        action: "admin_upload_gallery_photo",
        entity_type: "professional",
        entity_id: professional.id,
        details: { image_path: processed.path, caption: captionParsed.data || null },
      });
    }

    revalidateMediaPaths(professional.id, isAdmin);

    return {
      success: true,
      message: "¡Foto agregada a la galería exitosamente!",
      maxPhotos,
      currentCount: currentCount + 1,
    };
  } catch (err: unknown) {
    return { success: false, message: getErrorMessage(err, "Error al subir foto a la galería.") };
  }
}

export async function updatePhotoCaptionAction(
  photoId: string,
  caption: string,
  adminProfessionalId?: string
): Promise<MediaActionResult> {
  try {
    const { supabase, professional, isAdmin, user } = await assertProfessionalAccess(adminProfessionalId);

    const captionParsed = photoCaptionSchema.safeParse(caption);
    if (!captionParsed.success) {
      return {
        success: false,
        message: captionParsed.error.issues[0]?.message || "Pie de foto inválido.",
      };
    }

    const { error } = await supabase
      .from("professional_photos")
      .update({ caption: captionParsed.data || null })
      .eq("id", photoId)
      .eq("professional_id", professional.id);

    if (error) {
      return { success: false, message: `Error al actualizar pie de foto: ${error.message}` };
    }

    if (isAdmin) {
      const adminClient = createAdminClient();
      await adminClient.from("audit_logs").insert({
        actor_id: user.id,
        action: "admin_update_photo_caption",
        entity_type: "professional",
        entity_id: professional.id,
        details: { photo_id: photoId, caption: captionParsed.data || null },
      });
    }

    revalidateMediaPaths(professional.id, isAdmin);

    return { success: true, message: "Pie de foto actualizado." };
  } catch (err: unknown) {
    return { success: false, message: getErrorMessage(err, "Error al actualizar pie de foto.") };
  }
}

export async function deleteGalleryPhotoAction(
  photoId: string,
  adminProfessionalId?: string
): Promise<MediaActionResult> {
  try {
    const { supabase, professional, isAdmin, user } = await assertProfessionalAccess(adminProfessionalId);

    const { data: photo } = await supabase
      .from("professional_photos")
      .select("image_path")
      .eq("id", photoId)
      .eq("professional_id", professional.id)
      .maybeSingle();

    if (!photo) {
      return { success: false, message: "La foto no existe o no pertenece a este perfil." };
    }

    // 1. Borrar de Storage
    if (photo.image_path) {
      await supabase.storage.from("professional-media").remove([photo.image_path]);
    }

    // 2. Borrar de la tabla
    const { error } = await supabase
      .from("professional_photos")
      .delete()
      .eq("id", photoId)
      .eq("professional_id", professional.id);

    if (error) {
      return { success: false, message: `Error al eliminar foto: ${error.message}` };
    }

    if (isAdmin) {
      const adminClient = createAdminClient();
      await adminClient.from("audit_logs").insert({
        actor_id: user.id,
        action: "admin_delete_gallery_photo",
        entity_type: "professional",
        entity_id: professional.id,
        details: { photo_id: photoId, image_path: photo.image_path },
      });
    }

    revalidateMediaPaths(professional.id, isAdmin);

    return { success: true, message: "Foto eliminada de la galería." };
  } catch (err: unknown) {
    return { success: false, message: getErrorMessage(err, "Error al eliminar foto.") };
  }
}

export async function updatePhotosOrderAction(
  orderedIds: string[],
  adminProfessionalId?: string
): Promise<MediaActionResult> {
  try {
    const { supabase, professional, isAdmin, user } = await assertProfessionalAccess(adminProfessionalId);

    const updates = orderedIds.map((id, index) =>
      supabase
        .from("professional_photos")
        .update({ sort_order: index + 1 })
        .eq("id", id)
        .eq("professional_id", professional.id)
    );

    await Promise.all(updates);

    if (isAdmin) {
      const adminClient = createAdminClient();
      await adminClient.from("audit_logs").insert({
        actor_id: user.id,
        action: "admin_reorder_photos",
        entity_type: "professional",
        entity_id: professional.id,
        details: { ordered_ids: orderedIds },
      });
    }

    revalidateMediaPaths(professional.id, isAdmin);

    return { success: true, message: "Orden de la galería guardado." };
  } catch (err: unknown) {
    return { success: false, message: getErrorMessage(err, "Error al reordenar galería.") };
  }
}

// =====================================================================
// 3. SERVICIOS DEL PROFESIONAL (professional_services)
// =====================================================================

export async function addProfessionalServiceAction(
  name: string,
  serviceId?: string | null,
  adminProfessionalId?: string
): Promise<MediaActionResult> {
  try {
    const { supabase, professional, isAdmin, user } = await assertProfessionalAccess(adminProfessionalId);

    const parsed = professionalServiceSchema.safeParse({ name });
    if (!parsed.success) {
      return {
        success: false,
        message: parsed.error.issues[0]?.message || "Nombre de servicio inválido.",
      };
    }

    const { count, error: countErr } = await supabase
      .from("professional_services")
      .select("*", { count: "exact", head: true })
      .eq("professional_id", professional.id);

    if (countErr) {
      return { success: false, message: "Error al verificar cantidad de servicios." };
    }

    if ((count || 0) >= MAX_SERVICES_PER_PROFESSIONAL) {
      return {
        success: false,
        message: `Se ha alcanzado el límite máximo de ${MAX_SERVICES_PER_PROFESSIONAL} servicios por perfil.`,
      };
    }

    const { error: insertError } = await supabase
      .from("professional_services")
      .insert({
        professional_id: professional.id,
        service_id: serviceId || null,
        name: parsed.data.name,
      });

    if (insertError) {
      return { success: false, message: `Error al agregar servicio: ${insertError.message}` };
    }

    if (isAdmin) {
      const adminClient = createAdminClient();
      await adminClient.from("audit_logs").insert({
        actor_id: user.id,
        action: "admin_add_service",
        entity_type: "professional",
        entity_id: professional.id,
        details: { service_name: parsed.data.name, service_id: serviceId || null },
      });
    }

    revalidateMediaPaths(professional.id, isAdmin);

    return { success: true, message: `Servicio "${parsed.data.name}" agregado.` };
  } catch (err: unknown) {
    return { success: false, message: getErrorMessage(err, "Error al agregar servicio.") };
  }
}

export async function deleteProfessionalServiceAction(
  serviceId: string,
  adminProfessionalId?: string
): Promise<MediaActionResult> {
  try {
    const { supabase, professional, isAdmin, user } = await assertProfessionalAccess(adminProfessionalId);

    const { error } = await supabase
      .from("professional_services")
      .delete()
      .eq("id", serviceId)
      .eq("professional_id", professional.id);

    if (error) {
      return { success: false, message: `Error al eliminar servicio: ${error.message}` };
    }

    if (isAdmin) {
      const adminClient = createAdminClient();
      await adminClient.from("audit_logs").insert({
        actor_id: user.id,
        action: "admin_delete_service",
        entity_type: "professional",
        entity_id: professional.id,
        details: { service_id: serviceId },
      });
    }

    revalidateMediaPaths(professional.id, isAdmin);

    return { success: true, message: "Servicio eliminado de la lista." };
  } catch (err: unknown) {
    return { success: false, message: getErrorMessage(err, "Error al eliminar servicio.") };
  }
}
