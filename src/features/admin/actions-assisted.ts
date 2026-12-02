"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import {
  createAssistedProfile,
  sendProfileInvitation,
  CreateAssistedProfileInput,
} from "@/services/assisted-profiles";
import {
  VENEZUELA_PHONE_REGEX,
  normalizePhoneToE164,
  normalizeSocialHandle,
  SOCIAL_HANDLE_REGEX,
  isValidHttpsUrl,
} from "@/lib/validations/profile";

export interface AssistedActionResult {
  success: boolean;
  message?: string;
  errors?: Record<string, string[]>;
  professionalId?: string;
}

const assistedProfileSchema = z.object({
  business_name: z
    .string()
    .trim()
    .min(2, "El nombre comercial debe tener al menos 2 caracteres.")
    .max(120, "El nombre no puede superar los 120 caracteres."),
  provider_type: z.enum(["individual", "company"] as const),
  category_id: z.string().uuid("Selecciona una categoría de oficio válida."),
  locality_id: z.string().uuid("Selecciona una localidad válida de Anzoátegui."),
  whatsapp_phone: z
    .string()
    .trim()
    .transform((val) => normalizePhoneToE164(val))
    .refine(
      (val) => VENEZUELA_PHONE_REGEX.test(val),
      "Ingresa un número de WhatsApp venezolano válido (ej: 0414-1234567 o +584141234567)."
    ),
  phone: z
    .string()
    .trim()
    .transform((val) => normalizePhoneToE164(val))
    .refine(
      (val) => val === "" || VENEZUELA_PHONE_REGEX.test(val),
      "Ingresa un número de llamadas válido (+58...) o déjalo vacío."
    )
    .optional()
    .or(z.literal("")),
  experience_years: z.preprocess(
    (val) => (val === "" || val === null || val === undefined ? undefined : val),
    z.coerce
      .number({ error: "Ingresa los años de experiencia." })
      .int("Debe ser un número entero.")
      .min(0, "No puede ser menor a 0.")
      .max(80, "No puede superar 80 años.")
      .optional()
  ),
  description: z
    .string()
    .trim()
    .max(3000, "La descripción no puede superar los 3000 caracteres.")
    .optional()
    .or(z.literal("")),
  id_type: z.enum(["V", "E", "J", "G"] as const).optional().or(z.literal("")),
  id_number: z
    .string()
    .trim()
    .max(20, "El número de documento no puede superar los 20 caracteres.")
    .optional()
    .or(z.literal("")),
  contact_person_name: z
    .string()
    .trim()
    .max(80, "El nombre de contacto no puede superar los 80 caracteres.")
    .refine(
      (val) => val === "" || val.length >= 2,
      "El nombre de la persona debe tener al menos 2 caracteres."
    )
    .optional()
    .or(z.literal("")),
  instagram_handle: z
    .string()
    .trim()
    .transform((val) => normalizeSocialHandle(val))
    .refine(
      (val) => val === "" || SOCIAL_HANDLE_REGEX.test(val),
      "El usuario de Instagram solo puede tener letras, números, punto o guion bajo (máx. 30 caracteres)."
    )
    .optional()
    .or(z.literal("")),
  tiktok_handle: z
    .string()
    .trim()
    .transform((val) => normalizeSocialHandle(val))
    .refine(
      (val) => val === "" || SOCIAL_HANDLE_REGEX.test(val),
      "El usuario de TikTok solo puede tener letras, números, punto o guion bajo (máx. 30 caracteres)."
    )
    .optional()
    .or(z.literal("")),
  facebook_url: z
    .string()
    .trim()
    .max(200, "La dirección de Facebook no puede superar los 200 caracteres.")
    .refine(
      (val) => isValidHttpsUrl(val),
      "Debe ser una dirección web válida y segura (debe empezar con https://)."
    )
    .optional()
    .or(z.literal("")),
  website_url: z
    .string()
    .trim()
    .max(200, "La dirección del sitio web no puede superar los 200 caracteres.")
    .refine(
      (val) => isValidHttpsUrl(val),
      "Debe ser una dirección web válida y segura (debe empezar con https://)."
    )
    .optional()
    .or(z.literal("")),
  email: z
    .string()
    .trim()
    .email("Ingresa un correo electrónico válido o déjalo en blanco para usar usuario de reserva.")
    .optional()
    .or(z.literal("")),
  // REGLA CLAUDE.md: Consentimiento obligatorio
  consent_accepted: z.boolean().refine((val) => val === true, {
    message: "Debes confirmar que el técnico te autorizó por escrito para publicar sus datos.",
  }),
  consent_note: z
    .string()
    .trim()
    .min(5, "Debes ingresar una nota detallando la autorización del técnico (mínimo 5 caracteres).")
    .max(500, "La nota no puede superar los 500 caracteres."),
});

/**
 * Server action para crear un perfil profesional asistido.
 * Solo ejecutable por usuarios administradores.
 */
export async function createAssistedProfileAction(
  _prevState: AssistedActionResult | null,
  formData: FormData
): Promise<AssistedActionResult> {
  const supabase = await createClient();

  // 1. Verificar autenticación y rol de admin
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, message: "No autenticado." };
  }

  const { data: profile } = await supabase
    .from("user_profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  if (!profile || profile.role !== "admin") {
    return { success: false, message: "No tienes permisos de administrador." };
  }

  // 2. Extraer datos del formulario
  const rawData = {
    business_name: formData.get("business_name") as string,
    provider_type: formData.get("provider_type") as string,
    category_id: formData.get("category_id") as string,
    locality_id: formData.get("locality_id") as string,
    whatsapp_phone: formData.get("whatsapp_phone") as string,
    phone: (formData.get("phone") as string) || "",
    experience_years: formData.get("experience_years") as string,
    description: (formData.get("description") as string) || "",
    id_type: (formData.get("id_type") as string) || "",
    id_number: (formData.get("id_number") as string) || "",
    contact_person_name: (formData.get("contact_person_name") as string) || "",
    instagram_handle: (formData.get("instagram_handle") as string) || "",
    tiktok_handle: (formData.get("tiktok_handle") as string) || "",
    facebook_url: (formData.get("facebook_url") as string) || "",
    website_url: (formData.get("website_url") as string) || "",
    email: (formData.get("email") as string) || "",
    consent_accepted: formData.get("consent_accepted") === "on" || formData.get("consent_accepted") === "true",
    consent_note: (formData.get("consent_note") as string) || "",
  };

  const parsed = assistedProfileSchema.safeParse(rawData);
  if (!parsed.success) {
    return {
      success: false,
      message: "Por favor corrige los errores señalados en el formulario.",
      errors: parsed.error.flatten().fieldErrors,
    };
  }

  const input: CreateAssistedProfileInput = {
    business_name: parsed.data.business_name,
    provider_type: parsed.data.provider_type,
    category_id: parsed.data.category_id,
    locality_id: parsed.data.locality_id,
    whatsapp_phone: parsed.data.whatsapp_phone,
    phone: parsed.data.phone || null,
    experience_years: parsed.data.experience_years ?? null,
    description: parsed.data.description || null,
    id_type: parsed.data.id_type || null,
    id_number: parsed.data.id_number || null,
    contact_person_name: parsed.data.contact_person_name || null,
    instagram_handle: parsed.data.instagram_handle || null,
    tiktok_handle: parsed.data.tiktok_handle || null,
    facebook_url: parsed.data.facebook_url || null,
    website_url: parsed.data.website_url || null,
    email: parsed.data.email || null,
    consent_accepted: parsed.data.consent_accepted,
    consent_note: parsed.data.consent_note,
  };

  const result = await createAssistedProfile(input, user.id);

  if (!result.success) {
    return { success: false, message: result.message };
  }

  revalidatePath("/admin");
  revalidatePath("/admin/profesionales");

  return {
    success: true,
    message: result.message || "Perfil asistido creado con éxito.",
    professionalId: result.professionalId,
  };
}

/**
 * Server action para enviar invitación al técnico de un perfil asistido.
 */
export async function sendProfileInvitationAction(
  _prevState: AssistedActionResult | null,
  formData: FormData
): Promise<AssistedActionResult> {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, message: "No autenticado." };
  }

  const { data: profile } = await supabase
    .from("user_profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  if (!profile || profile.role !== "admin") {
    return { success: false, message: "No tienes permisos de administrador." };
  }

  const professionalId = formData.get("professional_id") as string;
  const targetEmail = (formData.get("target_email") as string)?.trim() || undefined;

  if (!professionalId) {
    return { success: false, message: "ID de profesional inválido." };
  }

  const result = await sendProfileInvitation(professionalId, user.id, targetEmail);

  if (!result.success) {
    return { success: false, message: result.message };
  }

  revalidatePath(`/admin/profesionales/${professionalId}`);
  revalidatePath("/admin/profesionales");

  return {
    success: true,
    message: result.message,
    professionalId,
  };
}
