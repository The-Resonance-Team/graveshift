CREATE TABLE "github_repositories" (
    "id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "github_id" TEXT NOT NULL,
    "installation_id" TEXT NOT NULL,
    "full_name" TEXT NOT NULL,
    "private" BOOLEAN NOT NULL,
    "accessible" BOOLEAN NOT NULL DEFAULT false,
    "auto_issues" BOOLEAN NOT NULL DEFAULT false,
    "public_confirmed" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "github_repositories_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "github_service_links" (
    "project_id" TEXT NOT NULL,
    "service" TEXT NOT NULL,
    "repository_id" TEXT NOT NULL,
    CONSTRAINT "github_service_links_pkey" PRIMARY KEY ("project_id","service")
);

CREATE TABLE "github_auth_states" (
    "state_hash" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "installation_id" TEXT NOT NULL,
    "full_name" TEXT NOT NULL,
    "service" TEXT NOT NULL,
    "verifier" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "github_auth_states_pkey" PRIMARY KEY ("state_hash")
);

CREATE UNIQUE INDEX "github_repositories_project_id_github_id_key" ON "github_repositories"("project_id", "github_id");
CREATE UNIQUE INDEX "github_repositories_project_id_id_key" ON "github_repositories"("project_id", "id");
CREATE INDEX "github_repositories_installation_id_github_id_idx" ON "github_repositories"("installation_id", "github_id");
CREATE INDEX "github_service_links_project_id_repository_id_idx" ON "github_service_links"("project_id", "repository_id");
CREATE UNIQUE INDEX "github_auth_states_account_id_project_id_key" ON "github_auth_states"("account_id", "project_id");
CREATE INDEX "github_auth_states_project_id_idx" ON "github_auth_states"("project_id");
CREATE INDEX "github_auth_states_expires_at_idx" ON "github_auth_states"("expires_at");

ALTER TABLE "github_repositories" ADD CONSTRAINT "github_repositories_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("project_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "github_service_links" ADD CONSTRAINT "github_service_links_project_id_repository_id_fkey" FOREIGN KEY ("project_id", "repository_id") REFERENCES "github_repositories"("project_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "github_auth_states" ADD CONSTRAINT "github_auth_states_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "github_auth_states" ADD CONSTRAINT "github_auth_states_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("project_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- BEGIN unmanaged GitHub issue confirmation enforcement.
ALTER TABLE "github_repositories" ADD CONSTRAINT "github_auto_issues_public_confirmed" CHECK (NOT "auto_issues" OR "private" OR "public_confirmed");
-- END unmanaged GitHub issue confirmation enforcement.
