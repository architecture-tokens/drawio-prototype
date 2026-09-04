# Constrained annotation ownership and placement

## Model

`architecture.spec.yaml` gains a top-level `annotations` array. Each entry has a stable `id`, an `owner` (`kind: component|relationship`, `id`), `content`, optional visual `token`, constrained `placement`, and optional ordered `fallbacks`. Owners resolve to one declared component or relationship. Content is either `ordinal-label` (`ordinal`, `label`) or `text` (`text`). Component and container titles remain intrinsic, not annotations. Raw coordinates (`x`, `y`, `dx`, `dy`) are forbidden.

## Placement vocabulary

Relationship placement is `{anchor: start|middle|end|segment, side: above|below|left|right, gap: compact|regular|generous}`; `segment` requires a non-negative stable `segmentIndex`. Component placement is `{region: inside|outside, anchor: top-left|top|top-right|right|bottom-right|bottom|bottom-left|left|center, gap: compact|regular|generous}`. `inside` permits `center`; `outside` does not. Fallbacks use the same owner-compatible vocabulary and are tried in listed order only.

Formal gap tokens resolve to SVG units: `compact=8`, `regular=16`, `generous=24`; validation accepts ±1 SVG unit.

## SVG binding and validation

There is no generic SVG generator here. A reusable deterministic resolver validates and normalizes legal placements; this migration writes the selected result into SVG. Every annotation is one `<g>` with `data-annotation`, owner kind/id, resolved anchor, side/region, and gap token. Ordinal circle and text stay in that group. The SVG/spec binding is one-to-one and the bbox must occupy the declared owner placement at token gap within tolerance.

`ANNOTATION_OWNERSHIP_PLACEMENT` reports annotation id, owner, declared placement, actual placement/gap, and the violated constraint for invalid owner/type/enum/gap/fallback/raw coordinate, missing/duplicate/wrong SVG binding, incomplete ordinal group, or resolved placement mismatch. Unsupported geometry is `NOT-CHECKABLE`, never inferred.

## Nexus migration

Build/1 belongs to `vibe-coding-build-icons`; metadata pipeline/2 to component `app-manager`; table schema/3 and Snowflake metadata text to component `snowflake-metadata`; contact API/4 to `snowflake-icons-api`; concat URL to `app-store-api`. Existing relationship token instances are removed; `common:ordinal-marker` remains visual-only.
