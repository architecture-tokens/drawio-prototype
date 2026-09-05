# Annotation candidate resolution

## Purpose

Ordinal tokens define appearance only. Their `owner.kind` controls placement:
relationship owners resolve against route segments; component owners resolve against
component bounds. The renderer records the selected candidate and the validator
recomputes it from geometry.

## Relationship candidates

Enumerate straight route segments from target to source. For each eligible segment,
try canonical then opposite normal: vertical `left`, `right`; horizontal `above`,
`below`. A candidate is legal only if its visible annotation geometry has a regular
16-unit owner gap, stays in the SVG viewBox, avoids every owner-route segment, and
does not intersect unrelated components or annotations. The first legal candidate
must be selected; a later candidate is a failure. Resolved metadata identifies the
target-relative segment index and side.

## Component candidates

Component ordinal candidates are independent of route geometry and are tried in
this order: `outside/bottom-left`, `bottom-right`, `top-left`, `top-right`. The
first legal candidate wins, subject to the same viewBox and collision constraints.

## Visible geometry

The regular owner gap is measured from the ordinal marker's visible circle, not a
transparent group rectangle. The label sits eight SVG units from the circle with a
vertically centred marker/label pair. Annotation bounds tightly enclose visible
content and may not contain phantom padding that changes measured placement.

## Evidence

Every resolved annotation provides its candidate identity and a machine-recomputed
fallback reason. A resolver cannot select a later candidate merely by supplying
free-form metadata.

## Ordinal colour inheritance

`common:ordinal-marker` remains one appearance token. A relationship-owned
marker inherits the effective relationship stroke as its circle background; a
component-owned marker inherits the effective component fill. Its numeral uses
the owner's readable foreground/text colour, rather than a fixed white
foreground on a light component fill. Validation resolves direct attributes,
inline style and `currentColor`, and rejects a background or foreground that
does not match the owner's effective colours.
