-- =====================================================================
--  Barra de anuncio de la web (la franja de arriba del todo)
--
--  Una sola fila (id = true). La lee cualquiera, también sin sesión,
--  porque se pinta en la home. Solo los admins la cambian, desde
--  Panel → Promos → «Barra de anuncio».
--  Nace APAGADA: el bar la enciende cuando quiera.
-- =====================================================================

CREATE TABLE IF NOT EXISTS "public"."anuncio" (
    "id" boolean DEFAULT true NOT NULL PRIMARY KEY,
    "activo" boolean DEFAULT false NOT NULL,
    -- Texto de escritorio. Lo que vaya entre *asteriscos* se resalta.
    "texto" "text" NOT NULL,
    -- Texto corto para el móvil. Vacío = se usa «texto».
    "texto_movil" "text",
    "enlace_texto" "text" DEFAULT 'Canjéalo' NOT NULL,
    -- Ancla de la home (#promos, #promo-<id>…) o una dirección https://
    "enlace" "text" DEFAULT '#promos' NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_by" "uuid",
    CONSTRAINT "anuncio_id_check" CHECK ("id"),
    CONSTRAINT "anuncio_texto_check" CHECK (("char_length"(btrim("texto")) BETWEEN 1 AND 140)),
    CONSTRAINT "anuncio_texto_movil_check" CHECK (("texto_movil" IS NULL OR "char_length"("texto_movil") <= 70)),
    CONSTRAINT "anuncio_enlace_texto_check" CHECK (("char_length"(btrim("enlace_texto")) BETWEEN 1 AND 30)),
    CONSTRAINT "anuncio_enlace_check" CHECK (("enlace" ~ '^(#[A-Za-z0-9/_?=&-]*|https://[^\s"<>]+)$' AND "char_length"("enlace") <= 300))
);

ALTER TABLE "public"."anuncio" OWNER TO "postgres";

COMMENT ON TABLE "public"."anuncio" IS 'Barra de anuncio de la home. Una sola fila. Se edita en Panel → Promos.';

CREATE OR REPLACE TRIGGER "anuncio_set_updated_at" BEFORE UPDATE ON "public"."anuncio"
  FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();
CREATE OR REPLACE TRIGGER "anuncio_set_updated_by" BEFORE UPDATE ON "public"."anuncio"
  FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_by"();

-- RLS: todos leen; solo los admins actualizan. Nadie inserta ni borra desde la web.
ALTER TABLE "public"."anuncio" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Todos leen el anuncio" ON "public"."anuncio";
CREATE POLICY "Todos leen el anuncio" ON "public"."anuncio" FOR SELECT TO "anon", "authenticated" USING (true);

DROP POLICY IF EXISTS "Los admins cambian el anuncio" ON "public"."anuncio";
CREATE POLICY "Los admins cambian el anuncio" ON "public"."anuncio" FOR UPDATE TO "authenticated"
  USING ("public"."is_admin"()) WITH CHECK ("public"."is_admin"());

REVOKE ALL ON TABLE "public"."anuncio" FROM "anon", "authenticated";
GRANT SELECT ON TABLE "public"."anuncio" TO "anon", "authenticated";
GRANT UPDATE ("activo", "texto", "texto_movil", "enlace_texto", "enlace") ON TABLE "public"."anuncio" TO "authenticated";

-- La fila inicial: el café gratis, apagado.
INSERT INTO "public"."anuncio" ("id", "activo", "texto", "texto_movil", "enlace_texto", "enlace")
VALUES (
  true,
  false,
  'Tu primer café corre de nuestra cuenta: *café gratis* al unirte al club',
  'Únete al club y tu *café es gratis*',
  'Canjéalo',
  '#promos'
)
ON CONFLICT ("id") DO NOTHING;
