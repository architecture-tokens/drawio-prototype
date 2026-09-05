import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error -- tools/rules-lint.mjs is plain JS and outside tsconfig's `include`.
import { runCli, parseMermaidSourceElements } from '../tools/rules-lint.mjs';

type SourceElement = { id: string; kind: 'vertex' | 'edge' };

const root = path.resolve(import.meta.dirname, '..');
const showcaseDir = path.join(root, 'examples', 'showcase');
const showcaseSvgs = fs
  .readdirSync(showcaseDir)
  .filter((entry) => fs.statSync(path.join(showcaseDir, entry)).isDirectory())
  .map((entry) => path.join(showcaseDir, entry, 'final.svg'))
  .filter((file) => fs.existsSync(file));

// A minimal, self-contained SVG connector that violates rule 4: the arrow
// is a marker-ended <path> whose `d` uses a cubic bezier (C) command
// instead of the required orthogonal <polyline>/<line>.
const bezierConnectorFixture = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100" width="200" height="100">
<!-- Semantic palette (C1): node #FF0000 border/fill/text -->
<defs>
  <marker id="arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto">
    <path d="M0,0 L10,5 L0,10 Z" fill="#FF0000"/>
  </marker>
</defs>
<rect x="0" y="0" width="200" height="100" fill="#ffffff"/>
<path d="M10,50 C50,10 150,90 190,50" stroke="#FF0000" fill="none" marker-end="url(#arrow)"/>
</svg>
`;

// Rule 3a fixtures: two marker-ended <path> connectors, each a single
// straight-Q-straight bend (no consecutive straight commands, so neither
// element itself trips the "mixed sharp+rounded within one element" FAIL
// branch — see checkRule3a's doc comment in rules-lint.mjs). The radius
// checkRule3a reads off a Q bend is the distance from the point reached by
// the preceding straight command to the Q's control point (which is always
// the original sharp corner, by construction — see round-connectors.mjs).
// mixedRadii's two connectors use radius 5 and radius 8; uniformRadii's use
// radius 5 on both.
const mixedRadiiConnectorFixture = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 100" width="220" height="100">
<defs>
  <marker id="arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto">
    <path d="M0,0 L10,5 L0,10 Z" fill="#FF0000"/>
  </marker>
</defs>
<rect x="0" y="0" width="220" height="100" fill="#ffffff"/>
<path d="M10,10 H45 Q50,10 50,15 V90" stroke="#FF0000" fill="none" marker-end="url(#arrow)"/>
<path d="M100,10 V42 Q100,50 108,50 H190" stroke="#FF0000" fill="none" marker-end="url(#arrow)"/>
</svg>
`;

const uniformRadiiConnectorFixture = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 100" width="220" height="100">
<defs>
  <marker id="arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto">
    <path d="M0,0 L10,5 L0,10 Z" fill="#FF0000"/>
  </marker>
</defs>
<rect x="0" y="0" width="220" height="100" fill="#ffffff"/>
<path d="M10,10 H45 Q50,10 50,15 V90" stroke="#FF0000" fill="none" marker-end="url(#arrow)"/>
<path d="M100,10 V45 Q100,50 105,50 H190" stroke="#FF0000" fill="none" marker-end="url(#arrow)"/>
</svg>
`;

// Rule 3a clamp-clause fixture: connector 1 is the same unclamped
// radius-5 single bend as the uniform-radii fixture above (legs 40/80,
// well over 2x5=10) -- it establishes the file's uniform radius R=5.
// Connector 2 has TWO bends sharing a short 4-unit middle segment
// (original vertices (100,10)->(100,42)->(100,46)->(190,46), matching the
// real final-reproduce.svg micro-jog this fixture models): since 4 < 2x5,
// both bends clamp to r_eff = min(5, 4/2) = 2. The `d` below is exactly
// what tools/round-connectors.mjs would emit for that geometry at r=5
// (the middle straight run between the two clamped Q's is zero-length,
// "V44", since both r_eff's exactly consume the whole 4-unit segment).
const clampedBendConnectorFixture = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 100" width="220" height="100">
<defs>
  <marker id="arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto">
    <path d="M0,0 L10,5 L0,10 Z" fill="#FF0000"/>
  </marker>
</defs>
<rect x="0" y="0" width="220" height="100" fill="#ffffff"/>
<path d="M10,10 H45 Q50,10 50,15 V90" stroke="#FF0000" fill="none" marker-end="url(#arrow)"/>
<path d="M100,10 V40 Q100,42 100,44 V44 Q100,46 102,46 H190" stroke="#FF0000" fill="none" marker-end="url(#arrow)"/>
</svg>
`;

// The rounded path establishes the diagram's normative radius. The two
// lower fan branches each terminate perpendicularly on a separately-authored
// bus, so the logical 90-degree turns are sharp even though no individual
// SVG element contains a bend. The single upper trunk is a true T-junction
// and must remain allowed.
const splitFanElbowsFixture = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 130" width="220" height="130">
<defs>
  <marker id="arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto">
    <path d="M0,0 L10,5 L0,10 Z" fill="#FF0000"/>
  </marker>
</defs>
<rect x="0" y="0" width="220" height="130" fill="#ffffff"/>
<path d="M190,10 H205 Q210,10 210,15 V40" stroke="#FF0000" fill="none" marker-end="url(#arrow)"/>
<polyline points="20,50 180,50" stroke="#FF0000" fill="none"/>
<polyline points="40,50 40,100" stroke="#FF0000" fill="none" marker-end="url(#arrow)"/>
<polyline points="80,50 80,100" stroke="#FF0000" fill="none" marker-end="url(#arrow)"/>
<polyline points="100,50 100,10" stroke="#FF0000" fill="none" marker-end="url(#arrow)"/>
</svg>
`;

const unrelatedTJunctionFixture = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 130" width="220" height="130">
<g data-relationship="left-right"><path d="M20,50 H180" stroke="#333333" fill="none"/></g>
<g data-relationship="bottom-top"><path d="M100,100 V50" stroke="#333333" fill="none"/></g>
</svg>
`;

describe('tools/rules-lint.mjs', () => {
  it('finds the five showcase directories (sanity check on the fixture list)', () => {
    expect(showcaseSvgs.length).toBe(5);
  });

  // Only 1-cloud-web-app carries model.yaml/view.yaml/census.yaml/layout.json
  // today (see the cross-layer describe block below, including its --full
  // invocation). Examples 2-5 (2-cicd-flow, 3-microservices-c4, 4-kubernetes,
  // 5-event-pipeline) have not been migrated to the cross-layer contract yet
  // — this test intentionally stays SVG-only for all five so it keeps
  // covering the 4 unmigrated ones without requiring inputs they don't have.
  it('exits 0 with 0 FAIL on every hand-verified examples/showcase/*/final.svg', async () => {
    const result = await runCli([...showcaseSvgs, '--format', 'json']);
    expect(result.exitCode).toBe(0);
    const results = JSON.parse(result.stdout) as Array<{
      file: string;
      summary: { PASS: number; FAIL: number; 'NOT-CHECKABLE': number };
    }>;
    expect(results).toHaveLength(5);
    for (const r of results) {
      expect(r.summary.FAIL, `${r.file} should have 0 FAIL`).toBe(0);
    }
  });

  it('exits 1 and names rule 4 for a marker-ended bezier <path> connector', async () => {
    const fixturePath = path.join(os.tmpdir(), `rules-lint-bezier-fixture-${Date.now()}.svg`);
    fs.writeFileSync(fixturePath, bezierConnectorFixture);

    const result = await runCli([fixturePath, '--format', 'json']);
    expect(result.exitCode).toBe(1);
    const [report] = JSON.parse(result.stdout) as Array<{
      checks: Array<{ id: string; status: string; message: string }>;
    }>;
    const rule4 = report.checks.find((c) => c.id === '4');
    expect(rule4).toBeDefined();
    expect(rule4?.status).toBe('FAIL');
    expect(rule4?.message).toMatch(/bezier/i);
  });

  it('rule 3a: FAILs when rounded connector bends use different corner radii', async () => {
    const fixturePath = path.join(
      os.tmpdir(),
      `rules-lint-3a-mixed-radii-fixture-${Date.now()}.svg`,
    );
    fs.writeFileSync(fixturePath, mixedRadiiConnectorFixture);

    const result = await runCli([fixturePath, '--format', 'json']);
    expect(result.exitCode).toBe(1);
    const [report] = JSON.parse(result.stdout) as Array<{
      checks: Array<{ id: string; status: string; message: string }>;
    }>;
    const rule3a = report.checks.find((c) => c.id === '3a');
    expect(rule3a).toBeDefined();
    expect(rule3a?.status).toBe('FAIL');
    expect(rule3a?.message).toMatch(/different corner radii/i);
  });

  it('rule 3a: PASSes when every rounded connector bend shares one uniform corner radius', async () => {
    const fixturePath = path.join(
      os.tmpdir(),
      `rules-lint-3a-uniform-radii-fixture-${Date.now()}.svg`,
    );
    fs.writeFileSync(fixturePath, uniformRadiiConnectorFixture);

    const result = await runCli([fixturePath, '--format', 'json']);
    const [report] = JSON.parse(result.stdout) as Array<{
      checks: Array<{ id: string; status: string; message: string }>;
    }>;
    const rule3a = report.checks.find((c) => c.id === '3a');
    expect(rule3a).toBeDefined();
    expect(rule3a?.status).toBe('PASS');
    expect(rule3a?.message).toMatch(/radius 5/);
  });

  it('rule 3a: PASSes and reports the clamped bend count when a short adjacent segment justifies a smaller radius (clamp clause)', async () => {
    const fixturePath = path.join(os.tmpdir(), `rules-lint-3a-clamped-fixture-${Date.now()}.svg`);
    fs.writeFileSync(fixturePath, clampedBendConnectorFixture);

    const result = await runCli([fixturePath, '--format', 'json']);
    const [report] = JSON.parse(result.stdout) as Array<{
      checks: Array<{ id: string; status: string; message: string }>;
    }>;
    const rule3a = report.checks.find((c) => c.id === '3a');
    expect(rule3a).toBeDefined();
    expect(rule3a?.status).toBe('PASS');
    expect(rule3a?.message).toMatch(/radius 5/);
    expect(rule3a?.message).toMatch(/2 bend\(s\) clamped/);
  });

  it('visual topology: rejects the historical cloud ingress crossing at y=560', async () => {
    const corrected = fs.readFileSync(
      path.join(showcaseDir, '1-cloud-web-app', 'final-reproduce.svg'),
      'utf8',
    );
    const broken = corrected.replace(
      'V 631 Q 259.5,626 254.5,626 H 79.5 Q 74.5,626 74.5,621 V 515',
      'V 565 Q 259.5,560 254.5,560 H 79.5 Q 74.5,560 74.5,555 V 515',
    );
    const fixturePath = path.join(os.tmpdir(), `rules-lint-crossing-${Date.now()}.svg`);
    fs.writeFileSync(fixturePath, broken);

    const result = await runCli([fixturePath, '--format', 'json']);
    const [report] = JSON.parse(result.stdout) as Array<{
      checks: Array<{ id: string; status: string; message: string }>;
    }>;
    const topology = report.checks.find((check) => check.id === 'VISUAL_TOPOLOGY');
    expect(topology?.status).toBe('FAIL');
    expect(topology?.message).toMatch(/2 unintended orthogonal crossing/i);
    expect(topology?.message).toMatch(/259\.5, 593.*236\.5, 560/i);
  });

  it('rule 3a: detects sharp fan elbows split across separate SVG elements while allowing the true trunk T-junction', async () => {
    const fixturePath = path.join(os.tmpdir(), `rules-lint-split-fan-${Date.now()}.svg`);
    fs.writeFileSync(fixturePath, splitFanElbowsFixture);

    const result = await runCli([fixturePath, '--format', 'json']);
    const [report] = JSON.parse(result.stdout) as Array<{
      checks: Array<{ id: string; status: string; message: string }>;
    }>;
    const corners = report.checks.find((check) => check.id === '3a');
    expect(corners?.status).toBe('FAIL');
    expect(corners?.message).toMatch(/2 split sharp fan elbow/i);
  });

  it('visual topology: rejects an unrelated T-junction but permits the same geometry for relationships sharing an endpoint', async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-t-junction-'));
    const svgPath = path.join(directory, 'fixture.svg');
    const modelPath = path.join(directory, 'model.yaml');
    fs.writeFileSync(svgPath, unrelatedTJunctionFixture);
    const writeModel = (shared: boolean) =>
      fs.writeFileSync(
        modelPath,
        `components:\n  - { id: left }\n  - { id: right }\n  - { id: bottom }\n  - { id: top }\nrelationships:\n  - { id: left-right, from: left, to: right }\n  - { id: bottom-top, from: ${shared ? 'left' : 'bottom'}, to: top }\n`,
      );

    writeModel(false);
    const unrelated = await runJson([svgPath, '--model', modelPath]);
    expect(unrelated.reports[0].checks.find((check) => check.id === 'VISUAL_TOPOLOGY')).toEqual(
      expect.objectContaining({ status: 'FAIL', message: expect.stringMatching(/T-junction/i) }),
    );

    writeModel(true);
    const shared = await runJson([svgPath, '--model', modelPath]);
    expect(shared.reports[0].checks.find((check) => check.id === 'VISUAL_TOPOLOGY')).toEqual(
      expect.objectContaining({ status: 'PASS' }),
    );
  });

  it('exits 2 with usage text when no files are given', async () => {
    const result = await runCli([]);
    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain('Usage:');
    expect(result.stderr).toContain('rules-lint.mjs');
  });

  it('exits 0 with usage text for --help', async () => {
    const result = await runCli(['--help']);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('Usage:');
    expect(result.stdout).toContain('DIRECTION_GEOMETRY_CONFLICT');
  });
});

// ---------------------------------------------------------------------------
// Cross-layer checks (UNKNOWN_ICON_SYMBOL, UNTRACEABLE_VISUAL /
// MISSING_COMPONENT, DIRECTION_GEOMETRY_CONFLICT, CENSUS_MISMATCH)
// ---------------------------------------------------------------------------

type JsonReport = {
  checks: Array<{ id: string; status: string; message: string }>;
};

const CROSS_LAYER_IDS = [
  'UNKNOWN_ICON_SYMBOL',
  'UNTRACEABLE_VISUAL / MISSING_COMPONENT',
  'VIEW_REF_UNRESOLVED',
  'DIRECTION_GEOMETRY_CONFLICT',
  'CENSUS_MISMATCH',
  'RELATIONSHIP_ATTACHMENT_NOT_RENDERED',
  'RELATIONSHIP_ENDPOINT_BINDING',
];

async function runJson(args: string[]) {
  const result = await runCli([...args, '--format', 'json']);
  const reports = result.exitCode === 2 ? [] : (JSON.parse(result.stdout) as JsonReport[]);
  return { result, reports };
}

// A minimal SVG that satisfies none of the baseline SVG rule checks
// meaningfully (no connectors, no markers, no palette comment) — those are
// irrelevant to the cross-layer fixtures below and are allowed to land as
// FAIL/NOT-CHECKABLE alongside the one check each fixture targets; every
// assertion below looks up its target check by id, not the overall FAIL
// count.
const MINIMAL_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
<rect x="0" y="0" width="100" height="100" fill="none"/>
</svg>
`;

const ENDPOINT_BOUND_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 100" width="240" height="100">
  <rect x="10" y="30" width="50" height="40" stroke="#000" data-component="source"/>
  <rect x="180" y="30" width="50" height="40" stroke="#000" data-component="target"/>
  <g data-relationship="source-target"><path d="M60 50 H180" marker-end="url(#arrow)"/></g>
</svg>
`;

describe('tools/rules-lint.mjs cross-layer checks', () => {
  const example1 = path.join(showcaseDir, '1-cloud-web-app');

  it('keeps the established example-1 cross-layer checks green but reports its missing relationship endpoint bindings', async () => {
    const { result, reports } = await runJson([
      path.join(example1, 'final.svg'),
      '--model',
      path.join(example1, 'model.yaml'),
      '--view',
      path.join(example1, 'view.yaml'),
      '--census',
      path.join(example1, 'census.yaml'),
      '--layout',
      path.join(example1, 'layout.json'),
    ]);
    expect(result.exitCode).toBe(1);
    expect(reports).toHaveLength(1);
    for (const id of [
      'UNKNOWN_ICON_SYMBOL',
      'UNTRACEABLE_VISUAL / MISSING_COMPONENT',
      'VIEW_REF_UNRESOLVED',
      'DIRECTION_GEOMETRY_CONFLICT',
      'CENSUS_MISMATCH',
      'RELATIONSHIP_ATTACHMENT_NOT_RENDERED',
    ]) {
      const check = reports[0].checks.find((c) => c.id === id);
      expect(check, `${id} should be present in the report`).toBeDefined();
      expect(check?.status, `${id}: ${check?.message}`).toBe('PASS');
    }
    expect(reports[0].checks.find((c) => c.id === 'RELATIONSHIP_ENDPOINT_BINDING')).toEqual(
      expect.objectContaining({
        status: 'FAIL',
        message: expect.stringMatching(/RELATIONSHIP_NOT_RENDERED/),
      }),
    );
  });

  it('blocks example 1 under --full until every model relationship has endpoint-binding metadata', async () => {
    const { result, reports } = await runJson([
      path.join(example1, 'final.svg'),
      '--full',
      '--model',
      path.join(example1, 'model.yaml'),
      '--view',
      path.join(example1, 'view.yaml'),
      '--census',
      path.join(example1, 'census.yaml'),
      '--layout',
      path.join(example1, 'layout.json'),
    ]);
    expect(result.exitCode).toBe(1);
    expect(reports[0].checks.find((c) => c.id === 'RELATIONSHIP_ENDPOINT_BINDING')?.status).toBe(
      'FAIL',
    );
  });

  // The reproduce-mode view (view-reproduce.yaml / layout-reproduce.json /
  // final-reproduce.svg) shares model.yaml and census.yaml with the restyle
  // view above -- one model, two views, per README.md "Conversion modes".
  it('still validates reproduce-mode route geometry while --full blocks its missing endpoint bindings', async () => {
    const { result, reports } = await runJson([
      path.join(example1, 'final-reproduce.svg'),
      '--full',
      '--model',
      path.join(example1, 'model.yaml'),
      '--view',
      path.join(example1, 'view-reproduce.yaml'),
      '--census',
      path.join(example1, 'census.yaml'),
      '--layout',
      path.join(example1, 'layout-reproduce.json'),
    ]);
    expect(result.exitCode).toBe(1);
    expect(reports[0].checks.find((c) => c.id === 'RELATIONSHIP_ENDPOINT_BINDING')?.status).toBe(
      'FAIL',
    );
    const corners = reports[0].checks.find((c) => c.id === '3a');
    expect(corners?.status).toBe('PASS');
    expect(corners?.message).toMatch(/18 rounded connector.*21 bend/);

    // The source routes user -> CDN below the web-tier fan bus before
    // turning left. Keeping that horizontal leg below the bus prevents
    // two false crossings with the bus and its first vertical branch.
    const layout = JSON.parse(
      fs.readFileSync(path.join(example1, 'layout-reproduce.json'), 'utf8'),
    ) as {
      edges: Array<{ id: string; waypoints: Array<{ x: number; y: number }> }>;
    };
    const userCdn = layout.edges.find((edge) => edge.id === 'user-cdn');
    const webFan = layout.edges.find((edge) => edge.id === 'web-elb-web-instance-1');
    expect(userCdn?.waypoints[1].y).toBeGreaterThan(webFan?.waypoints[0].y ?? Infinity);
    expect(userCdn?.waypoints[2].y).toBe(userCdn?.waypoints[1].y);

    const reproduceSvg = fs.readFileSync(path.join(example1, 'final-reproduce.svg'), 'utf8');
    const userCdnGroup = reproduceSvg.match(/<g data-relationship="user-cdn"[\s\S]*?<\/g>/)?.[0];
    const routeY = userCdn?.waypoints[1].y;
    expect(userCdnGroup).toContain(`259.5,${routeY}`);
    expect(userCdnGroup).toContain(`74.5,${routeY}`);
  });

  it('keeps attachment checks decisive for an iconless view even while full endpoint binding blocks it', async () => {
    const example2 = path.join(showcaseDir, '2-cicd-flow');
    const { result, reports } = await runJson([
      path.join(example2, 'final-reproduce.svg'),
      '--full',
      '--model',
      path.join(example2, 'model.yaml'),
      '--view',
      path.join(example2, 'view-reproduce.yaml'),
      '--census',
      path.join(example2, 'census.yaml'),
      '--layout',
      path.join(example2, 'layout-reproduce.json'),
    ]);
    expect(result.exitCode).toBe(1);
    for (const id of ['UNKNOWN_ICON_SYMBOL', 'RELATIONSHIP_ATTACHMENT_NOT_RENDERED']) {
      const check = reports[0].checks.find((c) => c.id === id);
      expect(check?.status, `${id}: ${check?.message}`).toBe('PASS');
      expect(check?.message).toMatch(/0 .*attachments/);
    }
  });

  it.each([
    ['2-cicd-flow', 'FAIL', 1],
    ['3-microservices-c4', 'PASS', 1],
    ['4-kubernetes', 'PASS', 1],
    ['5-event-pipeline', 'FAIL', 1],
  ])(
    '%s reproduce artifact: endpoint binding %s; full exit %i',
    async (name, expectedEndpointStatus, expectedExitCode) => {
      const dir = path.join(showcaseDir, name);
      const { result, reports } = await runJson([
        path.join(dir, 'final-reproduce.svg'),
        '--full',
        '--model',
        path.join(dir, 'model.yaml'),
        '--view',
        path.join(dir, 'view-reproduce.yaml'),
        '--census',
        path.join(dir, 'census.yaml'),
        '--layout',
        path.join(dir, 'layout-reproduce.json'),
      ]);
      expect(result.exitCode).toBe(expectedExitCode);
      expect(reports[0].summary.WARN).toBe(0);
      for (const id of CROSS_LAYER_IDS) {
        const check = reports[0].checks.find((c) => c.id === id);
        expect(check?.status, `${name} ${id}: ${check?.message}`).toBe(
          id === 'RELATIONSHIP_ENDPOINT_BINDING' ? expectedEndpointStatus : 'PASS',
        );
      }
      if (name === '3-microservices-c4') {
        const clearance = reports[0].checks.find((c) => c.id === 'CONNECTOR_COMPONENT_CLEARANCE');
        expect(clearance).toEqual(
          expect.objectContaining({
            status: 'FAIL',
            message: expect.stringMatching(
              /customer-web_app.*internet_banking.*clearance=0.*required=24/,
            ),
          }),
        );
      }
    },
  );

  it.each([
    ['accepts a valid', 'common.diamond.svg#diamond', '240,0 480,80 240,160 0,80', '', 'PASS'],
    [
      'rejects a wrong-fragment',
      'common.diamond.svg#diamond-mirrored',
      '240,0 480,80 240,160 0,80',
      '',
      'FAIL',
    ],
    ['rejects an invalid', 'common.diamond.svg#diamond', '240,0 460,80 240,160 0,80', '', 'FAIL'],
    [
      'rejects a missing-port',
      'common.diamond.svg#diamond',
      '240,0 480,80 240,160 0,80',
      '<!-- omit left port -->',
      'FAIL',
    ],
  ])(
    '%s diamond rendered-token binding',
    async (_name, svgRef, polygonPoints, portOverride, expected) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-diamond-token-'));
      const svgPath = path.join(dir, 'final.svg');
      const modelPath = path.join(dir, 'model.yaml');
      const leftPort = portOverride || '<circle data-connection-port="left" cx="0" cy="80"/>';
      fs.writeFileSync(
        svgPath,
        `<svg viewBox="0 0 480 160"><g data-component="decision" data-architecture-token="common:visual.diamond" data-svg-ref="${svgRef}"><polygon points="${polygonPoints}" fill="#fff" stroke="#000"/><path data-token-outline="true" data-outline-fillet="10" d="M240 0L480 80L240 160L0 80Z"/><rect data-content-box="true" x="140" y="40" width="200" height="80"/><circle data-connection-port="top" cx="240" cy="0"/><circle data-connection-port="right" cx="480" cy="80"/><circle data-connection-port="bottom" cx="240" cy="160"/>${leftPort}</g></svg>`,
      );
      fs.writeFileSync(
        modelPath,
        'components:\n  - id: decision\n    type: core:component.process\n    tokens: [{ token: common:visual.diamond }]\nrelationships: []\n',
      );

      const { reports } = await runJson([svgPath, '--model', modelPath]);
      expect(reports[0].checks.find((c) => c.id === 'RENDERED_TOKEN_BINDING')).toEqual(
        expect.objectContaining({ status: expected }),
      );
    },
  );

  it('rejects a diamond rendered-token binding missing from the model', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-diamond-token-model-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(
      svgPath,
      '<svg><g data-component="decision" data-architecture-token="common:visual.diamond" data-svg-ref="common.diamond.svg#diamond"><polygon points="240,0 480,80 240,160 0,80" fill="#fff" stroke="#000"/><rect data-content-box="true" x="140" y="40" width="200" height="80"/><circle data-connection-port="top" cx="240" cy="0"/><circle data-connection-port="right" cx="480" cy="80"/><circle data-connection-port="bottom" cx="240" cy="160"/><circle data-connection-port="left" cx="0" cy="80"/></g></svg>',
    );
    fs.writeFileSync(
      modelPath,
      'components:\n  - id: decision\n    type: core:component.process\n    tokens: []\nrelationships: []\n',
    );

    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(reports[0].checks.find((c) => c.id === 'RENDERED_TOKEN_BINDING')).toEqual(
      expect.objectContaining({ status: 'FAIL', message: expect.stringMatching(/neither/) }),
    );
  });

  it('rejects a model-declared diamond token with no rendered binding', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-diamond-token-missing-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(
      svgPath,
      '<svg><g data-component="decision"><rect x="0" y="0" width="100" height="50" fill="#fff" stroke="#000"/></g></svg>',
    );
    fs.writeFileSync(
      modelPath,
      'components:\n  - id: decision\n    type: core:component.process\n    tokens: [{ token: common:visual.diamond }]\nrelationships: []\n',
    );

    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(reports[0].checks.find((c) => c.id === 'RENDERED_TOKEN_BINDING')).toEqual(
      expect.objectContaining({ status: 'FAIL', message: expect.stringMatching(/found 0/) }),
    );
  });

  it.each([
    ['uses diamond for an S-tier label', 79, 'common:visual.diamond', 'PASS'],
    ['uses decision hexagon for an M-tier label', 104, 'common:visual.decision-hexagon', 'PASS'],
    ['rejects diamond for an M-tier label', 104, 'common:visual.diamond', 'FAIL'],
    ['rejects decision hexagon for an S-tier label', 79, 'common:visual.decision-hexagon', 'FAIL'],
    ['rejects a label beyond the M tier', 201, 'common:visual.decision-hexagon', 'FAIL'],
  ])('%s', async (_name, measuredWidth, token, expected) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-decision-selection-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    const diamond =
      '<g data-component="decision" data-architecture-token="common:visual.diamond" data-svg-ref="common.diamond.svg#diamond"><polygon points="112,0 224,52 112,104 0,52" fill="#fff" stroke="transparent"/><path data-token-outline="true" data-outline-fillet="10" d="M112 0L224 52L112 104L0 52Z"/><rect data-content-box="true" x="64" y="32" width="96" height="40"/><circle data-connection-port="top" cx="112" cy="0"/><circle data-connection-port="right" cx="224" cy="52"/><circle data-connection-port="bottom" cx="112" cy="104"/><circle data-connection-port="left" cx="0" cy="52"/></g>';
    const hexagon =
      '<g data-component="decision" data-architecture-token="common:visual.decision-hexagon" data-svg-ref="common.decision-hexagon.svg#decision-hexagon"><polygon points="170,0 340,20 340,104 170,124 0,104 0,20" fill="#fff" stroke="transparent"/><path data-token-outline="true" data-outline-fillet="10" d="M170 0L340 20V104L170 124L0 104V20Z"/><rect data-content-box="true" x="70" y="22" width="200" height="80"/><circle data-connection-port="top" cx="170" cy="0"/><circle data-connection-port="right" cx="340" cy="62"/><circle data-connection-port="bottom" cx="170" cy="124"/><circle data-connection-port="left" cx="0" cy="62"/></g>';
    fs.writeFileSync(svgPath, `<svg>${token.endsWith('diamond') ? diamond : hexagon}</svg>`);
    fs.writeFileSync(
      modelPath,
      `components:\n  - id: decision\n    type: core:component.process\n    tokens: [{ token: ${token} }]\n    metadata: { flowShape: decision, measuredLabelWidth: ${measuredWidth} }\nrelationships: []\n`,
    );

    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(reports[0].checks.find((c) => c.id === 'RENDERED_TOKEN_BINDING')).toEqual(
      expect.objectContaining({ status: expected }),
    );
  });

  it.each([
    ['wrong fragment', 'common.decision-hexagon.svg#mirrored', '10'],
    ['wrong outline fillet', 'common.decision-hexagon.svg#decision-hexagon', '8'],
  ])('rejects a decision-hexagon %s', async (_name, svgRef, fillet) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-decision-hex-binding-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(
      svgPath,
      `<svg><g data-component="decision" data-architecture-token="common:visual.decision-hexagon" data-svg-ref="${svgRef}"><polygon points="170,0 340,20 340,104 170,124 0,104 0,20" fill="#fff" stroke="transparent"/><path data-token-outline="true" data-outline-fillet="${fillet}" d="M170 0L340 20V104L170 124L0 104V20Z"/><rect data-content-box="true" x="70" y="22" width="200" height="80"/><circle data-connection-port="top" cx="170" cy="0"/><circle data-connection-port="right" cx="340" cy="62"/><circle data-connection-port="bottom" cx="170" cy="124"/><circle data-connection-port="left" cx="0" cy="62"/></g></svg>`,
    );
    fs.writeFileSync(
      modelPath,
      'components:\n  - id: decision\n    type: core:component.process\n    tokens: [{ token: common:visual.decision-hexagon }]\n    metadata: { flowShape: decision, measuredLabelWidth: 104 }\nrelationships: []\n',
    );

    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(reports[0].checks.find((c) => c.id === 'RENDERED_TOKEN_BINDING')).toEqual(
      expect.objectContaining({ status: 'FAIL' }),
    );
  });

  it('exits 1 and names UNKNOWN_ICON_SYMBOL when view.yaml references an icon with no matching <symbol>', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-icon-'));
    const svgPath = path.join(dir, 'final.svg');
    const viewPath = path.join(dir, 'view.yaml');
    fs.writeFileSync(svgPath, MINIMAL_SVG);
    fs.writeFileSync(
      viewPath,
      'components:\n  a:\n    - icon: nonexistent.glyph\n      anchor: top-center\n',
    );

    const { result, reports } = await runJson([svgPath, '--view', viewPath]);
    expect(result.exitCode).toBe(1);
    const check = reports[0].checks.find((c) => c.id === 'UNKNOWN_ICON_SYMBOL');
    expect(check?.status).toBe('FAIL');
    expect(check?.message).toMatch(/UNKNOWN_ICON_SYMBOL/);
  });

  it.each([
    ['accepts', 'common:visual.parallelogram', '20,0 120,0 100,80 0,80', 'PASS'],
    ['rejects a mirrored', 'common:visual.parallelogram', '0,0 100,0 120,80 20,80', 'FAIL'],
    ['rejects an unresolved', 'common:unresolved-shape', '20,0 120,0 100,80 0,80', 'FAIL'],
  ])(
    '%s a rendered component token binding against the model',
    async (_name, renderedToken, polygonPoints, expected) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-token-binding-'));
      const svgPath = path.join(dir, 'final.svg');
      const modelPath = path.join(dir, 'model.yaml');
      fs.writeFileSync(
        svgPath,
        `<svg viewBox="0 0 120 80"><g data-component="worker" data-architecture-token="${renderedToken}" data-svg-ref="common.parallelogram.svg#parallelogram"><polygon points="${polygonPoints}"/></g></svg>`,
      );
      fs.writeFileSync(
        modelPath,
        'components:\n  - id: worker\n    type: core:component.process\n    tokens: [{ token: common:visual.parallelogram }]\nrelationships: []\n',
      );

      const { reports } = await runJson([svgPath, '--model', modelPath]);
      expect(reports[0].checks.find((c) => c.id === 'RENDERED_TOKEN_BINDING')).toEqual(
        expect.objectContaining({ status: expected }),
      );
    },
  );

  it.each([
    [
      'PASS outside/left',
      'outside',
      'left',
      'regular',
      '<rect data-annotation-bounds="true" x="24" y="45" width="20" height="10" fill="transparent"/><text x="28" y="50">metadata</text>',
      'PASS',
    ],
    [
      'PASS outside/right',
      'outside',
      'right',
      'compact',
      '<rect data-annotation-bounds="true" x="116" y="45" width="20" height="10" fill="transparent"/><text x="120" y="50">table</text>',
      'PASS',
    ],
    [
      'PASS inside/bottom',
      'inside',
      'bottom',
      'compact',
      '<rect data-annotation-bounds="true" x="60" y="74" width="20" height="10" fill="transparent"/><text x="64" y="79">metadata</text>',
      'PASS',
    ],
    [
      'PASS outside/bottom-left',
      'outside',
      'bottom-left',
      'regular',
      '<rect data-annotation-bounds="true" x="60" y="108" width="20" height="10" fill="transparent"/>',
      'PASS',
    ],
    [
      'FAILs bottom-left alignment',
      'outside',
      'bottom-left',
      'regular',
      '<rect data-annotation-bounds="true" x="64" y="108" width="20" height="10" fill="transparent"/>',
      'FAIL',
    ],
    [
      'FAILs non-preferred region',
      'inside',
      'left',
      'regular',
      '<rect data-annotation-bounds="true" x="24" y="45" width="20" height="10" fill="transparent"/>',
      'FAIL',
    ],
    [
      'FAILs wrong gap',
      'outside',
      'left',
      'regular',
      '<rect data-annotation-bounds="true" x="30" y="45" width="20" height="10" fill="transparent"/>',
      'FAIL',
    ],
    [
      'FAILs transformed bounds geometry',
      'outside',
      'left',
      'regular',
      '<g transform="translate(4 0)"><rect data-annotation-bounds="true" x="24" y="45" width="20" height="10" fill="transparent"/></g>',
      'FAIL',
    ],
    [
      'FAILs bounds outside the SVG viewBox',
      'outside',
      'left',
      'regular',
      '<rect data-annotation-bounds="true" x="-4" y="45" width="20" height="10" fill="transparent"/>',
      'FAIL',
    ],
  ])(
    'component annotation placement %s',
    async (_name, region, anchor, gap, contents, expected) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-annotation-component-'));
      const svgPath = path.join(dir, 'final.svg');
      const modelPath = path.join(dir, 'model.yaml');
      fs.writeFileSync(
        svgPath,
        `<svg><g transform="translate(0 0)"><rect data-component="owner" x="60" y="40" width="48" height="52" stroke="#000"/></g><g transform="translate(0 0)" data-annotation="note" data-annotation-owner-kind="component" data-annotation-owner-id="owner" data-annotation-resolved-region="${region}" data-annotation-resolved-anchor="${anchor}" data-annotation-resolved-gap="${gap}">${contents}</g></svg>`,
      );
      fs.writeFileSync(
        modelPath,
        'components:\n  - id: owner\nrelationships: []\nannotations:\n  - id: note\n    owner: { kind: component, id: owner }\n    content: { type: text, text: metadata }\n    placement: { region: outside, anchor: left, gap: regular, fallbacks: [{ region: outside, anchor: right, gap: compact }, { region: inside, anchor: bottom, gap: compact }, { region: outside, anchor: bottom-left, gap: regular }] }\n',
      );
      const { reports } = await runJson([svgPath, '--model', modelPath]);
      expect(reports[0].checks.find((c) => c.id === 'ANNOTATION_OWNERSHIP_PLACEMENT')).toEqual(
        expect.objectContaining({ status: expected }),
      );
    },
  );

  it.each([
    ['rejects a mismatched colour', '#654321', '18px', 'FAIL'],
    ['rejects stale typography', '#123456', '16px', 'FAIL'],
    ['accepts the shared style', '#123456', '18px', 'PASS'],
  ])(
    '%s a relationship ordinal marker background that does not inherit the effective owner stroke',
    async (_name, markerFill, fontSize, expected) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-ordinal-color-rel-'));
      const svgPath = path.join(dir, 'final.svg');
      const modelPath = path.join(dir, 'model.yaml');
      fs.writeFileSync(
        svgPath,
        `<svg viewBox="0 0 240 100"><g color="#123456" data-relationship="source-target"><path d="M60 50 H180" style="stroke: currentColor"/></g><g data-annotation="note" data-annotation-owner-kind="relationship" data-annotation-owner-id="source-target"><g data-architecture-token="common:ordinal-marker" data-ordinal="1"><circle cx="14" cy="14" r="14" style="fill: ${markerFill}"/><text x="14" y="14" text-anchor="middle" dominant-baseline="central" fill="#f8fafc" style="font-family:'SF Compact Rounded','.SF Compact Rounded',ui-rounded,sans-serif;font-size:${fontSize};font-weight:600">1</text></g></g></svg>`,
      );
      fs.writeFileSync(
        modelPath,
        'components: []\nrelationships:\n  - { id: source-target, from: source, to: target }\nannotations:\n  - id: note\n    owner: { kind: relationship, id: source-target }\n    content: { type: ordinal-label, ordinal: 1, label: Build }\n    placement: { anchor: middle, side: above, gap: regular }\n',
      );

      const { reports } = await runJson([svgPath, '--model', modelPath]);
      expect(reports[0].checks.find((c) => c.id === 'ORDINAL_MARKER_OWNER_COLOR')).toEqual(
        expect.objectContaining({ status: expected }),
      );
    },
  );

  it.each([
    ['rejects a mismatched background', '#ffffff', '#155e75', 'FAIL'],
    ['rejects an unreadable foreground', '#ecfeff', '#ffffff', 'FAIL'],
    ['accepts inherited owner colours', '#ecfeff', '#155e75', 'PASS'],
  ])('%s for a component ordinal marker', async (_name, markerFill, numeralFill, expected) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-ordinal-color-component-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(
      svgPath,
      `<svg viewBox="0 0 240 160"><g color="#155e75" data-component="owner"><rect x="60" y="40" width="80" height="60" style="fill: #ecfeff; stroke: currentColor"/></g><g data-annotation="note" data-annotation-owner-kind="component" data-annotation-owner-id="owner"><g data-architecture-token="common:ordinal-marker" data-ordinal="1"><circle cx="14" cy="14" r="14" fill="${markerFill}"/><text x="14" y="14" text-anchor="middle" dominant-baseline="central" style="fill:${numeralFill};font-family:'SF Compact Rounded','.SF Compact Rounded',ui-rounded,sans-serif;font-size:18px;font-weight:600">1</text></g></g></svg>`,
    );
    fs.writeFileSync(
      modelPath,
      'components:\n  - id: owner\nrelationships: []\nannotations:\n  - id: note\n    owner: { kind: component, id: owner }\n    content: { type: ordinal-label, ordinal: 1, label: Build }\n    placement: { region: outside, anchor: bottom-left, gap: regular }\n',
    );

    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(reports[0].checks.find((c) => c.id === 'ORDINAL_MARKER_OWNER_COLOR')).toEqual(
      expect.objectContaining({ status: expected }),
    );
  });

  it('selects the canonical left candidate on the target-nearest vertical route segment', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-ordinal-candidate-rel-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(
      svgPath,
      `<svg viewBox="0 0 400 300"><g data-relationship="source-target"><path d="M50 50 H200 V200" stroke="#6d28d9"/></g><g data-annotation="note" data-annotation-owner-kind="relationship" data-annotation-owner-id="source-target" data-annotation-resolved-candidate="segment-0:left" data-annotation-resolved-segment="0" data-annotation-resolved-side="left" data-annotation-resolved-gap="regular" data-annotation-fallback-reason="none"><rect data-annotation-bounds="true" x="108" y="111" width="76" height="28" fill="transparent"/><rect data-annotation-label-bounds="true" x="108" y="117" width="40" height="16" fill="transparent"/><g transform="translate(156 111)" color="#6d28d9" data-architecture-token="common:ordinal-marker" data-ordinal="1"><circle cx="14" cy="14" r="14" fill="currentColor"/><text x="14" y="19" fill="#fff">1</text></g><text x="128" y="129">Build</text></g></svg>`,
    );
    fs.writeFileSync(
      modelPath,
      'components: []\nrelationships:\n  - { id: source-target, from: source, to: target }\nannotations:\n  - id: note\n    owner: { kind: relationship, id: source-target }\n    content: { type: ordinal-label, ordinal: 1, label: Build }\n    placement: { strategy: owner-candidates, gap: regular }\n',
    );

    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(reports[0].checks.find((c) => c.id === 'ANNOTATION_OWNERSHIP_PLACEMENT')).toEqual(
      expect.objectContaining({ status: 'PASS' }),
    );
  });

  it('selects the canonical above candidate on the target-nearest horizontal route segment', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-ordinal-candidate-horizontal-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(
      svgPath,
      `<svg viewBox="0 0 400 300"><g data-relationship="source-target"><path d="M50 100 V200 H300" stroke="#6d28d9"/></g><g data-annotation="note" data-annotation-owner-kind="relationship" data-annotation-owner-id="source-target" data-annotation-resolved-candidate="segment-0:above" data-annotation-resolved-segment="0" data-annotation-resolved-side="above" data-annotation-resolved-gap="regular" data-annotation-fallback-reason="none"><rect data-annotation-bounds="true" x="161" y="156" width="76" height="28" fill="transparent"/><rect data-annotation-label-bounds="true" x="197" y="162" width="40" height="16" fill="transparent"/><g transform="translate(161 156)" data-architecture-token="common:ordinal-marker" data-ordinal="1"><circle cx="14" cy="14" r="14" fill="#6d28d9"/><text x="14" y="19" fill="#fff">1</text></g><text x="197" y="174">Build</text></g></svg>`,
    );
    fs.writeFileSync(
      modelPath,
      'components: []\nrelationships:\n  - { id: source-target, from: source, to: target }\nannotations:\n  - id: note\n    owner: { kind: relationship, id: source-target }\n    content: { type: ordinal-label, ordinal: 1, label: Build }\n    placement: { strategy: owner-candidates, gap: regular }\n',
    );

    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(reports[0].checks.find((c) => c.id === 'ANNOTATION_OWNERSHIP_PLACEMENT')).toEqual(
      expect.objectContaining({ status: 'PASS' }),
    );
  });

  it('selects outside bottom-left as the first component ordinal candidate', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-ordinal-candidate-component-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(
      svgPath,
      `<svg viewBox="0 0 400 300"><g data-component="owner"><rect x="100" y="80" width="120" height="80" fill="#ecfeff" stroke="#155e75"/></g><g data-annotation="note" data-annotation-owner-kind="component" data-annotation-owner-id="owner" data-annotation-resolved-candidate="bottom-left" data-annotation-resolved-region="outside" data-annotation-resolved-anchor="bottom-left" data-annotation-resolved-gap="regular" data-annotation-fallback-reason="none"><rect data-annotation-bounds="true" x="100" y="176" width="116" height="28" fill="transparent"/><rect data-annotation-label-bounds="true" x="136" y="182" width="80" height="16" fill="transparent"/><g transform="translate(100 176)" data-architecture-token="common:ordinal-marker" data-ordinal="2"><circle cx="14" cy="14" r="14" fill="#ecfeff"/><text x="14" y="19" fill="#155e75">2</text></g><text x="136" y="194">metadata</text></g></svg>`,
    );
    fs.writeFileSync(
      modelPath,
      'components:\n  - id: owner\nrelationships: []\nannotations:\n  - id: note\n    owner: { kind: component, id: owner }\n    content: { type: ordinal-label, ordinal: 2, label: metadata }\n    placement: { strategy: owner-candidates, gap: regular }\n',
    );

    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(reports[0].checks.find((c) => c.id === 'ANNOTATION_OWNERSHIP_PLACEMENT')).toEqual(
      expect.objectContaining({ status: 'PASS' }),
    );
  });

  it('uses component bottom-right only when bottom-left is geometrically illegal', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-ordinal-component-fallback-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(
      svgPath,
      `<svg viewBox="0 0 400 300"><g data-component="owner"><rect x="100" y="80" width="120" height="80" fill="#ecfeff" stroke="#155e75"/></g><rect data-component="blocker" x="90" y="176" width="40" height="28" fill="#eee" stroke="#333"/><g data-annotation="note" data-annotation-owner-kind="component" data-annotation-owner-id="owner" data-annotation-resolved-candidate="bottom-right" data-annotation-resolved-region="outside" data-annotation-resolved-anchor="bottom-right" data-annotation-resolved-gap="regular" data-annotation-fallback-reason="bottom-left=component"><rect data-annotation-bounds="true" x="144" y="176" width="76" height="28" fill="transparent"/><rect data-annotation-label-bounds="true" x="144" y="182" width="40" height="16" fill="transparent"/><g transform="translate(192 176)" data-architecture-token="common:ordinal-marker" data-ordinal="2"><circle cx="14" cy="14" r="14" fill="#ecfeff"/><text x="14" y="19" fill="#155e75">2</text></g><text x="144" y="194">meta</text></g></svg>`,
    );
    fs.writeFileSync(
      modelPath,
      'components:\n  - id: owner\n  - id: blocker\nrelationships: []\nannotations:\n  - id: note\n    owner: { kind: component, id: owner }\n    content: { type: ordinal-label, ordinal: 2, label: meta }\n    placement: { strategy: owner-candidates, gap: regular }\n',
    );

    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(reports[0].checks.find((c) => c.id === 'ANNOTATION_OWNERSHIP_PLACEMENT')).toEqual(
      expect.objectContaining({ status: 'PASS' }),
    );
  });

  it('tries the opposite normal before an earlier segment when the canonical candidate hits the owner route', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-ordinal-owner-route-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(
      svgPath,
      `<svg viewBox="0 0 450 300"><g data-relationship="source-target"><path d="M50 175 H250 V100 H300 V250" stroke="#6d28d9"/></g><g data-annotation="note" data-annotation-owner-kind="relationship" data-annotation-owner-id="source-target" data-annotation-resolved-candidate="segment-0:right" data-annotation-resolved-segment="0" data-annotation-resolved-side="right" data-annotation-resolved-gap="regular" data-annotation-fallback-reason="segment-0:left=owner-route"><rect data-annotation-bounds="true" x="316" y="161" width="76" height="28" fill="transparent"/><rect data-annotation-label-bounds="true" x="352" y="167" width="40" height="16" fill="transparent"/><g transform="translate(316 161)" data-architecture-token="common:ordinal-marker" data-ordinal="1"><circle cx="14" cy="14" r="14" fill="#6d28d9"/><text x="14" y="19" fill="#fff">1</text></g><text x="352" y="179">Build</text></g></svg>`,
    );
    fs.writeFileSync(
      modelPath,
      'components: []\nrelationships:\n  - { id: source-target, from: source, to: target }\nannotations:\n  - id: note\n    owner: { kind: relationship, id: source-target }\n    content: { type: ordinal-label, ordinal: 1, label: Build }\n    placement: { strategy: owner-candidates, gap: regular }\n',
    );

    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(reports[0].checks.find((c) => c.id === 'ANNOTATION_OWNERSHIP_PLACEMENT')).toEqual(
      expect.objectContaining({ status: 'PASS' }),
    );
  });

  it('rejects transparent phantom padding around otherwise valid ordinal content', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-ordinal-phantom-padding-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(
      svgPath,
      `<svg viewBox="0 0 400 300"><g data-relationship="source-target"><path d="M50 50 H200 V200" stroke="#6d28d9"/></g><g data-annotation="note" data-annotation-owner-kind="relationship" data-annotation-owner-id="source-target" data-annotation-resolved-candidate="segment-0:left" data-annotation-resolved-segment="0" data-annotation-resolved-side="left" data-annotation-resolved-gap="regular" data-annotation-fallback-reason="none"><rect data-annotation-bounds="true" x="104" y="111" width="80" height="28" fill="transparent"/><rect data-annotation-label-bounds="true" x="108" y="117" width="40" height="16" fill="transparent"/><g transform="translate(156 111)" data-architecture-token="common:ordinal-marker" data-ordinal="1"><circle cx="14" cy="14" r="14" fill="#6d28d9"/><text x="14" y="19" fill="#fff">1</text></g><text x="128" y="129">Build</text></g></svg>`,
    );
    fs.writeFileSync(
      modelPath,
      'components: []\nrelationships:\n  - { id: source-target, from: source, to: target }\nannotations:\n  - id: note\n    owner: { kind: relationship, id: source-target }\n    content: { type: ordinal-label, ordinal: 1, label: Build }\n    placement: { strategy: owner-candidates, gap: regular }\n',
    );

    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(reports[0].checks.find((c) => c.id === 'ANNOTATION_OWNERSHIP_PLACEMENT')).toEqual(
      expect.objectContaining({
        status: 'FAIL',
        message: expect.stringMatching(/phantom padding/i),
      }),
    );
  });

  it('rejects an unnecessary ordinal fallback when the canonical candidate is legal', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-ordinal-unnecessary-fallback-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(
      svgPath,
      `<svg viewBox="0 0 450 300"><g data-relationship="source-target"><path d="M50 50 H200 V200" stroke="#6d28d9"/></g><g data-annotation="note" data-annotation-owner-kind="relationship" data-annotation-owner-id="source-target" data-annotation-resolved-candidate="segment-0:right" data-annotation-resolved-segment="0" data-annotation-resolved-side="right" data-annotation-resolved-gap="regular" data-annotation-fallback-reason="segment-0:left=component"><rect data-annotation-bounds="true" x="216" y="111" width="76" height="28" fill="transparent"/><rect data-annotation-label-bounds="true" x="252" y="117" width="40" height="16" fill="transparent"/><g transform="translate(216 111)" data-architecture-token="common:ordinal-marker" data-ordinal="1"><circle cx="14" cy="14" r="14" fill="#6d28d9"/><text x="14" y="19" fill="#fff">1</text></g><text x="252" y="129">Build</text></g></svg>`,
    );
    fs.writeFileSync(
      modelPath,
      'components: []\nrelationships:\n  - { id: source-target, from: source, to: target }\nannotations:\n  - id: note\n    owner: { kind: relationship, id: source-target }\n    content: { type: ordinal-label, ordinal: 1, label: Build }\n    placement: { strategy: owner-candidates, gap: regular }\n',
    );

    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(reports[0].checks.find((c) => c.id === 'ANNOTATION_OWNERSHIP_PLACEMENT')).toEqual(
      expect.objectContaining({
        status: 'FAIL',
        message: expect.stringMatching(/unnecessary fallback/i),
      }),
    );
  });

  it('rejects a common:user component with no visible model label', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-external-actor-label-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(
      svgPath,
      '<svg viewBox="0 0 300 160"><rect data-container="system" x="80" y="20" width="200" height="120" stroke="#999"/><g data-component="actor"><rect x="20" y="50" width="28" height="56" stroke="transparent"/></g></svg>',
    );
    fs.writeFileSync(
      modelPath,
      'components:\n  - id: actor\n    type: common:user\n    metadata: { label: Developer }\nrelationships: []\n',
    );

    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(reports[0].checks.find((c) => c.id === 'EXTERNAL_ACTOR_PLACEMENT')).toEqual(
      expect.objectContaining({
        status: 'FAIL',
        message: expect.stringMatching(/actor.*visible.*Developer/i),
      }),
    );
  });

  it('rejects a common:user label that does not match model metadata.label', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-external-actor-mismatch-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(
      svgPath,
      '<svg viewBox="0 0 300 160"><rect data-container="system" x="80" y="20" width="200" height="120" stroke="#999"/><g data-component="actor"><rect x="20" y="50" width="28" height="56" stroke="transparent"/><text x="34" y="125" text-anchor="middle">User</text></g></svg>',
    );
    fs.writeFileSync(
      modelPath,
      'components:\n  - id: actor\n    type: common:user\n    metadata: { label: Developer }\nrelationships: []\n',
    );

    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(reports[0].checks.find((c) => c.id === 'EXTERNAL_ACTOR_PLACEMENT')).toEqual(
      expect.objectContaining({ status: 'FAIL', message: expect.stringMatching(/Developer/) }),
    );
  });

  it('rejects a common:user actor whose visible component bounds are inside a declared container', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-external-actor-inside-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(
      svgPath,
      '<svg viewBox="0 0 300 160"><rect data-container="system" x="80" y="20" width="200" height="120" stroke="#999"/><g data-component="actor"><rect x="100" y="50" width="28" height="56" stroke="transparent"/><text x="114" y="125" text-anchor="middle">Developer</text></g></svg>',
    );
    fs.writeFileSync(
      modelPath,
      'components:\n  - id: actor\n    type: common:user\n    metadata: { label: Developer }\nrelationships: []\n',
    );

    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(reports[0].checks.find((c) => c.id === 'EXTERNAL_ACTOR_PLACEMENT')).toEqual(
      expect.objectContaining({
        status: 'FAIL',
        message: expect.stringMatching(/actor.*container.*system/i),
      }),
    );
  });

  it('accepts a visibly labelled common:user actor outside declared containers', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-external-actor-outside-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(
      svgPath,
      '<svg viewBox="0 0 300 160"><rect data-container="system" x="80" y="20" width="200" height="120" stroke="#999"/><g data-component="actor"><rect x="20" y="50" width="28" height="56" stroke="transparent"/><text x="34" y="125" text-anchor="middle">Developer</text></g></svg>',
    );
    fs.writeFileSync(
      modelPath,
      'components:\n  - id: actor\n    type: common:user\n    metadata: { label: Developer }\nrelationships: []\n',
    );

    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(reports[0].checks.find((c) => c.id === 'EXTERNAL_ACTOR_PLACEMENT')).toEqual(
      expect.objectContaining({ status: 'PASS' }),
    );
  });

  it('rejects unequal clear edge distances within one declared external-entry distance track', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-external-distance-mismatch-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(
      svgPath,
      '<svg viewBox="0 0 500 180"><metadata data-relationship-distance-track-id="external-entry" data-relationship-distance-track-tolerance="1"/><rect data-component="actor-a" x="0" y="30" width="20" height="40" stroke="#000"/><rect data-component="target-a" x="100" y="30" width="50" height="40" stroke="#000"/><path data-relationship="entry-a" data-relationship-distance-track="external-entry" d="M20 50 H100" stroke="#000"/><rect data-component="actor-b" x="480" y="100" width="20" height="40" stroke="#000"/><rect data-component="target-b" x="300" y="100" width="50" height="40" stroke="#000"/><path data-relationship="entry-b" data-relationship-distance-track="external-entry" d="M480 120 H350" stroke="#000"/></svg>',
    );
    fs.writeFileSync(
      modelPath,
      'components:\n  - { id: actor-a, type: common:user, metadata: { label: A } }\n  - { id: target-a, type: core:component.service }\n  - { id: actor-b, type: common:user, metadata: { label: B } }\n  - { id: target-b, type: core:component.service }\nrelationships:\n  - { id: entry-a, from: actor-a, to: target-a }\n  - { id: entry-b, from: actor-b, to: target-b }\nrelationshipDistanceTracks:\n  - { id: external-entry, tolerance: 1, members: [entry-a, entry-b] }\n',
    );

    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(reports[0].checks.find((c) => c.id === 'EXTERNAL_ENTRY_DISTANCE_TRACK')).toEqual(
      expect.objectContaining({
        status: 'FAIL',
        message: expect.stringMatching(/external-entry.*entry-a.*80.*entry-b.*130/i),
      }),
    );
  });

  it('accepts equal clear edge distances within one declared external-entry distance track', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-external-distance-equal-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(
      svgPath,
      '<svg viewBox="0 0 500 180"><metadata data-relationship-distance-track-id="external-entry" data-relationship-distance-track-tolerance="1"/><rect data-component="actor-a" x="0" y="30" width="20" height="40" stroke="#000"/><rect data-component="target-a" x="100" y="30" width="50" height="40" stroke="#000"/><path data-relationship="entry-a" data-relationship-distance-track="external-entry" d="M20 50 H100" stroke="#000"/><rect data-component="actor-b" x="480" y="100" width="20" height="40" stroke="#000"/><rect data-component="target-b" x="350" y="100" width="50" height="40" stroke="#000"/><path data-relationship="entry-b" data-relationship-distance-track="external-entry" d="M480 120 H400" stroke="#000"/></svg>',
    );
    fs.writeFileSync(
      modelPath,
      'components:\n  - { id: actor-a, type: common:user, metadata: { label: A } }\n  - { id: target-a, type: core:component.service }\n  - { id: actor-b, type: common:user, metadata: { label: B } }\n  - { id: target-b, type: core:component.service }\nrelationships:\n  - { id: entry-a, from: actor-a, to: target-a }\n  - { id: entry-b, from: actor-b, to: target-b }\nrelationshipDistanceTracks:\n  - { id: external-entry, tolerance: 1, members: [entry-a, entry-b] }\n',
    );

    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(reports[0].checks.find((c) => c.id === 'EXTERNAL_ENTRY_DISTANCE_TRACK')).toEqual(
      expect.objectContaining({ status: 'PASS' }),
    );
  });

  it('rejects an unobstructed external entry whose target endpoint misses the facing-side midpoint', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-external-target-midpoint-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(
      svgPath,
      '<svg viewBox="0 0 300 160"><rect data-container="system" x="80" y="10" width="200" height="140" stroke="#999"/><g data-component="actor"><rect x="20" y="40" width="28" height="56" stroke="transparent"/><text x="34" y="115" text-anchor="middle">Developer</text></g><rect data-component="target" x="120" y="28" width="80" height="80" fill="#eef" stroke="#000"/><path data-relationship="entry" d="M48 68 H100 V66 H120" stroke="#000"/></svg>',
    );
    fs.writeFileSync(
      modelPath,
      'components:\n  - { id: actor, type: common:user, metadata: { label: Developer } }\n  - { id: target, type: core:component.service }\nrelationships:\n  - { id: entry, from: actor, to: target }\n',
    );

    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(reports[0].checks.find((c) => c.id === 'EXTERNAL_ACTOR_ENTRY_GEOMETRY')).toEqual(
      expect.objectContaining({
        status: 'FAIL',
        message: expect.stringMatching(/entry.*target.*midpoint/i),
      }),
    );
  });

  it('rejects an unobstructed external entry whose source endpoint misses the facing-side midpoint', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-external-source-midpoint-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(
      svgPath,
      '<svg viewBox="0 0 300 160"><rect data-container="system" x="80" y="10" width="200" height="140" stroke="#999"/><g data-component="actor"><rect x="20" y="40" width="28" height="56" stroke="transparent"/><text x="34" y="115" text-anchor="middle">Developer</text></g><rect data-component="target" x="120" y="28" width="80" height="80" fill="#eef" stroke="#000"/><path data-relationship="entry" d="M48 66 H100 V68 H120" stroke="#000"/></svg>',
    );
    fs.writeFileSync(
      modelPath,
      'components:\n  - { id: actor, type: common:user, metadata: { label: Developer } }\n  - { id: target, type: core:component.service }\nrelationships:\n  - { id: entry, from: actor, to: target }\n',
    );

    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(reports[0].checks.find((c) => c.id === 'EXTERNAL_ACTOR_ENTRY_GEOMETRY')).toEqual(
      expect.objectContaining({
        status: 'FAIL',
        message: expect.stringMatching(/entry.*source.*midpoint/i),
      }),
    );
  });

  it('accepts a straight centered external entry crossing into a declared system container', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-external-centered-pass-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(
      svgPath,
      '<svg viewBox="0 0 300 160"><rect data-container="system" x="80" y="10" width="200" height="140" stroke="#999"/><g data-component="actor"><rect x="20" y="40" width="28" height="56" stroke="transparent"/><text x="34" y="115" text-anchor="middle">Developer</text></g><rect data-component="target" x="120" y="28" width="80" height="80" fill="#eef" stroke="#000"/><path data-relationship="entry" d="M48 68 H120" stroke="#000"/></svg>',
    );
    fs.writeFileSync(
      modelPath,
      'components:\n  - { id: actor, type: common:user, metadata: { label: Developer } }\n  - { id: target, type: core:component.service }\nrelationships:\n  - { id: entry, from: actor, to: target }\n',
    );

    const { reports } = await runJson([svgPath, '--model', modelPath]);
    for (const id of ['EXTERNAL_ACTOR_PLACEMENT', 'EXTERNAL_ACTOR_ENTRY_GEOMETRY'])
      expect(reports[0].checks.find((c) => c.id === id)).toEqual(
        expect.objectContaining({ status: 'PASS' }),
      );
  });

  it('prefers a collision-free joint actor move plus centered zero-bend connector over a fixed-node off-center route', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-external-joint-candidate-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(
      svgPath,
      '<svg viewBox="0 0 300 160"><rect data-container="system" x="80" y="10" width="200" height="140" stroke="#999"/><g data-component="actor"><rect x="20" y="20" width="28" height="56" stroke="transparent"/><text x="34" y="95" text-anchor="middle">Developer</text></g><rect data-component="target" x="120" y="40" width="80" height="56" fill="#eef" stroke="#000"/><path data-relationship="entry" d="M48 48 H120" stroke="#000"/></svg>',
    );
    fs.writeFileSync(
      modelPath,
      'components:\n  - { id: actor, type: common:user, metadata: { label: Developer } }\n  - { id: target, type: core:component.service }\nrelationships:\n  - { id: entry, from: actor, to: target }\n',
    );

    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(reports[0].checks.find((c) => c.id === 'EXTERNAL_ACTOR_ENTRY_GEOMETRY')).toEqual(
      expect.objectContaining({
        status: 'FAIL',
        message: expect.stringMatching(/joint actor\+connector candidate.*move actor.*20/i),
      }),
    );
  });

  it('exits 1 and names MISSING_COMPONENT when a model component has no data-component in the SVG', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-missing-component-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(svgPath, MINIMAL_SVG); // no data-component attributes at all
    fs.writeFileSync(modelPath, 'components:\n  - id: alpha\n  - id: beta\n');

    const { result, reports } = await runJson([svgPath, '--model', modelPath]);
    expect(result.exitCode).toBe(1);
    const check = reports[0].checks.find((c) => c.id === 'UNTRACEABLE_VISUAL / MISSING_COMPONENT');
    expect(check?.status).toBe('FAIL');
    expect(check?.message).toMatch(/MISSING_COMPONENT/);
  });

  it('PASSes RELATIONSHIP_ENDPOINT_BINDING when a declared relationship starts and ends perpendicularly on its declared component boundaries', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-endpoint-pass-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(svgPath, ENDPOINT_BOUND_SVG);
    fs.writeFileSync(
      modelPath,
      'components:\n  - id: source\n  - id: target\nrelationships:\n  - id: source-target\n    from: source\n    to: target\n',
    );

    const { result, reports } = await runJson([svgPath, '--model', modelPath]);
    expect(result.exitCode).toBe(1); // unrelated baseline SVG checks may fail; endpoint binding must pass.
    const check = reports[0].checks.find((c) => c.id === 'RELATIONSHIP_ENDPOINT_BINDING');
    expect(check?.status).toBe('PASS');
    expect(check?.message).toMatch(/1 declared relationship/);
  });

  it('FAILs annotation ownership when a spec annotation uses raw coordinates', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-annotation-raw-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(svgPath, ENDPOINT_BOUND_SVG);
    fs.writeFileSync(
      modelPath,
      'components:\n  - id: source\nrelationships: []\nannotations:\n  - id: note\n    owner: { kind: component, id: source }\n    content: { type: text, text: hello }\n    placement: { region: inside, anchor: center, gap: regular, x: 10 }\n',
    );
    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(reports[0].checks.find((c) => c.id === 'ANNOTATION_OWNERSHIP_PLACEMENT')).toEqual(
      expect.objectContaining({
        status: 'FAIL',
        message: expect.stringMatching(/note.*raw coordinate/i),
      }),
    );
  });

  it('FAILs annotation ownership for an illegal relationship placement and gap', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-annotation-enum-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(svgPath, ENDPOINT_BOUND_SVG);
    fs.writeFileSync(
      modelPath,
      'components:\n  - id: source\n  - id: target\nrelationships:\n  - id: source-target\n    from: source\n    to: target\nannotations:\n  - id: note\n    owner: { kind: relationship, id: source-target }\n    content: { type: text, text: hello }\n    placement: { anchor: center, side: above, gap: 12 }\n',
    );
    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(reports[0].checks.find((c) => c.id === 'ANNOTATION_OWNERSHIP_PLACEMENT')).toEqual(
      expect.objectContaining({
        status: 'FAIL',
        message: expect.stringMatching(/note.*placement|gap/i),
      }),
    );
  });

  it('FAILs annotation ownership when a declared SVG annotation binding is missing', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-annotation-missing-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(svgPath, ENDPOINT_BOUND_SVG);
    fs.writeFileSync(
      modelPath,
      'components:\n  - id: source\nrelationships: []\nannotations:\n  - id: note\n    owner: { kind: component, id: source }\n    content: { type: text, text: hello }\n    placement: { region: inside, anchor: center, gap: regular }\n',
    );
    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(reports[0].checks.find((c) => c.id === 'ANNOTATION_OWNERSHIP_PLACEMENT')).toEqual(
      expect.objectContaining({
        status: 'FAIL',
        message: expect.stringMatching(/note.*missing SVG/i),
      }),
    );
  });

  it('FAILs an unknown SVG annotation and incomplete ordinal binding group', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-annotation-ordinal-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(
      svgPath,
      ENDPOINT_BOUND_SVG.replace(
        '</svg>',
        '<g data-annotation="extra"/><g data-annotation="note" data-annotation-owner-kind="component" data-annotation-owner-id="source"><text>Build</text></g></svg>',
      ),
    );
    fs.writeFileSync(
      modelPath,
      'components:\n  - id: source\nrelationships: []\nannotations:\n  - id: note\n    owner: { kind: component, id: source }\n    content: { type: ordinal-label, ordinal: 1, label: Build }\n    placement: { region: inside, anchor: center, gap: regular }\n',
    );
    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(reports[0].checks.find((c) => c.id === 'ANNOTATION_OWNERSHIP_PLACEMENT')).toEqual(
      expect.objectContaining({ status: 'FAIL', message: expect.stringMatching(/extra|ordinal/i) }),
    );
  });

  it.each([
    [
      'PASS',
      'above',
      'regular',
      '<rect data-annotation-bounds="true" x="20" y="44" width="20" height="20" fill="transparent"/><text x="24" y="58">Build</text>',
      'PASS',
    ],
    [
      'FAILs a wrong gap',
      'above',
      'regular',
      '<rect data-annotation-bounds="true" x="20" y="50" width="20" height="20" fill="transparent"/><text x="24" y="64">Build</text>',
      'FAIL',
    ],
    [
      'FAILs a wrong side',
      'below',
      'regular',
      '<rect data-annotation-bounds="true" x="20" y="44" width="20" height="20" fill="transparent"/><text x="24" y="58">Build</text>',
      'FAIL',
    ],
    [
      'FAILs a non-preferred resolved placement',
      'left',
      'regular',
      '<rect data-annotation-bounds="true" x="20" y="44" width="20" height="20" fill="transparent"/><text x="24" y="58">Build</text>',
      'FAIL',
    ],
    ['FAILs without bounds', 'above', 'regular', '<text x="24" y="58">Build</text>', 'FAIL'],
    [
      'FAILs descendants outside bounds',
      'above',
      'regular',
      '<rect data-annotation-bounds="true" x="20" y="44" width="20" height="20" fill="transparent"/><rect x="14" y="44" width="8" height="8"/><text x="24" y="58">Build</text>',
      'FAIL',
    ],
  ])('relationship middle placement %s', async (_name, side, gap, contents, expected) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-annotation-relationship-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    // The path length is 180 (20 right, 100 down, 60 right): its arc midpoint is
    // (30, 80), unlike its bbox midpoint (50, 60). This guards against bbox math.
    fs.writeFileSync(
      svgPath,
      `<svg><g data-relationship="source-target"><path d="M10 10 H30 V110 H90"/></g><g transform="translate(0 0)" data-annotation="note" data-annotation-owner-kind="relationship" data-annotation-owner-id="source-target" data-annotation-resolved-anchor="middle" data-annotation-resolved-side="${side}" data-annotation-resolved-gap="${gap}">${contents}</g></svg>`,
    );
    fs.writeFileSync(
      modelPath,
      'components: []\nrelationships:\n  - id: source-target\n    from: source\n    to: target\nannotations:\n  - id: note\n    owner: { kind: relationship, id: source-target }\n    content: { type: text, text: Build }\n    placement: { anchor: middle, side: above, gap: regular, fallbacks: [{ anchor: middle, side: left, gap: compact }] }\n',
    );
    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(reports[0].checks.find((c) => c.id === 'ANNOTATION_OWNERSHIP_PLACEMENT')).toEqual(
      expect.objectContaining({ status: expected }),
    );
  });

  it('FAILs explicit layout tracks when a declared member drifts beyond tolerance', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-track-drift-'));
    const svgPath = path.join(dir, 'final.svg');
    fs.writeFileSync(
      svgPath,
      ENDPOINT_BOUND_SVG.replace(
        '\n  <rect x="10"',
        '\n  <metadata data-layout-track-id="column" data-layout-track-axis="x" data-layout-track-center="35" data-layout-track-tolerance="1"/>\n  <rect x="10"',
      )
        .replace('data-component="source"', 'data-component="source" data-layout-track="column"')
        .replace('data-component="target"', 'data-component="target" data-layout-track="column"'),
    );
    const { reports } = await runJson([svgPath]);
    expect(reports[0].checks.find((c) => c.id === 'LAYOUT_TRACK_ALIGNMENT')).toEqual(
      expect.objectContaining({
        status: 'FAIL',
        message: expect.stringMatching(/column.*max deviation/i),
      }),
    );
  });

  it('FAILs connector clearance for an unrelated component eight units from a route', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-clearance-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(
      svgPath,
      ENDPOINT_BOUND_SVG.replace(
        '<g data-relationship',
        '<rect x="100" y="18" width="40" height="24" stroke="#000" data-component="blocker"/><g data-relationship',
      ),
    );
    fs.writeFileSync(
      modelPath,
      'components:\n  - id: source\n  - id: target\n  - id: blocker\nrelationships:\n  - id: source-target\n    from: source\n    to: target\n',
    );
    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(reports[0].checks.find((c) => c.id === 'CONNECTOR_COMPONENT_CLEARANCE')).toEqual(
      expect.objectContaining({
        status: 'FAIL',
        message: expect.stringMatching(/source-target.*8.*24/),
      }),
    );
  });

  // Removing the cross-layer registry entry would omit this check entirely;
  // no model must remain an explicit evidence gap rather than a silent PASS.
  it('reports midpoint preference NOT-CHECKABLE without --model', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-midpoint-no-model-'));
    const svgPath = path.join(dir, 'final.svg');
    fs.writeFileSync(svgPath, ENDPOINT_BOUND_SVG);

    const { reports } = await runJson([svgPath]);
    expect(
      reports[0].checks.find((c) => c.id === 'RELATIONSHIP_ENDPOINT_MIDPOINT_PREFERENCE'),
    ).toEqual(
      expect.objectContaining({
        status: 'NOT-CHECKABLE',
        message: expect.stringMatching(/needs --model/),
      }),
    );
  });

  it('PASSes RELATIONSHIP_ENDPOINT_MIDPOINT_PREFERENCE for a straight route whose endpoints are both face midpoints', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-midpoint-pass-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(svgPath, ENDPOINT_BOUND_SVG);
    fs.writeFileSync(
      modelPath,
      'components:\n  - id: source\n  - id: target\nrelationships:\n  - id: source-target\n    from: source\n    to: target\n',
    );
    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(
      reports[0].checks.find((c) => c.id === 'RELATIONSHIP_ENDPOINT_MIDPOINT_PREFERENCE'),
    ).toEqual(expect.objectContaining({ status: 'PASS' }));
  });

  it('resolves polygon component boundaries for relationship endpoint binding', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-polygon-boundary-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(
      svgPath,
      '<svg viewBox="0 0 240 100"><g data-component="source"><polygon points="10,30 50,30 60,70 20,70" fill="#fff" stroke="#000"/></g><rect x="180" y="30" width="50" height="40" fill="#fff" stroke="#000" data-component="target"/><g data-relationship="source-target"><path d="M55 50 H180" marker-end="url(#arrow)"/></g></svg>',
    );
    fs.writeFileSync(
      modelPath,
      'components:\n  - id: source\n  - id: target\nrelationships:\n  - id: source-target\n    from: source\n    to: target\n',
    );

    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(reports[0].checks.find((c) => c.id === 'RELATIONSHIP_ENDPOINT_BINDING')).toEqual(
      expect.objectContaining({ status: 'PASS' }),
    );
  });

  it('resolves a decision diamond cardinal vertex only through its declared connection port', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-diamond-port-'));
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(
      modelPath,
      'components:\n  - id: source\n  - id: target\nrelationships:\n  - id: source-target\n    from: source\n    to: target\n',
    );
    const diamond = (rightPort: string) =>
      `<svg viewBox="0 0 240 100"><g data-component="source"><polygon points="50,0 100,50 50,100 0,50" fill="#fff" stroke="#000"/><circle data-connection-port="top" cx="50" cy="0"/><circle data-connection-port="right" cx="${rightPort}" cy="50"/><circle data-connection-port="bottom" cx="50" cy="100"/><circle data-connection-port="left" cx="0" cy="50"/></g><rect x="180" y="30" width="50" height="40" fill="#fff" stroke="#000" data-component="target"/><g data-relationship="source-target"><path d="M100 50H180" marker-end="url(#arrow)"/></g></svg>`;

    const validPath = path.join(dir, 'valid.svg');
    fs.writeFileSync(validPath, diamond('100'));
    const valid = await runJson([validPath, '--model', modelPath]);
    expect(valid.reports[0].checks.find((c) => c.id === 'RELATIONSHIP_ENDPOINT_BINDING')).toEqual(
      expect.objectContaining({ status: 'PASS' }),
    );
    expect(
      valid.reports[0].checks.find((c) => c.id === 'RELATIONSHIP_ENDPOINT_MIDPOINT_PREFERENCE'),
    ).toEqual(expect.objectContaining({ status: 'PASS' }));

    const invalidPath = path.join(dir, 'invalid.svg');
    fs.writeFileSync(invalidPath, diamond('90'));
    const invalid = await runJson([invalidPath, '--model', modelPath]);
    expect(invalid.reports[0].checks.find((c) => c.id === 'RELATIONSHIP_ENDPOINT_BINDING')).toEqual(
      expect.objectContaining({ status: 'FAIL' }),
    );
  });

  it('reports midpoint preference NOT-CHECKABLE when a declared relationship has no SVG binding', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-midpoint-unbound-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(svgPath, ENDPOINT_BOUND_SVG.replace(/<g data-relationship[\s\S]*?<\/g>/, ''));
    fs.writeFileSync(
      modelPath,
      'components:\n  - id: source\n  - id: target\nrelationships:\n  - id: source-target\n    from: source\n    to: target\n',
    );

    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(
      reports[0].checks.find((c) => c.id === 'RELATIONSHIP_ENDPOINT_MIDPOINT_PREFERENCE'),
    ).toEqual(
      expect.objectContaining({
        status: 'NOT-CHECKABLE',
        message: expect.stringMatching(/need finite/),
      }),
    );
  });

  it('reports midpoint preference NOT-CHECKABLE for an unsupported connector path command', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-midpoint-unsupported-route-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(
      svgPath,
      ENDPOINT_BOUND_SVG.replace('M60 50 H180', 'M60 40 C100 20 140 60 180 40'),
    );
    fs.writeFileSync(
      modelPath,
      'components:\n  - id: source\n  - id: target\nrelationships:\n  - id: source-target\n    from: source\n    to: target\n',
    );

    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(
      reports[0].checks.find((c) => c.id === 'RELATIONSHIP_ENDPOINT_MIDPOINT_PREFERENCE'),
    ).toEqual(
      expect.objectContaining({
        status: 'NOT-CHECKABLE',
        message: expect.stringMatching(/need finite/),
      }),
    );
  });

  // Removing ancestor-transform application from either boundaries or routes
  // turns this otherwise decisive direct witness into NOT-CHECKABLE.
  it('keeps midpoint preference checkable under a shared component and connector transform', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-midpoint-transform-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(
      svgPath,
      ENDPOINT_BOUND_SVG.replace('<rect', '<g transform="translate(100 20)"><rect')
        .replace('</svg>', '</g></svg>')
        .replace('M60 50 H180', 'M60 40 H180'),
    );
    fs.writeFileSync(
      modelPath,
      'components:\n  - id: source\n  - id: target\nrelationships:\n  - id: source-target\n    from: source\n    to: target\n',
    );

    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(
      reports[0].checks.find((c) => c.id === 'RELATIONSHIP_ENDPOINT_MIDPOINT_PREFERENCE'),
    ).toEqual(
      expect.objectContaining({
        status: 'FAIL',
        message: expect.stringMatching(/candidate=direct/),
      }),
    );
  });

  it('FAILs RELATIONSHIP_ENDPOINT_MIDPOINT_PREFERENCE with a witness when paired face midpoints preserve a straight route', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-midpoint-witness-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(svgPath, ENDPOINT_BOUND_SVG.replace('M60 50 H180', 'M60 40 H180'));
    fs.writeFileSync(
      modelPath,
      'components:\n  - id: source\n  - id: target\nrelationships:\n  - id: source-target\n    from: source\n    to: target\n',
    );
    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(
      reports[0].checks.find((c) => c.id === 'RELATIONSHIP_ENDPOINT_MIDPOINT_PREFERENCE'),
    ).toEqual(
      expect.objectContaining({
        status: 'FAIL',
        message: expect.stringMatching(/source-target.*current=.*midpoint=.*candidate=/),
      }),
    );
  });

  it('PASSes midpoint preference when its source anchor is explicitly locked', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-midpoint-source-lock-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(
      svgPath,
      ENDPOINT_BOUND_SVG.replace('M60 50 H180', 'M60 40 H180').replace(
        'data-relationship="source-target"',
        'data-relationship="source-target" data-lock-source-anchor="true"',
      ),
    );
    fs.writeFileSync(
      modelPath,
      'components:\n  - id: source\n  - id: target\nrelationships:\n  - id: source-target\n    from: source\n    to: target\n',
    );

    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(
      reports[0].checks.find((c) => c.id === 'RELATIONSHIP_ENDPOINT_MIDPOINT_PREFERENCE'),
    ).toEqual(expect.objectContaining({ status: 'PASS' }));
  });

  it('PASSes midpoint preference when its direct midpoint candidate intersects a declared exclusion', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-midpoint-exclusion-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(
      svgPath,
      ENDPOINT_BOUND_SVG.replace('M60 50 H180', 'M60 40 H180').replace(
        '<g data-relationship="source-target">',
        '<g data-relationship="source-target"><rect x="100" y="45" width="40" height="10" data-routing-exclusion="true"/>',
      ),
    );
    fs.writeFileSync(
      modelPath,
      'components:\n  - id: source\n  - id: target\nrelationships:\n  - id: source-target\n    from: source\n    to: target\n',
    );

    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(
      reports[0].checks.find((c) => c.id === 'RELATIONSHIP_ENDPOINT_MIDPOINT_PREFERENCE'),
    ).toEqual(expect.objectContaining({ status: 'PASS' }));
  });

  it('does not FAIL midpoint preference when changing to midpoints would add bends', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-midpoint-bends-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(
      svgPath,
      ENDPOINT_BOUND_SVG.replace('M60 50 H180', 'M60 40 H180').replace(
        'y="30" width="50" height="40" stroke="#000" data-component="target"',
        'y="20" width="50" height="40" stroke="#000" data-component="target"',
      ),
    );
    fs.writeFileSync(
      modelPath,
      'components:\n  - id: source\n  - id: target\nrelationships:\n  - id: source-target\n    from: source\n    to: target\n',
    );
    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(
      reports[0].checks.find((c) => c.id === 'RELATIONSHIP_ENDPOINT_MIDPOINT_PREFERENCE')?.status,
    ).not.toBe('FAIL');
  });

  it('PASSes midpoint preference when a top-to-bottom midpoint route would add bends', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-midpoint-vertical-bends-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(
      svgPath,
      ENDPOINT_BOUND_SVG.replace(
        '<rect x="10" y="30" width="50" height="40"',
        '<rect x="10" y="30" width="100" height="40"',
      )
        .replace(
          '<rect x="180" y="30" width="50" height="40"',
          '<rect x="30" y="100" width="100" height="40"',
        )
        .replace('M60 50 H180', 'M80 70 V100'),
    );
    fs.writeFileSync(
      modelPath,
      'components:\n  - id: source\n  - id: target\nrelationships:\n  - id: source-target\n    from: source\n    to: target\n',
    );

    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(
      reports[0].checks.find((c) => c.id === 'RELATIONSHIP_ENDPOINT_MIDPOINT_PREFERENCE'),
    ).toEqual(expect.objectContaining({ status: 'PASS' }));
  });

  it('FAILs midpoint preference for a direct top-to-bottom midpoint candidate', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-midpoint-vertical-direct-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(
      svgPath,
      ENDPOINT_BOUND_SVG.replace(
        '<rect x="180" y="30" width="50" height="40"',
        '<rect x="10" y="100" width="50" height="40"',
      ).replace('M60 50 H180', 'M45 70 V100'),
    );
    fs.writeFileSync(
      modelPath,
      'components:\n  - id: source\n  - id: target\nrelationships:\n  - id: source-target\n    from: source\n    to: target\n',
    );

    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(
      reports[0].checks.find((c) => c.id === 'RELATIONSHIP_ENDPOINT_MIDPOINT_PREFERENCE'),
    ).toEqual(
      expect.objectContaining({
        status: 'FAIL',
        message: expect.stringMatching(/candidate=direct/),
      }),
    );
  });

  it('PASSes midpoint preference when moving one endpoint to its midpoint equally worsens the other', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-midpoint-tradeoff-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(
      svgPath,
      ENDPOINT_BOUND_SVG.replace('M60 50 H180', 'M60 40 H180').replace(
        'y="30" width="50" height="40" stroke="#000" data-component="target"',
        'y="20" width="50" height="40" stroke="#000" data-component="target"',
      ),
    );
    fs.writeFileSync(
      modelPath,
      'components:\n  - id: source\n  - id: target\nrelationships:\n  - id: source-target\n    from: source\n    to: target\n',
    );

    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(
      reports[0].checks.find((c) => c.id === 'RELATIONSHIP_ENDPOINT_MIDPOINT_PREFERENCE'),
    ).toEqual(expect.objectContaining({ status: 'PASS' }));
  });

  it('does not FAIL midpoint preference when the equal-bend midpoint candidate crosses an unrelated component', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-midpoint-obstacle-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(
      svgPath,
      ENDPOINT_BOUND_SVG.replace(
        '<g data-relationship',
        '<rect x="90" y="30" width="50" height="40" stroke="#000" data-component="blocker"/>\n  <g data-relationship',
      ).replace('M60 50 H180', 'M60 40 H180'),
    );
    fs.writeFileSync(
      modelPath,
      'components:\n  - id: source\n  - id: target\n  - id: blocker\nrelationships:\n  - id: source-target\n    from: source\n    to: target\n',
    );
    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(
      reports[0].checks.find((c) => c.id === 'RELATIONSHIP_ENDPOINT_MIDPOINT_PREFERENCE'),
    ).toEqual(expect.objectContaining({ status: 'PASS' }));
  });

  it('FAILs midpoint preference with a one-bend midpoint L witness', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-midpoint-l-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(
      svgPath,
      ENDPOINT_BOUND_SVG.replace('M60 50 H180', 'M60 40 H120 V80 H205').replace(
        'y="30" width="50" height="40" stroke="#000" data-component="target"',
        'y="80" width="50" height="40" stroke="#000" data-component="target"',
      ),
    );
    fs.writeFileSync(
      modelPath,
      'components:\n  - id: source\n  - id: target\nrelationships:\n  - id: source-target\n    from: source\n    to: target\n',
    );
    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(
      reports[0].checks.find((c) => c.id === 'RELATIONSHIP_ENDPOINT_MIDPOINT_PREFERENCE'),
    ).toEqual(
      expect.objectContaining({
        status: 'FAIL',
        message: expect.stringMatching(/candidate=one-bend/),
      }),
    );
  });

  it('FAILs midpoint preference for a top-to-side one-bend midpoint candidate', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-midpoint-top-side-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(
      svgPath,
      ENDPOINT_BOUND_SVG.replace('M60 50 H180', 'M45 30 V100 H180').replace(
        'y="30" width="50" height="40" stroke="#000" data-component="target"',
        'y="80" width="50" height="40" stroke="#000" data-component="target"',
      ),
    );
    fs.writeFileSync(
      modelPath,
      'components:\n  - id: source\n  - id: target\nrelationships:\n  - id: source-target\n    from: source\n    to: target\n',
    );

    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(
      reports[0].checks.find((c) => c.id === 'RELATIONSHIP_ENDPOINT_MIDPOINT_PREFERENCE'),
    ).toEqual(
      expect.objectContaining({
        status: 'FAIL',
        message: expect.stringMatching(/candidate=one-bend/),
      }),
    );
  });

  // Dropping Q commands from endpoint reconstruction makes this route
  // NOT-CHECKABLE rather than finding its one-bend witness.
  it('finds a midpoint witness through an r=5 rounded connector route', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-midpoint-rounded-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(
      svgPath,
      ENDPOINT_BOUND_SVG.replace(
        'M60 50 H180',
        'M60 40 H115 Q120 40 120 45 V70 H200 Q205 70 205 75 V80',
      ).replace(
        'y="30" width="50" height="40" stroke="#000" data-component="target"',
        'y="80" width="50" height="40" stroke="#000" data-component="target"',
      ),
    );
    fs.writeFileSync(
      modelPath,
      'components:\n  - id: source\n  - id: target\nrelationships:\n  - id: source-target\n    from: source\n    to: target\n',
    );

    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(
      reports[0].checks.find((c) => c.id === 'RELATIONSHIP_ENDPOINT_MIDPOINT_PREFERENCE'),
    ).toEqual(
      expect.objectContaining({
        status: 'FAIL',
        message: expect.stringMatching(/candidate=one-bend/),
      }),
    );
  });

  it('FAILs midpoint preference with a two-bend midpoint witness when bend count ties', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-midpoint-two-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(
      svgPath,
      ENDPOINT_BOUND_SVG.replace('M60 50 H180', 'M60 40 H120 V100 H180').replace(
        'y="30" width="50" height="40" stroke="#000" data-component="target"',
        'y="80" width="50" height="40" stroke="#000" data-component="target"',
      ),
    );
    fs.writeFileSync(
      modelPath,
      'components:\n  - id: source\n  - id: target\nrelationships:\n  - id: source-target\n    from: source\n    to: target\n',
    );
    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(
      reports[0].checks.find((c) => c.id === 'RELATIONSHIP_ENDPOINT_MIDPOINT_PREFERENCE'),
    ).toEqual(
      expect.objectContaining({
        status: 'FAIL',
        message: expect.stringMatching(/candidate=two-bend/),
      }),
    );
  });

  it('does not FAIL when a midpoint candidate crosses an unrelated relationship', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-midpoint-crossing-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(
      svgPath,
      ENDPOINT_BOUND_SVG.replace('M60 50 H180', 'M60 40 H180').replace(
        '</svg>',
        '<rect x="110" y="0" width="20" height="10" stroke="#000" data-component="other-source"/><rect x="110" y="90" width="20" height="10" stroke="#000" data-component="other-target"/><g data-relationship="other"><path d="M120 10 V90"/></g></svg>',
      ),
    );
    fs.writeFileSync(
      modelPath,
      'components:\n  - id: source\n  - id: target\n  - id: other-source\n  - id: other-target\nrelationships:\n  - id: source-target\n    from: source\n    to: target\n  - id: other\n    from: other-source\n    to: other-target\n',
    );
    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(
      reports[0].checks.find((c) => c.id === 'RELATIONSHIP_ENDPOINT_MIDPOINT_PREFERENCE')?.status,
    ).toBe('PASS');
  });

  // Removing the shared-endpoint allowance would incorrectly suppress this
  // otherwise decisive source-target witness.
  it('does not treat a fan-in route sharing the target as a midpoint-candidate blocker', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-midpoint-fanin-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(
      svgPath,
      ENDPOINT_BOUND_SVG.replace('M60 50 H180', 'M60 40 H180').replace(
        '</svg>',
        '<rect x="110" y="0" width="20" height="10" stroke="#000" data-component="other-source"/><g data-relationship="other-target"><path d="M120 10 V60 H205 V30"/></g></svg>',
      ),
    );
    fs.writeFileSync(
      modelPath,
      'components:\n  - id: source\n  - id: target\n  - id: other-source\nrelationships:\n  - id: source-target\n    from: source\n    to: target\n  - id: other-target\n    from: other-source\n    to: target\n',
    );

    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(
      reports[0].checks.find((c) => c.id === 'RELATIONSHIP_ENDPOINT_MIDPOINT_PREFERENCE'),
    ).toEqual(
      expect.objectContaining({
        status: 'FAIL',
        message: expect.stringMatching(/source-target.*candidate=direct/),
      }),
    );
  });

  // Treating collinear overlap as an intersection would incorrectly suppress
  // this otherwise decisive source-target witness.
  it('does not treat a collinear shared trunk as a midpoint-candidate blocker', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-midpoint-shared-trunk-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(
      svgPath,
      ENDPOINT_BOUND_SVG.replace('M60 50 H180', 'M60 40 H180').replace(
        '</svg>',
        '<g data-relationship="other"><path d="M60 50 H180"/></g></svg>',
      ),
    );
    fs.writeFileSync(
      modelPath,
      'components:\n  - id: source\n  - id: target\nrelationships:\n  - id: source-target\n    from: source\n    to: target\n  - id: other\n    from: source\n    to: target\n',
    );

    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(
      reports[0].checks.find((c) => c.id === 'RELATIONSHIP_ENDPOINT_MIDPOINT_PREFERENCE'),
    ).toEqual(
      expect.objectContaining({
        status: 'FAIL',
        message: expect.stringMatching(/source-target.*candidate=direct/),
      }),
    );
  });

  it.each([
    [
      'a detached source',
      ENDPOINT_BOUND_SVG.replace('M60 50 H180', 'M80 50 H180'),
      'SOURCE_ENDPOINT_DETACHED',
    ],
    [
      'a detached target',
      ENDPOINT_BOUND_SVG.replace('M60 50 H180', 'M60 50 H160'),
      'TARGET_ENDPOINT_DETACHED',
    ],
    [
      'a source inside its component',
      ENDPOINT_BOUND_SVG.replace('M60 50 H180', 'M40 50 H180'),
      'SOURCE_ENDPOINT_INSIDE_COMPONENT',
    ],
    [
      'a target inside its component',
      ENDPOINT_BOUND_SVG.replace('M60 50 H180', 'M60 50 H200'),
      'TARGET_ENDPOINT_INSIDE_COMPONENT',
    ],
    [
      'an endpoint on a wrong component',
      ENDPOINT_BOUND_SVG.replace('M60 50 H180', 'M60 50 H130').replace(
        '<g data-relationship',
        '<rect x="130" y="30" width="30" height="40" stroke="#000" data-component="wrong"/>\n  <g data-relationship',
      ),
      'TARGET_ENDPOINT_WRONG_COMPONENT',
    ],
    [
      'a non-perpendicular source leg',
      ENDPOINT_BOUND_SVG.replace('M60 50 H180', 'M60 50 L180 60'),
      'SOURCE_SEGMENT_NOT_PERPENDICULAR',
    ],
    [
      'a missing rendered relationship binding',
      ENDPOINT_BOUND_SVG.replace('data-relationship="source-target"', 'data-relationship="other"'),
      'UNBOUND_RENDERED_RELATIONSHIP',
    ],
  ])('FAILs RELATIONSHIP_ENDPOINT_BINDING for %s', async (_name, svg, expected) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-endpoint-fail-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(svgPath, svg);
    fs.writeFileSync(
      modelPath,
      'components:\n  - id: source\n  - id: target\nrelationships:\n  - id: source-target\n    from: source\n    to: target\n',
    );
    const { reports } = await runJson([svgPath, '--model', modelPath]);
    const check = reports[0].checks.find((c) => c.id === 'RELATIONSHIP_ENDPOINT_BINDING');
    expect(check?.status).toBe('FAIL');
    expect(check?.message).toContain(expected);
  });

  it('FAILs RELATIONSHIP_ENDPOINT_BINDING when a model relationship names an absent component, while plain SVG mode stays NOT-CHECKABLE', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-endpoint-model-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(svgPath, ENDPOINT_BOUND_SVG);
    fs.writeFileSync(
      modelPath,
      'components:\n  - id: source\nrelationships:\n  - id: source-target\n    from: source\n    to: missing\n',
    );
    const withModel = await runJson([svgPath, '--model', modelPath]);
    expect(
      withModel.reports[0].checks.find((c) => c.id === 'RELATIONSHIP_ENDPOINT_BINDING'),
    ).toEqual(
      expect.objectContaining({
        status: 'FAIL',
        message: expect.stringMatching(/MODEL_ENDPOINT_UNRESOLVABLE/),
      }),
    );
    const plain = await runJson([svgPath]);
    expect(plain.reports[0].checks.find((c) => c.id === 'RELATIONSHIP_ENDPOINT_BINDING')).toEqual(
      expect.objectContaining({ status: 'NOT-CHECKABLE' }),
    );
  });

  it('PASSes transformed component and relationship geometry', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-endpoint-transform-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    fs.writeFileSync(
      svgPath,
      ENDPOINT_BOUND_SVG.replace('<rect x="10"', '<g transform="translate(20 10)"><rect x="10"')
        .replace('data-component="source"/>', 'data-component="source"/></g>')
        .replace('<rect x="180"', '<g transform="translate(20 10)"><rect x="180"')
        .replace('data-component="target"/>', 'data-component="target"/></g>')
        .replace('M60 50 H180', 'M80 60 H200'),
    );
    fs.writeFileSync(
      modelPath,
      'components:\n  - id: source\n  - id: target\nrelationships:\n  - id: source-target\n    from: source\n    to: target\n',
    );
    const { reports } = await runJson([svgPath, '--model', modelPath]);
    expect(reports[0].checks.find((c) => c.id === 'RELATIONSHIP_ENDPOINT_BINDING')).toEqual(
      expect.objectContaining({ status: 'PASS' }),
    );
  });

  it("exits 1 and names DIRECTION_GEOMETRY_CONFLICT when edges run opposite view.yaml's flow.direction", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-direction-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    const viewPath = path.join(dir, 'view.yaml');
    const layoutPath = path.join(dir, 'layout.json');
    fs.writeFileSync(svgPath, MINIMAL_SVG);
    fs.writeFileSync(
      modelPath,
      [
        'components:',
        '  - id: a',
        '  - id: b',
        '  - id: c',
        'relationships:',
        '  - id: r1',
        '    from: a',
        '    to: b',
        '  - id: r2',
        '    from: b',
        '    to: c',
        '',
      ].join('\n'),
    );
    // flow.direction: up means arrows should point toward SMALLER y; every
    // node here sits BELOW the one before it, so both edges' net
    // displacement is the opposite of "up" (0/2 compliant, well under the
    // 60% threshold).
    fs.writeFileSync(viewPath, 'flow:\n  direction: up\n');
    fs.writeFileSync(
      layoutPath,
      JSON.stringify({
        version: '0.1',
        canvas: { width: 300, height: 300 },
        nodes: [
          { id: 'a', x: 0, y: 0, width: 10, height: 10, parentId: null },
          { id: 'b', x: 0, y: 100, width: 10, height: 10, parentId: null },
          { id: 'c', x: 0, y: 200, width: 10, height: 10, parentId: null },
        ],
        edges: [],
      }),
    );

    const { result, reports } = await runJson([
      svgPath,
      '--model',
      modelPath,
      '--view',
      viewPath,
      '--layout',
      layoutPath,
    ]);
    expect(result.exitCode).toBe(1);
    const check = reports[0].checks.find((c) => c.id === 'DIRECTION_GEOMETRY_CONFLICT');
    expect(check?.status).toBe('FAIL');
    expect(check?.message).toMatch(/DIRECTION_GEOMETRY_CONFLICT/);
  });

  it("exits 1 and names CENSUS_MISMATCH when census.yaml's record count disagrees with its source", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-census-'));
    const svgPath = path.join(dir, 'final.svg');
    const censusPath = path.join(dir, 'census.yaml');
    const sourcePath = path.join(dir, 'source.xml');
    fs.writeFileSync(svgPath, MINIMAL_SVG);
    // source.xml has 2 vertices; census.yaml only accounts for 1 record.
    fs.writeFileSync(
      sourcePath,
      '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>' +
        '<mxCell id="2" vertex="1" parent="1"/><mxCell id="3" vertex="1" parent="1"/>' +
        '</root></mxGraphModel>',
    );
    fs.writeFileSync(
      censusPath,
      [
        'source: source.xml',
        'records:',
        '  - source_id: "2"',
        '    kind: vertex',
        '    label: null',
        '    primary_bucket: component',
        '    target_ids: [a]',
        '',
      ].join('\n'),
    );

    const { result, reports } = await runJson([svgPath, '--census', censusPath]);
    expect(result.exitCode).toBe(1);
    const check = reports[0].checks.find((c) => c.id === 'CENSUS_MISMATCH');
    expect(check?.status).toBe('FAIL');
    expect(check?.message).toMatch(/CENSUS_MISMATCH/);
  });
});

// ---------------------------------------------------------------------------
// Hardening: one synthetic fixture per new failure mode found by adversarial
// review (view typo, census duplicate-id, incomplete layout, --full with
// missing input), plus two closely-related fixtures (ATTACHMENT_NOT_RENDERED,
// duplicate layout node ids) covering the rest of what VIEW_REF_UNRESOLVED
// and the hardened DIRECTION_GEOMETRY_CONFLICT are now responsible for.
// ---------------------------------------------------------------------------

describe('tools/rules-lint.mjs hardening (adversarial-review fixes)', () => {
  it("exits 1 and names VIEW_REF_UNRESOLVED for a typo'd view.yaml components key (reviewer repro)", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-view-typo-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    const viewPath = path.join(dir, 'view.yaml');
    fs.writeFileSync(svgPath, MINIMAL_SVG);
    fs.writeFileSync(modelPath, 'components:\n  - id: user\nrelationships: []\n');
    // "components.typo" does not resolve to a model.yaml component id --
    // before this fix, nothing in rules-lint.mjs ever read view.yaml's
    // components/relationships KEYS, only the icon ids inside their
    // attachment lists, so this typo passed silently.
    fs.writeFileSync(
      viewPath,
      'components:\n  components.typo:\n    - icon: actor.user\n      anchor: top-center\n',
    );

    const { result, reports } = await runJson([svgPath, '--model', modelPath, '--view', viewPath]);
    expect(result.exitCode).toBe(1);
    const check = reports[0].checks.find((c) => c.id === 'VIEW_REF_UNRESOLVED');
    expect(check?.status).toBe('FAIL');
    expect(check?.message).toMatch(/VIEW_REF_UNRESOLVED/);
    expect(check?.message).toMatch(/components\.typo/);
  });

  it('exits 1 and names ATTACHMENT_NOT_RENDERED when a declared icon attachment has no matching rendered <use>', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-attachment-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    const viewPath = path.join(dir, 'view.yaml');
    // The rect is tagged data-component="widget" (so the ref half of
    // VIEW_REF_UNRESOLVED and MISSING_COMPONENT both resolve cleanly) but
    // no <use> for its declared icon is drawn anywhere in its element group.
    fs.writeFileSync(
      svgPath,
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">\n' +
        '<rect x="0" y="0" width="40" height="20" data-component="widget"/>\n' +
        '<text x="5" y="10">Widget</text>\n' +
        '</svg>\n',
    );
    fs.writeFileSync(modelPath, 'components:\n  - id: widget\nrelationships: []\n');
    fs.writeFileSync(
      viewPath,
      'components:\n  widget:\n    - icon: aws.ec2-instance\n      anchor: top-center\n',
    );

    const { result, reports } = await runJson([svgPath, '--model', modelPath, '--view', viewPath]);
    expect(result.exitCode).toBe(1);
    const check = reports[0].checks.find((c) => c.id === 'VIEW_REF_UNRESOLVED');
    expect(check?.status).toBe('FAIL');
    expect(check?.message).toMatch(/ATTACHMENT_NOT_RENDERED/);
  });

  it('exits 1 and names CENSUS_MISMATCH when every census record shares one duplicated source_id (reviewer repro: 51 records at source_id=2)', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-census-dup-'));
    const svgPath = path.join(dir, 'final.svg');
    const censusPath = path.join(dir, 'census.yaml');
    const sourcePath = path.join(dir, 'source.xml');
    fs.writeFileSync(svgPath, MINIMAL_SVG);
    // 3 source elements (2 vertices + 1 edge); census.yaml has exactly 3
    // records too (so the OLD bare-count check would have passed) but all 3
    // collapse onto source_id "2" -- 2 duplicates, and elements "3"/"4" get
    // no record at all.
    fs.writeFileSync(
      sourcePath,
      '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>' +
        '<mxCell id="2" vertex="1" parent="1"/><mxCell id="3" vertex="1" parent="1"/>' +
        '<mxCell id="4" edge="1" source="2" target="3" parent="1"/>' +
        '</root></mxGraphModel>',
    );
    fs.writeFileSync(
      censusPath,
      [
        'source: source.xml',
        'records:',
        '  - source_id: "2"',
        '    kind: vertex',
        '    label: null',
        '    primary_bucket: drop',
        '    target_ids: []',
        '    reason: "dup 1"',
        '  - source_id: "2"',
        '    kind: vertex',
        '    label: null',
        '    primary_bucket: drop',
        '    target_ids: []',
        '    reason: "dup 2"',
        '  - source_id: "2"',
        '    kind: vertex',
        '    label: null',
        '    primary_bucket: drop',
        '    target_ids: []',
        '    reason: "dup 3"',
        '',
      ].join('\n'),
    );

    const { result, reports } = await runJson([svgPath, '--census', censusPath]);
    expect(result.exitCode).toBe(1);
    const check = reports[0].checks.find((c) => c.id === 'CENSUS_MISMATCH');
    expect(check?.status).toBe('FAIL');
    expect(check?.message).toMatch(/CENSUS_MISMATCH/);
    expect(check?.message).toMatch(/duplicate/);
  });

  it('exits 1 and names LAYOUT_INCOMPLETE when layout.json is missing nodes for most relationship endpoints (reviewer repro: 2-node layout scored 1/1=100%)', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-layout-incomplete-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    const viewPath = path.join(dir, 'view.yaml');
    const layoutPath = path.join(dir, 'layout.json');
    fs.writeFileSync(svgPath, MINIMAL_SVG);
    fs.writeFileSync(
      modelPath,
      [
        'components:',
        '  - id: a',
        '  - id: b',
        '  - id: c',
        'relationships:',
        '  - id: r1',
        '    from: a',
        '    to: b',
        '  - id: r2',
        '    from: b',
        '    to: c',
        '',
      ].join('\n'),
    );
    fs.writeFileSync(viewPath, 'flow:\n  direction: up\n');
    // layout.json only places 2 of the 3 model components -- r1's endpoints
    // both resolve (a, b) but r2's target "c" does not. The OLD code
    // silently dropped r2 from the denominator and scored 1/1 = 100% PASS
    // on the one relationship it happened to cover.
    fs.writeFileSync(
      layoutPath,
      JSON.stringify({
        version: '0.1',
        canvas: { width: 300, height: 300 },
        nodes: [
          { id: 'a', x: 0, y: 100, width: 10, height: 10, parentId: null },
          { id: 'b', x: 0, y: 0, width: 10, height: 10, parentId: null },
        ],
        edges: [],
      }),
    );

    const { result, reports } = await runJson([
      svgPath,
      '--model',
      modelPath,
      '--view',
      viewPath,
      '--layout',
      layoutPath,
    ]);
    expect(result.exitCode).toBe(1);
    const check = reports[0].checks.find((c) => c.id === 'DIRECTION_GEOMETRY_CONFLICT');
    expect(check?.status).toBe('FAIL');
    expect(check?.message).toMatch(/LAYOUT_INCOMPLETE/);
  });

  it('exits 1 and names LAYOUT_INCOMPLETE for duplicate layout.json node ids', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-layout-dup-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    const viewPath = path.join(dir, 'view.yaml');
    const layoutPath = path.join(dir, 'layout.json');
    fs.writeFileSync(svgPath, MINIMAL_SVG);
    fs.writeFileSync(
      modelPath,
      [
        'components:',
        '  - id: a',
        '  - id: b',
        'relationships:',
        '  - id: r1',
        '    from: a',
        '    to: b',
        '',
      ].join('\n'),
    );
    fs.writeFileSync(viewPath, 'flow:\n  direction: up\n');
    fs.writeFileSync(
      layoutPath,
      JSON.stringify({
        version: '0.1',
        canvas: { width: 300, height: 300 },
        nodes: [
          { id: 'a', x: 0, y: 100, width: 10, height: 10, parentId: null },
          { id: 'a', x: 50, y: 100, width: 10, height: 10, parentId: null },
          { id: 'b', x: 0, y: 0, width: 10, height: 10, parentId: null },
        ],
        edges: [],
      }),
    );

    const { result, reports } = await runJson([
      svgPath,
      '--model',
      modelPath,
      '--view',
      viewPath,
      '--layout',
      layoutPath,
    ]);
    expect(result.exitCode).toBe(1);
    const check = reports[0].checks.find((c) => c.id === 'DIRECTION_GEOMETRY_CONFLICT');
    expect(check?.status).toBe('FAIL');
    expect(check?.message).toMatch(/LAYOUT_INCOMPLETE/);
    expect(check?.message).toMatch(/duplicate/);
  });

  it('exits 1 and names FULL_GATE_INCOMPLETE when --full is missing a required input', async () => {
    const example1 = path.join(showcaseDir, '1-cloud-web-app');
    const { result, reports } = await runJson([
      path.join(example1, 'final.svg'),
      '--full',
      '--model',
      path.join(example1, 'model.yaml'),
      '--view',
      path.join(example1, 'view.yaml'),
      // --census and --layout deliberately omitted.
    ]);
    expect(result.exitCode).toBe(1);
    const check = reports[0].checks.find((c) => c.id === 'FULL_GATE');
    expect(check?.status).toBe('FAIL');
    expect(check?.message).toMatch(/FULL_GATE_INCOMPLETE/);
    expect(check?.message).toMatch(/--census/);
    expect(check?.message).toMatch(/--layout/);
  });

  it('exits 1 and promotes a NOT-CHECKABLE cross-layer check to FAIL under --full (flow.direction: mixed)', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-full-not-checkable-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    const viewPath = path.join(dir, 'view.yaml');
    const censusPath = path.join(dir, 'census.yaml');
    const sourcePath = path.join(dir, 'source.xml');
    const layoutPath = path.join(dir, 'layout.json');
    fs.writeFileSync(svgPath, MINIMAL_SVG);
    fs.writeFileSync(modelPath, 'components:\n  - id: a\n  - id: b\nrelationships: []\n');
    // "mixed" normally just skips DIRECTION_GEOMETRY_CONFLICT (NOT-CHECKABLE)
    // -- under --full that must become a blocking FAIL instead.
    fs.writeFileSync(viewPath, 'flow:\n  direction: mixed\n');
    fs.writeFileSync(
      sourcePath,
      '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>' +
        '<mxCell id="2" vertex="1" parent="1"/></root></mxGraphModel>',
    );
    fs.writeFileSync(
      censusPath,
      [
        'source: source.xml',
        'records:',
        '  - source_id: "2"',
        '    kind: vertex',
        '    label: null',
        '    primary_bucket: drop',
        '    target_ids: []',
        '    reason: "n/a"',
        '',
      ].join('\n'),
    );
    fs.writeFileSync(
      layoutPath,
      JSON.stringify({
        version: '0.1',
        canvas: { width: 100, height: 100 },
        nodes: [
          { id: 'a', x: 0, y: 0, width: 10, height: 10, parentId: null },
          { id: 'b', x: 0, y: 50, width: 10, height: 10, parentId: null },
        ],
        edges: [],
      }),
    );

    const { result, reports } = await runJson([
      svgPath,
      '--full',
      '--model',
      modelPath,
      '--view',
      viewPath,
      '--census',
      censusPath,
      '--layout',
      layoutPath,
    ]);
    expect(result.exitCode).toBe(1);
    const check = reports[0].checks.find((c) => c.id === 'DIRECTION_GEOMETRY_CONFLICT');
    expect(check?.status).toBe('FAIL');
    expect(check?.message).toMatch(/FULL_GATE_NOT_CHECKABLE/);
  });

  it('promotes unsupported midpoint-route evidence to FULL_GATE_NOT_CHECKABLE under --full', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-full-midpoint-not-checkable-'));
    const svgPath = path.join(dir, 'final.svg');
    const modelPath = path.join(dir, 'model.yaml');
    const viewPath = path.join(dir, 'view.yaml');
    const censusPath = path.join(dir, 'census.yaml');
    const sourcePath = path.join(dir, 'source.xml');
    const layoutPath = path.join(dir, 'layout.json');
    fs.writeFileSync(
      svgPath,
      ENDPOINT_BOUND_SVG.replace('M60 50 H180', 'M60 40 C100 20 140 60 180 40'),
    );
    fs.writeFileSync(
      modelPath,
      'components:\n  - id: source\n  - id: target\nrelationships:\n  - id: source-target\n    from: source\n    to: target\n',
    );
    fs.writeFileSync(viewPath, 'flow:\n  direction: right\n');
    fs.writeFileSync(
      sourcePath,
      '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>' +
        '<mxCell id="2" vertex="1" parent="1"/></root></mxGraphModel>',
    );
    fs.writeFileSync(
      censusPath,
      [
        'source: source.xml',
        'records:',
        '  - source_id: "2"',
        '    kind: vertex',
        '    label: null',
        '    primary_bucket: drop',
        '    target_ids: []',
        '    reason: "n/a"',
        '',
      ].join('\n'),
    );
    fs.writeFileSync(
      layoutPath,
      JSON.stringify({
        version: '0.1',
        canvas: { width: 240, height: 100 },
        nodes: [
          { id: 'source', x: 10, y: 30, width: 50, height: 40, parentId: null },
          { id: 'target', x: 180, y: 30, width: 50, height: 40, parentId: null },
        ],
        edges: [],
      }),
    );

    const { result, reports } = await runJson([
      svgPath,
      '--full',
      '--model',
      modelPath,
      '--view',
      viewPath,
      '--census',
      censusPath,
      '--layout',
      layoutPath,
    ]);
    expect(result.exitCode).toBe(1);
    const check = reports[0].checks.find(
      (c) => c.id === 'RELATIONSHIP_ENDPOINT_MIDPOINT_PREFERENCE',
    );
    expect(check?.status).toBe('FAIL');
    expect(check?.message).toMatch(/FULL_GATE_NOT_CHECKABLE/);
  });

  // RELATIONSHIP_ATTACHMENT_NOT_RENDERED: mutate a COPY of the real example-1
  // final.svg (not a synthetic minimal fixture) so these two adversarial
  // cases exercise the actual data-relationship binding final.svg now
  // carries for user-cdn/user-web-elb, against the example's own real
  // model.yaml/view.yaml/census.yaml/layout.json.
  const example1Dir = path.join(showcaseDir, '1-cloud-web-app');
  const realExample1Svg = fs.readFileSync(path.join(example1Dir, 'final.svg'), 'utf8');

  function fullArgsFor(svgPath: string) {
    return [
      svgPath,
      '--full',
      '--model',
      path.join(example1Dir, 'model.yaml'),
      '--view',
      path.join(example1Dir, 'view.yaml'),
      '--census',
      path.join(example1Dir, 'census.yaml'),
      '--layout',
      path.join(example1Dir, 'layout.json'),
    ];
  }

  it('adversarial (reviewer): --full exits 1 naming RELATIONSHIP_ATTACHMENT_NOT_RENDERED when example 1 is missing its user-cdn padlock <use>', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-rel-removed-'));
    const svgPath = path.join(dir, 'final.svg');
    const withPadlockRemoved = realExample1Svg.replace(
      '<use href="#icon-security-ssl-padlock" x="253" y="631" width="18" height="18"/>\n',
      '',
    );
    // Sanity: the replace actually matched something in the real file.
    expect(withPadlockRemoved).not.toBe(realExample1Svg);
    fs.writeFileSync(svgPath, withPadlockRemoved);

    const { result, reports } = await runJson(fullArgsFor(svgPath));
    expect(result.exitCode).toBe(1);
    const check = reports[0].checks.find((c) => c.id === 'RELATIONSHIP_ATTACHMENT_NOT_RENDERED');
    expect(check?.status).toBe('FAIL');
    expect(check?.message).toMatch(/RELATIONSHIP_ATTACHMENT_NOT_RENDERED/);
    expect(check?.message).toMatch(/user-cdn/);
  });

  it('adversarial (reviewer): --full exits 1 naming RELATIONSHIP_ATTACHMENT_NOT_RENDERED when the padlock is bound to the wrong data-relationship', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-rel-wrongedge-'));
    const svgPath = path.join(dir, 'final.svg');
    // Re-tag the user-cdn edge group's own data-relationship to the OTHER
    // relationship's id. The padlock <use> still exists in the file, but
    // now only inside user-web-elb's group -- from user-cdn's own
    // declared-attachment point of view its glyph is unrendered.
    const withWrongEdge = realExample1Svg.replace(
      '<g data-relationship="user-cdn" fill="none" stroke-width="1.5">',
      '<g data-relationship="user-web-elb" fill="none" stroke-width="1.5">',
    );
    expect(withWrongEdge).not.toBe(realExample1Svg);
    fs.writeFileSync(svgPath, withWrongEdge);

    const { result, reports } = await runJson(fullArgsFor(svgPath));
    expect(result.exitCode).toBe(1);
    const check = reports[0].checks.find((c) => c.id === 'RELATIONSHIP_ATTACHMENT_NOT_RENDERED');
    expect(check?.status).toBe('FAIL');
    expect(check?.message).toMatch(/RELATIONSHIP_ATTACHMENT_NOT_RENDERED/);
    expect(check?.message).toMatch(/user-cdn/);
  });

  it('real example 1 keeps RELATIONSHIP_ATTACHMENT_NOT_RENDERED decisively PASS while --full blocks missing endpoint bindings', async () => {
    const { result, reports } = await runJson(fullArgsFor(path.join(example1Dir, 'final.svg')));
    expect(result.exitCode).toBe(1);
    const check = reports[0].checks.find((c) => c.id === 'RELATIONSHIP_ATTACHMENT_NOT_RENDERED');
    expect(check?.status).toBe('PASS');
    expect(check?.message).toMatch(/2 relationship attachment/);
    expect(reports[0].checks.find((c) => c.id === 'RELATIONSHIP_ENDPOINT_BINDING')?.status).toBe(
      'FAIL',
    );
  });
});

// ---------------------------------------------------------------------------
// Mermaid census source parsing (parseMermaidSourceElements / --census-dump)
// -- examples 2 (flowchart, 3 subgraphs), 3 (C4Container), 5 (graph) have
// .mmd sources; census.yaml for those examples does not exist yet, so these
// tests exercise the parser directly against the real source.mmd files plus
// one synthetic round-trip against inline fixtures.
// ---------------------------------------------------------------------------

describe('tools/rules-lint.mjs Mermaid census source parsing', () => {
  function readSource(dir: string) {
    return fs.readFileSync(path.join(showcaseDir, dir, 'source.mmd'), 'utf8');
  }
  function idsByKind(elements: SourceElement[], kind: 'vertex' | 'edge') {
    return new Set(elements.filter((e) => e.kind === kind).map((e) => e.id));
  }

  // 2-cicd-flow/source.mmd: 3 subgraph blocks (deploy stage/test stage/build
  // stage, each itself a vertex) + 9 plain nodes (deploy/deploy_a/deploy_b,
  // test/test_a/test_b, build/build_a/build_b) = 12 vertices. 6 edges inside
  // the subgraphs (2 per stage: stage -> _a, stage -> _b) + 4 dotted
  // cross-stage edges (build_a/build_b -.-> test, test_a/test_b -.-> deploy)
  // = 10 edges. 22 elements total.
  it('parses 2-cicd-flow/source.mmd to exactly 12 vertices (9 nodes + 3 subgraphs) and 10 edges (6 solid + 4 dotted)', () => {
    const elements = parseMermaidSourceElements(readSource('2-cicd-flow')) as SourceElement[];
    expect(elements.filter((e) => e.kind === 'vertex')).toHaveLength(12);
    expect(elements.filter((e) => e.kind === 'edge')).toHaveLength(10);
    expect(elements).toHaveLength(22);
    expect(idsByKind(elements, 'vertex')).toEqual(
      new Set([
        'deploy stage',
        'deploy',
        'deploy_a',
        'deploy_b',
        'test stage',
        'test',
        'test_a',
        'test_b',
        'build stage',
        'build',
        'build_a',
        'build_b',
      ]),
    );
    expect(idsByKind(elements, 'edge')).toEqual(
      new Set([
        'edge:deploy->deploy_a',
        'edge:deploy->deploy_b',
        'edge:test->test_a',
        'edge:test->test_b',
        'edge:build->build_a',
        'edge:build->build_b',
        'edge:build_a->test',
        'edge:build_b->test',
        'edge:test_a->deploy',
        'edge:test_b->deploy',
      ]),
    );
  });

  // 3-microservices-c4/source.mmd: 9 C4 element macro calls are vertices
  // (System_Ext x2, Person, Container_Boundary, Container x2, Container_Ext,
  // ContainerDb, ContainerDb_Ext) -- the 7 UpdateRelStyle calls are layout
  // directives, not elements. 10 Rel/Rel_Back calls are edges; the one
  // Rel_Back (database, backend_api, ...) reverses into backend_api->database.
  it('parses 3-microservices-c4/source.mmd to exactly 9 vertices (C4 element macros) and 10 edges (Rel/Rel_Back, UpdateRelStyle excluded), with Rel_Back reversed', () => {
    const elements = parseMermaidSourceElements(
      readSource('3-microservices-c4'),
    ) as SourceElement[];
    expect(elements.filter((e) => e.kind === 'vertex')).toHaveLength(9);
    expect(elements.filter((e) => e.kind === 'edge')).toHaveLength(10);
    expect(elements).toHaveLength(19);
    expect(idsByKind(elements, 'vertex')).toEqual(
      new Set([
        'email_system',
        'customer',
        'c1',
        'spa',
        'mobile_app',
        'web_app',
        'database',
        'backend_api',
        'banking_system',
      ]),
    );
    const edgeIds = idsByKind(elements, 'edge');
    expect(edgeIds).toEqual(
      new Set([
        'edge:customer->web_app',
        'edge:customer->spa',
        'edge:customer->mobile_app',
        'edge:web_app->spa',
        'edge:spa->backend_api',
        'edge:mobile_app->backend_api',
        'edge:backend_api->database', // Rel_Back(database, backend_api, ...) reversed
        'edge:email_system->customer',
        'edge:backend_api->email_system',
        'edge:backend_api->banking_system',
      ]),
    );
    // The Rel_Back source order (database, backend_api) must NOT survive
    // un-reversed.
    expect(edgeIds.has('edge:database->backend_api')).toBe(false);
  });

  // 5-event-pipeline/source.mmd: 6 plain nodes (A-F), 5 solid edges
  // (A->B, B->C, C->D, C->E, C->F). 11 elements total, no subgraphs.
  it('parses 5-event-pipeline/source.mmd to exactly 6 vertices (A-F) and 5 edges (A->B, B->C, C->D/E/F)', () => {
    const elements = parseMermaidSourceElements(readSource('5-event-pipeline')) as SourceElement[];
    expect(elements.filter((e) => e.kind === 'vertex')).toHaveLength(6);
    expect(elements.filter((e) => e.kind === 'edge')).toHaveLength(5);
    expect(elements).toHaveLength(11);
    expect(idsByKind(elements, 'vertex')).toEqual(new Set(['A', 'B', 'C', 'D', 'E', 'F']));
    expect(idsByKind(elements, 'edge')).toEqual(
      new Set(['edge:A->B', 'edge:B->C', 'edge:C->D', 'edge:C->E', 'edge:C->F']),
    );
  });

  it('--census-dump prints the parsed element list and counts for a .mmd source (5-event-pipeline)', async () => {
    const { exitCode, stdout } = await runCli([
      '--census-dump',
      path.join(showcaseDir, '5-event-pipeline', 'source.mmd'),
      '--format',
      'json',
    ]);
    expect(exitCode).toBe(0);
    const dump = JSON.parse(stdout) as {
      vertexCount: number;
      edgeCount: number;
      elements: SourceElement[];
    };
    expect(dump.vertexCount).toBe(6);
    expect(dump.edgeCount).toBe(5);
    expect(dump.elements).toHaveLength(11);
  });

  // Synthetic round-trip: a small inline .mmd fixture with a duplicate
  // (from, to) pair, to exercise the "n disambiguates parallel duplicates"
  // edge-id rule end to end through CENSUS_MISMATCH (not just the parser).
  const roundTripMmd = ['graph LR', '  X --> Y', '  X --> Y', ''].join('\n');
  // Elements: vertex X, vertex Y, edge:X->Y (1st X->Y), edge:X->Y:2 (2nd).

  it('CENSUS_MISMATCH exits 0 (PASS) when a census.yaml bijects onto a synthetic .mmd fixture, including a disambiguated parallel-duplicate edge id', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-mmd-census-pass-'));
    const svgPath = path.join(dir, 'final.svg');
    const sourcePath = path.join(dir, 'source.mmd');
    const censusPath = path.join(dir, 'census.yaml');
    fs.writeFileSync(svgPath, MINIMAL_SVG);
    fs.writeFileSync(sourcePath, roundTripMmd);
    fs.writeFileSync(
      censusPath,
      [
        'source: source.mmd',
        'records:',
        '  - source_id: X',
        '    kind: vertex',
        '    label: null',
        '    primary_bucket: component',
        '    target_ids: [x]',
        '  - source_id: Y',
        '    kind: vertex',
        '    label: null',
        '    primary_bucket: component',
        '    target_ids: [y]',
        '  - source_id: "edge:X->Y"',
        '    kind: edge',
        '    label: null',
        '    primary_bucket: relationship',
        '    target_ids: [x-y-1]',
        '  - source_id: "edge:X->Y:2"',
        '    kind: edge',
        '    label: null',
        '    primary_bucket: relationship',
        '    target_ids: [x-y-2]',
        '',
      ].join('\n'),
    );

    // MINIMAL_SVG fails unrelated baseline checks (e.g. C1's palette
    // comment) on its own, so — same convention as the other cross-layer
    // fixtures above — this looks up CENSUS_MISMATCH by id rather than
    // asserting the overall exit code/FAIL count.
    const { reports } = await runJson([svgPath, '--census', censusPath]);
    const check = reports[0].checks.find((c) => c.id === 'CENSUS_MISMATCH');
    expect(check?.status).toBe('PASS');
    expect(check?.message).toMatch(/4 census record\(s\)/);
    expect(check?.message).toMatch(/bijects onto 4 source element/);
  });

  it('CENSUS_MISMATCH exits 1 (FAIL) when a census.yaml against a synthetic .mmd fixture is missing a record for one source id', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-mmd-census-fail-'));
    const svgPath = path.join(dir, 'final.svg');
    const sourcePath = path.join(dir, 'source.mmd');
    const censusPath = path.join(dir, 'census.yaml');
    fs.writeFileSync(svgPath, MINIMAL_SVG);
    fs.writeFileSync(sourcePath, roundTripMmd);
    // Missing the record for the second (disambiguated) parallel edge,
    // "edge:X->Y:2" -- 3 records for 4 source elements.
    fs.writeFileSync(
      censusPath,
      [
        'source: source.mmd',
        'records:',
        '  - source_id: X',
        '    kind: vertex',
        '    label: null',
        '    primary_bucket: component',
        '    target_ids: [x]',
        '  - source_id: Y',
        '    kind: vertex',
        '    label: null',
        '    primary_bucket: component',
        '    target_ids: [y]',
        '  - source_id: "edge:X->Y"',
        '    kind: edge',
        '    label: null',
        '    primary_bucket: relationship',
        '    target_ids: [x-y-1]',
        '',
      ].join('\n'),
    );

    const { result, reports } = await runJson([svgPath, '--census', censusPath]);
    expect(result.exitCode).toBe(1);
    const check = reports[0].checks.find((c) => c.id === 'CENSUS_MISMATCH');
    expect(check?.status).toBe('FAIL');
    expect(check?.message).toMatch(/CENSUS_MISMATCH/);
    expect(check?.message).toMatch(/edge:X->Y:2/);
  });
});
