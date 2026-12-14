import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, env } from "prisma/config";

// Prisma 7 does not read .env files itself. Load the repo-root .env when it exists;
// in CI and production DATABASE_URL comes from the real environment instead.
const rootEnvFile = fileURLToPath(new URL("../../.env", import.meta.url));
if (existsSync(rootEnvFile)) {
  process.loadEnvFile(rootEnvFile);
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: env("DATABASE_URL"),
  },
});
