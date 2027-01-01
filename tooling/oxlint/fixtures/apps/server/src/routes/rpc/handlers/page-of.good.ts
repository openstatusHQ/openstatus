declare const req: { id: string; limit?: number; offset?: number };
declare function pageOf(req: { limit?: number; offset?: number }): {
  limit: number;
  offset: number;
};
declare function listThings(input: {
  id: string;
  limit: number;
  offset: number;
}): void;

listThings({ id: req.id, ...pageOf(req) });

// Another object's limit is not a request's page.
declare const plan: { limit: number };
export const cap = plan.limit;
