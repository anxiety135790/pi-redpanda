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

(async () => {
  const theme = {
    appearance: 'dark',
    fg: (_color, text) => text,
    bold: text => text,
    bg: (_color, text) => text,
  };
  globalThis[Symbol.for('@earendil-works/pi-coding-agent:theme')] = theme;

  const frameModule = await jiti.import('../src/starline/editor-frame.ts');
  const configModule = await jiti.import('../src/starline/config.ts');
  const config = configModule.mergeConfig({});

  // 1. Test translateEditorMouse coordinate protocol
  const { translateEditorMouse } = frameModule;

  // Click on top border (y = 0) with padTop = 1 -> row = -1 -> undefined
  assert.equal(translateEditorMouse({ x: 5, y: 0, width: 80 }, { railWidth: 2, padTop: 1, editorLineCount: 3 }), undefined);

  // Click on top padding (y = 1) with padTop = 1 -> row = 0 -> undefined
  assert.equal(translateEditorMouse({ x: 5, y: 1, width: 80 }, { railWidth: 2, padTop: 1, editorLineCount: 3 }), undefined);

  // Click on line 1 of text (y = 2) with padTop = 1 -> row = 1 -> translated: x = 5 - 2 = 3, y = 1
  const clickLine1 = translateEditorMouse({ x: 5, y: 2, width: 80 }, { railWidth: 2, padTop: 1, editorLineCount: 3 });
  assert.deepEqual(clickLine1, { x: 3, y: 1, width: 78 });

  // Click on line 3 of text (y = 4) with padTop = 1 -> row = 3 -> translated: x = 10 - 2 = 8, y = 3
  const clickLine3 = translateEditorMouse({ x: 10, y: 4, width: 80 }, { railWidth: 2, padTop: 1, editorLineCount: 3 });
  assert.deepEqual(clickLine3, { x: 8, y: 3, width: 78 });

  // Click on filler row (row > editorLineCount) -> lands at end of last line (y = editorLineCount, x = width - 1)
  const clickFiller = translateEditorMouse(
    { x: 10, y: 5, width: 80 },
    { railWidth: 2, padTop: 1, editorLineCount: 3, fillerRows: 2 }
  );
  assert.deepEqual(clickFiller, { x: 77, y: 3, width: 78 });

  // Click beyond filler rows -> undefined
  assert.equal(
    translateEditorMouse({ x: 10, y: 7, width: 80 }, { railWidth: 2, padTop: 1, editorLineCount: 3, fillerRows: 2 }),
    undefined
  );

  // 2. Test renderPolishedFrame layout
  const { renderPolishedFrame } = frameModule;
  const baseLines = ["┌────┐", "│hello│", "└────┘"];
  const rendered = renderPolishedFrame({
    width: 60,
    baseRendered: baseLines,
    autocompleteSource: {},
    uiTheme: theme,
    config,
  });

  assert.ok(rendered.length >= 3, 'Must render top, body, bottom');
  assert.ok(rendered.every(line => typeof line === 'string'), 'All rendered items must be strings');

  console.log('PASS: editor-frame coordinate protocol and pure layout verified');
})().catch(error => { console.error(error); process.exitCode = 1; });
