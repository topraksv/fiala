import broadConfig from "./stryker.config.mjs";
import { mutationScope } from "./scripts/check-mutation-ratchet.mjs";

/**
 * The delivery gate's mutation scope: what a push changed, dealt to the
 * runners `.github/workflows/ci.yml` holds. Only the three constants below
 * are per repository; the rest is `mutationScope` in
 * `scripts/check-mutation-ratchet.mjs`. `npm run test:mutation` mutates `stryker.config.mjs`'s
 * scope, for a local audit.
 *
 * The whole inventory on every gate was the first choice: static mutants, each
 * a whole-suite run, dominated its time. A file the push did not touch keeps
 * the score it was recorded at, and the ratchet reads every file it mutates.
 */

// This repository's scope.

/**
 * What a push that changed nothing in scope mutates: three small domain files
 * that every runner reaches in under a minute, enough to prove the runner
 * still kills mutants.
 */
const SENTINEL_SCOPE = ["src/kit/domain/feedback.ts", "src/kit/domain/names.ts", "src/kit/domain/dates.ts"];

// `src/data/hooks.ts` is React glue over the repository and stays out.
const MUTATION_RELEVANT = /^src\/(?:(?:kit\/)?(?:domain|data|db|sync|auth|services)\/.*\.(?:[cm]?js|tsx?)|parts\/(?:sync|write|reset)-parts\.ts)$/;

// Files in that scope with no logic to mutate: generated migrations; the schema and its shared tables,
// whose mutants are all static and test a mirror of what Postgres enforces;
// server and web stand-ins that only throw.
const MUTATION_EXCLUDED = /^src\/(?:db\/migrations\/|kit\/db\/(?:sync-tables\.ts|expo-sqlite\.server\.js|devtools-absent\.js)$|data\/hooks\.ts$|kit\/sync\/realtime-absent\.js$)/;

export const { isMutationScoped, selectMutationScope, shard } = mutationScope(SENTINEL_SCOPE, MUTATION_RELEVANT, MUTATION_EXCLUDED);

export default { ...broadConfig, mutate: shard() };
