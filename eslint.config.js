import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';

export default tseslint.config(
  // `_external/` is gitignored local material (archives, one-off backups), not
  // repository source. It is not linted: a backup taken mid-session contains
  // copies of `tools/*.mjs` whose node globals resolve against a different
  // `files` entry, so linting it produced 97 `no-undef` errors for code the
  // repository does not own. Keep this list aligned with `.gitignore`.
  {
    // Keep this list aligned with `.gitignore`: anything the repository refuses to
    // version is not repository source, and linting it turns someone else's
    // scratch file into a red gate.
    //
    // This has now bitten twice. ADR-035 recorded `_external/` producing 97
    // `no-undef` errors for a mid-session backup. Measured again 2026-11-08: a
    // gitignored `tools/test-poses.mjs` from a parallel session — a one-off
    // Playwright probe that talks to the page's global `THREE` — produced 8
    // `no-undef` errors. Either the ignores track `.gitignore` or the gate
    // reports on files nobody owns.
    ignores: [
      'dist/',
      'dist-offline/',
      'node_modules/',
      // Flat-config patterns are root-relative, so nested uv virtualenvs
      // (tools/diagrams/.venv/, tools/diagrams/iopaint-env/.venv/) need `**/`.
      '**/.venv/',
      '.tools/',
      '_external/',
      'evidence/',
      'deliverables/',
      'playwright-report/',
      'test-results/',
      'coverage/',
    ],
  },
  { files: ['tools/**/*.mjs'], languageOptions: { globals: { ...globals.node, ...globals.browser } } },
  { files: ['public/sw.js'], languageOptions: { globals: { ...globals.serviceworker } } },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.flat?.recommended?.rules,
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  // Layer boundaries, enforced instead of merely documented.
  //
  // docs/02 has stated `ui → render → domain` for months, but nothing checked
  // it: `render → ui → render` was broken twice (ADR-033) and found by hand both
  // times. The `design/` layer below is what makes the rule expressible — a
  // renderer needs colours and type, which are not a UI concern, so they live in
  // their own leaf layer that both `ui/` and `render/` may import.
  //
  // `no-restricted-imports` is used rather than a resolver-based rule so the
  // check is a string match on the specifier: it cannot be fooled by a symlink,
  // a path alias, or a resolution ordering change. This is a **core ESLint
  // rule** — it needs no plugin, which is why no `import-x` dependency is
  // installed (an earlier version registered `eslint-plugin-import-x` without
  // enabling any `import-x/*` rule, i.e. carried a dependency for nothing).
  // (A `src/**` block used to sit here declaring `no-restricted-imports` for the
  // `ui/` edge with `importNames: ['*']`. Measured 2026-11-08: that combination
  // only restricts *namespace* imports — `import { X } from '../ui/Y'` and
  // `import X from '../ui/Y'` both passed, so the block never fired for the form
  // the repository actually uses. Its stated scope ("render/ and domain/") was
  // also the scope of the blocks below, so deleting it removes a rule that could
  // not fail rather than a rule that protected anything. The layers that must
  // stay out of `ui/` are enumerated explicitly below.)
  // Lower layers & lookdev harness: each layer owns a single mutually-exclusive
  // `no-restricted-imports` block because ESLint flat config overrides (rather
  // than merges) duplicate rule entries across matching config objects.
  {
    files: ['src/render/**/*.{ts,tsx}', 'src/runtime/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{
          group: ['**/ui/**', '../ui/**', '../../ui/**'],
          message: 'This layer must not import src/ui/ (docs/02 dependency direction: ui → render → domain).',
        }, {
          group: ['**/scenes/**', '../scenes/**', '../../scenes/**'],
          message: 'This layer must not import src/scenes/ (docs/02).',
        }, {
          group: ['**/TrackballControls*'],
          message: 'Use createStudioOrbitControls from src/render/ThreeSceneHost.ts instead of TrackballControls to prevent roll drift.',
        }],
      }],
    },
  },
  // 3D canvases must construct their WebGLRenderer through ThreeSceneHost so AgX tone mapping,
  // DPR clamping, context-loss recovery and shadow defaults cannot be silently bypassed.
  {
    files: ['src/render/**/*.{ts,tsx}', 'src/scenes/**/*.{ts,tsx}'],
    ignores: ['src/render/ThreeSceneHost.ts', '**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-syntax': ['error', {
        selector: 'NewExpression[callee.name="WebGLRenderer"]',
        message: 'Use createStudioRenderer from src/render/ThreeSceneHost.ts instead of raw new WebGLRenderer().',
      }],
    },
  },
  // 3D scenes must also stay on turntable OrbitControls.
  {
    files: ['src/scenes/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{
          group: ['**/TrackballControls*'],
          message: 'Use createStudioOrbitControls from src/render/ThreeSceneHost.ts instead of TrackballControls to prevent roll drift.',
        }],
      }],
    },
  },
  // The design layer is a leaf: it may only import itself.
  {
    files: ['src/design/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{
          group: ['**/ui/**', '**/render/**', '**/scenes/**', '**/domain/**', '**/runtime/**', '**/contracts/**',
            '../ui/**', '../render/**', '../scenes/**', '../domain/**', '../runtime/**', '../contracts/**',
            '../../ui/**', '../../render/**', '../../scenes/**', '../../domain/**', '../../runtime/**', '../../contracts/**'],
          message: 'src/design/ is a leaf layer (docs/02); it must not import any other src/ layer.',
        }],
      }],
    },
  },
  // domain/ is the pure deterministic core: no upward imports, no Math.random().
  {
    files: ['src/domain/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{
          group: ['**/ui/**', '**/render/**', '**/scenes/**', '**/runtime/**', '**/design/**', '**/contracts/**',
            '../ui/**', '../render/**', '../scenes/**', '../runtime/**', '../design/**', '../contracts/**',
            '../../ui/**', '../../render/**', '../../scenes/**', '../../runtime/**', '../../design/**', '../../contracts/**'],
          message: 'src/domain/ is the pure core; it must not import any upper layer (docs/02).',
        }],
      }],
      'no-restricted-properties': ['error', {
        object: 'Math',
        property: 'random',
        message: 'src/domain/ must stay deterministic: use a seeded PRNG (e.g. mulberry32) instead of Math.random().',
      }],
    },
  },
);
