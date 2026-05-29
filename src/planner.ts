export type Priority = "High" | "Medium" | "Low";
export type WorkType = "Deep Work" | "Meeting" | "Admin" | "Active" | "Personal";
export type CalendarDay = "today" | "tomorrow";
export type EnergyMode = "Low Energy" | "Balanced" | "High Focus";

export interface PlannerTask {
  id: string;
  title: string;
  priority: Priority;
  estimatedDuration: number;
  startMinutes: number;
  scheduledTime: string;
  workType: WorkType;
  completed: boolean;
  deferred: boolean;
  lockedStart?: boolean;
  note?: string;
  notesOpen?: boolean;
  allowOverlap?: boolean;
}

export interface TaskSegment {
  id: string;
  kind: "task";
  taskId: string;
  title: string;
  priority: Priority;
  workType: WorkType;
  scheduledTime: string;
  startMinutes: number;
  endMinutes: number;
  duration: number;
  segmentIndex: number;
  segmentCount: number;
  completed: boolean;
  deferred: boolean;
}

export interface BreakBlock {
  id: string;
  kind: "break";
  scheduledTime: string;
  title: string;
  startMinutes: number;
  endMinutes: number;
  duration: number;
  deferred: boolean;
  source: "auto";
}

export type TimelineItem = TaskSegment | BreakBlock;

export interface PlannerSummary {
  taskCount: number;
  duplicateCount: number;
  filteredCount: number;
}

export interface WorkPlan {
  input: string;
  tasks: PlannerTask[];
  summary: PlannerSummary;
}

export interface CalendarEvent {
  id: string;
  title: string;
  day: CalendarDay;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  eventType: "task" | "break";
  priority?: Priority;
  workType?: WorkType;
  sourceTaskId?: string;
}

export interface TaskOverlap {
  taskId: string;
  otherTaskId: string;
}

export interface CalendarExport {
  generatedAt: string;
  events: CalendarEvent[];
}

export interface PlannerBreakOverride {
  id: string;
  duration: number;
  deleted?: boolean;
}

export interface PlannerScheduleOptions {
  breakOverrides?: Record<string, PlannerBreakOverride>;
  energyMode?: EnergyMode;
}

interface ParsedTask {
  title: string;
  priority: Priority;
  estimatedDuration: number;
  workType: WorkType;
  explicitStartMinutes: number | null;
  sourceIndex: number;
}

interface PlannedFocusSegment {
  kind: "focus";
  startMinutes: number;
  endMinutes: number;
  duration: number;
}

interface PlannedFocusBreak {
  kind: "break";
  id: string;
  startMinutes: number;
  endMinutes: number;
  duration: number;
}

type PlannedFocusItem = PlannedFocusSegment | PlannedFocusBreak;

const DEFAULT_WORK_START_MINUTES = 9 * 60;
const MAX_FOCUS_MINUTES = 90;
const BREAK_MINUTES = 15;
const MIN_BREAK_MINUTES = 10;
const MIN_DURATION = 15;
const MAX_DURATION = 240;
const MAX_TASKS = 80;
const DEFAULT_ENERGY_MODE: EnergyMode = "Balanced";

export function createWorkPlan(workInput = ""): WorkPlan {
  const input = workInput.trim();
  const { tasks: parsedTasks, duplicateCount, filteredCount } = parseTaskText(input);
  const orderedTasks = orderSuggestedTasks(parsedTasks).map((task, index) => ({
    id: `task-${index + 1}`,
    title: task.title,
    priority: task.priority,
    estimatedDuration: task.estimatedDuration,
    startMinutes: task.explicitStartMinutes ?? DEFAULT_WORK_START_MINUTES,
    scheduledTime: "",
    workType: task.workType,
    completed: false,
    deferred: false,
    lockedStart: task.explicitStartMinutes !== null,
    allowOverlap: false,
  }));

  return {
    input,
    tasks: scheduleTasks(orderedTasks),
    summary: {
      taskCount: orderedTasks.length,
      duplicateCount,
      filteredCount,
    },
  };
}

export function parseTaskText(input: string): {
  tasks: ParsedTask[];
  duplicateCount: number;
  filteredCount: number;
} {
  const seen = new Map<string, number>();
  const tasks: ParsedTask[] = [];
  let duplicateCount = 0;
  let filteredCount = 0;

  splitIntoFragments(input).forEach((fragment, sourceIndex) => {
    const explicitStartMinutes = extractExplicitStartTime(fragment);
    const title = cleanTaskTitle(fragment);

    if (!title || isNoise(title)) {
      filteredCount += 1;
      return;
    }

    const key = canonicalTaskKey(title);
    const seenCount = seen.get(key) ?? 0;
    if (seenCount > 0) {
      duplicateCount += 1;
    }
    seen.set(key, seenCount + 1);

    tasks.push({
      title,
      priority: suggestPriority(fragment),
      estimatedDuration: suggestDuration(fragment),
      workType: classifyWorkType(fragment),
      explicitStartMinutes,
      sourceIndex,
    });
  });

  return {
    tasks: tasks.slice(0, MAX_TASKS),
    duplicateCount,
    filteredCount,
  };
}

export function scheduleTasks(
  tasks: PlannerTask[],
  options: PlannerScheduleOptions = {},
): PlannerTask[] {
  const today = assignTimes(tasks.filter((task) => !task.deferred), options);
  const tomorrow = assignTimes(tasks.filter((task) => task.deferred), options);
  return [...today, ...tomorrow];
}

export function autoSortTasks(
  tasks: PlannerTask[],
  options: PlannerScheduleOptions = {},
): PlannerTask[] {
  const energyMode = normalizeEnergyMode(options.energyMode);
  const withIndex = tasks.map((task, index) => ({ task, index }));
  const sortGroup = (deferred: boolean) => {
    const group = withIndex.filter(({ task }) => task.deferred === deferred);

    return group
      .sort((a, b) => {
        const startA = normalizeStartMinutes(a.task.startMinutes);
        const startB = normalizeStartMinutes(b.task.startMinutes);
        const lockedA = Boolean(a.task.lockedStart);
        const lockedB = Boolean(b.task.lockedStart);

        if (lockedA && lockedB && startA !== startB) {
          return startA - startB;
        }

        if (energyMode !== "Balanced") {
          const energyA = energyTaskSortRank(a.task, energyMode);
          const energyB = energyTaskSortRank(b.task, energyMode);
          if (energyA !== energyB) {
            return energyA - energyB;
          }
        }

        const priorityA = prioritySortRank(a.task);
        const priorityB = prioritySortRank(b.task);
        if (priorityA !== priorityB) {
          return priorityA - priorityB;
        }

        if (startA !== startB) {
          return startA - startB;
        }

        const typeA = workTypeSortRank(a.task.workType);
        const typeB = workTypeSortRank(b.task.workType);
        if (typeA !== typeB) {
          return typeA - typeB;
        }

        return a.index - b.index;
      })
      .map(({ task }) => ({ ...task }));
  };

  return scheduleTasks([...sortGroup(false), ...sortGroup(true)], options);
}

export function timelineForTasks(
  tasks: PlannerTask[],
  options: PlannerScheduleOptions = {},
): {
  today: TimelineItem[];
  tomorrow: TimelineItem[];
} {
  const scheduled = scheduleTasks(tasks, options);

  return {
    today: buildTimeline(sortTasksChronologically(scheduled.filter((task) => !task.deferred)), false, options),
    tomorrow: buildTimeline(sortTasksChronologically(scheduled.filter((task) => task.deferred)), true, options),
  };
}

export function reorderTasks(
  tasks: PlannerTask[],
  draggedId: string,
  targetId: string,
  options: PlannerScheduleOptions = {},
): PlannerTask[] {
  if (draggedId === targetId) {
    return tasks;
  }

  const next = [...tasks];
  const from = next.findIndex((task) => task.id === draggedId);
  const to = next.findIndex((task) => task.id === targetId);

  if (from === -1 || to === -1) {
    return tasks;
  }

  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return scheduleTasks(next, options);
}

export function mergeParsedTasks(
  existingTasks: PlannerTask[],
  nextInput: string,
  autoSort = true,
  options: PlannerScheduleOptions = {},
): PlannerTask[] {
  const existingByKey = existingTasks.reduce((map, task) => {
    const key = canonicalTaskKey(task.title);
    const bucket = map.get(key) ?? [];
    bucket.push(task);
    map.set(key, bucket);
    return map;
  }, new Map<string, PlannerTask[]>());
  const parsed = orderSuggestedTasks(parseTaskText(nextInput).tasks);
  const merged = parsed.map((task, index) => {
    const existing = existingByKey.get(canonicalTaskKey(task.title))?.shift();
    const parsedHasExplicitStart = task.explicitStartMinutes !== null;
    const lockedStart = existing?.lockedStart || parsedHasExplicitStart;

    return {
      id: existing?.id ?? `task-${Date.now()}-${index}`,
      title: existing?.title ?? task.title,
      priority: existing?.priority ?? task.priority,
      estimatedDuration: normalizeDuration(
        existing?.estimatedDuration ?? task.estimatedDuration,
      ),
      startMinutes: existing?.lockedStart
        ? normalizeStartMinutes(existing.startMinutes)
        : task.explicitStartMinutes ?? normalizeStartMinutes(existing?.startMinutes),
      scheduledTime: existing?.scheduledTime ?? "",
      workType: existing?.workType ?? task.workType,
      completed: existing?.completed ?? false,
      deferred: existing?.deferred ?? false,
      lockedStart,
      note: existing?.note ?? "",
      notesOpen: existing?.notesOpen ?? false,
      allowOverlap: existing?.allowOverlap ?? false,
    };
  });

  return autoSort ? autoSortTasks(merged, options) : scheduleTasks(merged, options);
}

export function prepareCalendarExport(
  tasks: PlannerTask[],
  options: PlannerScheduleOptions = {},
): CalendarExport {
  const timeline = timelineForTasks(tasks, options);
  const events = [
    ...timeline.today.map((item) => timelineItemToEvent(item, "today")),
    ...timeline.tomorrow.map((item) => timelineItemToEvent(item, "tomorrow")),
  ];

  return {
    generatedAt: new Date().toISOString(),
    events,
  };
}

export function findTaskOverlap(
  tasks: PlannerTask[],
  taskId: string,
  options: PlannerScheduleOptions = {},
): TaskOverlap | null {
  const scheduled = scheduleTasks(tasks, options);
  const target = scheduled.find((task) => task.id === taskId);

  if (!target || target.allowOverlap) {
    return null;
  }

  const targetStart = normalizeStartMinutes(target.startMinutes);
  const targetEnd = parseScheduledEnd(target.scheduledTime);

  const overlapping = scheduled.find((task) => {
    if (
      task.id === target.id ||
      task.deferred !== target.deferred ||
      task.allowOverlap
    ) {
      return false;
    }

    const start = normalizeStartMinutes(task.startMinutes);
    const end = parseScheduledEnd(task.scheduledTime);
    return targetStart < end && targetEnd > start;
  });

  return overlapping
    ? {
        taskId: target.id,
        otherTaskId: overlapping.id,
      }
    : null;
}

export function overlappingTaskIds(
  tasks: PlannerTask[],
  options: PlannerScheduleOptions = {},
): Set<string> {
  const scheduled = scheduleTasks(tasks, options);
  const ids = new Set<string>();

  scheduled.forEach((task, index) => {
    const start = normalizeStartMinutes(task.startMinutes);
    const end = parseScheduledEnd(task.scheduledTime);

    scheduled.slice(index + 1).forEach((other) => {
      if (task.deferred !== other.deferred) {
        return;
      }

      const otherStart = normalizeStartMinutes(other.startMinutes);
      const otherEnd = parseScheduledEnd(other.scheduledTime);
      if (start < otherEnd && end > otherStart) {
        ids.add(task.id);
        ids.add(other.id);
      }
    });
  });

  return ids;
}

export function autoRescheduleTask(
  tasks: PlannerTask[],
  taskId: string,
  options: PlannerScheduleOptions = {},
): PlannerTask[] {
  const scheduled = scheduleTasks(tasks, options);
  const target = scheduled.find((task) => task.id === taskId);

  if (!target) {
    return scheduled;
  }

  const occupied = scheduled
    .filter((task) => task.id !== taskId && task.deferred === target.deferred)
    .map((task) => ({
      startMinutes: normalizeStartMinutes(task.startMinutes),
      endMinutes: parseScheduledEnd(task.scheduledTime),
    }))
    .sort((a, b) => a.startMinutes - b.startMinutes);
  const currentStart = normalizeStartMinutes(target.startMinutes);
  const currentEnd = parseScheduledEnd(target.scheduledTime);
  const firstConflict = occupied.find(
    (range) => currentStart < range.endMinutes && currentEnd > range.startMinutes,
  );
  const startAfter = firstConflict?.endMinutes ?? currentEnd;
  const placement = placeTaskInFreeSlot(
    { ...target, allowOverlap: false, lockedStart: true },
    startAfter,
    occupied,
    options,
  );

  return scheduleTasks(
    scheduled.map((task) =>
      task.id === taskId
        ? {
            ...task,
            allowOverlap: false,
            lockedStart: true,
            startMinutes: placement.task.startMinutes,
          }
        : task,
    ),
    options,
  );
}

export function getTaskWorkType(title: string): WorkType {
  return classifyWorkType(title);
}

export function minutesToTime(minutesFromMidnight: number): string {
  return formatTime(minutesFromMidnight);
}

export function timeToMinutes(time: string): number | null {
  const [hours, minutes] = time.split(":").map((part) => Number.parseInt(part, 10));
  if (
    Number.isNaN(hours) ||
    Number.isNaN(minutes) ||
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59
  ) {
    return null;
  }

  return hours * 60 + minutes;
}

export function normalizeDuration(value: number): number {
  if (!Number.isFinite(value)) {
    return 30;
  }

  return Math.min(
    MAX_DURATION,
    Math.max(MIN_DURATION, Math.round(value / 5) * 5),
  );
}

function assignTimes(
  tasks: PlannerTask[],
  options: PlannerScheduleOptions,
): PlannerTask[] {
  const scheduledById = new Map<string, PlannerTask>();
  const occupied: Array<{ startMinutes: number; endMinutes: number }> = [];

  tasks
    .filter((task) => task.lockedStart)
    .forEach((task) => {
      const scheduled = scheduleTaskAt(task, normalizeStartMinutes(task.startMinutes), options);
      scheduledById.set(task.id, scheduled.task);
      occupied.push({
        startMinutes: scheduled.task.startMinutes,
        endMinutes: scheduled.endMinutes,
      });
    });

  occupied.sort((a, b) => a.startMinutes - b.startMinutes);

  let cursor = DEFAULT_WORK_START_MINUTES;
  tasks
    .filter((task) => !task.lockedStart)
    .forEach((task) => {
      const scheduled = placeTaskInFreeSlot(task, cursor, occupied, options);
      scheduledById.set(task.id, scheduled.task);
      occupied.push({
        startMinutes: scheduled.task.startMinutes,
        endMinutes: scheduled.endMinutes,
      });
      occupied.sort((a, b) => a.startMinutes - b.startMinutes);
      cursor = scheduled.endMinutes;
    });

  return tasks.map((task) => scheduledById.get(task.id) ?? task);
}

function buildTimeline(
  tasks: PlannerTask[],
  deferred: boolean,
  options: PlannerScheduleOptions,
): TimelineItem[] {
  const items: TimelineItem[] = [];

  tasks.forEach((task) => {
    const start = normalizeStartMinutes(task.startMinutes);
    const planned = planFocusBlocks(
      task.id,
      start,
      normalizeDuration(task.estimatedDuration),
      options,
    );
    const focusSegments = planned.items.filter(
      (item): item is PlannedFocusSegment => item.kind === "focus",
    );
    const segmentCount = focusSegments.length;
    let segmentIndex = 0;

    planned.items.forEach((plannedItem) => {
      if (plannedItem.kind === "break") {
        items.push({
          id: plannedItem.id,
          kind: "break",
          scheduledTime: `${formatTime(plannedItem.startMinutes)} - ${formatTime(plannedItem.endMinutes)}`,
          title: "Break",
          startMinutes: plannedItem.startMinutes,
          endMinutes: plannedItem.endMinutes,
          duration: plannedItem.duration,
          deferred,
          source: "auto",
        });
        return;
      }

      segmentIndex += 1;
      items.push({
        id: `${task.id}-segment-${segmentIndex}`,
        kind: "task",
        taskId: task.id,
        title: segmentIndex > 1 ? `Continue: ${task.title}` : task.title,
        priority: task.priority,
        workType: task.workType,
        scheduledTime: `${formatTime(plannedItem.startMinutes)} - ${formatTime(plannedItem.endMinutes)}`,
        startMinutes: plannedItem.startMinutes,
        endMinutes: plannedItem.endMinutes,
        duration: plannedItem.duration,
        segmentIndex,
        segmentCount,
        completed: task.completed,
        deferred: task.deferred,
      });
    });
  });

  return items.sort((a, b) => a.startMinutes - b.startMinutes);
}

function placeTaskInFreeSlot(
  task: PlannerTask,
  cursor: number,
  occupied: Array<{ startMinutes: number; endMinutes: number }>,
  options: PlannerScheduleOptions,
): {
  task: PlannerTask;
  endMinutes: number;
  focusRemainder: number;
} {
  let candidate = Math.max(DEFAULT_WORK_START_MINUTES, cursor);

  for (let attempt = 0; attempt < 200; attempt += 1) {
    const scheduled = scheduleTaskAt(task, candidate, options);
    const conflict = occupied.find(
      (range) =>
        scheduled.task.startMinutes < range.endMinutes &&
        scheduled.endMinutes > range.startMinutes,
    );

    if (!conflict) {
      return scheduled;
    }

    candidate = conflict.endMinutes;
  }

  return scheduleTaskAt(task, candidate, options);
}

function scheduleTaskAt(
  task: PlannerTask,
  startMinutes: number,
  options: PlannerScheduleOptions,
): {
  task: PlannerTask;
  endMinutes: number;
  focusRemainder: number;
} {
  const start = normalizeStartMinutes(startMinutes);
  const duration = normalizeDuration(task.estimatedDuration);
  const planned = planFocusBlocks(task.id, start, duration, options);
  const end = planned.endMinutes;
  const workType = task.workType ?? classifyWorkType(task.title);

  return {
    task: {
      ...task,
      estimatedDuration: duration,
      startMinutes: start,
      scheduledTime: `${formatTime(start)} - ${formatTime(end)}`,
      workType,
    },
    endMinutes: end,
    focusRemainder: planned.focusRemainder,
  };
}

function sortTasksChronologically(tasks: PlannerTask[]): PlannerTask[] {
  return tasks
    .map((task, index) => ({ task, index }))
    .sort((a, b) => {
      const startA = normalizeStartMinutes(a.task.startMinutes);
      const startB = normalizeStartMinutes(b.task.startMinutes);

      if (startA !== startB) {
        return startA - startB;
      }

      return a.index - b.index;
    })
    .map(({ task }) => task);
}

function orderSuggestedTasks(tasks: ParsedTask[]): ParsedTask[] {
  return [...tasks].sort((a, b) => {
    const priorityA = prioritySortRank(a);
    const priorityB = prioritySortRank(b);
    if (priorityA !== priorityB) {
      return priorityA - priorityB;
    }

    const workTypeA = workTypeSortRank(a.workType);
    const workTypeB = workTypeSortRank(b.workType);
    if (workTypeA !== workTypeB) {
      return workTypeA - workTypeB;
    }

    return a.sourceIndex - b.sourceIndex;
  });
}

function prioritySortRank(task: Pick<PlannerTask | ParsedTask, "priority" | "workType">): number {
  if (task.priority === "High" && task.workType === "Deep Work") {
    return 0;
  }

  if (task.priority === "High" && task.workType === "Meeting") {
    return 1;
  }

  if (task.priority === "High") {
    return 2;
  }

  if (task.priority === "Medium") {
    return 3;
  }

  return 4;
}

function workTypeSortRank(workType: WorkType): number {
  if (workType === "Deep Work") {
    return 0;
  }

  if (workType === "Meeting") {
    return 1;
  }

  if (workType === "Admin") {
    return 2;
  }

  if (workType === "Active") {
    return 3;
  }

  return 4;
}

function energyTaskSortRank(
  task: Pick<PlannerTask | ParsedTask, "priority" | "workType" | "estimatedDuration">,
  energyMode: EnergyMode,
): number {
  const priorityAdjustment = task.priority === "High" ? -1 : task.priority === "Low" ? 1 : 0;
  const longTaskPenalty = task.estimatedDuration >= 90 ? 2 : task.estimatedDuration >= 60 ? 1 : 0;

  if (energyMode === "Low Energy") {
    const base =
      task.workType === "Admin"
        ? 0
        : task.workType === "Personal" || task.workType === "Active"
          ? 1
          : task.workType === "Meeting"
            ? 2
            : 4;

    return base + longTaskPenalty + priorityAdjustment;
  }

  if (energyMode === "High Focus") {
    const base =
      task.workType === "Deep Work"
        ? 0
        : task.workType === "Meeting"
          ? 2
          : task.workType === "Admin"
            ? 3
            : 4;

    return base + Math.max(0, priorityAdjustment);
  }

  return prioritySortRank(task);
}

function splitIntoFragments(input: string): string[] {
  return input
    .replace(/\r/g, "\n")
    .replace(/\t/g, " ")
    .split(/\s*(?:\n+|,+)\s*/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function cleanTaskTitle(fragment: string): string {
  const cleaned = fragment
    .replace(/^\s*(?:[-*\u2022]+|\d+[.)]|[a-z][.)]|\[[ xX]\]|>\s*)\s*/i, "")
    .replace(/^(?:todo|task|note|idea|action item|reminder)\s*[:=-]\s*/i, "")
    .replace(/\b(?:at\s*)?(?:[01]?\d|2[0-3]):[0-5]\d\b/gi, "")
    .replace(/\b\d+(?:\.\d+)?\s*[-\u2013\u2014]\s*\d+(?:\.\d+)?\s*(?:h|hr|hrs|hour|hours|m|min|mins|minute|minutes)\b/gi, "")
    .replace(/\b\d+(?:\.\d+)?\s*(?:h|hr|hrs|hour|hours|m|min|mins|minute|minutes)\b/gi, "")
    .replace(/\s+/g, " ")
    .replace(/\s*[-:]\s*$/g, "")
    .trim();

  return normalizeCapitalization(cleaned);
}

function canonicalTaskKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(?:the|a|an|to)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isNoise(text: string): boolean {
  const normalized = text.toLowerCase().replace(/[.!?]+$/g, "").trim();

  if (normalized.length < 2) {
    return true;
  }

  if (/^(?:hi|hello|hey|thanks|thank you|ok|okay|cool|nice|lol|haha|joke|just kidding|random|misc|ignore this|not a task)$/i.test(normalized)) {
    return true;
  }

  if (/^(?:random thought|just thinking|brain dump)\b/i.test(normalized)) {
    return true;
  }

  return /^https?:\/\/\S+$/i.test(normalized);
}

function suggestPriority(fragment: string): Priority {
  if (/\b(?:urgent|asap|today|eod|deadline|due|blocked|critical|client|customer|prod|production|incident|bug)\b/i.test(fragment)) {
    return "High";
  }

  if (/\b(?:optional|later|someday|backlog|nice to have|whenever|if time)\b/i.test(fragment)) {
    return "Low";
  }

  return "Medium";
}

function suggestDuration(fragment: string): number {
  const explicit = extractDuration(fragment);
  if (explicit !== null) {
    return explicit;
  }

  if (/\b(?:quick|small|minor|tiny)\b/i.test(fragment)) {
    return 15;
  }

  if (isMeeting(fragment)) {
    return 30;
  }

  if (isDeepWork(fragment)) {
    return 60;
  }

  return 30;
}

function classifyWorkType(text: string): WorkType {
  if (isMeeting(text)) {
    return "Meeting";
  }

  if (isActiveWork(text)) {
    return "Active";
  }

  if (isPersonalWork(text)) {
    return "Personal";
  }

  if (isDeepWork(text)) {
    return "Deep Work";
  }

  return "Admin";
}

function isDeepWork(text: string): boolean {
  return /\b(?:research|write|draft|design|debug|build|implement|review|analy[sz]e|proposal|spec|plan|roadmap|fix|bug|code|strategy|architecture|study|learn|read|prepare pitch|deck)\b/i.test(text);
}

function isMeeting(text: string): boolean {
  return /\b(?:meeting|sync|call|standup|1:1|workshop|interview|retro|review session)\b/i.test(text);
}

function isActiveWork(text: string): boolean {
  return /\b(?:gym|run|running|workout|exercise|training|yoga|pilates|cycle|cycling|swim|walk|hike|fitness|sport)\b/i.test(text);
}

function isPersonalWork(text: string): boolean {
  return /\b(?:doctor|dentist|grocer(?:y|ies)?|errand|family|personal|dinner|lunch|breakfast|appointment|pick up|pickup|school|home|chores?)\b/i.test(text);
}

function extractExplicitStartTime(text: string): number | null {
  const match = text.match(/\b(?:at\s*)?([01]?\d|2[0-3]):([0-5]\d)\b/i);
  if (!match?.[1] || !match[2]) {
    return null;
  }

  return Number.parseInt(match[1], 10) * 60 + Number.parseInt(match[2], 10);
}

function extractDuration(text: string): number | null {
  const hourRange = text.match(/\b\d+(?:\.\d+)?\s*[-\u2013\u2014]\s*(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)\b/i);
  if (hourRange?.[1]) {
    return normalizeDuration(Number.parseFloat(hourRange[1]) * 60);
  }

  const minuteRange = text.match(/\b\d{1,3}\s*[-\u2013\u2014]\s*(\d{1,3})\s*(?:m|min|mins|minute|minutes)\b/i);
  if (minuteRange?.[1]) {
    return normalizeDuration(Number.parseInt(minuteRange[1], 10));
  }

  const hourMatch = text.match(/\b(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)\b/i);
  if (hourMatch?.[1]) {
    return normalizeDuration(Number.parseFloat(hourMatch[1]) * 60);
  }

  const minuteMatch = text.match(/\b(\d{1,3})\s*(?:m|min|mins|minute|minutes)\b/i);
  if (minuteMatch?.[1]) {
    return normalizeDuration(Number.parseInt(minuteMatch[1], 10));
  }

  if (/\bhalf an hour|half hour\b/i.test(text)) {
    return 30;
  }

  return null;
}

function normalizeStartMinutes(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(0, Math.min(23 * 60 + 59, Math.round(value)))
    : DEFAULT_WORK_START_MINUTES;
}

function parseScheduledEnd(range: string): number {
  return timeToMinutes(range.split(" - ")[1]?.trim() ?? "") ?? DEFAULT_WORK_START_MINUTES;
}

function planFocusBlocks(
  taskId: string,
  startMinutes: number,
  duration: number,
  options: PlannerScheduleOptions,
): {
  items: PlannedFocusItem[];
  endMinutes: number;
  focusRemainder: number;
} {
  const items: PlannedFocusItem[] = [];
  let cursor = startMinutes;
  const normalizedDuration = normalizeDuration(duration);
  const energyMode = normalizeEnergyMode(options.energyMode);
  const focusPolicy = focusPolicyForEnergy(energyMode);
  let breakIndex = 1;

  const addFocus = (focusDuration: number) => {
    items.push({
      kind: "focus",
      startMinutes: cursor,
      endMinutes: cursor + focusDuration,
      duration: focusDuration,
    });

    cursor += focusDuration;
  };

  const addBreak = () => {
    const id = `break-after-${taskId}-${breakIndex}`;
    const breakDuration = getBreakDuration(id, options);
    breakIndex += 1;

    if (breakDuration <= 0) {
      return;
    }

    items.push({
      kind: "break",
      id,
      startMinutes: cursor,
      endMinutes: cursor + breakDuration,
      duration: breakDuration,
    });
    cursor += breakDuration;
  };

  if (normalizedDuration < focusPolicy.breakAfterMinutes) {
    addFocus(normalizedDuration);
    return {
      items,
      endMinutes: cursor,
      focusRemainder: normalizedDuration,
    };
  }

  if (normalizedDuration <= focusPolicy.singleBlockLimitMinutes) {
    addFocus(normalizedDuration);
    addBreak();
    return {
      items,
      endMinutes: cursor,
      focusRemainder: 0,
    };
  }

  let remaining = normalizedDuration;
  while (remaining > 0) {
    const focusDuration = Math.min(focusPolicy.maxFocusMinutes, remaining);
    addFocus(focusDuration);
    remaining -= focusDuration;

    if (remaining > 0) {
      addBreak();
    }
  }

  return {
    items,
    endMinutes: cursor,
    focusRemainder: 0,
  };
}

function timelineItemToEvent(item: TimelineItem, day: CalendarDay): CalendarEvent {
  const [startTime, endTime] = item.scheduledTime.split(" - ");

  if (item.kind === "break") {
    return {
      id: item.id,
      title: item.title,
      day,
      startTime,
      endTime,
      durationMinutes: item.duration,
      eventType: "break",
    };
  }

  return {
    id: item.id,
    title: item.title,
    day,
    startTime,
    endTime,
    durationMinutes: item.duration,
    eventType: "task",
    priority: item.priority,
    workType: item.workType,
    sourceTaskId: item.taskId,
  };
}

function getBreakDuration(id: string, options: PlannerScheduleOptions): number {
  const override = options.breakOverrides?.[id];
  if (override?.deleted) {
    return 0;
  }

  return normalizeBreakDuration(
    override?.duration ?? focusPolicyForEnergy(options.energyMode).breakMinutes,
  );
}

function normalizeBreakDuration(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return BREAK_MINUTES;
  }

  return Math.max(MIN_BREAK_MINUTES, Math.round(value / 5) * 5);
}

function normalizeEnergyMode(value: unknown): EnergyMode {
  return value === "Low Energy" || value === "High Focus" || value === "Balanced"
    ? value
    : DEFAULT_ENERGY_MODE;
}

function focusPolicyForEnergy(value: unknown): {
  maxFocusMinutes: number;
  breakAfterMinutes: number;
  singleBlockLimitMinutes: number;
  breakMinutes: number;
} {
  const energyMode = normalizeEnergyMode(value);

  if (energyMode === "Low Energy") {
    return {
      maxFocusMinutes: 60,
      breakAfterMinutes: 45,
      singleBlockLimitMinutes: 60,
      breakMinutes: 20,
    };
  }

  if (energyMode === "High Focus") {
    return {
      maxFocusMinutes: 120,
      breakAfterMinutes: 90,
      singleBlockLimitMinutes: 120,
      breakMinutes: 10,
    };
  }

  return {
    maxFocusMinutes: MAX_FOCUS_MINUTES,
    breakAfterMinutes: 60,
    singleBlockLimitMinutes: 120,
    breakMinutes: BREAK_MINUTES,
  };
}

function normalizeCapitalization(text: string): string {
  if (!text) {
    return "";
  }

  const lower = text === text.toUpperCase() ? text.toLowerCase() : text;
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

function formatTime(minutesFromMidnight: number): string {
  const normalized = Math.max(0, Math.round(minutesFromMidnight));
  const hours = Math.floor(normalized / 60);
  const minutes = normalized % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}
