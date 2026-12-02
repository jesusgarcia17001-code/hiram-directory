"use client";

import React, { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createAssistedProfileAction, AssistedActionResult } from "../actions-assisted";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { Alert } from "@/components/ui/Alert";

interface CategoryOption {
  id: string;
  name: string;
}

interface LocalityOption {
  id: string;
  name: string;
  municipality_name?: string;
}

interface Props {
  categories: CategoryOption[];
  localities: LocalityOption[];
}

export function AdminAssistedProfileForm({ categories, localities }: Props) {
  const router = useRouter();
  const [state, formAction, isPending] = useActionState<AssistedActionResult | null, FormData>(
    createAssistedProfileAction,
    null
  );

  useEffect(() => {
    if (state?.success && state.professionalId) {
      // Redirigir a la vista de edición del nuevo perfil asistido
      router.push(`/admin/profesionales/${state.professionalId}`);
    }
  }, [state, router]);

  return (
    <form action={formAction} className="space-y-8">
      {/* Mensajes de resultado global */}
      {state && !state.success && (
        <Alert variant="error">
          <p className="font-bold">No se pudo crear el perfil</p>
          <p className="text-xs mt-1">{state.message}</p>
        </Alert>
      )}

      {/* BLOQUE OBLIGATORIO: Consentimiento y Autorización del Técnico */}
      <div className="bg-amber-950/40 border-2 border-amber-500/60 rounded-2xl p-5 space-y-4 shadow-md">
        <div className="flex items-start gap-3">
          <span className="text-2xl">📋</span>
          <div>
            <h3 className="text-sm font-bold text-amber-200">
              Autorización y Consentimiento (Obligatorio)
            </h3>
            <p className="text-xs text-amber-300/80 mt-0.5 leading-relaxed">
              Para garantizar la veracidad y legalidad del directorio, debes contar con la autorización
              expresa del técnico o prestador de servicio antes de crear su perfil.
            </p>
          </div>
        </div>

        <div className="pt-2 border-t border-amber-800/60 space-y-3">
          <label className="flex items-start gap-3 cursor-pointer select-none">
            <input
              type="checkbox"
              name="consent_accepted"
              id="consent_accepted"
              required
              className="mt-0.5 h-4 w-4 rounded border-amber-600 bg-slate-900 text-amber-500 focus:ring-amber-400"
            />
            <span className="text-xs font-semibold text-white">
              Confirmo que el técnico me autorizó por escrito (WhatsApp / Mensaje) a publicar sus datos en la plataforma.
            </span>
          </label>
          {state?.errors?.consent_accepted && (
            <p className="text-xs text-red-400 pl-7">{state.errors.consent_accepted[0]}</p>
          )}

          <div>
            <label htmlFor="consent_note" className="block text-xs font-semibold text-slate-300 mb-1">
              Nota o evidencia de la autorización <span className="text-red-400">*</span>
            </label>
            <input
              type="text"
              name="consent_note"
              id="consent_note"
              required
              placeholder="Ej: Autorizado por WhatsApp el 28/11/2026 tras llamada telefónica de verificación."
              className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-700 rounded-xl text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-amber-500"
            />
            {state?.errors?.consent_note && (
              <p className="text-xs text-red-400 mt-1">{state.errors.consent_note[0]}</p>
            )}
            <p className="text-[11px] text-slate-400 mt-1">
              Esta nota quedará registrada en el registro de auditoría (`audit_logs`) con tu usuario administrador.
            </p>
          </div>
        </div>
      </div>

      {/* SECCIÓN 1: Identificación y Tipo */}
      <div className="space-y-4">
        <h3 className="text-sm font-bold text-slate-200 uppercase tracking-wider pb-1 border-b border-slate-800">
          1. Identificación del Profesional o Negocio
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label htmlFor="business_name" className="block text-xs font-semibold text-slate-300 mb-1">
              Nombre Comercial o del Técnico <span className="text-red-400">*</span>
            </label>
            <Input
              id="business_name"
              name="business_name"
              placeholder="Ej: Multiservicios Eléctricos PLC"
              required
            />
            {state?.errors?.business_name && (
              <p className="text-xs text-red-400 mt-1">{state.errors.business_name[0]}</p>
            )}
          </div>

          <div>
            <label htmlFor="provider_type" className="block text-xs font-semibold text-slate-300 mb-1">
              Tipo de Prestador <span className="text-red-400">*</span>
            </label>
            <select
              id="provider_type"
              name="provider_type"
              defaultValue="individual"
              required
              className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-700 rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
            >
              <option value="individual">Técnico Independiente / Profesional</option>
              <option value="company">Empresa / Taller / Cuadrilla</option>
            </select>
            {state?.errors?.provider_type && (
              <p className="text-xs text-red-400 mt-1">{state.errors.provider_type[0]}</p>
            )}
          </div>

          <div>
            <label htmlFor="contact_person_name" className="block text-xs font-semibold text-slate-300 mb-1">
              Nombre de la Persona Responsable (Opcional)
            </label>
            <Input
              id="contact_person_name"
              name="contact_person_name"
              placeholder="Ej: Carlos Mendoza"
            />
            {state?.errors?.contact_person_name && (
              <p className="text-xs text-red-400 mt-1">{state.errors.contact_person_name[0]}</p>
            )}
          </div>

          <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="id_type" className="block text-xs font-semibold text-slate-300 mb-1">
                Tipo Doc. (Opcional)
              </label>
              <select
                id="id_type"
                name="id_type"
                defaultValue=""
                className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-700 rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
              >
                <option value="">No especificado</option>
                <option value="V">V - Venezolano</option>
                <option value="E">E - Extranjero</option>
                <option value="J">J - Jurídico / RIF</option>
                <option value="G">G - Gubernamental</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="id_number" className="block text-xs font-semibold text-slate-300 mb-1">
                Cédula o RIF (Opcional)
              </label>
              <Input
                id="id_number"
                name="id_number"
                placeholder="Ej: 12345678 o 12345678-0"
              />
              {state?.errors?.id_number && (
                <p className="text-xs text-red-400 mt-1">{state.errors.id_number[0]}</p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* SECCIÓN 2: Especialidad y Localidad */}
      <div className="space-y-4">
        <h3 className="text-sm font-bold text-slate-200 uppercase tracking-wider pb-1 border-b border-slate-800">
          2. Especialidad y Ubicación
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="category_id" className="block text-xs font-semibold text-slate-300 mb-1">
              Oficio / Categoría Principal <span className="text-red-400">*</span>
            </label>
            <select
              id="category_id"
              name="category_id"
              required
              className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-700 rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
            >
              <option value="">Selecciona un oficio...</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            {state?.errors?.category_id && (
              <p className="text-xs text-red-400 mt-1">{state.errors.category_id[0]}</p>
            )}
          </div>

          <div>
            <label htmlFor="locality_id" className="block text-xs font-semibold text-slate-300 mb-1">
              Ciudad / Localidad Base (Anzoátegui) <span className="text-red-400">*</span>
            </label>
            <select
              id="locality_id"
              name="locality_id"
              required
              className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-700 rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
            >
              <option value="">Selecciona la ciudad...</option>
              {localities.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.name} {loc.municipality_name ? `(${loc.municipality_name})` : ""}
                </option>
              ))}
            </select>
            {state?.errors?.locality_id && (
              <p className="text-xs text-red-400 mt-1">{state.errors.locality_id[0]}</p>
            )}
          </div>

          <div>
            <label htmlFor="experience_years" className="block text-xs font-semibold text-slate-300 mb-1">
              Años de Experiencia
            </label>
            <Input
              id="experience_years"
              name="experience_years"
              type="number"
              min={0}
              max={80}
              placeholder="Ej: 5"
            />
            {state?.errors?.experience_years && (
              <p className="text-xs text-red-400 mt-1">{state.errors.experience_years[0]}</p>
            )}
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="description" className="block text-xs font-semibold text-slate-300 mb-1">
              Descripción del Servicio o Perfil
            </label>
            <textarea
              id="description"
              name="description"
              rows={3}
              placeholder="Describe brevemente los trabajos, especialidades y herramientas que ofrece el técnico..."
              className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-700 rounded-xl text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-amber-500"
            />
            {state?.errors?.description && (
              <p className="text-xs text-red-400 mt-1">{state.errors.description[0]}</p>
            )}
          </div>
        </div>
      </div>

      {/* SECCIÓN 3: Canales de Contacto */}
      <div className="space-y-4">
        <h3 className="text-sm font-bold text-slate-200 uppercase tracking-wider pb-1 border-b border-slate-800">
          3. Canales de Contacto
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="whatsapp_phone" className="block text-xs font-semibold text-slate-300 mb-1">
              WhatsApp Principal <span className="text-red-400">*</span>
            </label>
            <Input
              id="whatsapp_phone"
              name="whatsapp_phone"
              placeholder="Ej: 0414-1234567"
              required
            />
            {state?.errors?.whatsapp_phone && (
              <p className="text-xs text-red-400 mt-1">{state.errors.whatsapp_phone[0]}</p>
            )}
          </div>

          <div>
            <label htmlFor="phone" className="block text-xs font-semibold text-slate-300 mb-1">
              Teléfono de Llamadas (Opcional)
            </label>
            <Input
              id="phone"
              name="phone"
              placeholder="Ej: 0424-9876543"
            />
            {state?.errors?.phone && (
              <p className="text-xs text-red-400 mt-1">{state.errors.phone[0]}</p>
            )}
          </div>
        </div>
      </div>

      {/* SECCIÓN 4: Redes Sociales y Enlaces */}
      <div className="space-y-4">
        <h3 className="text-sm font-bold text-slate-200 uppercase tracking-wider pb-1 border-b border-slate-800">
          4. Redes Sociales y Web (Opcional)
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="instagram_handle" className="block text-xs font-semibold text-slate-300 mb-1">
              Usuario de Instagram
            </label>
            <Input
              id="instagram_handle"
              name="instagram_handle"
              placeholder="Ej: multiserviciosplc"
            />
            {state?.errors?.instagram_handle && (
              <p className="text-xs text-red-400 mt-1">{state.errors.instagram_handle[0]}</p>
            )}
          </div>

          <div>
            <label htmlFor="tiktok_handle" className="block text-xs font-semibold text-slate-300 mb-1">
              Usuario de TikTok
            </label>
            <Input
              id="tiktok_handle"
              name="tiktok_handle"
              placeholder="Ej: multiserviciosplc"
            />
            {state?.errors?.tiktok_handle && (
              <p className="text-xs text-red-400 mt-1">{state.errors.tiktok_handle[0]}</p>
            )}
          </div>

          <div>
            <label htmlFor="facebook_url" className="block text-xs font-semibold text-slate-300 mb-1">
              Enlace de Facebook
            </label>
            <Input
              id="facebook_url"
              name="facebook_url"
              placeholder="https://facebook.com/pagina"
            />
            {state?.errors?.facebook_url && (
              <p className="text-xs text-red-400 mt-1">{state.errors.facebook_url[0]}</p>
            )}
          </div>

          <div>
            <label htmlFor="website_url" className="block text-xs font-semibold text-slate-300 mb-1">
              Sitio Web
            </label>
            <Input
              id="website_url"
              name="website_url"
              placeholder="https://www.minegocio.com"
            />
            {state?.errors?.website_url && (
              <p className="text-xs text-red-400 mt-1">{state.errors.website_url[0]}</p>
            )}
          </div>
        </div>
      </div>

      {/* SECCIÓN 5: Correo y Cuenta de Usuario */}
      <div className="space-y-4">
        <h3 className="text-sm font-bold text-slate-200 uppercase tracking-wider pb-1 border-b border-slate-800">
          5. Cuenta de Usuario del Técnico
        </h3>

        <div className="bg-slate-950/60 p-4 rounded-xl border border-slate-800 space-y-2">
          <label htmlFor="email" className="block text-xs font-semibold text-slate-300 mb-1">
            Correo Electrónico del Técnico (Opcional)
          </label>
          <Input
            id="email"
            name="email"
            type="email"
            placeholder="tecnico@gmail.com (O déjalo vacío para crear usuario de reserva)"
          />
          {state?.errors?.email && (
            <p className="text-xs text-red-400 mt-1">{state.errors.email[0]}</p>
          )}

          <p className="text-[11px] text-slate-400 leading-relaxed">
            💡 <strong>¿No tiene correo todavía?</strong> Déjalo en blanco. El sistema creará un usuario interno de reserva.
            Más adelante, cuando el técnico te facilite su correo, podrás ingresarlo desde la ficha para enviarle la invitación.
          </p>
        </div>
      </div>

      {/* Botones de acción */}
      <div className="flex flex-col sm:flex-row items-center justify-end gap-3 pt-4 border-t border-slate-800">
        <Link
          href="/admin/profesionales"
          className="w-full sm:w-auto px-4 py-2 text-xs font-semibold text-slate-400 hover:text-white transition-colors text-center"
        >
          Cancelar
        </Link>

        <Button
          type="submit"
          disabled={isPending}
          className="w-full sm:w-auto bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs px-6 py-2 rounded-xl transition-all shadow-md"
        >
          {isPending ? "Creando Perfil Asistido..." : "Crear Perfil Asistido"}
        </Button>
      </div>
    </form>
  );
}
