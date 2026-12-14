/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';

/**
 * Extensionless imports resolve `.ts` before `.tsx`. On a case-insensitive
 * filesystem (Windows, default macOS) `import './Waterspout'` then finds
 * `waterspout.ts` ahead of `Waterspout.tsx`, and the build breaks — while
 * the same tree builds fine on Linux CI. So no two modules in one folder
 * may differ only in letter case.
 */

// Lazy glob: only the paths are needed, nothing is imported
const paths = Object.keys(import.meta.glob('/src/**/*.{ts,tsx}'));

describe('module names', () => {
  it('never differ only in letter case within a folder', () => {
    const groups = new Map<string, Set<string>>();
    for (const path of paths) {
      const module = path.replace(/(\.test)?\.tsx?$/, '$1');
      const key = module.toLowerCase();
      if (!groups.has(key)) groups.set(key, new Set());
      groups.get(key)!.add(module);
    }
    const clashes = [...groups.values()].filter((g) => g.size > 1).map((g) => [...g]);
    expect(paths.length).toBeGreaterThan(50);
    expect(clashes).toEqual([]);
  });
});
