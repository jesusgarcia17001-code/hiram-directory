"use client";

import React, { useActionState, useState } from "react";
import { sendProfileInvitationAction, AssistedActionResult } from "../actions-assisted";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Alert } from "@/components/ui/Alert";

interface Props {
  professionalId: string;
  isAssisted: boolean;
  claimedAt: string | null;
  consentAt: string | null;
  consentNote: string | null;
  currentEmail: string | null;
  isPlaceholder: boolean;
}

export function AdminProfileInvitationCard({
  professionalId,
  isAssisted,
  claimedAt,
  consentAt,
  consentNote,
  currentEmail,
  isPlaceholder,
}: Props) {
  const [state, formAction, isPending] = useActionState<AssistedActionResult | null, FormData>(
    sendProfileInvitationAction,
    null
  );

  const [emailInput, setEmailInput] = useState(isPlaceholder ? "" : currentEmail || "");
  const [isEditingEmail, setIsEditingEmail] = useState(isPlaceholder);

  if (!isAssisted) {
    return null;
  }

  const isClaimed = Boolean(claimedAt);

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <h3 className="text-base font-bold text-white flex items-center gap-2">
          <span>📨</span> Estado de Asistencia y Reclamo de Cuenta
        </h3>

        {isClaimed ? (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-bold text-emerald-400 bg-emerald-950/60 border border-emerald-800 rounded-full w-fit">
            <span>✓</span> Reclamado el{" "}
            {new Date(claimedAt!).toLocaleDateString("es-VE", {
              day: "2-digit",
              month: "short",
              year: "numeric",
            })}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-bold text-amber-400 bg-amber-950/60 border border-amber-800 rounded-full w-fit">
            <span>⏳</span> Asistido (Sin reclamar)
          </span>
        )}
      </div>

      {/* Nota de consentimiento de la creación asistida */}
      {consentNote && (
        <div className="p-3 bg-slate-950/80 rounded-xl border border-slate-800/80 text-xs space-y-1">
          <span className="text-[10px] uppercase font-bold text-slate-500 block">
            Evidencia de Consentimiento Registrada:
          </span>
          <p className="text-slate-300 italic">&ldquo;{consentNote}&rdquo;</p>
          {consentAt && (
            <span className="text-[10px] text-slate-500 block pt-0.5">
              Registrado el: {new Date(consentAt).toLocaleString("es-VE")}
            </span>
          )}
        </div>
      )}

      {/* Mensajes de feedback */}
      {state && (
        <Alert variant={state.success ? "success" : "error"}>
          <p className="text-xs">{state.message}</p>
        </Alert>
      )}

      {/* Si aún no ha sido reclamado, permitir invitar o actualizar correo */}
      {!isClaimed ? (
        <form action={formAction} className="pt-2 border-t border-slate-800 space-y-3">
          <input type="hidden" name="professional_id" value={professionalId} />

          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="target_email" className="block text-xs font-semibold text-slate-300">
                {isPlaceholder
                  ? "Asignar Correo Real del Técnico para Enviar Invitación"
                  : "Correo del Técnico Registrado"}
              </label>

              {!isPlaceholder && !isEditingEmail && (
                <button
                  type="button"
                  onClick={() => setIsEditingEmail(true)}
                  className="text-xs text-amber-400 hover:underline"
                >
                  Cambiar correo
                </button>
              )}
            </div>

            {isEditingEmail ? (
              <Input
                id="target_email"
                name="target_email"
                type="email"
                required
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="tecnico@gmail.com"
              />
            ) : (
              <p className="text-xs font-mono text-white bg-slate-950 px-3 py-2 rounded-xl border border-slate-800">
                {currentEmail}
              </p>
            )}

            <p className="text-[11px] text-slate-400 mt-1">
              Al enviar la invitación, Supabase enviará un enlace para que el técnico establezca su contraseña y tome control de este perfil en su panel.
            </p>
          </div>

          <div className="flex justify-end pt-1">
            <Button
              type="submit"
              disabled={isPending || (isEditingEmail && !emailInput)}
              className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs px-4 py-2 rounded-xl transition-all shadow-md"
            >
              {isPending
                ? "Enviando invitación..."
                : isPlaceholder
                ? "Guardar correo e invitar al técnico"
                : "Reenviar invitación de acceso"}
            </Button>
          </div>
        </form>
      ) : (
        <div className="pt-2 border-t border-slate-800 text-xs text-slate-400">
          <p>
            Este técnico ya aceptó la invitación y tiene acceso a su panel en{" "}
            <code className="text-slate-300 font-mono">{currentEmail}</code>. Como administrador, aún puedes
            modificar su ficha o galería según sea necesario; los cambios quedarán registrados en auditoría.
          </p>
        </div>
      )}
    </div>
  );
}
