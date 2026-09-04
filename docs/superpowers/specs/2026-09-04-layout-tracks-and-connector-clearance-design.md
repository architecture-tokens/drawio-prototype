# Layout tracks and connector clearance

## Purpose

Add two deterministic, SVG-native checks to `tools/rules-lint.mjs`:

- `LAYOUT_TRACK_ALIGNMENT` verifies explicitly declared column and row tracks.
- `CONNECTOR_COMPONENT_CLEARANCE` verifies a minimum gap between a connector's
  straight legs and unrelated component bounds.

Neither check infers semantic grouping from visual proximity. Tracks are
declared by the authored SVG, and clearance is measured from supported SVG
geometry only.

## Public SVG contract

Track definitions are empty SVG `<metadata>` elements placed under the root:

```xml
<metadata data-layout-track-id="nexus-column"
  data-layout-track-axis="x"
  data-layout-track-center="300"
  data-layout-track-tolerance="1"/>
<metadata data-layout-track-id="metadata-row"
  data-layout-track-axis="y"
  data-layout-track-center="660"
  data-layout-track-tolerance="1"/>
```

Every member points to a declared track with `data-layout-track`. A component
member places it on its `data-component` group. A composite/non-component
member uses `data-layout-element` and contains exactly one direct
`<rect data-layout-bounds="true">`; that rect is its authoritative bound.

```xml
<g data-component="vibe-coding" data-layout-track="nexus-column">…</g>
<g data-layout-element="build-output" data-layout-track="nexus-column">
  <rect data-layout-bounds="true" …/>
  …
</g>
```

The default connector clearance is 24 SVG units. The root SVG may set one
non-negative numeric `data-connector-clearance` value to override it. A
connector's source and target components, and their ancestor containers, are
excluded from this particular gap measurement. Other components remain
subject to clearance even when a separate topology check would also reject an
intersection.

## Check behavior

`LAYOUT_TRACK_ALIGNMENT` is evaluated whenever SVG track metadata is present.
For each definition, every member must resolve once, have a supported bound,
and have its relevant bound center within the declared tolerance of the
declared center. The diagnostic reports track id, axis, target coordinate,
every member coordinate, and largest deviation. Duplicate definitions,
unknown track references, duplicate members, unsupported axis/number, missing
members, and ambiguous composite bounds are `FAIL`; no visual fallback is
used.

`CONNECTOR_COMPONENT_CLEARANCE` evaluates every supported orthogonal straight
leg. It reports `FAIL` when the leg's minimum exterior distance to an
unrelated supported component box is below the configured requirement. The
diagnostic names relationship id, segment endpoints, unrelated component id,
actual gap, and requirement. It uses transformed coordinates. A leg that
intersects a component remains independently handled by topology/endpoint
validation; this check reports the numeric shortfall as well. Unsupported
route/component geometry is `NOT-CHECKABLE` for this check, rather than a
guess.

## Edge cases and decisions

- A component may join one column and one row track by using a space-separated
  `data-layout-track` list. A composite bound uses only its explicit
  `data-layout-bounds` rect, never its visual children or label.
- A track coordinate is explicit rather than an averaged member center. This
  makes a drift diagnostic stable and lets authors align a component/composite
  group without relying on the current layout as the target.
- Touching or crossing an unrelated component has clearance zero. Existing
  hard topology failures are not weakened.
- Segment endpoints lying on source/target bounds are permitted by the
  source/target exclusion; ancestor containers are treated as transit regions
  consistently with endpoint-midpoint routing.
- Relationship labels, markers, and canvas/container outlines are out of
  scope for this numeric component-gap check.

## TDD slices

1. A column and row track with component members passes; a 1.01-unit drift
   fails and reports the target and maximum deviation.
2. A composite member uses only its `data-layout-bounds` rect; missing or
   ambiguous bounds fail.
3. Invalid/unknown/duplicate track metadata fails deterministically.
4. A transformed unrelated component at 8 units from a connector fails the
   default 24-unit clearance; exactly 24 passes.
5. Source, target, and ancestor container geometry are excluded, while an
   unrelated box on the same segment still fails.
6. Missing/unsupported route geometry is `NOT-CHECKABLE` and is promoted by
   `--full` through the cross-layer registry when applicable.

## Non-goals

- No automatic node movement or routing.
- No inferred lanes, columns, or semantic groups.
- No pixel/raster spacing measurement.
- No replacement for collision, endpoint-binding, or visual-topology checks.
