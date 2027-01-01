/**
 * Fails when the hand-kept RPC maps drift from the proto services: every
 * public service has a scope group in `RPC_SERVICE_GROUP`, every mutating
 * method has an analytics entry in `RPC_EVENT_MAP` or is listed in
 * `RPC_UNTRACKED_METHODS`, and every `RPC_WRITE_SCOPED_READS` entry is a
 * `Get*`/`List*` method the proto does not mark `NO_SIDE_EFFECTS` (Connect
 * would otherwise serve it over GET).
 *
 * Also holds every method to the shape of its kind, because a shipped request
 * or response field cannot change without breaking the protocol: see
 * `CONVENTIONS`.
 *
 * The protos are read from the descriptor `buf build` compiles; the maps are a
 * text scan, like check-scopes.mts. Runs on node's native type stripping.
 */

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const INTERCEPTORS = "apps/server/src/routes/rpc/interceptors";
const SCOPE = `${INTERCEPTORS}/scope.ts`;
const TRACKING = `${INTERCEPTORS}/tracking.ts`;

// Unauthenticated liveness probe: no scope, nothing to track.
const UNSCOPED_SERVICES = ["openstatus.health.v1.HealthService"];

const read = (file: string) => readFileSync(join(REPO_ROOT, file), "utf8");

// The buf CLI, installed with the proto package.
const PROTO_PACKAGE = "packages/proto";
const BUF = join(REPO_ROOT, PROTO_PACKAGE, "node_modules/.bin/buf");

type Method = {
  key: string;
  read: boolean;
  name: string;
  request: Field[];
  response: Field[];
};

type Field = {
  name: string;
  /** The scalar (`int32`, `string`, `bool`), or `message` / `enum`. */
  type: string;
  repeated: boolean;
  optional: boolean;
  /** A member of a real `oneof`, so it may be absent by design. */
  inOneof: boolean;
  /** The field's protovalidate rules, as buf prints them. */
  rules: Rules;
  /** The full name of the field's message type, if it is one. */
  message?: string;
  /** A `map<…>` field's key and value, from its synthetic entry message. */
  entry?: { key: Field; value: Field };
};

type Rules = Record<string, Record<string, unknown> | undefined>;

type RawField = {
  name: string;
  type: string;
  typeName?: string;
  label?: string;
  proto3Optional?: boolean;
  oneofIndex?: number;
  options?: { "[buf.validate.field]"?: Field["rules"] };
};
type RawMessage = {
  name: string;
  options?: { mapEntry?: boolean };
  field?: RawField[];
  nestedType?: RawMessage[];
};
type RawFile = {
  package?: string;
  messageType?: RawMessage[];
  service?: {
    name: string;
    method?: {
      name: string;
      inputType: string;
      outputType: string;
      options?: { idempotencyLevel?: string };
    }[];
  }[];
};

/**
 * Every `service/method` in the public protos with its request and response
 * fields, read from the descriptor buf compiles, so `oneof` members, maps,
 * nested messages and validation rules are what protoc sees, not what a
 * regular expression makes of the text.
 */
function protoMethods(): {
  services: Set<string>;
  methods: Method[];
  inputs: Map<string, Field[]>;
} {
  let json: string;
  try {
    json = execFileSync(BUF, ["build", "api", "-o", "-#format=json"], {
      cwd: join(REPO_ROOT, PROTO_PACKAGE),
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (error) {
    const { code, stderr } = error as { code?: string; stderr?: string };
    throw new Error(
      code === "ENOENT"
        ? `${BUF} is missing: run pnpm install`
        : `buf build failed in ${PROTO_PACKAGE}:\n${stderr}`,
    );
  }
  const files = (JSON.parse(json) as { file: RawFile[] }).file.filter((f) =>
    f.package?.startsWith("openstatus."),
  );

  const messages = new Map<string, Field[]>();
  const mapEntries = new Set<string>();
  const collect = (prefix: string, message: RawMessage) => {
    const name = `${prefix}.${message.name}`;
    if (message.options?.mapEntry) mapEntries.add(name);
    messages.set(
      name,
      (message.field ?? []).map((f) => ({
        name: f.name,
        type: f.type.replace("TYPE_", "").toLowerCase(),
        repeated: f.label === "LABEL_REPEATED",
        optional: f.proto3Optional === true,
        inOneof: f.oneofIndex !== undefined && f.proto3Optional !== true,
        rules: f.options?.["[buf.validate.field]"] ?? {},
        // Type names in a descriptor are absolute: `.package.Message`.
        message: f.type === "TYPE_MESSAGE" ? f.typeName?.slice(1) : undefined,
      })),
    );
    for (const nested of message.nestedType ?? []) collect(name, nested);
  };
  for (const file of files) {
    for (const message of file.messageType ?? []) {
      collect(file.package ?? "", message);
    }
  }

  for (const fields of messages.values()) {
    for (const field of fields) {
      if (!field.message || !mapEntries.has(field.message)) continue;
      const [key, value] = messages.get(field.message) ?? [];
      if (key && value) field.entry = { key, value };
    }
  }

  // Every message a client can send: each request and what it nests.
  const inputs = new Map<string, Field[]>();
  const reach = (name: string) => {
    const fields = messages.get(name);
    if (!fields || inputs.has(name)) return;
    // An entry is not reported as a message of its own: its map field is.
    if (!mapEntries.has(name)) inputs.set(name, fields);
    for (const field of fields) if (field.message) reach(field.message);
  };

  const services = new Set<string>();
  const methods: Method[] = [];
  for (const file of files) {
    for (const service of file.service ?? []) {
      const typeName = `${file.package}.${service.name}`;
      services.add(typeName);
      for (const rpc of service.method ?? []) {
        const request = messages.get(rpc.inputType.slice(1));
        const response = messages.get(rpc.outputType.slice(1));
        if (!request || !response) {
          throw new Error(`${typeName}/${rpc.name}: message not found`);
        }
        reach(rpc.inputType.slice(1));
        methods.push({
          key: `${typeName}/${rpc.name}`,
          read: rpc.options?.idempotencyLevel === "NO_SIDE_EFFECTS",
          name: rpc.name,
          request,
          response,
        });
      }
    }
  }
  return { services, methods, inputs };
}

// Field names of the pagination styles this API does not use.
const FOREIGN_PAGING_FIELDS = new Set([
  "cursor",
  "next_cursor",
  "page_token",
  "next_page_token",
  "page",
  "page_size",
  "per_page",
]);

const LIMIT_MAX = 100;

const decl = (field: Field | undefined) =>
  field &&
  `${field.optional ? "optional " : field.repeated ? "repeated " : ""}${field.type}`;

/**
 * A shape every method of a kind has. A shipped request or response field
 * cannot change without breaking the protocol, so a method is held to its
 * shape when it is added, and `apps/server/AGENTS.md` says why each exists.
 *
 * `exceptions` names what shipped with another shape and has callers. Do not
 * add to one: a new method has no callers yet, so give it the shape.
 */
type Convention = {
  name: string;
  applies: (method: Method) => boolean;
  problems: (method: Method) => string[];
  exceptions?: Record<string, string>;
};

const CONVENTIONS: Convention[] = [
  {
    // No paging at all, or limit and offset in the request with the items
    // and total_size in the response.
    name: "list-pagination",
    applies: (m) => /^List[A-Z]/.test(m.name),
    exceptions: {
      "openstatus.monitor.v1.MonitorService/ListMonitorHTTPResponseLogs":
        "pages by limit and offset, but returns a pagination message instead of total_size",
    },
    problems: ({ request, response }) => {
      const found: string[] = [];
      for (const { name } of [...request, ...response]) {
        if (FOREIGN_PAGING_FIELDS.has(name)) {
          found.push(`has ${name}; page with limit and offset`);
        }
      }
      // A denylist of names misses the next variant (`has_more`,
      // `next_offset`), so the response is held to what it may carry: the
      // items and their count.
      for (const { name, repeated } of response) {
        if (repeated || name === "total_size") continue;
        if (FOREIGN_PAGING_FIELDS.has(name)) continue;
        found.push(`response has ${name}; it carries the items and total_size`);
      }
      const limit = request.find((f) => f.name === "limit");
      const offset = request.find((f) => f.name === "offset");
      if (!limit && !offset) return found;
      for (const [name, field] of [
        ["limit", limit],
        ["offset", offset],
      ] as const) {
        if (decl(field) !== "optional int32") {
          found.push(`request needs \`optional int32 ${name}\``);
        }
      }
      if (decl(response.find((f) => f.name === "total_size")) !== "int32") {
        found.push("response needs `int32 total_size`");
      }
      return found;
    },
  },
  {
    // Apart from `list-pagination`, so its exceptions do not cover this: the
    // handlers do not clamp, protovalidate rejects what is out of range.
    name: "list-bounds",
    applies: (m) => /^List[A-Z]/.test(m.name),
    problems: ({ request }) => {
      const found: string[] = [];
      const limit = request.find((f) => f.name === "limit")?.rules.int32;
      const offset = request.find((f) => f.name === "offset")?.rules.int32;
      if (request.some((f) => f.name === "limit")) {
        if (limit?.gte !== 1 || limit?.lte !== LIMIT_MAX) {
          found.push(`limit needs the rule \`gte: 1, lte: ${LIMIT_MAX}\``);
        }
      }
      if (request.some((f) => f.name === "offset") && offset?.gte !== 0) {
        found.push("offset needs the rule `gte: 0`");
      }
      return found;
    },
  },
  {
    name: "delete-response",
    applies: (m) => /^(Delete|Remove)[A-Z]/.test(m.name),
    problems: ({ response }) =>
      response.length === 1 &&
      response[0].name === "success" &&
      decl(response[0]) === "bool"
        ? []
        : ["response is `bool success` and nothing else"],
  },
  {
    name: "write-response",
    applies: (m) => /^(Create|Update)[A-Z]/.test(m.name),
    // A draftable verb (docs/DRAFTS.md) answers with the resource or, when the
    // call was stored, with `draft` in its place.
    problems: ({ response }) => {
      const stored = (f: Field) =>
        f.name === "draft" && f.message === DRAFT_MESSAGE;
      const fields =
        response.length > 1 ? response.filter((f) => !stored(f)) : response;
      return fields.length === 1 && decl(fields[0]) === "message"
        ? []
        : ["response is the one resource that was written, as a message"];
    },
  },
  {
    // An empty id would reach the service as a lookup for nothing. A `oneof`
    // member is exempt: it is one of several ways to name the resource.
    name: "request-id",
    applies: () => true,
    problems: ({ request }) =>
      request
        .filter(
          (f) =>
            (f.name === "id" || f.name.endsWith("_id")) &&
            decl(f) === "string" &&
            !f.inOneof &&
            !(Number(f.rules.string?.min_len ?? f.rules.string?.minLen) >= 1),
        )
        .map((f) => `request field ${f.name} needs the rule \`min_len = 1\``),
  },
];

// Fields a client can send that shipped without a bound, by rule. A field
// that gains its rule must leave this file (`--update` removes it), and
// nothing is ever added: a new field gets the rule.
const UNBOUNDED = "scripts/check-rpc.unbounded.json";

const NUMBERS = new Set([
  "int32",
  "int64",
  "uint32",
  "uint64",
  "sint32",
  "sint64",
  "fixed32",
  "fixed64",
  "sfixed32",
  "sfixed64",
  "float",
  "double",
]);
const STRING_BOUNDS = [
  "maxLen",
  "len",
  "pattern",
  "in",
  "const",
  "uri",
  "email",
  "hostname",
  "uuid",
];
const NUMBER_BOUNDS = ["gte", "gt", "lte", "lt", "in", "const"];
// An id of ours is parsed as decimal digits (`parse.ts`), which bounds it.
// One another system issues is a string like any other: name it here.
const FOREIGN_IDS = new Set(["chat_id", "log_id"]);
const isIdName = (name: string) =>
  /^(?:id|\w+_ids?)$/.test(name) && !FOREIGN_IDS.has(name);

/**
 * The values a field carries, each with the rules that apply to it: a map's
 * keys and values, a repeated field's items, or the field itself.
 */
function values(f: Field): { type: string; rules: Rules | undefined }[] {
  if (f.entry) {
    const map = f.rules.map as Record<string, Rules> | undefined;
    return [
      { type: f.entry.key.type, rules: map?.keys },
      { type: f.entry.value.type, rules: map?.values },
    ];
  }
  if (f.repeated) {
    return [{ type: f.type, rules: f.rules.repeated?.items as Rules }];
  }
  return [{ type: f.type, rules: f.rules }];
}

const has = (rules: Record<string, unknown> | undefined, names: string[]) =>
  names.some((name) => rules?.[name] !== undefined);

/**
 * What a request field needs so the service never sees an input of any size
 * or an enum number the proto does not define. Protovalidate enforces the
 * rules before the handler runs; a field without one is validated by hand, or
 * not at all.
 */
const DRAFT_MESSAGE = "openstatus.draft.v1.Draft";

const INPUT_RULES: {
  name: string;
  fix: string;
  unbounded: (field: Field) => boolean;
}[] = [
  {
    name: "string",
    fix: "give it `max_len`, a `pattern`, `in` or a format",
    unbounded: (f) =>
      !(isIdName(f.name) && !f.entry) &&
      values(f).some(
        (v) => v.type === "string" && !has(v.rules?.string, STRING_BOUNDS),
      ),
  },
  {
    name: "repeated",
    fix: "give it `max_items` (`max_pairs` for a map)",
    unbounded: (f) =>
      f.entry
        ? f.rules.map?.maxPairs === undefined
        : f.repeated && f.rules.repeated?.maxItems === undefined,
  },
  {
    name: "enum",
    fix: "give it `defined_only`",
    unbounded: (f) =>
      values(f).some(
        (v) => v.type === "enum" && v.rules?.enum?.definedOnly !== true,
      ),
  },
  {
    name: "number",
    fix: "give it a range",
    unbounded: (f) =>
      values(f).some(
        (v) => NUMBERS.has(v.type) && !has(v.rules?.[v.type], NUMBER_BOUNDS),
      ),
  },
];

/** The string keys of `export const <name> = { … };`. */
function mapKeys(file: string, name: string): Set<string> {
  const text = read(file);
  const start = text.indexOf(`export const ${name}`);
  const end = text.indexOf("\n};", start);
  if (start === -1 || end === -1) throw new Error(`${file}: no ${name}`);
  return new Set(
    [...text.slice(start, end).matchAll(/^\s+"([\w./]+)":/gm)].map((m) => m[1]),
  );
}

function between(file: string, start: string, end: string) {
  const text = read(file);
  const from = text.indexOf(start);
  const to = from === -1 ? -1 : text.indexOf(end, from);
  if (to === -1) throw new Error(`${file}: no "${start}" block`);
  return text.slice(from + start.length, to);
}

/** The strings of `export const <name> = new Set([ … ]);`. */
function setEntries(file: string, name: string): Set<string> {
  const body = between(file, `${name} = new Set([`, "]);");
  return new Set([...body.matchAll(/"([\w./]+)"/g)].map((m) => m[1]));
}

const problems: string[] = [];

function same(label: string, actual: Set<string>, expected: Set<string>) {
  const missing = [...expected].filter((n) => !actual.has(n)).sort();
  const stale = [...actual].filter((n) => !expected.has(n)).sort();
  for (const name of missing) problems.push(`${label}: add ${name}`);
  for (const name of stale) problems.push(`${label}: remove ${name}`);
}

const { services, methods, inputs } = protoMethods();
if (methods.length === 0)
  throw new Error(`No rpc methods found in ${PROTO_PACKAGE}/api`);

same(
  `${SCOPE} RPC_SERVICE_GROUP`,
  mapKeys(SCOPE, "RPC_SERVICE_GROUP"),
  new Set([...services].filter((s) => !UNSCOPED_SERVICES.includes(s))),
);

const allMethods = new Set(methods.map((m) => m.key));
for (const key of mapKeys(SCOPE, "RPC_METHOD_GROUP")) {
  if (!allMethods.has(key)) {
    problems.push(`${SCOPE} RPC_METHOD_GROUP: remove ${key}`);
  }
}

// The `Get*`/`List*` fallback `requiredScopeFor` treats as a read.
const isReadName = (key: string) =>
  /^(Get|List)[A-Z]/.test(key.split("/")[1] ?? "");

const writeScopedReads = setEntries(SCOPE, "RPC_WRITE_SCOPED_READS");
for (const key of writeScopedReads) {
  const method = methods.find((m) => m.key === key);
  if (!method) {
    problems.push(`${SCOPE} RPC_WRITE_SCOPED_READS: remove ${key}`);
  } else if (method.read) {
    problems.push(
      `${SCOPE} RPC_WRITE_SCOPED_READS: ${key} must not be NO_SIDE_EFFECTS`,
    );
  } else if (!isReadName(key)) {
    // anything else is already write-scoped; listing it must not exempt a
    // mutation from tracking
    problems.push(
      `${SCOPE} RPC_WRITE_SCOPED_READS: ${key} is not a Get*/List* method`,
    );
  }
}

const mutating = new Set(
  methods
    .filter(
      (m) =>
        !m.read &&
        !(writeScopedReads.has(m.key) && isReadName(m.key)) &&
        !UNSCOPED_SERVICES.some((s) => m.key.startsWith(s)),
    )
    .map((m) => m.key),
);
const tracked = mapKeys(TRACKING, "RPC_EVENT_MAP");
const untracked = setEntries(TRACKING, "RPC_UNTRACKED_METHODS");
same(
  `${TRACKING} RPC_EVENT_MAP or RPC_UNTRACKED_METHODS`,
  new Set([...tracked, ...untracked]),
  mutating,
);
for (const key of untracked) {
  if (tracked.has(key)) {
    problems.push(`${TRACKING}: ${key} is tracked and listed as untracked`);
  }
}

// A `Get*`/`List*` method is a read, so Connect may serve it over GET and
// `requiredScopeFor` asks for `:read`. One that is not says why by being
// listed in `RPC_WRITE_SCOPED_READS`.
for (const method of methods) {
  if (
    isReadName(method.key) &&
    !method.read &&
    !writeScopedReads.has(method.key)
  ) {
    problems.push(
      `${method.key}: mark it \`idempotency_level = NO_SIDE_EFFECTS\`, or list it in ${SCOPE} RPC_WRITE_SCOPED_READS`,
    );
  }
}

for (const convention of CONVENTIONS) {
  const exceptions = convention.exceptions ?? {};
  const label = `scripts/check-rpc.mts ${convention.name} exceptions`;
  for (const method of methods) {
    if (!convention.applies(method)) continue;
    const found = convention.problems(method);
    if (method.key in exceptions) {
      if (found.length === 0) problems.push(`${label}: remove ${method.key}`);
      continue;
    }
    for (const problem of found) {
      problems.push(`${method.key}: ${problem} (apps/server/AGENTS.md)`);
    }
  }
  for (const key of Object.keys(exceptions)) {
    if (!allMethods.has(key)) problems.push(`${label}: remove ${key}`);
  }
}

const found: Record<string, string[]> = {};
for (const rule of INPUT_RULES) {
  found[rule.name] = [...inputs]
    .flatMap(([message, fields]) =>
      fields.filter(rule.unbounded).map((f) => `${message}.${f.name}`),
    )
    .sort();
}
if (process.argv.includes("--seed")) {
  writeFileSync(
    join(REPO_ROOT, UNBOUNDED),
    `${JSON.stringify(found, null, 2)}\n`,
  );
  console.log(`Wrote ${UNBOUNDED}.`);
  process.exit(0);
}
const known = JSON.parse(read(UNBOUNDED)) as Record<string, string[]>;
if (process.argv.includes("--update")) {
  // Only ever removes: what gained its rule, or no longer exists.
  for (const rule of INPUT_RULES) {
    const still = new Set(found[rule.name]);
    known[rule.name] = (known[rule.name] ?? []).filter((f) => still.has(f));
  }
  writeFileSync(
    join(REPO_ROOT, UNBOUNDED),
    `${JSON.stringify(known, null, 2)}\n`,
  );
}
for (const rule of INPUT_RULES) {
  const listed = new Set(known[rule.name] ?? []);
  const current = new Set(found[rule.name]);
  for (const field of current) {
    if (!listed.has(field)) {
      problems.push(
        `${field}: an unbounded ${rule.name} in a request; ${rule.fix} (apps/server/AGENTS.md)`,
      );
    }
  }
  for (const field of listed) {
    if (!current.has(field)) {
      problems.push(
        `${UNBOUNDED} ${rule.name}: remove ${field} (pnpm check:rpc --update)`,
      );
    }
  }
}

if (problems.length > 0) {
  console.error("RPC maps or method shapes are out of line:");
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
console.log(
  `RPC maps match the protos (${services.size} services, ${methods.length} methods).`,
);
