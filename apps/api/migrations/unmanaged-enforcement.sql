-- Unmanaged PostgreSQL enforcement retained from the v7 migrations. Prisma 8's
-- native contract cannot express PL/pgSQL trigger functions; these objects are
-- applied to throwaway test databases after `prisma db migrate`.

CREATE OR REPLACE FUNCTION prevent_audit_entry_mutation() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'audit entries are append-only';
END;
$$;

DROP TRIGGER IF EXISTS "audit_entries_no_update" ON "audit_entries";
DROP TRIGGER IF EXISTS "audit_entries_no_delete" ON "audit_entries";
CREATE TRIGGER "audit_entries_no_update" BEFORE UPDATE ON "audit_entries"
FOR EACH ROW EXECUTE FUNCTION "prevent_audit_entry_mutation"();
CREATE TRIGGER "audit_entries_no_delete" BEFORE DELETE ON "audit_entries"
FOR EACH ROW EXECUTE FUNCTION "prevent_audit_entry_mutation"();

CREATE OR REPLACE FUNCTION prevent_deploy_mutation() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  -- One closure transition is the only permitted change: closed_at from NULL to a timestamp.
  -- Every other field stays immutable; DELETE stays forbidden.
  IF TG_OP = 'UPDATE' AND OLD."closed_at" IS NULL AND NEW."closed_at" IS NOT NULL
     AND (to_jsonb(NEW) - 'closed_at') = (to_jsonb(OLD) - 'closed_at') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'deploys are append-only';
END;
$$;

DROP TRIGGER IF EXISTS "deploys_no_update" ON "deploys";
DROP TRIGGER IF EXISTS "deploys_no_delete" ON "deploys";
CREATE TRIGGER "deploys_no_update" BEFORE UPDATE ON "deploys"
FOR EACH ROW EXECUTE FUNCTION "prevent_deploy_mutation"();
CREATE TRIGGER "deploys_no_delete" BEFORE DELETE ON "deploys"
FOR EACH ROW EXECUTE FUNCTION "prevent_deploy_mutation"();

CREATE OR REPLACE FUNCTION prevent_linked_project_org_move() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."org_id" IS DISTINCT FROM OLD."org_id" AND EXISTS (
    SELECT 1 FROM "deploys" WHERE "project_id" = NEW."project_id"
  ) THEN
    RAISE EXCEPTION 'project organization is immutable while linked to a Deployment';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS "projects_org_link_guard" ON "projects";
CREATE TRIGGER "projects_org_link_guard" BEFORE UPDATE ON "projects"
FOR EACH ROW EXECUTE FUNCTION "prevent_linked_project_org_move"();
