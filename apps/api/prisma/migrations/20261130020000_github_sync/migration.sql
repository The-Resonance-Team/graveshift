CREATE TABLE "github_issue_links" (
    "id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "work_item_id" TEXT NOT NULL,
    "repository_id" TEXT NOT NULL,
    "incident_id" TEXT NOT NULL,
    "marker" TEXT NOT NULL,
    "issue_title" TEXT NOT NULL,
    "issue_body" TEXT NOT NULL,
    "issue_number" INTEGER,
    "issue_url" TEXT,
    "state" TEXT NOT NULL DEFAULT 'pending',
    "desired_state" TEXT,
    "creation_lease_until" TIMESTAMP(3),
    "creation_attempts" INTEGER NOT NULL DEFAULT 0,
    "pr_number" INTEGER,
    "pr_url" TEXT,
    "pr_commented_at" TIMESTAMP(3),
    "pr_comment_lease_until" TIMESTAMP(3),
    "pr_merged_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "github_issue_links_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "github_webhook_deliveries" (
    "delivery_id" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "action" TEXT,
    "payload_hash" TEXT NOT NULL,
    "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "github_webhook_deliveries_pkey" PRIMARY KEY ("delivery_id")
);

CREATE UNIQUE INDEX "github_issue_links_marker_key" ON "github_issue_links"("marker");
CREATE UNIQUE INDEX "github_issue_links_project_id_work_item_id_key" ON "github_issue_links"("project_id", "work_item_id");
CREATE UNIQUE INDEX "github_issue_links_repository_id_issue_number_key" ON "github_issue_links"("repository_id", "issue_number");
CREATE INDEX "github_issue_links_repository_id_issue_number_idx" ON "github_issue_links"("repository_id", "issue_number");
CREATE INDEX "github_issue_links_state_creation_lease_until_idx" ON "github_issue_links"("state", "creation_lease_until");
CREATE INDEX "github_issue_links_desired_state_creation_lease_until_idx" ON "github_issue_links"("desired_state", "creation_lease_until");
CREATE INDEX "github_issue_links_pr_commented_at_pr_comment_lease_until_idx" ON "github_issue_links"("pr_commented_at", "pr_comment_lease_until");

ALTER TABLE "github_issue_links" ADD CONSTRAINT "github_issue_links_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("project_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "github_issue_links" ADD CONSTRAINT "github_issue_links_project_id_work_item_id_fkey" FOREIGN KEY ("project_id", "work_item_id") REFERENCES "work_items"("project_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "github_issue_links" ADD CONSTRAINT "github_issue_links_project_id_repository_id_fkey" FOREIGN KEY ("project_id", "repository_id") REFERENCES "github_repositories"("project_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
