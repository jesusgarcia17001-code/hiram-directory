import { describe, it, expect, vi, beforeEach } from "vitest";
import fs from "fs";
import path from "path";
import {
  generatePlaceholderEmail,
  isPlaceholderEmail,
  PLACEHOLDER_DOMAIN,
  sendProfileInvitation,
} from "@/services/assisted-profiles";
import { createAssistedProfileAction } from "@/features/admin/actions-assisted";
import { uploadGalleryPhotoAction } from "@/features/professionals/media-actions";

// Mocks de autenticación y supabase
const mockGetUser = vi.fn();
const mockFrom = vi.fn();
const mockStorageFrom = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn().mockImplementation(() => ({
    auth: {
      getUser: mockGetUser,
    },
    from: mockFrom,
    storage: {
      from: mockStorageFrom,
    },
  })),
}));

const mockAdminAuthCreateUser = vi.fn();
const mockAdminAuthGetUserById = vi.fn();
const mockAdminAuthInviteUserByEmail = vi.fn();
const mockAdminAuthSignInWithOtp = vi.fn();

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: vi.fn().mockImplementation(() => ({
    from: (table: string) => {
      if (table === "professionals") {
        return {
          select: () => ({
            eq: () => ({
              single: vi.fn().mockResolvedValue({
                data: {
                  id: "prof-1",
                  owner_id: "owner-1",
                  business_name: "Electro PLC",
                  is_assisted: true,
                  claimed_at: null,
                  slug: "prof-1",
                  logo_path: null,
                },
                error: null,
              }),
              maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
            }),
          }),
          insert: () => ({
            select: () => ({
              single: vi.fn().mockResolvedValue({
                data: { id: "new-prof-123" },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === "professional_photos") {
        return {
          select: () => ({
            eq: vi.fn().mockResolvedValue({ count: 3, error: null }), // Ya alcanzó 3 fotos
          }),
        };
      }
      if (table === "subscriptions") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                gt: () => ({
                  order: () => ({
                    limit: () => ({
                      maybeSingle: vi.fn().mockResolvedValue({ data: null }), // Sin sub activa -> plan gratuito
                    }),
                  }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === "plans") {
        return {
          select: () => ({
            eq: () => ({
              single: vi.fn().mockResolvedValue({
                data: { name: "Gratuito", features: { max_photos: 3 } },
              }),
            }),
          }),
        };
      }
      if (table === "audit_logs" || table === "professional_contacts" || table === "professional_categories") {
        return {
          insert: vi.fn().mockResolvedValue({ error: null }),
        };
      }
      return {};
    },
    auth: {
      signInWithOtp: mockAdminAuthSignInWithOtp,
      admin: {
        createUser: mockAdminAuthCreateUser,
        getUserById: mockAdminAuthGetUserById,
        inviteUserByEmail: mockAdminAuthInviteUserByEmail,
      },
    },
  })),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

describe("Fase: Perfiles Asistidos y Paridad de Funciones (CLAUDE.md)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("1. Generación y Detección de Correos de Reserva Ficticios", () => {
    it("debe generar un correo no enrutable terminado en el dominio interno", () => {
      const email = generatePlaceholderEmail();
      expect(email).toContain(`@${PLACEHOLDER_DOMAIN}`);
      expect(email.startsWith("asistido_")).toBe(true);
    });

    it("debe identificar correctamente un correo de reserva frente a uno real", () => {
      const placeholder = `asistido_abc123@${PLACEHOLDER_DOMAIN}`;
      const realEmail = "tecnico.electricista@gmail.com";

      expect(isPlaceholderEmail(placeholder)).toBe(true);
      expect(isPlaceholderEmail(realEmail)).toBe(false);
      expect(isPlaceholderEmail(null)).toBe(false);
      expect(isPlaceholderEmail("")).toBe(false);
    });
  });

  describe("2. Regla de Negocio: Consentimiento Obligatorio para Perfil Asistido", () => {
    it("debe rechazar la creación si no se marca la casilla de consentimiento", async () => {
      mockGetUser.mockResolvedValueOnce({
        data: { user: { id: "admin-1", email: "admin@ofir.com" } },
      });

      mockFrom.mockReturnValueOnce({
        select: () => ({
          eq: () => ({
            single: vi.fn().mockResolvedValueOnce({ data: { role: "admin" } }),
          }),
        }),
      });

      const formData = new FormData();
      formData.append("business_name", "Técnico en Refrigeración");
      formData.append("provider_type", "individual");
      formData.append("category_id", "00000000-0000-0000-0000-000000000001");
      formData.append("locality_id", "00000000-0000-0000-0000-000000000002");
      formData.append("whatsapp_phone", "04141234567");
      formData.append("consent_note", "Autorizado por WhatsApp");
      // Omitir consent_accepted

      const result = await createAssistedProfileAction(null, formData);

      expect(result.success).toBe(false);
      expect(result.errors?.consent_accepted).toBeDefined();
    });

    it("debe rechazar la creación si falta la nota o evidencia de autorización", async () => {
      mockGetUser.mockResolvedValueOnce({
        data: { user: { id: "admin-1", email: "admin@ofir.com" } },
      });

      mockFrom.mockReturnValueOnce({
        select: () => ({
          eq: () => ({
            single: vi.fn().mockResolvedValueOnce({ data: { role: "admin" } }),
          }),
        }),
      });

      const formData = new FormData();
      formData.append("business_name", "Técnico en Refrigeración");
      formData.append("provider_type", "individual");
      formData.append("category_id", "00000000-0000-0000-0000-000000000001");
      formData.append("locality_id", "00000000-0000-0000-0000-000000000002");
      formData.append("whatsapp_phone", "04141234567");
      formData.append("consent_accepted", "on");
      formData.append("consent_note", "No"); // Menos de 5 caracteres

      const result = await createAssistedProfileAction(null, formData);

      expect(result.success).toBe(false);
      expect(result.errors?.consent_note).toBeDefined();
    });
  });

  describe("3. Control de Acceso: No-Admin no puede crear ni editar perfiles ajenos", () => {
    it("debe impedir a un usuario con rol 'user' crear un perfil asistido", async () => {
      mockGetUser.mockResolvedValueOnce({
        data: { user: { id: "user-regular", email: "regular@ofir.com" } },
      });

      mockFrom.mockReturnValueOnce({
        select: () => ({
          eq: () => ({
            single: vi.fn().mockResolvedValueOnce({ data: { role: "user" } }),
          }),
        }),
      });

      const formData = new FormData();
      formData.append("business_name", "Taller Falso");
      formData.append("consent_accepted", "on");
      formData.append("consent_note", "Autorizado verbalmente");

      const result = await createAssistedProfileAction(null, formData);

      expect(result.success).toBe(false);
      expect(result.message).toContain("permisos de administrador");
    });

    it("debe impedir a un usuario no-admin gestionar medios con adminProfessionalId", async () => {
      mockGetUser.mockResolvedValueOnce({
        data: { user: { id: "user-regular", email: "regular@ofir.com" } },
      });

      mockFrom.mockReturnValueOnce({
        select: () => ({
          eq: () => ({
            single: vi.fn().mockResolvedValueOnce({ data: { role: "user" } }),
          }),
        }),
      });

      const formData = new FormData();
      formData.append("adminProfessionalId", "00000000-0000-0000-0000-000000000001");
      formData.append("caption", "Trabajo realizado");

      const result = await uploadGalleryPhotoAction(formData);

      expect(result.success).toBe(false);
      expect(result.message).toContain("solo los administradores pueden gestionar perfiles ajenos");
    });
  });

  describe("4. Respeto del Límite de Fotos del Plan en Modo Administrador", () => {
    it("un admin que intenta subir una foto cuando el perfil alcanzó el límite de su plan debe ser rechazado", async () => {
      // Usuario autenticado es admin
      mockGetUser.mockResolvedValueOnce({
        data: { user: { id: "admin-1", email: "admin@ofir.com" } },
      });

      mockFrom.mockReturnValueOnce({
        select: () => ({
          eq: () => ({
            single: vi.fn().mockResolvedValueOnce({ data: { role: "admin" } }),
          }),
        }),
      });

      // Crear archivo simulado en FormData
      const blob = new Blob(["fake-image-bytes"], { type: "image/jpeg" });
      const file = new File([blob], "trabajo.jpg", { type: "image/jpeg" });

      const formData = new FormData();
      formData.append("adminProfessionalId", "00000000-0000-0000-0000-000000000001");
      formData.append("photo", file);
      formData.append("caption", "Instalación de compresor");

      const result = await uploadGalleryPhotoAction(formData);

      expect(result.success).toBe(false);
      expect(result.reachedLimit).toBe(true);
      expect(result.message).toContain("límite de fotos del plan");
    });
  });

  describe("5. Seguridad en Migración SQL: professionals_public no filtra campos privados", () => {
    const migrationPath = path.join(
      process.cwd(),
      "supabase/migrations/20261130120000_assisted_profiles_and_admin_parity.sql"
    );

    it("el archivo de migración debe existir", () => {
      expect(fs.existsSync(migrationPath)).toBe(true);
    });

    it("la vista professionals_public NO debe exponer columnas administrativas ni privadas", () => {
      const sql = fs.readFileSync(migrationPath, "utf-8");

      // Buscar el bloque de definición de professionals_public
      const viewMatch = sql.match(/create view public\.professionals_public as([\s\S]*?)where p\.status = 'approved';/i);
      expect(viewMatch).not.toBeNull();

      const viewBody = viewMatch![1];

      // Campos estrictamente privados que NUNCA deben exponerse
      expect(viewBody).not.toContain("owner_id");
      expect(viewBody).not.toContain("id_type");
      expect(viewBody).not.toContain("id_number");
      expect(viewBody).not.toContain("is_assisted");
      expect(viewBody).not.toContain("claimed_at");
      expect(viewBody).not.toContain("assisted_consent_at");
      expect(viewBody).not.toContain("assisted_consent_note");
      expect(viewBody).not.toContain("created_by_admin_id");
    });

    it("la función protect_professional debe blindar los campos asistidos frente a no-admins", () => {
      const sql = fs.readFileSync(migrationPath, "utf-8");

      expect(sql).toContain("new.is_assisted is distinct from old.is_assisted");
      expect(sql).toContain("new.created_by_admin_id is distinct from old.created_by_admin_id");
      expect(sql).toContain("new.assisted_consent_at is distinct from old.assisted_consent_at");
      expect(sql).toContain("new.assisted_consent_note is distinct from old.assisted_consent_note");
      expect(sql).toContain("new.claimed_at is distinct from old.claimed_at");
    });
  });

  describe("6. Flujo de Invitación y Respaldo para Usuarios Ya Existentes", () => {
    it("debe rechazar invitar si el perfil tiene correo ficticio de reserva y no se envía correo real", async () => {
      mockAdminAuthGetUserById.mockResolvedValueOnce({
        data: { user: { id: "owner-1", email: `asistido_123@${PLACEHOLDER_DOMAIN}` } },
        error: null,
      });

      const result = await sendProfileInvitation("prof-1", "admin-1");
      expect(result.success).toBe(false);
      expect(result.message).toContain("correo ficticio de reserva");
    });

    it("debe usar signInWithOtp como respaldo si inviteUserByEmail reporta usuario ya registrado", async () => {
      mockAdminAuthGetUserById.mockResolvedValueOnce({
        data: { user: { id: "owner-1", email: "tecnico@gmail.com" } },
        error: null,
      });

      mockAdminAuthInviteUserByEmail.mockResolvedValueOnce({
        data: { user: null },
        error: { message: "A user with this email address has already been registered", status: 422 },
      });

      mockAdminAuthSignInWithOtp.mockResolvedValueOnce({
        data: { user: null, session: null },
        error: null,
      });

      const result = await sendProfileInvitation("prof-1", "admin-1");

      expect(result.success).toBe(true);
      expect(mockAdminAuthInviteUserByEmail).toHaveBeenCalledWith(
        "tecnico@gmail.com",
        expect.objectContaining({ redirectTo: expect.stringContaining("/auth/callback?next=/panel/perfil") })
      );
      expect(mockAdminAuthSignInWithOtp).toHaveBeenCalledWith(
        expect.objectContaining({
          email: "tecnico@gmail.com",
          options: expect.objectContaining({ shouldCreateUser: false }),
        })
      );
    });
  });
});
