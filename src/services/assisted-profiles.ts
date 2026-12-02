import "server-only";

import { randomUUID } from "crypto";
import { createAdminClient } from "@/lib/supabase/admin";

export const PLACEHOLDER_DOMAIN = "interno.ofirservicios.com";

/**
 * Genera un correo ficticio y no enrutable para técnicos asistidos
 * que no disponen de correo al momento de la creación.
 */
export function generatePlaceholderEmail(): string {
  const uniqueId = randomUUID().replace(/-/g, "").slice(0, 12);
  return `asistido_${uniqueId}@${PLACEHOLDER_DOMAIN}`;
}

/**
 * Verifica si una dirección de correo corresponde a un usuario interno de reserva.
 */
export function isPlaceholderEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return email.toLowerCase().endsWith(`@${PLACEHOLDER_DOMAIN}`);
}

export interface CreateAssistedProfileInput {
  business_name: string;
  provider_type: "individual" | "company";
  category_id: string;
  locality_id: string;
  whatsapp_phone: string;
  phone?: string | null;
  experience_years?: number | null;
  description?: string | null;
  id_type?: "V" | "E" | "J" | "G" | null;
  id_number?: string | null;
  contact_person_name?: string | null;
  instagram_handle?: string | null;
  tiktok_handle?: string | null;
  facebook_url?: string | null;
  website_url?: string | null;
  email?: string | null;
  consent_accepted: boolean;
  consent_note: string;
}

export interface AssistedProfileResult {
  success: boolean;
  message?: string;
  professionalId?: string;
  ownerId?: string;
  isPlaceholder?: boolean;
}

/**
 * Genera un slug único para el profesional a partir de su nombre comercial y ciudad.
 */
async function generateUniqueSlug(
  businessName: string,
  localityId: string
): Promise<string> {
  const adminClient = createAdminClient();

  // Obtener slug de la localidad
  const { data: loc } = await adminClient
    .from("localities")
    .select("slug")
    .eq("id", localityId)
    .single();

  const locSlug = loc?.slug || "anzoategui";

  const baseSlug = businessName
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // Quitar tildes
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50);

  const candidateSlug = `${baseSlug}-${locSlug}`.replace(/--+/g, "-");

  // Verificar colisión
  const { data: existing } = await adminClient
    .from("professionals")
    .select("slug")
    .eq("slug", candidateSlug)
    .maybeSingle();

  if (!existing) {
    return candidateSlug;
  }

  // Si existe colisión, agregar sufijo aleatorio
  const suffix = randomUUID().slice(0, 4);
  return `${candidateSlug}-${suffix}`;
}

/**
 * Crea un perfil asistido con usuario propietario, contactos, categoría y consentimiento.
 * Ejecutado exclusivamente en el servidor con cliente administrativo.
 */
export async function createAssistedProfile(
  input: CreateAssistedProfileInput,
  adminUserId: string
): Promise<AssistedProfileResult> {
  // 1. REGLA ESTRICTA: Consentimiento obligatorio
  if (!input.consent_accepted) {
    return {
      success: false,
      message: "Es obligatorio confirmar que el técnico autorizó la publicación de sus datos.",
    };
  }

  const cleanNote = input.consent_note?.trim();
  if (!cleanNote || cleanNote.length < 5) {
    return {
      success: false,
      message: "Debes ingresar una nota válida describiendo la autorización del técnico (mínimo 5 caracteres).",
    };
  }

  const adminClient = createAdminClient();

  // 2. Determinar correo o crear usuario de reserva
  let ownerId: string;
  let isPlaceholder = false;
  let createdNewAuthUser = false;
  const cleanEmail = input.email?.trim().toLowerCase();

  if (cleanEmail) {
    // Si proporcionó correo, comprobar si ya existe un usuario y si posee perfil
    const { data: existingUser } = await adminClient
      .from("user_profiles")
      .select("id")
      .eq("email", cleanEmail)
      .maybeSingle();

    if (existingUser) {
      const { data: existingProf } = await adminClient
        .from("professionals")
        .select("id")
        .eq("owner_id", existingUser.id)
        .maybeSingle();

      if (existingProf) {
        return {
          success: false,
          message: "El correo electrónico ingresado ya es propietario de otro perfil profesional.",
        };
      }
      ownerId = existingUser.id;
    } else {
      // Crear nuevo usuario en Supabase Auth
      const { data: newUser, error: createAuthError } = await adminClient.auth.admin.createUser({
        email: cleanEmail,
        email_confirm: false,
        user_metadata: {
          full_name: input.contact_person_name || input.business_name,
          is_assisted_placeholder: false,
        },
      });

      if (createAuthError || !newUser?.user) {
        return {
          success: false,
          message: `Error al crear usuario de autenticación: ${createAuthError?.message || "Desconocido"}`,
        };
      }
      ownerId = newUser.user.id;
      createdNewAuthUser = true;
    }
  } else {
    // Correo no proporcionado: crear usuario interno de reserva
    isPlaceholder = true;
    const placeholderEmail = generatePlaceholderEmail();

    const { data: newUser, error: createAuthError } = await adminClient.auth.admin.createUser({
      email: placeholderEmail,
      email_confirm: false,
      user_metadata: {
        full_name: input.contact_person_name || input.business_name,
        is_assisted_placeholder: true,
      },
    });

    if (createAuthError || !newUser?.user) {
      return {
        success: false,
        message: `Error al crear usuario de reserva: ${createAuthError?.message || "Desconocido"}`,
      };
    }
    ownerId = newUser.user.id;
    createdNewAuthUser = true;
  }

  // 3. Generar slug único
  const slug = await generateUniqueSlug(input.business_name, input.locality_id);

  // 4. Insertar perfil en professionals
  const nowIso = new Date().toISOString();
  const { data: prof, error: profError } = await adminClient
    .from("professionals")
    .insert({
      owner_id: ownerId,
      business_name: input.business_name.trim(),
      slug,
      provider_type: input.provider_type,
      id_type: input.id_type || null,
      id_number: input.id_number?.trim() || null,
      description: input.description?.trim() || null,
      experience_years: input.experience_years ?? null,
      locality_id: input.locality_id,
      contact_person_name: input.contact_person_name?.trim() || null,
      instagram_handle: input.instagram_handle?.trim() || null,
      tiktok_handle: input.tiktok_handle?.trim() || null,
      facebook_url: input.facebook_url?.trim() || null,
      website_url: input.website_url?.trim() || null,
      is_assisted: true,
      claimed_at: null,
      assisted_consent_at: nowIso,
      assisted_consent_note: cleanNote,
      created_by_admin_id: adminUserId,
      status: "pending", // Queda pendiente de aprobación por el admin
      terms_accepted_at: nowIso,
    })
    .select("id")
    .single();

  if (profError || !prof) {
    if (createdNewAuthUser) {
      await adminClient.auth.admin.deleteUser(ownerId).catch(() => {});
    }
    return {
      success: false,
      message: `Error al crear ficha profesional: ${profError?.message || "Desconocido"}`,
    };
  }

  // 5. Insertar números de contacto
  const { error: contactError } = await adminClient
    .from("professional_contacts")
    .insert({
      professional_id: prof.id,
      whatsapp_phone: input.whatsapp_phone.trim(),
      phone: input.phone?.trim() || null,
    });

  if (contactError) {
    console.error("Error al registrar contactos del perfil asistido:", contactError);
  }

  // 6. Asociar categoría del oficio
  const { error: catError } = await adminClient
    .from("professional_categories")
    .insert({
      professional_id: prof.id,
      category_id: input.category_id,
    });

  if (catError) {
    console.error("Error al asociar categoría del perfil asistido:", catError);
  }

  // 7. Registrar en audit_logs
  await adminClient.from("audit_logs").insert({
    actor_id: adminUserId,
    action: "create_assisted_profile",
    entity_type: "professional",
    entity_id: prof.id,
    details: {
      business_name: input.business_name,
      slug,
      is_placeholder_email: isPlaceholder,
      owner_id: ownerId,
      consent_note: cleanNote,
      category_id: input.category_id,
      locality_id: input.locality_id,
    },
  });

  return {
    success: true,
    message: "Perfil asistido creado exitosamente.",
    professionalId: prof.id,
    ownerId,
    isPlaceholder,
  };
}

/**
 * Envía invitación de acceso al técnico por correo electrónico.
 * Si se proporciona un nuevo correo para un usuario de reserva, lo actualiza previamente.
 */
export async function sendProfileInvitation(
  professionalId: string,
  adminUserId: string,
  targetEmail?: string
): Promise<{ success: boolean; message: string }> {
  const adminClient = createAdminClient();

  // Consultar profesional y su dueño
  const { data: prof, error: profErr } = await adminClient
    .from("professionals")
    .select("id, owner_id, business_name, is_assisted, claimed_at")
    .eq("id", professionalId)
    .single();

  if (profErr || !prof) {
    return { success: false, message: "No se encontró el perfil profesional." };
  }

  // Obtener usuario dueño
  const { data: userData, error: userErr } = await adminClient.auth.admin.getUserById(
    prof.owner_id
  );

  if (userErr || !userData?.user) {
    return { success: false, message: "No se encontró el usuario asociado a este perfil." };
  }

  let finalEmail = targetEmail?.trim().toLowerCase();

  if (!finalEmail) {
    finalEmail = userData.user.email?.toLowerCase();
  }

  if (!finalEmail || isPlaceholderEmail(finalEmail)) {
    return {
      success: false,
      message: "El perfil posee un correo ficticio de reserva. Debes ingresar el correo real del técnico para invitarlo.",
    };
  }

  // Si el correo nuevo es distinto al de auth, actualizarlo en auth.users y user_profiles
  if (finalEmail !== userData.user.email?.toLowerCase()) {
    const { error: updateAuthErr } = await adminClient.auth.admin.updateUserById(
      prof.owner_id,
      {
        email: finalEmail,
        email_confirm: false,
        user_metadata: {
          is_assisted_placeholder: false,
        },
      }
    );

    if (updateAuthErr) {
      return {
        success: false,
        message: `Error al actualizar correo del técnico: ${updateAuthErr.message}`,
      };
    }

    // Actualizar tabla pública user_profiles
    await adminClient
      .from("user_profiles")
      .update({ email: finalEmail })
      .eq("id", prof.owner_id);
  }

  // Enviar invitación oficial con redirección al callback de autenticación -> /panel/perfil
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.ofirservicios.com").replace(/\/+$/, "");
  const redirectTo = `${siteUrl}/auth/callback?next=/panel/perfil`;
  let deliveryMethod: "invite" | "magiclink" = "invite";

  const { error: inviteErr } = await adminClient.auth.admin.inviteUserByEmail(
    finalEmail,
    { redirectTo }
  );

  if (inviteErr) {
    // Si el usuario ya existe en auth.users (creado al registrar el perfil o al actualizar correo),
    // enviar enlace mágico de acceso sin fallar por "already registered".
    const msg = inviteErr.message?.toLowerCase() || "";
    const isAlreadyRegistered =
      msg.includes("already") || msg.includes("registered") || inviteErr.status === 422;

    if (!isAlreadyRegistered) {
      return {
        success: false,
        message: `Error al enviar correo de invitación: ${inviteErr.message}`,
      };
    }

    const { error: otpErr } = await adminClient.auth.signInWithOtp({
      email: finalEmail,
      options: {
        emailRedirectTo: redirectTo,
        shouldCreateUser: false,
      },
    });

    if (otpErr) {
      return {
        success: false,
        message: `Error al enviar enlace de acceso al técnico: ${otpErr.message}`,
      };
    }
    deliveryMethod = "magiclink";
  }

  // Registrar en audit_logs
  await adminClient.from("audit_logs").insert({
    actor_id: adminUserId,
    action: "send_assisted_invitation",
    entity_type: "professional",
    entity_id: prof.id,
    details: {
      invited_email: finalEmail,
      owner_id: prof.owner_id,
      business_name: prof.business_name,
      delivery_method: deliveryMethod,
    },
  });

  return {
    success: true,
    message: `Invitación enviada con éxito a ${finalEmail}. El técnico recibirá un correo con el enlace para reclamar su cuenta.`,
  };
}

/**
 * Marca el perfil asistido como reclamado cuando el técnico autenticado
 * ingresa a su panel por primera vez.
 */
export async function claimAssistedProfile(
  professionalId: string,
  technicianUserId: string
): Promise<boolean> {
  const adminClient = createAdminClient();

  const nowIso = new Date().toISOString();
  const { data, error } = await adminClient
    .from("professionals")
    .update({ claimed_at: nowIso })
    .eq("id", professionalId)
    .eq("owner_id", technicianUserId)
    .eq("is_assisted", true)
    .is("claimed_at", null)
    .select("id, business_name")
    .maybeSingle();

  if (error || !data) {
    return false;
  }

  // Registrar reclamo en auditoría
  await adminClient.from("audit_logs").insert({
    actor_id: technicianUserId,
    action: "claim_profile",
    entity_type: "professional",
    entity_id: professionalId,
    details: {
      claimed_at: nowIso,
      business_name: data.business_name,
    },
  });

  return true;
}
