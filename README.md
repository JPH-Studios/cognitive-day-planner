# Cognitive Daily Planner

A local Skybridge MCP app that turns chaotic notes into an interactive cognitive workday planner with editable priorities, start times, duration resizing, notes, drag reordering, completion, recoverable deletion, tomorrow deferral, focus breaks, and simulated calendar export.

## Run Locally

```bash
npm install
npm run dev
```

DevTools runs at `http://localhost:3000`.

## Scope

- Single `plan-work-day` tool
- Single split-screen planner surface
- Draggable Today and Tomorrow task sections
- Bullet-point input and repeated tasks are supported
- Recently Deleted section with restore
- Long tasks split into 90-minute focus sessions with breaks
- Calendar sync is prepared locally only
- No authentication
- No database
- No external integrations
