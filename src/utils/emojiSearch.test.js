import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('emoji search loader', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.doUnmock('./emojiSearchData');
    vi.restoreAllMocks();
  });

  it('shares an in-flight import between concurrent callers', async () => {
    const searchData = { search: vi.fn() };
    let resolveImport;
    const importPromise = new Promise(resolve => {
      resolveImport = resolve;
    });
    const importSearchData = vi.fn(async () => {
      await importPromise;
      return searchData;
    });
    vi.doMock('./emojiSearchData', importSearchData);

    const { getLoadedEmojiSearch, loadEmojiSearch } = await import('./emojiSearch');
    const firstLoad = loadEmojiSearch();
    const secondLoad = loadEmojiSearch();

    expect(secondLoad).toBe(firstLoad);

    await vi.waitFor(() => {
      expect(importSearchData).toHaveBeenCalledTimes(1);
    });

    resolveImport(searchData);
    const loadedModule = await firstLoad;
    expect(loadedModule.search).toBe(searchData.search);
    expect(getLoadedEmojiSearch()).toBe(loadedModule);
  });

  it('caches the loaded module and exposes it through getLoadedEmojiSearch', async () => {
    const searchData = { search: vi.fn() };
    const importSearchData = vi.fn(async () => searchData);
    vi.doMock('./emojiSearchData', importSearchData);

    const { getLoadedEmojiSearch, loadEmojiSearch } = await import('./emojiSearch');

    expect(getLoadedEmojiSearch()).toBeNull();

    const firstLoad = loadEmojiSearch();
    const loadedModule = await firstLoad;
    const cachedLoad = loadEmojiSearch();

    expect(loadedModule.search).toBe(searchData.search);
    expect(getLoadedEmojiSearch()).toBe(loadedModule);
    expect(cachedLoad).toBe(firstLoad);
    expect(importSearchData).toHaveBeenCalledTimes(1);
  });

  it('retries a rejected import on the next call', async () => {
    const searchData = { search: vi.fn() };
    const importError = new Error('Import failed');
    let attempts = 0;
    const importSearchData = vi.fn(async () => {
      attempts += 1;
      if (attempts === 1) return Promise.reject(importError);
      return searchData;
    });
    vi.doMock('./emojiSearchData', importSearchData);
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const { getLoadedEmojiSearch, loadEmojiSearch } = await import('./emojiSearch');

    await expect(loadEmojiSearch()).rejects.toBeInstanceOf(Error);
    expect(importSearchData).toHaveBeenCalledTimes(1);
    expect(getLoadedEmojiSearch()).toBeNull();

    const retriedModule = await loadEmojiSearch();
    expect(retriedModule.search).toBe(searchData.search);
    expect(getLoadedEmojiSearch()).toBe(retriedModule);
    expect(importSearchData).toHaveBeenCalledTimes(2);
  });
});
