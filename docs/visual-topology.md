# Visual topology validation

Architecture Tokens layout validation now treats geometric topology as part of correctness, not merely presentation. The same model is enforced at two layers:

- `src/topology.ts` validates planner-produced `layout.json` before rendering.
- `tools/rules-lint.mjs` checks the exact straight segments authored in the rendered SVG (`VISUAL_TOPOLOGY`) and closes rule 3a's split-element loophole.
- With `--model`, the same rendered SVG also receives `RELATIONSHIP_ENDPOINT_BINDING`: every declared relationship must be bound by one `data-relationship` route that starts at its `from` component boundary and ends at its `to` component boundary. Both terminal straight legs must be perpendicular to the respective boundary face.

## Blocking diagnostics

| Diagnostic/check                            | Blocking geometry                                                                                                                                                                                                                       |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_COLLISION`                            | Two peer boxes overlap with positive area.                                                                                                                                                                                              |
| `CHILD_OUTSIDE_PARENT`                      | A child's resolved box escapes its declared parent container.                                                                                                                                                                           |
| `EDGE_CROSSING` / `VISUAL_TOPOLOGY`         | Perpendicular connector legs cross in both interiors outside a component attachment area.                                                                                                                                               |
| `INVALID_EDGE_JUNCTION` / `VISUAL_TOPOLOGY` | One relationship terminates on an unrelated relationship, creating a false T-junction.                                                                                                                                                  |
| rule `3a`                                   | Two or more fan branches on one side of a separately-authored bus form sharp logical elbows, even when every individual SVG element is straight.                                                                                        |
| `RELATIONSHIP_ENDPOINT_BINDING`             | A declared relationship has no rendered binding, a rendered binding is unknown/ambiguous, either endpoint floats, falls inside or touches a wrong component, or a terminal leg is not perpendicular to its declared component boundary. |
| `RELATIONSHIP_ENDPOINT_MIDPOINT_PREFERENCE` | A feasible route with no worse crossings, bend count, detour, or Manhattan length reduces the paired source-plus-target face-midpoint deviation. Missing model/binding/route evidence is `NOT-CHECKABLE`, never guessed.                |

The layout route model reconstructs the orthogonal dogleg between a node boundary and an off-axis waypoint. It chooses the closest box side, so validation does not depend on component names, cloud providers, or diagram-specific ids.

## What is intentionally allowed

- Parent/child containment.
- A non-parented structural overlay that fully contains at least two other boxes. This mechanical rule admits the checked-in AZ × Autoscaling-Group and C4 container geometry without type-name matching; a single accidental containment is still a collision.
- Collinear overlap used as a shared bus.
- Fan-in/fan-out routes whose model relationships share a semantic endpoint.
- A singleton trunk on the opposite side of a fan bus: it is the true T-junction and rule 3a does not demand rounding there.
- Intersections inside a `data-component` box, where relationships legitimately attach.
- Shared tracks, fan-in/fan-out, endpoint-adjacent radius-5 corner paths, and supported SVG transforms (`translate`, `scale`, `rotate`, `matrix`) when each logical relationship still has one bound route.

## Endpoint evidence contract

This check is intentionally cross-layer. Plain SVG mode reports `NOT-CHECKABLE`, because geometry cannot establish the declared source and target. Supplying `--model` makes relationship ids and endpoint components authoritative; the SVG must then provide `data-component` geometry and a `data-relationship="<model relationship id>"` route. `--full` promotes any unavailable endpoint evidence to a blocking failure. Existing legacy showcase SVGs that have not been annotated are therefore reported as migration failures rather than being granted an unchecked pass.

Midpoint preference needs the same evidence plus one supported,
straight-ended orthogonal route per relationship. Missing relationship bindings,
ambiguous routes, malformed exclusion rectangles, and unsupported connector
commands (for example cubic `C`) are `NOT-CHECKABLE`. Under `--full`, each is
reported as `FULL_GATE_NOT_CHECKABLE` and causes a nonzero exit.

### Midpoint-routing constraints

`RELATIONSHIP_ENDPOINT_MIDPOINT_PREFERENCE` accepts only relationship-local,
explicit SVG constraints. Place them on, or inside, the same
`<g data-relationship="…">` that contains the bound connector:

```xml
<g data-relationship="source-target" data-lock-source-anchor="true">
  <rect x="100" y="45" width="40" height="10" data-routing-exclusion="true"/>
  <path d="M60 40 H180"/>
</g>
```

- `data-lock-source-anchor="true"` and `data-lock-target-anchor="true"` keep
  the corresponding rendered terminal anchor fixed. A midpoint candidate that
  would move a locked anchor is not considered.
- `data-routing-exclusion="true"` marks an untransformed, positive-size
  `<rect>` as a relationship-scoped no-route area. A straight candidate that
  traverses its interior is infeasible; boundary contact alone is allowed.

Any malformed exclusion rectangle makes midpoint preference
`NOT-CHECKABLE` rather than silently removing a routing constraint. These
attributes are intentionally local to relationship groups: they do not alter
endpoint binding, visual-topology crossing checks, or other relationships.

## Narrow crossing allowance

Reproduce mode can faithfully preserve a source crossing that geometry cannot distinguish from a defect. `layout.json` has one optional, exact-pair escape hatch:

```json
{
  "topology": {
    "allowEdgeCrossings": [{ "edgeIds": ["customer-web_app", "spa-backend_api"] }]
  }
}
```

Both ids must resolve to different model relationships. The allowance applies only to that unordered pair; it does not disable collision, junction, or crossing validation globally. `3-microservices-c4` documents eight source-faithful gutter pairs this way. No cloud-specific allowance exists.

## Regression evidence

- Historical `cloud-web-app` ingress at `y=560`: `EDGE_CROSSING` / `VISUAL_TOPOLOGY` reports crossings at `(259.5, 593)` and `(236.5, 560)`.
- Corrected route at `y=626`: it passes below the Web fan bus at `y=593`.
- Historical reproduce fan geometry: 16 logical elbows were split between branch and bus elements. The generic repeated-junction detector now rejects that shape.
- The detector also found eight remaining restyle fan elbows; `final.svg` now authors them as radius-5 `Q` paths and reports `18 rounded connector(s), 28 bend(s)`.
- All five `final-reproduce.svg --full` gates remain at zero FAIL.

The adversarial public-interface tests live in `test/topology.test.ts` and `test/rules-lint.test.ts`.
