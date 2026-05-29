import "@/index.css";

import {
  ArrowDown,
  ArrowUp,
  CalendarDays,
  CalendarPlus,
  CheckCircle2,
  Circle,
  Clock3,
  Download,
  StickyNote,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useLayout, useViewState } from "skybridge/web";
import { useToolInfo } from "../helpers.js";
import {
  autoSortTasks,
  autoRescheduleTask,
  createWorkPlan,
  findTaskOverlap,
  getTaskWorkType,
  mergeParsedTasks,
  minutesToTime,
  normalizeDuration,
  overlappingTaskIds,
  prepareCalendarExport,
  scheduleTasks,
  timelineForTasks,
  timeToMinutes,
  type CalendarEvent,
  type CalendarExport,
  type EnergyMode,
  type PlannerBreakOverride,
  type PlannerTask,
  type Priority,
  type TimelineItem,
  type WorkType,
} from "../planner.js";

interface PlannerViewState {
  [key: string]: unknown;
  workInput?: string;
  tasks?: PlannerTask[];
  deletedTasks?: PlannerTask[];
  breakOverrides?: Record<string, PlannerBreakOverride>;
  energyMode?: EnergyMode;
  autoSortEnabled?: boolean;
  manualOrderLocked?: boolean;
  exportStatus?: string;
  lastCalendarExport?: CalendarExport;
}

interface PendingOverlap {
  taskId: string;
  conflictTaskId: string;
  nextTasks: PlannerTask[];
}

interface CognitiveInsight {
  id: string;
  label: string;
  explanation: string;
  recommendation: string;
}

interface EnergyRecommendation {
  id: string;
  title: string;
  detail: string;
  taskTitles: string[];
}

type MoveDirection = "up" | "down";

const PRIORITIES: Priority[] = ["High", "Medium", "Low"];
const ENERGY_MODES: EnergyMode[] = ["Low Energy", "Balanced", "High Focus"];

const PRIORITY_STYLES: Record<Priority, string> = {
  High: "bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-900/70",
  Medium:
    "bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900/70",
  Low: "bg-zinc-100 text-zinc-700 ring-zinc-200 dark:bg-zinc-900 dark:text-zinc-300 dark:ring-zinc-800",
};

const PRIORITY_CARD_STYLES: Record<Priority, string> = {
  High: "border-l-rose-500",
  Medium: "border-l-amber-500",
  Low: "border-l-zinc-300 dark:border-l-zinc-700",
};

const WORK_TYPE_STYLES: Record<WorkType, string> = {
  "Deep Work":
    "bg-indigo-50 text-indigo-700 ring-indigo-200 dark:bg-indigo-950/35 dark:text-indigo-300 dark:ring-indigo-900/70",
  Meeting:
    "bg-sky-50 text-sky-700 ring-sky-200 dark:bg-sky-950/35 dark:text-sky-300 dark:ring-sky-900/70",
  Admin:
    "bg-zinc-100 text-zinc-700 ring-zinc-200 dark:bg-zinc-900 dark:text-zinc-300 dark:ring-zinc-800",
  Active:
    "bg-pink-50 text-pink-700 ring-pink-200 dark:bg-pink-950/35 dark:text-pink-300 dark:ring-pink-900/70",
  Personal:
    "bg-violet-50 text-violet-700 ring-violet-200 dark:bg-violet-950/35 dark:text-violet-300 dark:ring-violet-900/70",
};

const SAMPLE_PLACEHOLDER =
  "Paste tasks here:\n\n• Fix landing page\n• Meeting with James\n• Prepare pitch deck 90 min\n• Send invoice and update notes";

export default function PlanWorkDay() {
  const { theme } = useLayout();
  const { input, output, isPending } = useToolInfo<"plan-work-day">();
  const toolInput = safeString(output?.input ?? input?.workInput);
  const toolTasks = sanitizeTasks(output?.tasks);
  const initialTasks = toolTasks.length > 0 ? toolTasks : createWorkPlan(toolInput).tasks;
  const [state, setState] = useViewState<PlannerViewState>({
    workInput: toolInput,
    tasks: initialTasks,
    energyMode: "Balanced",
    autoSortEnabled: true,
    manualOrderLocked: false,
  });
  const [pendingOverlap, setPendingOverlap] = useState<PendingOverlap | null>(null);
  const [expandedInsight, setExpandedInsight] = useState<string | null>(null);

  const workInput = safeString(state?.workInput);
  const autoSortEnabled = getAutoSortEnabled(state);
  const energyMode = getEnergyMode(state);
  const exportStatus = safeString(state?.exportStatus);
  const lastCalendarExport = state?.lastCalendarExport;
  const deletedTasks = useMemo(
    () => sanitizeTasks(state?.deletedTasks),
    [state?.deletedTasks],
  );
  const breakOverrides = useMemo(
    () => sanitizeBreakOverrides(state?.breakOverrides),
    [state?.breakOverrides],
  );
  const scheduleOptions = useMemo(
    () => ({ breakOverrides, energyMode }),
    [breakOverrides, energyMode],
  );

  const tasks = useMemo(() => {
    const stateTasks = sanitizeTasks(state?.tasks);
    if (stateTasks.length > 0) {
      return autoSortEnabled
        ? autoSortTasks(stateTasks, scheduleOptions)
        : scheduleTasks(stateTasks, scheduleOptions);
    }

    return workInput ? createWorkPlan(workInput).tasks : [];
  }, [autoSortEnabled, scheduleOptions, state?.tasks, workInput]);

  useEffect(() => {
    if (state?.workInput === undefined && toolInput) {
      setState((current) => ({
        ...current,
        workInput: toolInput,
        tasks: createWorkPlan(toolInput).tasks,
        energyMode: "Balanced",
        autoSortEnabled: true,
        manualOrderLocked: false,
      }));
    }
  }, [setState, state?.workInput, toolInput]);

  const parsedPreview = useMemo(() => createWorkPlan(workInput), [workInput]);
  const timeline = useMemo(
    () => timelineForTasks(tasks, scheduleOptions),
    [scheduleOptions, tasks],
  );
  const taskById = useMemo(
    () => new Map(tasks.map((task) => [task.id, task])),
    [tasks],
  );
  const overlapIds = useMemo(
    () => overlappingTaskIds(tasks, scheduleOptions),
    [scheduleOptions, tasks],
  );
  const insights = useMemo(() => buildInsights(tasks, timeline.today), [tasks, timeline.today]);
  const recommendations = useMemo(
    () => buildEnergyRecommendations(tasks, timeline.today, energyMode),
    [energyMode, tasks, timeline.today],
  );

  useEffect(() => {
    if (pendingOverlap) {
      return;
    }

    const overlap = tasks
      .map((task) => findTaskOverlap(tasks, task.id, scheduleOptions))
      .find((item): item is NonNullable<typeof item> => Boolean(item));

    if (overlap) {
      setPendingOverlap({
        taskId: overlap.taskId,
        conflictTaskId: overlap.otherTaskId,
        nextTasks: tasks,
      });
    }
  }, [pendingOverlap, scheduleOptions, tasks]);

  const commitTasks = (
    nextTasks: PlannerTask[],
    options: { autoSort?: boolean; autoSortEnabled?: boolean } = {},
  ) => {
    setState((current) => {
      const nextAutoSortEnabled =
        options.autoSortEnabled ?? getAutoSortEnabled(current);
      const shouldAutoSort = options.autoSort ?? nextAutoSortEnabled;
      const currentOptions = {
        breakOverrides: sanitizeBreakOverrides(current.breakOverrides),
        energyMode: getEnergyMode(current),
      };
      const scheduled = shouldAutoSort
        ? autoSortTasks(nextTasks, currentOptions)
        : scheduleTasks(nextTasks, currentOptions);

      return {
        ...current,
        tasks: scheduled,
        autoSortEnabled: nextAutoSortEnabled,
        manualOrderLocked: !nextAutoSortEnabled,
        exportStatus: "",
      };
    });
  };

  const updateInput = (nextInput: string) => {
    setState((current) => {
      const currentTasks = sanitizeTasks(current.tasks);
      const isAutoSortEnabled = getAutoSortEnabled(current);

      return {
        ...current,
        workInput: nextInput,
        tasks: mergeParsedTasks(currentTasks, nextInput, isAutoSortEnabled, {
          breakOverrides: sanitizeBreakOverrides(current.breakOverrides),
          energyMode: getEnergyMode(current),
        }),
        exportStatus: "",
      };
    });
  };

  const patchTask = (
    id: string,
    patch: Partial<PlannerTask>,
    options: { autoSort?: boolean } = {},
  ) => {
    const next = tasks.map((task) =>
      task.id === id
        ? {
            ...task,
            ...patch,
            estimatedDuration:
              patch.estimatedDuration === undefined
                ? task.estimatedDuration
                : normalizeDuration(patch.estimatedDuration),
          }
        : task,
    );

    commitTasks(next, { autoSort: options.autoSort ?? autoSortEnabled });
  };

  const commitTimelineChange = (changedId: string, nextTasks: PlannerTask[]) => {
    const scheduled = autoSortEnabled
      ? autoSortTasks(nextTasks, scheduleOptions)
      : scheduleTasks(nextTasks, scheduleOptions);
    const overlap = findTaskOverlap(scheduled, changedId, scheduleOptions);

    if (overlap) {
      setState((current) => ({
        ...current,
        tasks: scheduled,
        autoSortEnabled: getAutoSortEnabled(current),
        manualOrderLocked: !getAutoSortEnabled(current),
        exportStatus: "",
      }));
      setPendingOverlap({
        taskId: overlap.taskId,
        conflictTaskId: overlap.otherTaskId,
        nextTasks: scheduled,
      });
      return;
    }

    commitTasks(scheduled, { autoSort: false });
  };

  const updatePriority = (id: string, priority: Priority) => {
    if (isTaskCompleted(id, tasks)) {
      return;
    }

    const next = tasks.map((task) => (task.id === id ? { ...task, priority } : task));
    commitTasks(next, { autoSort: autoSortEnabled });
  };

  const updateTitle = (id: string, title: string) => {
    if (isTaskCompleted(id, tasks)) {
      return;
    }

    patchTask(id, {
      title,
      workType: getTaskWorkType(title),
    });
  };

  const updateStartTime = (id: string, value: string) => {
    if (isTaskCompleted(id, tasks)) {
      return;
    }

    const startMinutes = timeToMinutes(value);
    if (startMinutes === null) {
      return;
    }

    const next = tasks.map((task) =>
      task.id === id
        ? { ...task, startMinutes, lockedStart: true, allowOverlap: false }
        : task,
    );
    commitTimelineChange(id, next);
  };

  const updateDuration = (id: string, value: number) => {
    if (isTaskCompleted(id, tasks)) {
      return;
    }

    const next = tasks.map((task) =>
      task.id === id
        ? {
            ...task,
            estimatedDuration: normalizeDuration(value),
            allowOverlap: false,
          }
        : task,
    );
    commitTimelineChange(id, next);
  };

  const deleteTask = (id: string) => {
    setState((current) => {
      const currentOptions = {
        breakOverrides: sanitizeBreakOverrides(current.breakOverrides),
        energyMode: getEnergyMode(current),
      };
      const currentTasks = scheduleTasks(sanitizeTasks(current.tasks), currentOptions);
      const deletedTask = currentTasks.find((task) => task.id === id);

      if (!deletedTask) {
        return current;
      }

      return {
        ...current,
        tasks: scheduleTasks(currentTasks.filter((task) => task.id !== id), currentOptions),
        deletedTasks: [
          deletedTask,
          ...sanitizeTasks(current.deletedTasks).filter((task) => task.id !== id),
        ].slice(0, 8),
        exportStatus: "",
      };
    });
  };

  const restoreDeletedTask = (id: string) => {
    setState((current) => {
      const deleted = sanitizeTasks(current.deletedTasks);
      const restoredTask = deleted.find((task) => task.id === id);
      if (!restoredTask) {
        return current;
      }

      const currentTasks = sanitizeTasks(current.tasks);
      const nextTasks = [...currentTasks, { ...restoredTask, completed: false }];
      const isAutoSortEnabled = getAutoSortEnabled(current);

      return {
        ...current,
        tasks: isAutoSortEnabled
          ? autoSortTasks(nextTasks, {
              breakOverrides: sanitizeBreakOverrides(current.breakOverrides),
              energyMode: getEnergyMode(current),
            })
          : scheduleTasks(nextTasks, {
              breakOverrides: sanitizeBreakOverrides(current.breakOverrides),
              energyMode: getEnergyMode(current),
            }),
        deletedTasks: deleted.filter((task) => task.id !== id),
        exportStatus: "",
      };
    });
  };

  const toggleCompleted = (id: string) => {
    patchTask(id, {
      completed: !tasks.find((task) => task.id === id)?.completed,
    }, { autoSort: false });
  };

  const toggleDeferred = (id: string) => {
    if (isTaskCompleted(id, tasks)) {
      return;
    }

    const next = tasks.map((task) =>
      task.id === id ? { ...task, deferred: !task.deferred, lockedStart: false } : task,
    );
    commitTasks(next, { autoSort: autoSortEnabled });
  };

  const toggleNote = (id: string) => {
    const task = tasks.find((item) => item.id === id);
    patchTask(id, { notesOpen: !task?.notesOpen }, { autoSort: false });
  };

  const updateNote = (id: string, note: string) => {
    if (isTaskCompleted(id, tasks)) {
      return;
    }

    patchTask(id, { note, notesOpen: true }, { autoSort: false });
  };

  const moveTaskByArrow = (
    id: string,
    direction: MoveDirection,
    orderedTaskIds: string[],
  ) => {
    const task = tasks.find((item) => item.id === id);
    if (!task || task.completed) {
      return;
    }

    const currentIndex = orderedTaskIds.indexOf(id);
    const targetId = orderedTaskIds[currentIndex + (direction === "up" ? -1 : 1)];
    const targetTask = tasks.find((item) => item.id === targetId);
    if (!targetTask || targetTask.completed) {
      return;
    }

    commitTasks(moveTaskIntoTimelineSlot(tasks, id, targetId), {
      autoSort: false,
      autoSortEnabled: false,
    });
  };

  const toggleAutoSort = () => {
    setState((current) => {
      const nextAutoSortEnabled = !getAutoSortEnabled(current);
      const currentTasks = sanitizeTasks(current.tasks);

      return {
        ...current,
        tasks: nextAutoSortEnabled
          ? autoSortTasks(currentTasks, {
              breakOverrides: sanitizeBreakOverrides(current.breakOverrides),
              energyMode: getEnergyMode(current),
            })
          : scheduleTasks(currentTasks, {
              breakOverrides: sanitizeBreakOverrides(current.breakOverrides),
              energyMode: getEnergyMode(current),
            }),
        autoSortEnabled: nextAutoSortEnabled,
        manualOrderLocked: !nextAutoSortEnabled,
        exportStatus: "",
      };
    });
  };

  const updateEnergyMode = (nextEnergyMode: EnergyMode) => {
    setState((current) => {
      const currentTasks = sanitizeTasks(current.tasks);
      const isAutoSortEnabled = getAutoSortEnabled(current);
      const currentOptions = {
        breakOverrides: sanitizeBreakOverrides(current.breakOverrides),
        energyMode: nextEnergyMode,
      };

      return {
        ...current,
        energyMode: nextEnergyMode,
        tasks: isAutoSortEnabled
          ? autoSortTasks(currentTasks, currentOptions)
          : scheduleTasks(currentTasks, currentOptions),
        exportStatus: "",
      };
    });
  };

  const syncToCalendar = () => {
    const calendarExport = prepareCalendarExport(tasks, scheduleOptions);
    setState((current) => ({
      ...current,
      lastCalendarExport: calendarExport,
      exportStatus: "Sync successful",
    }));
  };

  const downloadCalendarFile = () => {
    const calendarExport = prepareCalendarExport(tasks, scheduleOptions);
    const taskEvents = scheduledTaskEvents(calendarExport);
    if (taskEvents.length === 0) {
      return;
    }

    downloadIcsFile(buildIcsCalendar(calendarExport.generatedAt, taskEvents));
  };

  const allowOverlap = () => {
    if (!pendingOverlap) {
      return;
    }

    const next = pendingOverlap.nextTasks.map((task) =>
      task.id === pendingOverlap.taskId ? { ...task, allowOverlap: true } : task,
    );
    commitTasks(next, { autoSort: autoSortEnabled });
    setPendingOverlap(null);
  };

  const autoRescheduleOverlap = () => {
    if (!pendingOverlap) {
      return;
    }

    const next = autoRescheduleTask(
      pendingOverlap.nextTasks,
      pendingOverlap.taskId,
      scheduleOptions,
    );
    commitTasks(next, { autoSort: autoSortEnabled });
    setPendingOverlap(null);
  };

  const updateBreakDuration = (id: string, duration: number) => {
    setState((current) => {
      const overrides = sanitizeBreakOverrides(current.breakOverrides);
      return {
        ...current,
        breakOverrides: {
          ...overrides,
          [id]: {
            id,
            duration: normalizeBreakDurationInput(duration),
            deleted: false,
          },
        },
        exportStatus: "",
      };
    });
  };

  const deleteBreak = (id: string) => {
    setState((current) => {
      const overrides = sanitizeBreakOverrides(current.breakOverrides);
      return {
        ...current,
        breakOverrides: {
          ...overrides,
          [id]: {
            id,
            duration: overrides[id]?.duration ?? 15,
            deleted: true,
          },
        },
        exportStatus: "",
      };
    });
  };

  return (
    <main
      className={`${theme === "dark" ? "dark" : ""} w-full bg-[#f7f8fa] p-2 text-zinc-950 dark:bg-[#0d0f13] dark:text-zinc-100 sm:p-4`}
      data-llm={`Cognitive daily planner with ${tasks.length} tasks. Energy mode is ${energyMode}. Autosort is ${autoSortEnabled ? "on" : "off"}.`}
    >
      <div className="mx-auto grid w-full max-w-7xl grid-cols-1 overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-[0_24px_70px_rgba(15,23,42,0.08)] dark:border-zinc-800 dark:bg-zinc-950 lg:grid-cols-[minmax(310px,0.78fr)_minmax(0,1.22fr)]">
        <section className="border-b border-zinc-200 bg-zinc-50/70 dark:border-zinc-800 dark:bg-zinc-950 lg:border-b-0 lg:border-r">
          <div className="border-b border-zinc-200 px-5 py-4 dark:border-zinc-800">
            <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Input
            </p>
            <h1 className="mt-1 text-xl font-semibold text-zinc-950 dark:text-white">
              Cognitive Workday Planner
            </h1>
          </div>
          <textarea
            value={workInput}
            onChange={(event) => updateInput(event.target.value)}
            placeholder={SAMPLE_PLACEHOLDER}
            aria-label="Unstructured task input"
            className="block min-h-[450px] w-full resize-none border-0 bg-transparent px-5 py-4 text-sm leading-6 text-zinc-900 outline-none placeholder:text-zinc-400 focus:ring-0 dark:text-zinc-100 dark:placeholder:text-zinc-600"
          />
        </section>

        <section className="min-w-0">
          <div className="border-b border-zinc-200 px-5 py-4 dark:border-zinc-800">
            <div>
              <div>
                <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  Timeline
                </p>
                <h2 className="mt-1 text-xl font-semibold text-zinc-950 dark:text-white">
                  Today — {formatCurrentDate()}
                </h2>
              </div>
              <div className="mt-3 flex items-center gap-3">
                <EnergyModeSelector
                  value={energyMode}
                  onChange={updateEnergyMode}
                />
                <div className="ml-auto flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={toggleAutoSort}
                    aria-pressed={autoSortEnabled}
                    className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold shadow-sm transition ${
                      autoSortEnabled
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300"
                        : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:bg-zinc-900"
                    }`}
                  >
                    <span
                      className={`size-2 rounded-full ${
                        autoSortEnabled ? "bg-emerald-500" : "bg-zinc-400"
                      }`}
                      aria-hidden
                    />
                    Autosort {autoSortEnabled ? "On" : "Off"}
                  </button>
                  <button
                    type="button"
                    onClick={syncToCalendar}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-950 px-3 py-2 text-xs font-semibold text-white shadow-sm hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200"
                  >
                    <CalendarPlus className="size-3.5" aria-hidden />
                    Sync to Calendar
                  </button>
                </div>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap gap-2 text-xs text-zinc-500 dark:text-zinc-400">
              <span className="rounded-md border border-zinc-200 bg-white px-2 py-1 dark:border-zinc-800 dark:bg-zinc-950">
                {tasks.length} tasks
              </span>
              <span className="rounded-md border border-zinc-200 bg-white px-2 py-1 dark:border-zinc-800 dark:bg-zinc-950">
                {energyMode}
              </span>
              {parsedPreview.summary.duplicateCount > 0 ? (
                <span className="rounded-md border border-zinc-200 bg-white px-2 py-1 dark:border-zinc-800 dark:bg-zinc-950">
                  {parsedPreview.summary.duplicateCount} repeated tasks kept
                </span>
              ) : null}
            </div>

            {exportStatus && lastCalendarExport ? (
              <CalendarExportPreview
                calendarExport={lastCalendarExport}
                onDownload={downloadCalendarFile}
              />
            ) : null}

            {recommendations.length > 0 ? (
              <EnergyRecommendations recommendations={recommendations} />
            ) : null}

            {insights.length > 0 ? (
              <div className="mt-3 space-y-2">
                <div className="flex flex-wrap gap-2">
                {insights.map((insight) => (
                  <button
                    key={insight.id}
                    type="button"
                    onClick={() =>
                      setExpandedInsight((current) =>
                        current === insight.id ? null : insight.id,
                      )
                    }
                    className="rounded-full border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-xs text-zinc-600 transition hover:border-zinc-300 hover:bg-white dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:bg-zinc-900"
                  >
                    {insight.label}
                  </button>
                ))}
                </div>
                {expandedInsight ? (
                  <InsightPanel insight={insights.find((item) => item.id === expandedInsight)} />
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="space-y-7 px-5 py-5">
            {isPending ? (
              <EmptyState label="Structuring tasks..." />
            ) : tasks.length > 0 || deletedTasks.length > 0 ? (
              <>
                <PlannerSection
                  title={`Today — ${formatCurrentDate()}`}
                  items={timeline.today}
                  taskById={taskById}
                  overlapIds={overlapIds}
                  onTitleChange={updateTitle}
                  onPriorityChange={updatePriority}
                  onStartChange={updateStartTime}
                  onDurationChange={updateDuration}
                  onBreakDurationChange={updateBreakDuration}
                  onDeleteBreak={deleteBreak}
                  onMoveTask={moveTaskByArrow}
                  onNoteChange={updateNote}
                  onToggleNote={toggleNote}
                  onDelete={deleteTask}
                  onMoveDay={toggleDeferred}
                  onToggleDone={toggleCompleted}
                />
                <PlannerSection
                  title="Tomorrow"
                  items={timeline.tomorrow}
                  taskById={taskById}
                  overlapIds={overlapIds}
                  onTitleChange={updateTitle}
                  onPriorityChange={updatePriority}
                  onStartChange={updateStartTime}
                  onDurationChange={updateDuration}
                  onBreakDurationChange={updateBreakDuration}
                  onDeleteBreak={deleteBreak}
                  onMoveTask={moveTaskByArrow}
                  onNoteChange={updateNote}
                  onToggleNote={toggleNote}
                  onDelete={deleteTask}
                  onMoveDay={toggleDeferred}
                  onToggleDone={toggleCompleted}
                />
                <DeletedSection
                  tasks={deletedTasks}
                  onRestore={restoreDeletedTask}
                />
              </>
            ) : (
              <EmptyState label="Paste chaotic tasks to build a clean workday." />
            )}
          </div>
        </section>
      </div>
      {pendingOverlap ? (
        <OverlapPrompt
          task={pendingOverlap.nextTasks.find((task) => task.id === pendingOverlap.taskId)}
          conflict={pendingOverlap.nextTasks.find(
            (task) => task.id === pendingOverlap.conflictTaskId,
          )}
          onAllow={allowOverlap}
          onAutoReschedule={autoRescheduleOverlap}
        />
      ) : null}
    </main>
  );
}

function EnergyModeSelector({
  value,
  onChange,
}: {
  value: EnergyMode;
  onChange: (value: EnergyMode) => void;
}) {
  return (
    <div
      className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white p-1 shadow-sm dark:border-zinc-800 dark:bg-zinc-950"
      aria-label="Energy mode"
    >
      {ENERGY_MODES.map((mode) => (
        <button
          key={mode}
          type="button"
          onClick={() => onChange(mode)}
          aria-pressed={value === mode}
          className={`rounded-md px-2.5 py-1.5 text-xs font-semibold transition ${
            value === mode
              ? "bg-zinc-950 text-white shadow-sm dark:bg-white dark:text-zinc-950"
              : "text-zinc-500 hover:bg-zinc-50 hover:text-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-200"
          }`}
        >
          {mode}
        </button>
      ))}
    </div>
  );
}

function EnergyRecommendations({
  recommendations,
}: {
  recommendations: EnergyRecommendation[];
}) {
  return (
    <div className="mt-3 grid gap-2 md:grid-cols-2">
      {recommendations.map((recommendation) => (
        <div
          key={recommendation.id}
          className="rounded-xl border border-zinc-200 bg-zinc-50/80 px-3 py-2 text-xs text-zinc-600 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/45 dark:text-zinc-400"
        >
          <p className="font-semibold text-zinc-800 dark:text-zinc-200">
            {recommendation.title}
          </p>
          <p className="mt-1 leading-5">{recommendation.detail}</p>
          {recommendation.taskTitles.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {recommendation.taskTitles.map((title) => (
                <span
                  key={title}
                  className="rounded-full border border-zinc-200 bg-white px-2 py-0.5 font-medium text-zinc-600 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300"
                >
                  {title}
                </span>
              ))}
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );
}

function CalendarExportPreview({
  calendarExport,
  onDownload,
}: {
  calendarExport: CalendarExport;
  onDownload: () => void;
}) {
  const events = scheduledTaskEvents(calendarExport);

  return (
    <div
      className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 shadow-sm dark:border-emerald-900/70 dark:bg-emerald-950/20"
      aria-live="polite"
    >
      <div className="flex flex-wrap items-start gap-3">
        <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-600 dark:text-emerald-300" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-emerald-900 dark:text-emerald-100">
            Sync successful
          </p>
          <p className="mt-0.5 text-xs text-emerald-700 dark:text-emerald-300">
            {events.length} {events.length === 1 ? "event" : "events"} added to your calendar
          </p>
        </div>
        <button
          type="button"
          onClick={onDownload}
          disabled={events.length === 0}
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-emerald-300 dark:text-emerald-950 dark:hover:bg-emerald-200"
        >
          <Download className="size-3.5" aria-hidden />
          Download .ics
        </button>
      </div>

      {events.length > 0 ? (
        <div className="mt-3 overflow-hidden rounded-lg border border-emerald-200 bg-white/80 dark:border-emerald-900/70 dark:bg-zinc-950/70">
          <div className="grid grid-cols-[minmax(0,1fr)_88px_88px] gap-2 border-b border-emerald-100 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-emerald-700 dark:border-emerald-900 dark:text-emerald-300">
            <span>Title</span>
            <span>Start</span>
            <span>End</span>
          </div>
          <div className="divide-y divide-emerald-100 dark:divide-emerald-900/70">
            {events.map((event) => (
              <div
                key={event.id}
                className="grid grid-cols-[minmax(0,1fr)_88px_88px] gap-2 px-3 py-2 text-xs text-zinc-700 dark:text-zinc-300"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium text-zinc-950 dark:text-white">
                    {event.title}
                  </p>
                  <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-500">
                    {event.eventType === "break" ? "Break" : event.workType ?? "Task"}
                  </p>
                </div>
                <span className="tabular-nums text-zinc-600 dark:text-zinc-400">
                  {formatEventTime(event, "start")}
                </span>
                <span className="tabular-nums text-zinc-600 dark:text-zinc-400">
                  {formatEventTime(event, "end")}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function PlannerSection({
  title,
  items,
  taskById,
  overlapIds,
  onTitleChange,
  onPriorityChange,
  onStartChange,
  onDurationChange,
  onBreakDurationChange,
  onDeleteBreak,
  onMoveTask,
  onNoteChange,
  onToggleNote,
  onDelete,
  onMoveDay,
  onToggleDone,
}: {
  title: string;
  items: TimelineItem[];
  taskById: Map<string, PlannerTask>;
  overlapIds: Set<string>;
  onTitleChange: (id: string, title: string) => void;
  onPriorityChange: (id: string, priority: Priority) => void;
  onStartChange: (id: string, value: string) => void;
  onDurationChange: (id: string, value: number) => void;
  onBreakDurationChange: (id: string, duration: number) => void;
  onDeleteBreak: (id: string) => void;
  onMoveTask: (id: string, direction: MoveDirection, orderedTaskIds: string[]) => void;
  onNoteChange: (id: string, note: string) => void;
  onToggleNote: (id: string) => void;
  onDelete: (id: string) => void;
  onMoveDay: (id: string) => void;
  onToggleDone: (id: string) => void;
}) {
  if (items.length === 0) {
    return null;
  }

  const movableTaskIds = items.reduce<string[]>((ids, item) => {
    const task = item.kind === "task" ? taskById.get(item.taskId) : undefined;
    if (task && !task.completed && !ids.includes(task.id)) {
      ids.push(task.id);
    }

    return ids;
  }, []);

  return (
    <section className="space-y-3">
      <div className="flex items-center gap-3">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
          {title}
        </h3>
        <div className="h-px flex-1 bg-zinc-200 dark:bg-zinc-800" />
      </div>
      <div className="space-y-3">
        {items.map((item) => {
          if (item.kind === "break") {
            return (
              <BreakRow
                key={item.id}
                item={item}
                onDurationChange={onBreakDurationChange}
                onDelete={onDeleteBreak}
              />
            );
          }

          const task = taskById.get(item.taskId);
          if (!task) {
            return null;
          }

          return (
            <TaskCard
              key={item.id}
              segment={item}
              task={task}
              overlapping={overlapIds.has(task.id)}
              canMoveUp={movableTaskIds.indexOf(task.id) > 0}
              canMoveDown={movableTaskIds.indexOf(task.id) < movableTaskIds.length - 1}
              onMoveUp={() => onMoveTask(task.id, "up", movableTaskIds)}
              onMoveDown={() => onMoveTask(task.id, "down", movableTaskIds)}
              onTitleChange={onTitleChange}
              onPriorityChange={onPriorityChange}
              onStartChange={onStartChange}
              onDurationChange={onDurationChange}
              onNoteChange={onNoteChange}
              onToggleNote={onToggleNote}
              onDelete={onDelete}
              onMoveDay={onMoveDay}
              onToggleDone={onToggleDone}
            />
          );
        })}
      </div>
    </section>
  );
}

function TaskCard({
  segment,
  task,
  overlapping,
  canMoveUp,
  canMoveDown,
  onMoveUp,
  onMoveDown,
  onTitleChange,
  onPriorityChange,
  onStartChange,
  onDurationChange,
  onNoteChange,
  onToggleNote,
  onDelete,
  onMoveDay,
  onToggleDone,
}: {
  segment: Extract<TimelineItem, { kind: "task" }>;
  task: PlannerTask;
  overlapping: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onTitleChange: (id: string, title: string) => void;
  onPriorityChange: (id: string, priority: Priority) => void;
  onStartChange: (id: string, value: string) => void;
  onDurationChange: (id: string, value: number) => void;
  onNoteChange: (id: string, note: string) => void;
  onToggleNote: (id: string) => void;
  onDelete: (id: string) => void;
  onMoveDay: (id: string) => void;
  onToggleDone: (id: string) => void;
}) {
  const segmentLabel =
    segment.segmentCount > 1
      ? `Session ${segment.segmentIndex}/${segment.segmentCount}`
      : task.workType;
  const cardTone = task.completed
    ? "border-emerald-200 border-l-emerald-500 bg-emerald-50/70 shadow-[0_12px_32px_rgba(16,185,129,0.12)] dark:border-emerald-900/70 dark:bg-emerald-950/20"
    : `${task.workType === "Active" ? "border-l-pink-400" : PRIORITY_CARD_STYLES[task.priority]} border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950`;
  const locked = task.completed;

  return (
    <article
      className={`grid gap-3 rounded-xl border border-l-4 p-3 shadow-sm transition duration-150 ease-out sm:grid-cols-[96px_minmax(0,1fr)] sm:p-4 ${cardTone} ${
        locked ? "" : "hover:-translate-y-0.5 hover:shadow-md dark:hover:border-zinc-700"
      } ${
        overlapping ? "bg-cyan-50/45 ring-1 ring-cyan-300 dark:bg-cyan-950/10 dark:ring-cyan-700" : ""
      } ${
        locked ? "cursor-default opacity-80 hover:translate-y-0" : "cursor-default"
      }`}
    >
      <div className="flex items-center justify-between gap-2 sm:block">
        <div className="tabular-nums text-sm font-semibold text-zinc-950 dark:text-white">
          {segment.scheduledTime}
        </div>
        <div className="mt-0 text-xs text-zinc-500 dark:text-zinc-400 sm:mt-1">
          {segmentLabel}
        </div>
      </div>

      <div className="min-w-0 space-y-3">
        <div className="flex min-w-0 items-start gap-2">
          <button
            type="button"
            onClick={() => onToggleDone(task.id)}
            aria-label={task.completed ? "Mark not done" : "Mark done"}
            className="mt-1 shrink-0 text-zinc-400 transition hover:text-emerald-600"
          >
            {task.completed ? (
              <CheckCircle2 className="size-5 text-emerald-600" />
            ) : (
              <Circle className="size-5" />
            )}
          </button>
          <div className="min-w-0 flex-1">
            <input
              value={task.title}
              onChange={(event) => onTitleChange(task.id, event.target.value)}
              disabled={locked}
              aria-label="Task title"
              className={`w-full min-w-0 border-0 bg-transparent p-0 text-sm font-semibold leading-5 text-zinc-950 outline-none placeholder:text-zinc-400 focus:ring-0 dark:text-white ${
                task.completed ? "text-emerald-800 line-through dark:text-emerald-200" : ""
              } disabled:cursor-default`}
            />
            <div className="mt-2 flex flex-wrap gap-2">
              <span
                className={`rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${WORK_TYPE_STYLES[task.workType]}`}
              >
                {task.workType}
              </span>
              {segment.segmentCount > 1 ? (
                <span className="rounded-full bg-zinc-100 px-2.5 py-1 text-xs font-semibold text-zinc-600 ring-1 ring-zinc-200 dark:bg-zinc-900 dark:text-zinc-400 dark:ring-zinc-800">
                  Split for focus
                </span>
              ) : null}
              {overlapping ? (
                <span className="rounded-full bg-cyan-50 px-2.5 py-1 text-xs font-semibold text-cyan-700 ring-1 ring-cyan-200 dark:bg-cyan-950/30 dark:text-cyan-300 dark:ring-cyan-900">
                  Overlap
                </span>
              ) : null}
            </div>
          </div>
          <div className="mt-0.5 flex shrink-0 overflow-hidden rounded-md border border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900/60">
            <button
              type="button"
              onClick={onMoveUp}
              disabled={locked || !canMoveUp}
              aria-label="Move task up"
              className="border-r border-zinc-200 px-1.5 py-1 text-zinc-400 transition hover:bg-white hover:text-zinc-700 disabled:cursor-not-allowed disabled:opacity-35 dark:border-zinc-800 dark:hover:bg-zinc-950 dark:hover:text-zinc-200"
            >
              <ArrowUp className="size-3.5" aria-hidden />
            </button>
            <button
              type="button"
              onClick={onMoveDown}
              disabled={locked || !canMoveDown}
              aria-label="Move task down"
              className="px-1.5 py-1 text-zinc-400 transition hover:bg-white hover:text-zinc-700 disabled:cursor-not-allowed disabled:opacity-35 dark:hover:bg-zinc-950 dark:hover:text-zinc-200"
            >
              <ArrowDown className="size-3.5" aria-hidden />
            </button>
          </div>
        </div>

        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_210px]">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              {PRIORITIES.map((priority) => (
                <button
                  key={priority}
                  type="button"
                  onClick={() => onPriorityChange(task.id, priority)}
                  disabled={locked}
                  className={`rounded-full px-2.5 py-1 text-xs font-semibold ring-1 transition ${
                    task.priority === priority
                      ? PRIORITY_STYLES[priority]
                      : "bg-white text-zinc-500 ring-zinc-200 hover:bg-zinc-50 dark:bg-zinc-950 dark:text-zinc-400 dark:ring-zinc-800 dark:hover:bg-zinc-900"
                  } disabled:cursor-not-allowed disabled:opacity-55`}
                >
                  {priority}
                </button>
              ))}
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  Start
                </span>
                <TimeInput
                  value={task.startMinutes}
                  disabled={locked}
                  onCommit={(value) => onStartChange(task.id, value)}
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  Duration
                </span>
                <DurationInput
                  value={task.estimatedDuration}
                  disabled={locked}
                  onCommit={(value) => onDurationChange(task.id, value)}
                />
              </label>
            </div>
          </div>

          <div className="space-y-2 rounded-lg border border-zinc-200 bg-zinc-50/80 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900/45">
            <label className="flex items-center gap-2 text-xs font-medium text-zinc-500 dark:text-zinc-400">
              <Clock3 className="size-3.5" aria-hidden />
              Resize block
            </label>
            <input
              type="range"
              min={15}
              max={240}
              step={15}
              value={task.estimatedDuration}
              onChange={(event) => onDurationChange(task.id, Number(event.target.value))}
              disabled={locked}
              className="w-full cursor-ew-resize accent-zinc-950 disabled:cursor-not-allowed disabled:opacity-45 dark:accent-white"
              aria-label="Resize task duration"
            />
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {task.estimatedDuration} min
            </p>
          </div>
        </div>

        {task.notesOpen ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3 shadow-inner transition dark:border-amber-900/60 dark:bg-amber-950/20">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-amber-800 dark:text-amber-200">
                Note
              </span>
              <button
                type="button"
                onClick={() => onToggleNote(task.id)}
                className="rounded-md p-1 text-amber-700/70 transition hover:bg-amber-100 hover:text-amber-900 dark:text-amber-200/70 dark:hover:bg-amber-900/40 dark:hover:text-amber-100"
                aria-label="Collapse note"
              >
                <X className="size-3.5" aria-hidden />
              </button>
            </div>
            <textarea
              value={task.note ?? ""}
              onChange={(event) => onNoteChange(task.id, event.target.value)}
              readOnly={locked}
              placeholder="Add reminders, links, meeting details, or thoughts..."
              aria-label="Task notes"
              className="min-h-20 w-full resize-y border-0 bg-transparent p-0 text-sm leading-5 text-zinc-900 outline-none placeholder:text-amber-700/45 focus:ring-0 read-only:cursor-default dark:text-zinc-100 dark:placeholder:text-amber-300/35"
            />
          </div>
        ) : null}

        <div className="flex flex-wrap gap-2">
          <ActionButton onClick={() => onToggleNote(task.id)}>
            <StickyNote className="size-3.5" aria-hidden />
            {task.notesOpen ? "Hide Note" : task.note ? "Show Note" : "Add Note"}
          </ActionButton>
          <ActionButton disabled={locked} onClick={() => onMoveDay(task.id)}>
            <CalendarDays className="size-3.5" aria-hidden />
            {task.deferred ? "Move to Today" : "Move to Tomorrow"}
          </ActionButton>
          <ActionButton onClick={() => onToggleDone(task.id)}>
            <CheckCircle2 className="size-3.5" aria-hidden />
            {task.completed ? "Mark Open" : "Mark Done"}
          </ActionButton>
          <ActionButton onClick={() => onDelete(task.id)}>
            <Trash2 className="size-3.5" aria-hidden />
            Delete
          </ActionButton>
        </div>
      </div>
    </article>
  );
}

function TimeInput({
  value,
  disabled = false,
  onCommit,
}: {
  value: number;
  disabled?: boolean;
  onCommit: (value: string) => void;
}) {
  const [draft, setDraft] = useState(minutesToTime(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(minutesToTime(value));
    }
  }, [focused, value]);

  const commit = () => {
    const normalized = normalizeTimeDraft(draft);
    if (!normalized || timeToMinutes(normalized) === null) {
      setDraft(minutesToTime(value));
      return;
    }

    setDraft(normalized);
    onCommit(normalized);
  };

  return (
    <input
      type="text"
      inputMode="numeric"
      value={draft}
      disabled={disabled}
      onFocus={() => setFocused(true)}
      onBlur={() => {
        setFocused(false);
        commit();
      }}
      onChange={(event) => setDraft(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.currentTarget.blur();
        }
      }}
      placeholder="09:00"
      aria-label="Task start time"
      className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-2 text-sm tabular-nums text-zinc-900 shadow-sm outline-none transition focus:border-zinc-400 disabled:cursor-not-allowed disabled:bg-zinc-50 disabled:text-zinc-400 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100 dark:disabled:bg-zinc-900/60 dark:disabled:text-zinc-600"
    />
  );
}

function DurationInput({
  value,
  disabled = false,
  onCommit,
}: {
  value: number;
  disabled?: boolean;
  onCommit: (value: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(String(value));
    }
  }, [focused, value]);

  const commit = () => {
    const parsed = Number.parseInt(draft, 10);
    if (Number.isNaN(parsed)) {
      setDraft(String(value));
      return;
    }

    const normalized = normalizeDuration(parsed);
    setDraft(String(normalized));
    onCommit(normalized);
  };

  return (
    <div className="flex h-9 items-center rounded-lg border border-zinc-200 bg-white px-2 shadow-sm transition focus-within:border-zinc-400 dark:border-zinc-800 dark:bg-zinc-950">
      <input
        type="text"
        inputMode="numeric"
        value={draft}
        disabled={disabled}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          commit();
        }}
        onChange={(event) => {
          const next = event.target.value.replace(/[^\d]/g, "");
          setDraft(next);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.currentTarget.blur();
          }
        }}
        aria-label="Task duration in minutes"
        className="w-full border-0 bg-transparent p-0 text-sm tabular-nums text-zinc-900 outline-none focus:ring-0 disabled:cursor-not-allowed disabled:text-zinc-400 dark:text-zinc-100 dark:disabled:text-zinc-600"
      />
      <span className="text-xs text-zinc-500 dark:text-zinc-400">min</span>
    </div>
  );
}

function BreakDurationInput({
  value,
  onCommit,
}: {
  value: number;
  onCommit: (value: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(String(value));
    }
  }, [focused, value]);

  const commit = () => {
    const parsed = Number.parseInt(draft, 10);
    if (Number.isNaN(parsed)) {
      setDraft(String(value));
      return;
    }

    const normalized = normalizeBreakDurationInput(parsed);
    setDraft(String(normalized));
    onCommit(normalized);
  };

  return (
    <input
      type="text"
      inputMode="numeric"
      value={draft}
      onFocus={() => setFocused(true)}
      onBlur={() => {
        setFocused(false);
        commit();
      }}
      onChange={(event) => setDraft(event.target.value.replace(/[^\d]/g, ""))}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.currentTarget.blur();
        }
      }}
      className="h-7 w-16 rounded-md border border-zinc-200 bg-white px-1.5 text-xs tabular-nums text-zinc-700 outline-none transition focus:border-zinc-400 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200"
      aria-label="Break duration"
    />
  );
}

function BreakRow({
  item,
  onDurationChange,
  onDelete,
}: {
  item: Extract<TimelineItem, { kind: "break" }>;
  onDurationChange: (id: string, duration: number) => void;
  onDelete: (id: string) => void;
}) {
  return (
    <div className="grid gap-3 rounded-xl border border-dashed border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/45 dark:text-zinc-400 sm:grid-cols-[92px_minmax(0,1fr)_auto] sm:items-center">
      <div className="tabular-nums">{item.scheduledTime}</div>
      <div className="flex flex-wrap items-center gap-2 font-medium">
        <span>Break</span>
        <label className="flex items-center gap-1 font-normal text-zinc-400 dark:text-zinc-500">
          <BreakDurationInput
            value={item.duration}
            onCommit={(duration) => onDurationChange(item.id, duration)}
          />
          min recovery
        </label>
      </div>
      <button
        type="button"
        onClick={() => onDelete(item.id)}
        className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2 py-1.5 text-xs font-medium text-zinc-600 transition hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:bg-zinc-900"
      >
        <Trash2 className="size-3.5" aria-hidden />
        Delete
      </button>
    </div>
  );
}

function DeletedSection({
  tasks,
  onRestore,
}: {
  tasks: PlannerTask[];
  onRestore: (id: string) => void;
}) {
  if (tasks.length === 0) {
    return null;
  }

  return (
    <section className="space-y-3">
      <div className="flex items-center gap-3">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-rose-500 dark:text-rose-300">
          Recently Deleted
        </h3>
        <div className="h-px flex-1 bg-rose-100 dark:bg-rose-950" />
      </div>
      <div className="space-y-2">
        {tasks.map((task) => (
          <div
            key={task.id}
            className="flex items-center justify-between gap-3 rounded-lg border border-rose-100 bg-rose-50/70 px-3 py-2 text-sm text-rose-950 opacity-80 dark:border-rose-950/70 dark:bg-rose-950/20 dark:text-rose-100"
          >
            <div className="min-w-0">
              <p className="truncate font-medium">{task.title}</p>
              <p className="text-xs text-rose-700/70 dark:text-rose-300/70">
                {task.priority} · {task.estimatedDuration} min
              </p>
            </div>
            <button
              type="button"
              onClick={() => onRestore(task.id)}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-rose-200 bg-white/75 px-2.5 py-1.5 text-xs font-semibold text-rose-700 shadow-sm transition hover:bg-white dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200 dark:hover:bg-rose-950"
            >
              <Undo2 className="size-3.5" aria-hidden />
              Restore
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}

function ActionButton({
  children,
  onClick,
  disabled = false,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 shadow-sm transition hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:bg-zinc-900"
    >
      {children}
    </button>
  );
}

function EmptyState({ label }: { label: string }) {
  return (
    <div className="flex min-h-[420px] items-center justify-center rounded-xl border border-dashed border-zinc-200 bg-zinc-50 px-6 text-center text-sm text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/40 dark:text-zinc-500">
      {label}
    </div>
  );
}

function InsightPanel({ insight }: { insight: CognitiveInsight | undefined }) {
  if (!insight) {
    return null;
  }

  return (
    <div className="max-w-xl rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs text-zinc-600 shadow-sm transition dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400">
      <p className="font-semibold text-zinc-800 dark:text-zinc-200">
        {insight.label}
      </p>
      <p className="mt-1 leading-5">{insight.explanation}</p>
      <p className="mt-1 leading-5 text-zinc-500 dark:text-zinc-500">
        {insight.recommendation}
      </p>
    </div>
  );
}

function OverlapPrompt({
  task,
  conflict,
  onAllow,
  onAutoReschedule,
}: {
  task: PlannerTask | undefined;
  conflict: PlannerTask | undefined;
  onAllow: () => void;
  onAutoReschedule: () => void;
}) {
  return (
    <div className="fixed inset-x-3 bottom-4 z-50 mx-auto max-w-md rounded-2xl border border-amber-200 bg-white p-4 shadow-[0_18px_60px_rgba(15,23,42,0.18)] dark:border-amber-900/70 dark:bg-zinc-950">
      <p className="text-sm font-semibold text-zinc-950 dark:text-white">
        This task overlaps another scheduled task.
      </p>
      <p className="mt-1 text-xs leading-5 text-zinc-500 dark:text-zinc-400">
        {task?.title ?? "This task"} conflicts with {conflict?.title ?? "another task"}.
      </p>
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        <button
          type="button"
          onClick={onAllow}
          className="rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs font-semibold text-zinc-700 transition hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:bg-zinc-900"
        >
          Allow overlap
        </button>
        <button
          type="button"
          onClick={onAutoReschedule}
          className="rounded-lg bg-zinc-950 px-3 py-2 text-xs font-semibold text-white transition hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200"
        >
          Auto-reschedule
        </button>
      </div>
    </div>
  );
}

function buildInsights(
  tasks: PlannerTask[],
  todayItems: TimelineItem[],
): CognitiveInsight[] {
  const activeToday = tasks.filter((task) => !task.deferred && !task.completed);
  const deepCount = activeToday.filter((task) => task.workType === "Deep Work").length;
  const deepMinutes = activeToday
    .filter((task) => task.workType === "Deep Work")
    .reduce((total, task) => total + task.estimatedDuration, 0);
  const contextSwitches = todayItems
    .filter((item): item is Extract<TimelineItem, { kind: "task" }> => item.kind === "task")
    .reduce(
      (state, item) => {
        if (state.previous && state.previous !== item.workType) {
          state.switches += 1;
        }
        state.previous = item.workType;
        return state;
      },
      { previous: "" as WorkType | "", switches: 0 },
    ).switches;

  const insights: CognitiveInsight[] = [];
  if (deepCount >= 3 || deepMinutes >= 210) {
    insights.push({
      id: "high-cognitive-load",
      label: "High cognitive load detected",
      explanation:
        "Several demanding tasks are concentrated in the same day, which can reduce decision quality as focus energy drops.",
      recommendation: "Consider moving one deep work item later or protecting a longer recovery gap.",
    });
  }
  if (contextSwitches >= 4) {
    insights.push({
      id: "context-switching",
      label: "Too many context switches",
      explanation:
        "Frequent switching between unrelated tasks can reduce focus quality and increase mental fatigue.",
      recommendation: "Try batching similar tasks together before returning to deep work.",
    });
  }
  if (todayItems.some((item) => item.kind === "break")) {
    insights.push({
      id: "recovery-breaks",
      label: "Recovery recommended",
      explanation:
        "Your plan includes sustained focus blocks, so short recovery breaks help reset attention before the next session.",
      recommendation: "Use breaks away from the task surface when possible.",
    });
  }

  return insights.slice(0, 3);
}

function buildEnergyRecommendations(
  tasks: PlannerTask[],
  todayItems: TimelineItem[],
  energyMode: EnergyMode,
): EnergyRecommendation[] {
  const activeToday = tasks.filter((task) => !task.deferred && !task.completed);
  if (activeToday.length === 0) {
    return [];
  }

  const totalMinutes = activeToday.reduce(
    (total, task) => total + task.estimatedDuration,
    0,
  );
  const deepTasks = activeToday
    .filter((task) => task.workType === "Deep Work")
    .sort((a, b) => b.estimatedDuration - a.estimatedDuration);
  const lighterTasks = activeToday
    .filter((task) =>
      task.workType === "Admin" ||
      task.workType === "Meeting" ||
      task.workType === "Active" ||
      task.workType === "Personal",
    )
    .sort((a, b) => lightTaskRank(a) - lightTaskRank(b));
  const contextSwitches = todayItems
    .filter((item): item is Extract<TimelineItem, { kind: "task" }> => item.kind === "task")
    .reduce(
      (state, item) => {
        if (state.previous && state.previous !== item.workType) {
          state.switches += 1;
        }
        state.previous = item.workType;
        return state;
      },
      { previous: "" as WorkType | "", switches: 0 },
    ).switches;

  if (energyMode === "Low Energy") {
    const bestFit = lighterTasks.length > 0
      ? lighterTasks
      : [...activeToday].sort((a, b) => a.estimatedDuration - b.estimatedDuration);
    const recommendations: EnergyRecommendation[] = [
      {
        id: "low-energy-best",
        title: "Best fit for today",
        detail: "Start with lower-friction work and keep the day recoverable.",
        taskTitles: bestFit.slice(0, 3).map((task) => task.title),
      },
    ];
    const postpone = deepTasks
      .filter((task) => task.estimatedDuration >= 60 || totalMinutes > 270)
      .slice(0, 3);

    if (postpone.length > 0) {
      recommendations.push({
        id: "low-energy-postpone",
        title: "Consider moving to tomorrow",
        detail: "These tasks ask for more focus than a low-energy day may support well.",
        taskTitles: postpone.map((task) => task.title),
      });
    }

    return recommendations;
  }

  if (energyMode === "High Focus") {
    const focusTargets = deepTasks.length > 0
      ? deepTasks
      : [...activeToday].sort((a, b) => priorityWeight(a.priority) - priorityWeight(b.priority));
    const recommendations: EnergyRecommendation[] = [
      {
        id: "high-focus-deep",
        title: "Best deep work targets",
        detail: "Use the first half of the day for the most demanding work.",
        taskTitles: focusTargets.slice(0, 3).map((task) => task.title),
      },
    ];
    const later = activeToday
      .filter((task) => task.priority === "Low" && task.workType !== "Deep Work")
      .slice(0, 3);

    if (later.length > 0 && totalMinutes > 300) {
      recommendations.push({
        id: "high-focus-later",
        title: "Save for later",
        detail: "Lower-value items can move aside to protect the focus window.",
        taskTitles: later.map((task) => task.title),
      });
    }

    return recommendations;
  }

  const balancedToday = [...deepTasks.slice(0, 1), ...lighterTasks.slice(0, 2)]
    .filter(Boolean)
    .map((task) => task.title);
  const recommendations: EnergyRecommendation[] = [
    {
      id: "balanced-mix",
      title: "Best mix for today",
      detail: "Keep one meaningful focus block and balance it with lighter work.",
      taskTitles: balancedToday,
    },
  ];

  if (contextSwitches >= 4) {
    recommendations.push({
      id: "balanced-batch",
      title: "Batch similar work",
      detail: "A little grouping can reduce switching without changing your day.",
      taskTitles: lighterTasks
        .filter((task) => task.workType === "Admin" || task.workType === "Meeting")
        .slice(0, 3)
        .map((task) => task.title),
    });
  }

  return recommendations;
}

function lightTaskRank(task: PlannerTask): number {
  if (task.workType === "Admin") {
    return 0;
  }

  if (task.workType === "Meeting") {
    return 1;
  }

  if (task.workType === "Active" || task.workType === "Personal") {
    return 2;
  }

  return 3;
}

function priorityWeight(priority: Priority): number {
  if (priority === "High") {
    return 0;
  }

  if (priority === "Medium") {
    return 1;
  }

  return 2;
}

function getAutoSortEnabled(state: PlannerViewState | undefined): boolean {
  if (typeof state?.autoSortEnabled === "boolean") {
    return state.autoSortEnabled;
  }

  return !Boolean(state?.manualOrderLocked);
}

function getEnergyMode(state: PlannerViewState | undefined): EnergyMode {
  return isEnergyMode(state?.energyMode) ? state.energyMode : "Balanced";
}

function isTaskCompleted(id: string, tasks: PlannerTask[]): boolean {
  return Boolean(tasks.find((task) => task.id === id)?.completed);
}

function moveTaskIntoTimelineSlot(
  tasks: PlannerTask[],
  taskId: string,
  targetId: string,
): PlannerTask[] {
  if (taskId === targetId) {
    return tasks;
  }

  const task = tasks.find((item) => item.id === taskId);
  const target = tasks.find((item) => item.id === targetId);
  if (!task || !target || task.deferred !== target.deferred) {
    return tasks;
  }

  const next = [...tasks];
  const from = next.findIndex((item) => item.id === taskId);
  const to = next.findIndex((item) => item.id === targetId);
  if (from === -1 || to === -1) {
    return tasks;
  }

  const [moved] = next.splice(from, 1);
  if (!moved) {
    return tasks;
  }
  next.splice(to, 0, moved);

  return next.map((item) => {
    if (item.id === taskId) {
      return {
        ...item,
        startMinutes: target.startMinutes,
        lockedStart: true,
        allowOverlap: false,
      };
    }

    if (item.id === targetId) {
      return {
        ...item,
        startMinutes: task.startMinutes,
        lockedStart: true,
        allowOverlap: false,
      };
    }

    return item;
  });
}

function sanitizeBreakOverrides(value: unknown): Record<string, PlannerBreakOverride> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).flatMap(([key, item]) => {
      if (!item || typeof item !== "object") {
        return [];
      }

      const record = item as Record<string, unknown>;
      return [
        [
          key,
          {
            id: typeof record.id === "string" ? record.id : key,
            duration: normalizeBreakDurationInput(
              typeof record.duration === "number" ? record.duration : 15,
            ),
            deleted: typeof record.deleted === "boolean" ? record.deleted : false,
          },
        ],
      ];
    }),
  );
}

function normalizeBreakDurationInput(value: number): number {
  if (!Number.isFinite(value)) {
    return 15;
  }

  return Math.max(10, Math.round(value / 5) * 5);
}

function sanitizeTasks(value: unknown): PlannerTask[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.flatMap((item, index) => {
    if (!item || typeof item !== "object") {
      return [];
    }

    const record = item as Record<string, unknown>;
    const title = typeof record.title === "string" ? record.title.trim() : "";
    if (!title) {
      return [];
    }

    const priority = isPriority(record.priority) ? record.priority : "Medium";
    const estimatedDuration =
      typeof record.estimatedDuration === "number"
        ? record.estimatedDuration
        : typeof record.estimateMinutes === "number"
          ? record.estimateMinutes
          : 30;
    const parsedStart =
      typeof record.startMinutes === "number"
        ? record.startMinutes
        : parseStartFromRange(safeString(record.scheduledTime));
    const workType = isWorkType(record.workType)
      ? record.workType
      : getTaskWorkType(title);

    return [
      {
        id: typeof record.id === "string" ? record.id : `task-${index + 1}`,
        title,
        priority,
        estimatedDuration: normalizeDuration(estimatedDuration),
        startMinutes: parsedStart,
        scheduledTime:
          typeof record.scheduledTime === "string" ? record.scheduledTime : "",
        workType,
        completed: typeof record.completed === "boolean" ? record.completed : false,
        deferred:
          typeof record.deferred === "boolean"
            ? record.deferred
            : record.day === "tomorrow",
        lockedStart: typeof record.lockedStart === "boolean" ? record.lockedStart : false,
        note: typeof record.note === "string" ? record.note : "",
        notesOpen: typeof record.notesOpen === "boolean" ? record.notesOpen : false,
        allowOverlap:
          typeof record.allowOverlap === "boolean" ? record.allowOverlap : false,
      },
    ];
  });
}

function parseStartFromRange(range: string): number {
  const start = range.split(" - ")[0];
  return timeToMinutes(start) ?? 9 * 60;
}

function isPriority(value: unknown): value is Priority {
  return value === "High" || value === "Medium" || value === "Low";
}

function isEnergyMode(value: unknown): value is EnergyMode {
  return value === "Low Energy" || value === "Balanced" || value === "High Focus";
}

function isWorkType(value: unknown): value is WorkType {
  return (
    value === "Deep Work" ||
    value === "Meeting" ||
    value === "Admin" ||
    value === "Active" ||
    value === "Personal"
  );
}

function normalizeTimeDraft(value: string): string | null {
  const trimmed = value.trim();
  const colonMatch = trimmed.match(/^(\d{1,2}):(\d{1,2})$/);
  if (colonMatch?.[1] && colonMatch[2]) {
    const hours = Number.parseInt(colonMatch[1], 10);
    const minutes = Number.parseInt(colonMatch[2], 10);
    if (hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59) {
      return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
    }
  }

  const compactMatch = trimmed.match(/^(\d{1,2})(\d{2})$/);
  if (compactMatch?.[1] && compactMatch[2]) {
    const hours = Number.parseInt(compactMatch[1], 10);
    const minutes = Number.parseInt(compactMatch[2], 10);
    if (hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59) {
      return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
    }
  }

  return null;
}

function safeString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function formatCurrentDate(): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date());
}

function formatEventTime(event: CalendarEvent, edge: "start" | "end"): string {
  const dayLabel = event.day === "tomorrow" ? "Tmr" : "Today";
  return `${dayLabel} ${edge === "start" ? event.startTime : event.endTime}`;
}

function scheduledTaskEvents(calendarExport: CalendarExport): CalendarEvent[] {
  return calendarExport.events.filter(
    (event) =>
      event.eventType === "task" &&
      parseCalendarTime(event.startTime) !== null &&
      parseCalendarTime(event.endTime) !== null,
  );
}

function downloadIcsFile(icsContent: string): void {
  const blob = new Blob([icsContent], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = "cognitive-day-plan.ics";
  link.style.display = "none";
  document.body.append(link);
  link.click();
  link.remove();

  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function buildIcsCalendar(generatedAtValue: string, events: CalendarEvent[]): string {
  const generatedAt = new Date(generatedAtValue);
  const stamp = Number.isNaN(generatedAt.getTime()) ? new Date() : generatedAt;
  const lines = foldIcsLines([
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Cognitive Daily Planner//Calendar Export//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:Cognitive Planner Schedule",
    ...events.flatMap((event) => icsEventLines(event, stamp)),
    "END:VCALENDAR",
  ]);

  return `${lines.join("\r\n")}\r\n`;
}

function icsEventLines(event: CalendarEvent, generatedAt: Date): string[] {
  const description = [
    event.workType ? `${event.workType} task` : "Task",
    event.priority ? `${event.priority} priority` : "",
    `${event.durationMinutes} minutes`,
  ]
    .filter(Boolean)
    .join(", ");

  return [
    "BEGIN:VEVENT",
    `UID:${safeIcsUid(`${event.id}-${generatedAt.toISOString()}`)}@cognitive-daily-planner`,
    `DTSTAMP:${formatIcsUtcDateTime(generatedAt)}`,
    `DTSTART:${formatIcsEventDateTime(generatedAt, event.day, event.startTime)}`,
    `DTEND:${formatIcsEventDateTime(generatedAt, event.day, event.endTime)}`,
    `SUMMARY:${escapeIcsText(event.title)}`,
    `DESCRIPTION:${escapeIcsText(description)}`,
    "END:VEVENT",
  ];
}

function formatIcsEventDateTime(baseDate: Date, day: CalendarEvent["day"], time: string): string {
  const parsed = parseCalendarTime(time);
  const date = new Date(
    baseDate.getFullYear(),
    baseDate.getMonth(),
    baseDate.getDate() + (day === "tomorrow" ? 1 : 0),
    parsed?.hours ?? 0,
    parsed?.minutes ?? 0,
    0,
  );

  return formatIcsUtcDateTime(date);
}

function formatIcsUtcDateTime(date: Date): string {
  return formatIcsDateTime(date, true);
}

function formatIcsDateTime(date: Date, utc: boolean): string {
  const year = utc ? date.getUTCFullYear() : date.getFullYear();
  const month = (utc ? date.getUTCMonth() : date.getMonth()) + 1;
  const day = utc ? date.getUTCDate() : date.getDate();
  const hours = utc ? date.getUTCHours() : date.getHours();
  const minutes = utc ? date.getUTCMinutes() : date.getMinutes();
  const seconds = utc ? date.getUTCSeconds() : date.getSeconds();

  return `${year}${padIcsNumber(month)}${padIcsNumber(day)}T${padIcsNumber(hours)}${padIcsNumber(minutes)}${padIcsNumber(seconds)}${utc ? "Z" : ""}`;
}

function padIcsNumber(value: number): string {
  return String(value).padStart(2, "0");
}

function parseCalendarTime(time: string): { hours: number; minutes: number } | null {
  const match = time.match(/^(\d{2}):(\d{2})$/);
  if (!match?.[1] || !match[2]) {
    return null;
  }

  const hours = Number.parseInt(match[1], 10);
  const minutes = Number.parseInt(match[2], 10);
  if (hours < 0 || minutes < 0 || minutes > 59) {
    return null;
  }

  return { hours, minutes };
}

function foldIcsLines(lines: string[]): string[] {
  return lines.flatMap((line) => {
    if (line.length <= 75) {
      return [line];
    }

    const folded = [line.slice(0, 75)];
    let cursor = 75;
    while (cursor < line.length) {
      folded.push(` ${line.slice(cursor, cursor + 74)}`);
      cursor += 74;
    }

    return folded;
  });
}

function safeIcsUid(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]/g, "-");
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}
