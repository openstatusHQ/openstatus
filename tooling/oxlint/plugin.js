/**
 * Custom oxlint rules for openstatus, one file per rule in `rules/`.
 *
 * Every rule has a bad/good fixture pair in `fixtures/`, checked by
 * `pnpm check:lint-rules`. A new rule adds its pair there.
 */

import agentToolsPagePagination from "./rules/agent-tools-page-pagination.js";
import draftTableStaysInDraftServices from "./rules/draft-table-stays-in-draft-services.js";
import noDbBarrelInClient from "./rules/no-db-barrel-in-client.js";
import noQuerySeed from "./rules/no-query-seed.js";
import noTextLinkAsChild from "./rules/no-text-link-as-child.js";
import rpcHandlersPageOf from "./rules/rpc-handlers-page-of.js";
import rpcHandlersParseId from "./rules/rpc-handlers-parse-id.js";
import servicesAuditOnTx from "./rules/services-audit-on-tx.js";
import servicesDraftableThroughWrapper from "./rules/services-draftable-through-wrapper.js";
import servicesMutationGuards from "./rules/services-mutation-guards.js";
import servicesNoLegacyScope from "./rules/services-no-legacy-scope.js";
import servicesScopeMatchesFolder from "./rules/services-scope-matches-folder.js";
import servicesVerbsRequireScope from "./rules/services-verbs-require-scope.js";
import trpcInputIsNamedSchema from "./rules/trpc-input-is-named-schema.js";
import trpcMutationIsTracked from "./rules/trpc-mutation-is-tracked.js";
import trpcProcedureVerbs from "./rules/trpc-procedure-verbs.js";
import uiNoClassHelpers from "./rules/ui-no-class-helpers.js";
import uiNoRawHtml from "./rules/ui-no-raw-html.js";
import uiNoStyleProps from "./rules/ui-no-style-props.js";
import useSrcAlias from "./rules/use-src-alias.js";

export default {
  meta: { name: "openstatus" },
  rules: {
    "services-mutation-guards": servicesMutationGuards,
    "no-db-barrel-in-client": noDbBarrelInClient,
    "draft-table-stays-in-draft-services": draftTableStaysInDraftServices,
    "services-draftable-through-wrapper": servicesDraftableThroughWrapper,
    "services-no-legacy-scope": servicesNoLegacyScope,
    "services-verbs-require-scope": servicesVerbsRequireScope,
    "services-scope-matches-folder": servicesScopeMatchesFolder,
    "services-audit-on-tx": servicesAuditOnTx,
    "no-text-link-as-child": noTextLinkAsChild,
    "no-query-seed": noQuerySeed,
    "use-src-alias": useSrcAlias,
    "ui-no-class-helpers": uiNoClassHelpers,
    "ui-no-raw-html": uiNoRawHtml,
    "ui-no-style-props": uiNoStyleProps,
    "trpc-input-is-named-schema": trpcInputIsNamedSchema,
    "trpc-procedure-verbs": trpcProcedureVerbs,
    "trpc-mutation-is-tracked": trpcMutationIsTracked,
    "agent-tools-page-pagination": agentToolsPagePagination,
    "rpc-handlers-page-of": rpcHandlersPageOf,
    "rpc-handlers-parse-id": rpcHandlersParseId,
  },
};
