/**
 * The product's name, in one place.
 *
 * **Why a constant for one string.** `engine/export/mesh.ts` writes
 * `# <name> — exported from <product>` into the header of every OBJ it produces,
 * and that string leaves the building: it is the first line a consultant reads
 * in a file they were sent. A literal there is fine while there is one product
 * and wrong the moment there are two.
 *
 * ⚠ **Added for the family, not for Draft alone** (`amalgative_build/ENGINE_FORK.md`
 * §6's flow rule: a capability a sibling needs and Draft would also want goes
 * into Draft FIRST, then gets copied). `amalgative_build` forks this engine and
 * had to edit `mesh.ts` — the ONE vendored file it edited — because every OBJ it
 * exported claimed to come from Amalgative Draft. With this constant on both
 * sides that file is **byte-identical again**, so the correct fix to a divergence
 * *shrinks* the fork register rather than growing it.
 *
 * ⚠ **Do not read a product name from anywhere else.** A second literal is how
 * the OBJ header and the window title start disagreeing.
 */
export const PRODUCT_NAME = "Amalgative Draft";
