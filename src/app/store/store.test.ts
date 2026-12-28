import { describe, expect, it } from "vitest";
import {
  bumpRefresh,
  clearFilters,
  setActiveCategoryId,
  setActiveCollectionId,
  setActiveFormat,
  setActiveTagId,
  setInspectorOpen,
  setSearchQuery,
  setSelectedId,
  setSort,
  setTheme,
  setThumbSize,
  setViewMode,
  store,
} from "./store";

describe("uiSlice", () => {
  it("updates theme, search, view mode, and sort", () => {
    store.dispatch(setTheme("dark"));
    expect(store.getState().ui.theme).toBe("dark");

    store.dispatch(setSearchQuery("invoice"));
    expect(store.getState().ui.searchQuery).toBe("invoice");

    store.dispatch(setViewMode("list"));
    expect(store.getState().ui.viewMode).toBe("list");

    store.dispatch(setSort({ sortBy: "size", sortDir: "asc" }));
    expect(store.getState().ui.sortBy).toBe("size");
    expect(store.getState().ui.sortDir).toBe("asc");
  });

  it("clamps thumbnail size between 160 and 320", () => {
    store.dispatch(setThumbSize(50));
    expect(store.getState().ui.thumbSize).toBe(160);

    store.dispatch(setThumbSize(999));
    expect(store.getState().ui.thumbSize).toBe(320);

    store.dispatch(setThumbSize(240));
    expect(store.getState().ui.thumbSize).toBe(240);
  });

  it("opens inspector on selection and clears all filters cleanly", () => {
    store.dispatch(setInspectorOpen(false));
    store.dispatch(setSelectedId("shot-1"));
    expect(store.getState().ui.selectedId).toBe("shot-1");
    expect(store.getState().ui.inspectorOpen).toBe(true);

    store.dispatch(setActiveCategoryId("cat-receipts"));
    store.dispatch(setActiveTagId("tag-1"));
    store.dispatch(setActiveCollectionId("col-1"));
    store.dispatch(setActiveFormat("png"));
    store.dispatch(clearFilters());
    expect(store.getState().ui.activeCategoryId).toBeNull();
    expect(store.getState().ui.activeTagId).toBeNull();
    expect(store.getState().ui.activeCollectionId).toBeNull();
    expect(store.getState().ui.activeFormat).toBeNull();
  });

  it("increments refresh token", () => {
    const before = store.getState().ui.refreshToken;
    store.dispatch(bumpRefresh());
    expect(store.getState().ui.refreshToken).toBe(before + 1);
  });
});
