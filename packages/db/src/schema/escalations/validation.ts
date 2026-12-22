import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod";

import { escalationRunEventType, escalationRunStatus } from "./constants";
import {
  escalationPath,
  escalationRun,
  escalationRunEvent,
} from "./escalation";

export const insertEscalationPathSchema = createInsertSchema(escalationPath);
export const selectEscalationPathSchema = createSelectSchema(escalationPath);

export const insertEscalationRunSchema = createInsertSchema(escalationRun);
export const selectEscalationRunSchema = createSelectSchema(escalationRun);

export const insertEscalationRunEventSchema =
  createInsertSchema(escalationRunEvent);
export const selectEscalationRunEventSchema =
  createSelectSchema(escalationRunEvent);

export const escalationRunStatusSchema = z.enum(escalationRunStatus);
export const escalationRunEventTypeSchema = z.enum(escalationRunEventType);

export type EscalationRunStatus = z.infer<typeof escalationRunStatusSchema>;
export type EscalationRunEventType = z.infer<
  typeof escalationRunEventTypeSchema
>;

export type InsertEscalationPath = typeof escalationPath.$inferInsert;
export type EscalationPath = typeof escalationPath.$inferSelect;
export type InsertEscalationRun = typeof escalationRun.$inferInsert;
export type EscalationRun = typeof escalationRun.$inferSelect;
export type InsertEscalationRunEvent = typeof escalationRunEvent.$inferInsert;
export type EscalationRunEvent = typeof escalationRunEvent.$inferSelect;
