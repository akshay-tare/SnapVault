/**
 * Global Redux store for transient cross-screen UI state only.
 * Durable domain state (screenshots, tags, collections, jobs, settings)
 * always lives in SQLite and is fetched via `src/shared/ipc/client.ts`.
 */
import { configureStore, createSlice, type PayloadAction } from "@reduxjs/toolkit";
import { useDispatch, useSelector, type TypedUseSelectorHook } from "react-redux";

export type ThemeMode = "light" | "dark" | "system";
export type ViewMode = "grid" | "list";
export type SortKey = "imported" | "captured" | "name" | "size" | "resolution";

interface UiState {
  theme: ThemeMode;
  searchQuery: string;
  viewMode: ViewMode;
  sortBy: SortKey;
  sortDir: "asc" | "desc";
  thumbSize: number;
  selectedId: string | null;
  inspectorOpen: boolean;
  activeCategoryId: string | null;
  activeTagId: string | null;
  activeCollectionId: string | null;
  activeFormat: string | null;
  refreshToken: number;
}

const initialState: UiState = {
  theme: "light",
  searchQuery: "",
  viewMode: "grid",
  sortBy: "imported",
  sortDir: "desc",
  thumbSize: 220,
  selectedId: null,
  inspectorOpen: true,
  activeCategoryId: null,
  activeTagId: null,
  activeCollectionId: null,
  activeFormat: null,
  refreshToken: 0,
};

const uiSlice = createSlice({
  name: "ui",
  initialState,
  reducers: {
    setTheme(state, action: PayloadAction<ThemeMode>) {
      state.theme = action.payload;
    },
    setSearchQuery(state, action: PayloadAction<string>) {
      state.searchQuery = action.payload;
    },
    setViewMode(state, action: PayloadAction<ViewMode>) {
      state.viewMode = action.payload;
    },
    setSort(state, action: PayloadAction<{ sortBy: SortKey; sortDir: "asc" | "desc" }>) {
      state.sortBy = action.payload.sortBy;
      state.sortDir = action.payload.sortDir;
    },
    setThumbSize(state, action: PayloadAction<number>) {
      state.thumbSize = Math.max(160, Math.min(320, action.payload));
    },
    setSelectedId(state, action: PayloadAction<string | null>) {
      state.selectedId = action.payload;
      if (action.payload) {
        state.inspectorOpen = true;
      }
    },
    setInspectorOpen(state, action: PayloadAction<boolean>) {
      state.inspectorOpen = action.payload;
    },
    setActiveCategoryId(state, action: PayloadAction<string | null>) {
      state.activeCategoryId = action.payload;
    },
    setActiveTagId(state, action: PayloadAction<string | null>) {
      state.activeTagId = action.payload;
    },
    setActiveCollectionId(state, action: PayloadAction<string | null>) {
      state.activeCollectionId = action.payload;
    },
    setActiveFormat(state, action: PayloadAction<string | null>) {
      state.activeFormat = action.payload;
    },
    clearFilters(state) {
      state.activeCategoryId = null;
      state.activeTagId = null;
      state.activeCollectionId = null;
      state.activeFormat = null;
    },
    bumpRefresh(state) {
      state.refreshToken += 1;
    },
  },
});

export const {
  setTheme,
  setSearchQuery,
  setViewMode,
  setSort,
  setThumbSize,
  setSelectedId,
  setInspectorOpen,
  setActiveCategoryId,
  setActiveTagId,
  setActiveCollectionId,
  setActiveFormat,
  clearFilters,
  bumpRefresh,
} = uiSlice.actions;

export const store = configureStore({
  reducer: {
    ui: uiSlice.reducer,
  },
});

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;

export const useAppDispatch = () => useDispatch<AppDispatch>();
export const useAppSelector: TypedUseSelectorHook<RootState> = useSelector;
