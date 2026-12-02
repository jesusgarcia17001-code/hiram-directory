"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";

function sanitizeNextPath(rawNext: string | null): string {
  if (!rawNext || !rawNext.startsWith("/") || rawNext.startsWith("//")) {
    return "/panel/perfil";
  }
  return rawNext;
}

function AuthCallbackContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function handleAuthCallback() {
      const supabase = createClient();
      const nextPath = sanitizeNextPath(searchParams.get("next"));
      const code = searchParams.get("code");
      const tokenHash = searchParams.get("token_hash");
      const otpType = searchParams.get("type") as EmailOtpType | null;
      const urlError = searchParams.get("error_description") || searchParams.get("error");

      if (urlError) {
        if (active) setErrorMsg(urlError);
        return;
      }

      if (code) {
        const { error } = await supabase.auth.exchangeCodeForSession(code);
        if (error) {
          if (active) setErrorMsg(`No se pudo completar el acceso: ${error.message}`);
          return;
        }
        router.replace(nextPath);
        router.refresh();
        return;
      }

      if (tokenHash && otpType) {
        const { error } = await supabase.auth.verifyOtp({
          token_hash: tokenHash,
          type: otpType,
        });
        if (error) {
          if (active) setErrorMsg(`El enlace expiró o ya fue utilizado: ${error.message}`);
          return;
        }
        router.replace(nextPath);
        router.refresh();
        return;
      }

      // Flujo implícito (#access_token=...&refresh_token=...) usado por invitaciones admin
      if (typeof window !== "undefined" && window.location.hash) {
        const hashParams = new URLSearchParams(window.location.hash.slice(1));
        const hashError = hashParams.get("error_description") || hashParams.get("error");
        if (hashError) {
          if (active) setErrorMsg(hashError);
          return;
        }

        const accessToken = hashParams.get("access_token");
        const refreshToken = hashParams.get("refresh_token");

        if (accessToken && refreshToken) {
          const { error } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });
          if (error) {
            if (active) setErrorMsg(`Error al iniciar sesión desde la invitación: ${error.message}`);
            return;
          }
          router.replace(nextPath);
          router.refresh();
          return;
        }
      }

      // Verificar si ya existe una sesión activa
      const { data: sessionData } = await supabase.auth.getUser();
      if (sessionData.user) {
        router.replace(nextPath);
        router.refresh();
        return;
      }

      if (active) {
        setErrorMsg("El enlace de acceso es inválido o ha expirado. Solicita una nueva invitación.");
      }
    }

    handleAuthCallback();
    return () => {
      active = false;
    };
  }, [router, searchParams]);

  if (errorMsg) {
    return (
      <div className="min-h-screen bg-brand-background flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-brand-surface border border-brand-border rounded-2xl p-6 text-center space-y-4 shadow-sm">
          <p className="text-3xl">⚠️</p>
          <h1 className="text-lg font-bold text-brand-text-primary">
            No pudimos validar tu enlace
          </h1>
          <p className="text-xs text-brand-text-muted leading-relaxed">{errorMsg}</p>
          <div className="pt-2">
            <Link
              href="/login"
              className="inline-flex items-center justify-center px-4 py-2 rounded-xl bg-brand-primary text-white text-xs font-bold hover:bg-brand-primary-hover transition-colors"
            >
              Ir a iniciar sesión
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-brand-background flex items-center justify-center p-4">
      <div className="max-w-sm w-full bg-brand-surface border border-brand-border rounded-2xl p-6 text-center space-y-3 shadow-sm">
        <p className="text-2xl animate-pulse">🔐</p>
        <h1 className="text-base font-bold text-brand-text-primary">
          Verificando tu acceso...
        </h1>
        <p className="text-xs text-brand-text-muted">
          Estamos preparando tu panel profesional. Esto tomará solo un momento.
        </p>
      </div>
    </div>
  );
}

export default function AuthCallbackPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-brand-background flex items-center justify-center p-4">
          <p className="text-xs text-brand-text-muted">Cargando autenticación...</p>
        </div>
      }
    >
      <AuthCallbackPageInner />
    </Suspense>
  );
}

function AuthCallbackPageInner() {
  return <AuthCallbackContent />;
}
