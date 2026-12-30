/**
 * Single source of truth for PhysicsVizLab author attribution & dual-licensing
 * constants shared across React UI, 2D canvases, runtime watermark store,
 * Node build/validation scripts, and Blender Python builders.
 *
 * Leaf-layer rule (`eslint.config.js`): `src/design/` only imports sibling
 * data/modules inside `src/design/`.
 *
 * Offline rule: keep runtime exports free of external `http(s)://` URLs so
 * standalone single-file HTML bundles never inline network URL strings.
 */

import rawAttribution from './attribution.json' with { type: 'json' };

export const ATTRIBUTION_AUTHOR = {
  displayName: rawAttribution.author.displayName,
  wechatOfficialAccount: rawAttribution.author.wechatOfficialAccount,
  qqGroup: rawAttribution.author.qqGroup,
} as const;

export const ATTRIBUTION_LICENSES = {
  codeName: rawAttribution.licenses.code.name,
  contentName: rawAttribution.licenses.content.name,
} as const;

/**
 * The three user-authored watermark lines (docs/04 & attribution.json).
 * Treated as an opaque literal — must remain byte-for-byte identical.
 */
export const AUTHOR_WATERMARK_LINES: readonly string[] = rawAttribution.watermarkLines;
