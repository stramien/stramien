import * as core from '@stramien/core';
import * as locales from '@stramien/core/locales';
import { describe, expect, it } from 'vitest';
import * as coreSource from '../../core/src/index';
import * as localesSource from '../../core/src/locales';

// vitest.config.ts aliases the @stramien/core entries to source, so these tests never run
// against a missing or stale dist build
describe('vitest source aliases', () => {
  it('resolves @stramien/core to the core source', () => {
    expect(core.createGrid).toBe(coreSource.createGrid);
  });

  it('resolves @stramien/core/locales to the core source', () => {
    expect(locales.nl).toBe(localesSource.nl);
    expect(locales.de).toBe(localesSource.de);
  });
});
