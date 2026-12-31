declare const req: { id: string; monitorIds: string[]; pageId: string };

export const one = Number(req.id); // expect: rpc-handlers-parse-id
export const page = parseInt(req.pageId, 10); // expect: rpc-handlers-parse-id
export const many = req.monitorIds.map(Number); // expect: rpc-handlers-parse-id
export const each = req.monitorIds.map((id) => Number(id)); // expect: rpc-handlers-parse-id
export const strict = Number.parseInt(req.id, 10); // expect: rpc-handlers-parse-id
