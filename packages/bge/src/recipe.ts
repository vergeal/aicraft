export * as BGERecipe from "./recipe.js"

/**
 * The vector recipe, kept free of runtime imports so a non-Bun host (workerd, plain Node) can
 * read the constants without pulling in the subprocess client.
 */

/** Model + pooling + normalization + query-prefix recipe. The version stamped on every vector. */
export const RECIPE = "bge-small-zh-v1.5-cls-l2-zh-query-prefix-1"

/** bge-small-* fixed size; kept explicit so a model swap cannot misreport dimensions. */
export const DIMENSIONS = 512

/** BGE Chinese retrieval expects this instruction prefix on queries, not on passages. */
export const QUERY_PREFIX = "为这个句子生成表示以用于检索相关文章："

/** Model name sent in the request body; llama-server only logs it. */
export const MODEL = "bge-small-zh-v1.5"
