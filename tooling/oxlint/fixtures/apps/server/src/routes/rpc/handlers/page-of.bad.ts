declare const req: { limit?: number; offset?: number };
declare function listThings(input: { limit: number; offset: number }): void;

listThings({
  limit: Math.min(Math.max(req.limit ?? 50, 1), 100), // expect: rpc-handlers-page-of
  offset: req.offset ?? 0, // expect: rpc-handlers-page-of
});

// Destructured or computed, it is the same inline read.
const {
  limit, // expect: rpc-handlers-page-of
  offset: skip, // expect: rpc-handlers-page-of
} = req;
const size = req["limit"]; // expect: rpc-handlers-page-of
listThings({ limit: limit ?? size ?? 50, offset: skip ?? 0 });
