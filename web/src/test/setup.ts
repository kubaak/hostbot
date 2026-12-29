/// <reference types="@testing-library/jest-dom/vitest" />
import * as matchers from '@testing-library/jest-dom/matchers';
import { cleanup } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, expect } from 'vitest';

// Not `import '@testing-library/jest-dom/vitest'`: Node loads that entry
// outside Vite, and on Windows a cwd with a lowercase drive letter (c:\) makes
// its own `vitest` import a second copy, so the matchers would extend an
// `expect` the tests never see. Extending the `expect` imported here always
// reaches the tests' instance. The reference above keeps the matcher types.
expect.extend(matchers);

// Animations finish at once, so an exiting step or row leaves the DOM
// without waiting for its exit animation.
MotionGlobalConfig.skipAnimations = true;

afterEach(() => {
  cleanup();
});
