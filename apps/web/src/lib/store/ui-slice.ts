import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { CreateTaskInput, FixedCommitmentInput } from '@routinely/shared';
import type { RunResult } from '@/features/routine/run-result';

/** Which sheet/modal is open. IDs only: the entity itself lives in TanStack Query. */
export type Panel =
  | { type: 'task-form'; taskId?: string }
  | { type: 'commitment-form'; commitmentId?: string }
  | { type: 'block-details'; blockId: string }
  | { type: 'generate-routine'; mode?: 'replan' }
  | { type: 'calendar-filters' }
  | { type: 'task-dump' }
  | { type: 'delegate'; taskId: string };

/** How the task screen shows open tasks. */
export type TasksView = 'list' | 'matrix';

export interface UiState {
  panel: Panel | null;
  /** Unsaved "new item" forms, kept if the sheet is dismissed by accident. */
  drafts: {
    task: Partial<CreateTaskInput> | null;
    commitment: Partial<FixedCommitmentInput> | null;
  };
  /** Routine version whose generation the UI is waiting for. */
  pendingRoutineId: string | null;
  /** The replan suggestion the user dismissed (keyed by routine id). */
  dismissedSuggestionFor: string | null;
  /** Commitment the task list is filtered by (null = all). */
  taskCommitmentFilter: string | null;
  /** What the last generation/replan changed, until dismissed or replaced by the next one. */
  lastRun: RunResult | null;
  /** Whether the grid is highlighting the blocks the last run added or moved. */
  runHighlight: boolean;
  /** The week's side panel of open tasks (wide screens only). */
  tasksPanelOpen: boolean;
  /** Task picked in the side panel: its blocks are marked on the grid. */
  focusedTaskId: string | null;
  tasksView: TasksView;
  /** Text typed in the "dump" sheet, kept if the sheet is dismissed by accident. */
  dumpDraft: string;
  /** Task picked for the next focus cycle (null = focus without a task). */
  focusTaskId: string | null;
}

const initialState: UiState = {
  panel: null,
  drafts: { task: null, commitment: null },
  pendingRoutineId: null,
  dismissedSuggestionFor: null,
  taskCommitmentFilter: null,
  lastRun: null,
  runHighlight: false,
  tasksPanelOpen: true,
  focusedTaskId: null,
  tasksView: 'list',
  dumpDraft: '',
  focusTaskId: null,
};

const uiSlice = createSlice({
  name: 'ui',
  initialState,
  reducers: {
    panelOpened(state, action: PayloadAction<Panel>) {
      state.panel = action.payload;
    },
    panelClosed(state) {
      state.panel = null;
    },
    taskDraftSaved(state, action: PayloadAction<Partial<CreateTaskInput> | null>) {
      state.drafts.task = action.payload;
    },
    commitmentDraftSaved(state, action: PayloadAction<Partial<FixedCommitmentInput> | null>) {
      state.drafts.commitment = action.payload;
    },
    routineJobStarted(state, action: PayloadAction<string>) {
      state.pendingRoutineId = action.payload;
      state.dismissedSuggestionFor = null;
    },
    routineJobSettled(state) {
      state.pendingRoutineId = null;
    },
    taskCommitmentFilterSet(state, action: PayloadAction<string | null>) {
      state.taskCommitmentFilter = action.payload;
    },
    suggestionDismissed(state, action: PayloadAction<string>) {
      state.dismissedSuggestionFor = action.payload;
    },
    runFinished(state, action: PayloadAction<RunResult>) {
      state.lastRun = action.payload;
      state.runHighlight = action.payload.changedBlockIds.length > 0;
    },
    runHighlightSet(state, action: PayloadAction<boolean>) {
      state.runHighlight = action.payload && state.lastRun !== null;
    },
    tasksPanelToggled(state) {
      state.tasksPanelOpen = !state.tasksPanelOpen;
    },
    taskFocused(state, action: PayloadAction<string | null>) {
      state.focusedTaskId = state.focusedTaskId === action.payload ? null : action.payload;
    },
    tasksViewSet(state, action: PayloadAction<TasksView>) {
      state.tasksView = action.payload;
    },
    dumpDraftSaved(state, action: PayloadAction<string>) {
      state.dumpDraft = action.payload;
    },
    focusTaskPicked(state, action: PayloadAction<string | null>) {
      state.focusTaskId = action.payload;
    },
    runDismissed(state) {
      state.lastRun = null;
      state.runHighlight = false;
    },
  },
});

export const {
  focusTaskPicked,
  tasksViewSet,
  dumpDraftSaved,
  panelOpened,
  panelClosed,
  taskDraftSaved,
  commitmentDraftSaved,
  routineJobStarted,
  routineJobSettled,
  suggestionDismissed,
  taskCommitmentFilterSet,
  runFinished,
  runHighlightSet,
  runDismissed,
  tasksPanelToggled,
  taskFocused,
} = uiSlice.actions;
export const uiReducer = uiSlice.reducer;

type WithUi = { ui: UiState };

export const selectPanel = (state: WithUi) => state.ui.panel;
export const selectTaskDraft = (state: WithUi) => state.ui.drafts.task;
export const selectCommitmentDraft = (state: WithUi) => state.ui.drafts.commitment;
export const selectPendingRoutineId = (state: WithUi) => state.ui.pendingRoutineId;
export const selectDismissedSuggestionFor = (state: WithUi) => state.ui.dismissedSuggestionFor;
export const selectTaskCommitmentFilter = (state: WithUi) => state.ui.taskCommitmentFilter;
export const selectLastRun = (state: WithUi) => state.ui.lastRun;
export const selectRunHighlight = (state: WithUi) => state.ui.runHighlight;
export const selectTasksPanelOpen = (state: WithUi) => state.ui.tasksPanelOpen;
export const selectFocusedTaskId = (state: WithUi) => state.ui.focusedTaskId;
export const selectTasksView = (state: WithUi) => state.ui.tasksView;
export const selectDumpDraft = (state: WithUi) => state.ui.dumpDraft;
export const selectFocusTaskId = (state: WithUi) => state.ui.focusTaskId;
