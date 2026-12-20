-- 2026-12-20: a refresh answer that never reached the browser must not end the session later.
-- Each token remembers the token it was exchanged from; a token that never reached its owner is marked
-- superseded when its parent is presented again. Existing tokens keep parent_id = NULL. Nothing is deleted.
ALTER TABLE "refresh_tokens" ADD COLUMN "parent_id" UUID;
ALTER TABLE "refresh_tokens" ADD COLUMN "superseded_at" TIMESTAMPTZ(3);

CREATE INDEX "refresh_tokens_parent_id_idx" ON "refresh_tokens"("parent_id");

ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "refresh_tokens"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A token is superseded only before it was ever used.
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_superseded_unused" CHECK ("superseded_at" IS NULL OR "used_at" IS NULL);