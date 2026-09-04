# Relationship endpoint midpoint preference

## Purpose

Add the cross-layer linter check `RELATIONSHIP_ENDPOINT_MIDPOINT_PREFERENCE`.
It enforces the Diagram Rules tie-breaker: an endpoint may be offset from its
component-face midpoint only when no midpoint-anchored route is feasible
without worsening an earlier routing metric.

This complements, and does not replace, `RELATIONSHIP_ENDPOINT_BINDING`:
binding proves an endpoint is on its declared boundary; midpoint preference
compares that rendered route with viable alternatives.

## Public interface

The check is emitted by `tools/rules-lint.mjs` whenever `--model` is supplied
for one SVG. It uses the existing `data-component` and `data-relationship`
contract, reports JSON and human output in the normal check list, and is added
to `CROSS_LAYER_CHECK_IDS`.

Without sufficient evidence it returns `NOT-CHECKABLE`, never a guessed PASS.
`--full` promotes that status to `FULL_GATE_NOT_CHECKABLE`, as it does for the
other cross-layer checks. A decisive inferior current route returns `FAIL`.

## Candidate search

For every rendered logical relationship with one supported, directed,
straight-ended route, evaluate paired endpoint states rather than treating an
endpoint independently:

1. rendered source and target anchors;
2. source midpoint with rendered target;
3. rendered source with target midpoint;
4. both face midpoints; and
5. anchors induced by a valid one-bend L between candidate source/target
   faces.

Each state generates the direct, one-bend, or two-bend orthogonal path needed
for perpendicular departure and arrival. Corner fillets are reconstructed only
after candidate scoring, so uniform `r=5` rendering cannot change a route's
metric. Deduplicate geometrically identical candidates.

## Metrics and feasibility

Candidates are compared lexicographically:

1. crossings and component/container collisions;
2. bend count;
3. detour;
4. Manhattan length; and
5. total source-plus-target distance from their face midpoints.

A midpoint-improving candidate is a violation only if it is no worse through
metric 4 and strictly improves metric 5. This paired comparison prevents a
false finding where moving one endpoint to its midpoint forces an equal and
opposite offset on the other endpoint.

A candidate is feasible only when its segments are perpendicular at endpoint
faces, avoid all unrelated component interiors and unrelated containers, avoid
non-shared relationship intersections, and clear declared label, badge, and
exclusion bounds. Source and target ancestor containers are transit regions
unless explicit boundary or port metadata forbids traversal. Explicit port
order, locked anchors, shared-trunk declarations, and relationship routing
constraints override a visually tempting candidate.

## Results and evidence

`PASS` means each checkable route has no feasible candidate that wins at the
midpoint tie-break. `FAIL` reports
`MIDPOINT_ENDPOINT_PREFERENCE` with relationship id, affected end, current
anchor, midpoint anchor, witness path, and both metric tuples. A report may
contain multiple violations, with a stable first witness.

`NOT-CHECKABLE` applies when the tool cannot establish component boundary
geometry, route direction, label/badge/exclusion bounds, port/shared-route
constraints, ancestor containment, or the meaning of an unsupported shape.
The tool must not infer any of those facts from raster pixels.

## TDD slices

Each slice enters through `runCli` and asserts the public check result.

1. Exact midpoint endpoints on a straight route pass.
2. A route with a feasible equal-bend midpoint alternative fails with a
   concrete witness.
3. A midpoint move that adds a bend passes.
4. A midpoint candidate blocked by a component or an unrelated connector
   passes.
5. Declared label/badge clearance and port-order exceptions prevent a false
   failure.
6. A paired source/target trade-off confirms only total midpoint deviation is
   compared after metrics 1--4 tie.
7. Transforms, rounded `r=5` paths, fan-in/fan-out, and shared trunks remain
   valid.
8. Missing evidence is `NOT-CHECKABLE`, and is promoted by `--full`.

## Current SVG audit expectation

The Nexus/Asimov SVG is expected to expose candidate midpoint findings for
some deliberately offset endpoint ports, notably the two routes entering
Snowflake Icons and routes entering API/App Store. Whether each is a failure
depends on explicit clearance and port evidence; marker separation, labels,
and ordered ports must block false positives. This document does not authorize
changing that SVG.

## Non-goals

- No full grid or A* router.
- No raster/pixel inference.
- No automatic SVG mutation or endpoint rewrites.
- No replacement of endpoint-binding, crossing, or layout validation.
