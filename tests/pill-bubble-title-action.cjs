const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const path = require('node:path');

const root = process.env.PI_TEST_MODULES;
assert.ok(root, 'Set PI_TEST_MODULES to Pi node_modules');
const requirePi = createRequire(path.join(root, 'package.json'));
const { createJiti } = requirePi('jiti');
const jiti = createJiti(__filename, {
  alias: Object.fromEntries(['pi-coding-agent', 'pi-tui'].map(name => [
    `@earendil-works/${name}`, path.join(root, '@earendil-works', name, 'dist/index.js'),
  ])),
});

// pi-starline 0.15.0, ported into Red Panda: a bubble's top edge carries a title
// action — a control for what the bubble is about, which leaves the bubble open
// so its label can say what happened.

const theme = {
  fg: (_color, text) => text,
  bold: text => text,
  bg: (_color, text) => text,
};

/** A ctx whose overlay factory hands back the component, so a test can click it. */
function fakeCtx() {
  const captured = {};
  return {
    captured,
    ctx: {
      hasUI: true,
      ui: {
        theme,
        custom: factory => {
          const component = factory({ requestRender() {} }, theme, {}, () => {});
          captured.component = component;
          return Promise.resolve();
        },
      },
    },
  };
}

(async () => {
  const bubble = await jiti.import('../src/starline/pill-bubble.ts');
  // The unfold animation draws only the last rows: a click test wants the whole box.
  bubble.setPillBubbleAnimation(0);

  // ── 1. The label rides in the top edge, after the body's targets ──────────
  const content = {
    title: 'Context',
    body: ['system 12k', { text: 'messages 33k', onSelect: () => {} }],
    titleAction: { label: 'copy', onSelect: () => {} },
  };
  const lines = bubble.renderPillBubble({ content, width: 40, background: 'blue' });
  assert.match(lines[0], /copy/, 'the action must be drawn in the top edge');
  assert.ok(!lines.slice(1, -1).some(line => /copy/.test(line)), 'and nowhere in the body');

  // Width accounts for it: the action is 4 columns of label plus 3 of chrome.
  const narrow = bubble.pillBubbleWidth({ ...content, titleAction: undefined }, 80);
  const wide = bubble.pillBubbleWidth(content, 80);
  assert.ok(wide >= narrow, 'the action may widen the bubble, never narrow it');
  const sized = bubble.renderPillBubble({ content, width: 28, background: 'blue' });
  assert.ok(sized[0].length > 0);

  // A bubble too narrow for it drops the control instead of eating the edge.
  const tiny = {
    title: 'Context',
    body: ['x'],
    titleAction: { label: 'copy', onSelect: () => {} },
  };
  const dropped = bubble.renderPillBubble({ content: tiny, width: 9, background: 'blue' });
  assert.ok(!dropped[0].includes('copy'), 'a narrow bubble drops the action');

  // ── 2. Clicking it runs the control and leaves the bubble open ────────────
  let copied = 0;
  let bodyRan = 0;
  const { ctx, captured } = fakeCtx();
  const handle = bubble.showPillBubble(ctx, {
    title: 'Context',
    body: [{ text: 'messages 33k', onSelect: () => { bodyRan += 1; } }],
    titleAction: { label: 'copy', onSelect: () => { copied += 1; } },
  });
  const component = captured.component;
  assert.ok(component, 'the bubble must mount an overlay');

  const width = bubble.pillBubbleWidth({ title: 'Context', body: [{ text: 'messages 33k', onSelect: () => {} }], titleAction: { label: 'copy', onSelect: () => {} } }, 80);
  const stripped = line => line.replace(/\x1b\[[0-9;]*m/g, '');
  const top = stripped(component.render(width)[0]);
  assert.match(top, /copy/);
  // The control sits at the right end of the top edge, so its column is the
  // visible column a click would report.
  const column = top.lastIndexOf('copy');
  assert.ok(column > 0);

  component.handleMouse({ type: 'click', x: column, y: 0 });
  assert.equal(copied, 1, 'a click on the action runs it');
  assert.equal(handle.isOpen(), true, 'and the bubble stays open');
  assert.equal(bodyRan, 0, 'the body target must not run');

  // A click on the body row still closes the bubble.
  component.handleMouse({ type: 'click', x: 3, y: 1 });
  assert.equal(bodyRan, 1);
  assert.equal(handle.isOpen(), false, 'a body target closes the bubble');

  // ── 3. Hovering off the action takes the highlight with it ───────────────
  const second = fakeCtx();
  const handle2 = bubble.showPillBubble(second.ctx, {
    title: 'Context',
    body: [{ text: 'messages 33k', onSelect: () => {} }],
    titleAction: { label: 'copy', onSelect: () => {} },
  });
  const component2 = second.captured.component;
  const column2 = stripped(component2.render(width)[0]).lastIndexOf('copy');
  component2.handleMouse({ type: 'move', x: column2, y: 0 });
  component2.handleMouse({ type: 'move', x: 2, y: 0 });
  // Enter now closes the bubble instead of copying: no target is selected.
  component2.handleInput('\r');
  assert.equal(handle2.isOpen(), false, 'Enter with nothing selected closes the bubble');

  bubble.closePillBubble();
  console.log('PASS: bubble title action draws, runs without closing, and drops when narrow');
})().catch(error => { console.error(error); process.exitCode = 1; });
