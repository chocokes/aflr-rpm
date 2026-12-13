import 'fake-indexeddb/auto';

// jest-dom matchers only where a DOM exists.
if (typeof document !== 'undefined') {
  await import('@testing-library/jest-dom/vitest');
}
