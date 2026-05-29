# Cognitive Daily Planner

## Value Proposition
Turn chaotic notes into a cognitively aware daily planner that users can edit, reorder, complete, defer, resize, and prepare for calendar export.

**Target user**: Knowledge workers who need a fast, believable way to structure loose work thoughts into a realistic workday while retaining full control.

**Pain**: Static or over-processed AI output is hard to trust. Users need useful structure, editable timing, and clear scheduling behavior without autonomous agents or complex dashboards.

## AI Role
The AI only:
- Splits raw text into atomic tasks.
- Lightly cleans whitespace and capitalization.
- Removes empty or obvious nonsense entries.
- Suggests default priority and duration.

The AI must not:
- Generate fake tasks.
- Override user priority.
- Overcomplicate scheduling.

## Task Object
Each task contains:
- `id`
- `title`
- `priority`: High, Medium, or Low
- `estimatedDuration`: minutes
- `startMinutes`: editable suggested start time
- `scheduledTime`: display range such as `09:00 - 10:00`
- `workType`: Deep Work, Meeting, Admin, Active, or Personal
- `completed`
- `deferred`
- `note`: optional lightweight task note
- `notesOpen`: whether the note panel is expanded in the view

## UI Overview
**First view**: Split layout. Left side is the input box. Right side is the interactive planner.

**Task cards**:
- Editable task title.
- Editable priority control.
- Editable start time.
- Editable duration with a visual resizing control.
- Scheduled time range.
- Cognitive work type badge.
- Add/Edit Note with an expandable sticky-note style textarea.
- Mark Done.
- Move to Tomorrow.
- Delete.
- Subtle up/down movement arrows in the card header for controlled reordering.
- Completed tasks use a calm green completion state with strikethrough text.
- Completed tasks are locked from editing, priority changes, resizing, and movement until reopened.
- Active tasks use a clean pink accent.
- Overlapping tasks show a subtle turquoise indicator.
- Cognitive insights are clickable and expand into lightweight explanations.
- Energy Mode selector in the top utility area with Low Energy, Balanced, and High Focus.
- Small recommendation cards suggest best tasks for today or tasks to consider moving to tomorrow.

**Recently Deleted**:
- Deleted tasks move into a small recoverable section.
- Users can restore recently deleted tasks.
- Deleted items are visually smaller, faded, and red-tinted.

**Sections**:
- `Today — <current date>`
- `Tomorrow`

**Calendar sync preparation**:
- A visible `Sync to Calendar` button simulates export.
- Export creates structured local event objects from the timeline.
- Sync displays a user-facing success state: `Sync successful` and the number of calendar events added.
- The view previews exported event titles, start times, and end times.
- Users can download current scheduled task events as a valid `.ics` calendar file.
- No external integrations or authentication are added.

## Scheduling Rules
- High priority tasks auto-order above Medium and Low until the user manually reorders with arrows.
- Priority order: High Deep Work, High Meetings, Medium, Low.
- Autosort is an explicit user toggle that is always available.
- Autosort on reorders by priority and explicit start times.
- Autosort off preserves the user's manual task order.
- Arrow movement disables autosort and preserves the user's chosen order.
- Energy Mode influences suggested order, break cadence, and workload recommendations without overriding explicit user-set times.
- Low Energy favors lighter work, shorter focus spans, and more recovery.
- Balanced keeps normal scheduling behavior and a mixed workload.
- High Focus favors deep work earlier and allows longer focus sessions.
- Explicit user times always win and remain locked unless the user edits them.
- Natural times such as `Meeting at 14:00`, `Gym 18:30`, and `Study session 01:00` are detected during parsing.
- The timeline supports the full 24-hour day, from `00:00` through `23:59`.
- Unscheduled tasks fill remaining free slots around explicitly timed tasks.
- Timed tasks keep their own positions when neighboring task times change.
- Task overlaps are detected when scheduled times collide.
- Overlap prompt actions:
  - `Allow overlap` keeps both tasks at their current times and marks the overlap visually.
  - `Auto-reschedule` moves the changed task to the next available free slot.
- Deep work is suggested earlier in the day.
- Meetings and calls are grouped together.
- Admin work is suggested later.
- Active tasks such as gym, running, and workouts are categorized as `Active`.
- Tasks under 60 minutes do not create automatic breaks.
- Tasks from roughly 60-120 minutes create one automatic recovery break afterward.
- Tasks over 120 minutes are split into multiple focus sessions, with a break between split sections.
- Breaks are labeled simply as `Break`.
- Breaks are automatic, lightweight, editable, and deletable, but there is no separate Add Break planning UI.
- Break duration defaults to 15 minutes, has a 10 minute minimum, supports larger custom values, and rounds to the nearest 5 minutes.
- Energy Mode may adjust the default automatic break duration while preserving user-edited break durations.
- Large unused time gaps are left empty rather than rendered as recovery breaks.
- Manual edits to start time and duration are respected when recalculating the timeline.
- Start time and duration controls use local draft input so typing and clearing fields behave normally.

## Parsing Rules
- Split only on line breaks and commas.
- Do not split on periods, semicolons, bullets, dashes, conjunctions, or punctuation inside sentences.
- Clean duplicated spaces.
- Normalize capitalization.
- Remove empty tasks.
- Ignore obvious nonsense entries.
- Do not merge duplicates automatically. Repeated tasks may be intentional.
- Keep repeated task entries as separate tasks.
- Support bullet-point task entry.
- Detect and remove explicit start times from task titles while preserving the scheduled time.

## Tools and Views
**View: plan-work-day**
- **Input**: `{ workInput?: string }`
- **Output**: `{ input, tasks[], summary }`
- **Views**: one split-screen interactive planner.
- **Behavior**: parses raw input into task suggestions, then stores user-controlled task state in the view. Calendar export is simulated locally from view state.
