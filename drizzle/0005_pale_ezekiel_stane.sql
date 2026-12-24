ALTER TABLE "carts" ADD COLUMN "max_total" integer;--> statement-breakpoint
ALTER TABLE "carts" ADD COLUMN "version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "unchecked_allergens" text[] DEFAULT '{}' NOT NULL;