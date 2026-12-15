import { defineTestConfig } from "@openstatus/test-utils/vitest";

export default defineTestConfig(import.meta.dirname, { database: true });
