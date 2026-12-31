declare const req: { id: string; fromTimestamp?: bigint };
declare function parseId(value: string, onInvalid: () => Error): number;

export const one = parseId(req.id, () => new Error("invalid id"));

// A bigint timestamp is not an id.
export const from = Number(req.fromTimestamp);
