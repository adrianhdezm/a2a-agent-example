# Data model

This describes the data behind the software factory: the code in this repository and the design canvas (Goals, Tasks, Agents, MCP, Skills). It covers what each thing is, how the things relate, and which app owns each one. For each, it notes how much of it exists in the code today and what is still only in the UI.

Today every piece of state is in memory, as `coding-conventions.md` says ("lost when it restarts, like every other state here"). The model below is what the stores become once they persist. It follows the conventions' data rules: one DAO per table, UUID ids, ISO-8601 dates, `null` for absence, and every list paged with a default sort and an `id` tie-breaker.

## At a glance

```mermaid
erDiagram
    GOAL ||--|{ TASK : "is started by (root tasks)"
    GOAL }o--|| AGENT : "is led by"
    AGENT ||--|{ AGENT_REVISION : "has"
    AGENT_REVISION ||--o{ TOOL_GRANT : "may call"
    TOOL_GRANT }o--|| MCP_TOOL : "names"
    MCP_SERVER ||--o{ MCP_TOOL : "offers"
    AGENT ||--o{ AGENT_SKILL : "uses"
    AGENT_SKILL }o--|| SKILL : "names"
    SKILL ||--|{ SKILL_VERSION : "has"
    AGENT ||--o| REGISTRATION : "is registered as"
    REGISTRATION ||--|| MCP_TOOL : "is offered as (ask_ tool)"
    CONTEXT ||--|{ TASK : "groups"
    CONTEXT ||--o| SESSION : "resumes"
    TASK }o--|| AGENT_REVISION : "runs on"
    TASK ||--|{ TASK_EVENT : "records"
    TASK ||--o{ DELEGATION : "asks (parent)"
    DELEGATION }o--|| TASK : "is answered by (child)"
    DELEGATION }o--|| REGISTRATION : "goes through"
    TASK ||--o{ TASK_SKILL_VERSION : "started with"
    TASK_SKILL_VERSION }o--|| SKILL_VERSION : "pins"
```

The model has three layers:

- **Configuration** says what agents are and what they can reach: agents, their revisions, MCP servers and tools, skills and their versions, and gateway registrations.
- **Work** says what is happening: goals, A2A contexts, tasks, their events, and the delegations that link one agent's task to another's.
- **Runtime** is the bookkeeping that keeps a conversation going: SDK sessions, and the gateway's conversation map. It isn't user-facing.

## Configuration

### Agent and agent revision

An agent is something the server serves over A2A under `/agents/<slug>/`. Today it is an `AgentDefinition` in code (`apps/server/src/agents/core/models/a2a-agent.model.ts`): an id, a card base, an `AgentSpec` (instructions, MCP servers and tools, `maxSteps`), a runner and an answer artifact.

Editing an agent must not change tasks already running. The UI promises this: "Tasks it is already working on keep the instructions and tools they started with." So the agent is split in two:

| `agent`                  |                                                                                                                                             |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                     | UUID                                                                                                                                        |
| `slug`                   | unique; the path it is served under, `/agents/<slug>/`. It never changes, so the agent's URL and its gateway registration survive a rename. |
| `currentRevisionId`      | the revision new tasks run on                                                                                                               |
| `createdAt`, `updatedAt` |                                                                                                                                             |

| `agent_revision` (immutable) |                                                                                    |
| ---------------------------- | ---------------------------------------------------------------------------------- |
| `id`                         | UUID                                                                               |
| `agentId`                    |                                                                                    |
| `number`                     | 1, 2, 3… per agent                                                                 |
| `name`, `description`        | what its card says                                                                 |
| `runner`                     | `claude` \| `codex`: the `Runner` strategy                                         |
| `model`                      | `null` for the runner's default                                                    |
| `instructions`               | a template, filled in per turn (the code's `instructions(now)` adds today's date)  |
| `maxSteps`                   |                                                                                    |
| `cardSkills`                 | JSON: the A2A `AgentSkill`s on its card (see the note on two kinds of skill below) |
| `answerArtifact`             | the name and description of its answer artifact                                    |
| `createdAt`, `createdBy`     |                                                                                    |

Saving an edit writes a new revision and moves `currentRevisionId`. Each task records the revision it started on.

### MCP server and MCP tool

An MCP server holds tools. Agents define no tools of their own (README); every tool call is an MCP call over HTTP. The UI lists servers with a URL, transport, auth, status and last check.

| `mcp_server`          |                                                                                                                         |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `id`, `name`          | `name` is what the model knows it by: `McpServerRef.name`                                                               |
| `url`                 | unique                                                                                                                  |
| `transport`           | `http` (the only one the runners use today)                                                                             |
| `auth`                | `none` \| `bearer`. The secret itself is held outside the database; this row keeps only a reference to it.              |
| `kind`                | `external` \| `gateway`. The A2A MCP gateway is a server like any other, except that its tools come from registrations. |
| `status`, `checkedAt` | from the last `tools/list`                                                                                              |

| `mcp_tool`                   |                                        |
| ---------------------------- | -------------------------------------- |
| `serverId`, `name`           | unique together                        |
| `description`, `inputSchema` | as the server last listed them         |
| `registrationId`             | set only on the gateway's `ask_` tools |

Tools are a cache of what the server answers to `tools/list`, refreshed on each check. On the gateway they are derived, never typed in: one per registration.

### Tool grant

This links an agent revision to a tool it may call. It is the code's `McpServerRef.tools`, normalised:

| `tool_grant`                |                 |
| --------------------------- | --------------- |
| `agentRevisionId`, `toolId` | unique together |

Today the UI shows an agent's tools as a flat list of names (`create_issue`, `ask_architect`). The code groups them by server, and the model follows the code: a grant names a tool on a server. Two servers may offer tools with the same name, so a name alone isn't enough. The runner builds `McpServerRef[]` from a revision's grants grouped by server: it connects to those servers and allows only those tools.

### Registration (A2A MCP gateway)

This exists today as the gateway's `Agent` (`apps/a2a-mcp/src/models/agent.model.ts`, `AgentDao`). The model renames it to registration so it isn't confused with the server's agents.

| `registration`               |                                                                                 |
| ---------------------------- | ------------------------------------------------------------------------------- |
| `id`                         | UUID                                                                            |
| `url`                        | unique; the agent's A2A base URL                                                |
| `toolName`                   | unique; `ask_<name>`, fixed when registered                                     |
| `card`                       | JSON, the card as last read                                                     |
| `registeredAt`, `cardReadAt` | the card is read again once it is older than `cardMaxAgeMs`                     |
| `agentId`                    | `null` for an A2A agent that isn't ours. Any published agent can be registered. |

An agent of ours has at most one registration, and an outside agent's registration has no agent. Each registration gives exactly one `mcp_tool` on the gateway server, and an agent that may ask another agent holds a grant on that tool.

> **Where the UI and the code disagree: renaming.** In the canvas, renaming an agent renames its `ask_` tool and rewrites every agent's grants. In the gateway, `toolName` is fixed at registration; reading the card again changes the tool's description, not its name (`mcp.gateway.ts`). Pick one:
>
> - **(a) Rename the tool.** Add a `PATCH /registrations/:id` that recomputes `toolName` and tells connected clients their tool list changed. Grants point at the tool's id, so they follow the rename; but running tasks lose the old name in the middle of a turn.
> - **(b) Keep the tool name.** Renaming an agent changes only its display name, and the UI says so.
>
> (b) is the safer default, and it matches the code today.

### Skill and skill version

These exist only in the UI so far. A skill is a package of instructions an agent loads when it is relevant: a `SKILL.md` with `name` and `description` front matter, and other files beside it. A skill is written in place, or imported from a URL and later updated from it.

| `skill`            |                                                    |
| ------------------ | -------------------------------------------------- |
| `id`, `name`       | `name` is unique; it is the front matter's `name`  |
| `description`      | from the current version's front matter            |
| `sourceUrl`        | `null` when written here; the import URL otherwise |
| `currentVersionId` |                                                    |

| `skill_version` (immutable) |                                                                                           |
| --------------------------- | ----------------------------------------------------------------------------------------- |
| `skillId`, `number`         | unique together                                                                           |
| `files`                     | JSON: path → content, with `SKILL.md` always present                                      |
| `note`                      | "Ask for edge cases", "Updated from source"                                               |
| `origin`                    | `edit` \| `import` \| `source`: who wrote it, which the UI shows as You / Import / Source |
| `createdAt`                 |                                                                                           |

| `agent_skill`        |                                                                |
| -------------------- | -------------------------------------------------------------- |
| `agentId`, `skillId` | unique together; the agent follows the skill's current version |

| `task_skill_version`       |                                             |
| -------------------------- | ------------------------------------------- |
| `taskId`, `skillVersionId` | the versions resolved when the task started |

A skill assignment follows the skill's latest version, so improving a skill reaches every agent that uses it with no agent edit. Even so, a task records the versions it started with, the same way it records its agent revision. That keeps a past task explainable after the skill changes.

How a skill reaches the model is the runner's business, like everything else that differs between SDKs. The Claude runner writes the files where the Agent SDK loads skills. The Codex runner does the same in its SDK's format, or, if that SDK has no skills, adds them to the instructions.

> **Two kinds of "skill".** An A2A card's `skills` (`AgentSkill`) is advertising: it tells callers what the agent can be asked. A `skill` here is a set of instructions the agent loads. They are kept apart (`agent_revision.cardSkills` and `skill`), and the UI's Skills page means the second kind.

## Work

### Goal

This exists only in the UI. A goal is what a person asks the factory for: a title, a brief that says what done looks like, and a lead agent who plans and delegates.

| `goal`                                |                                                                                  |
| ------------------------------------- | -------------------------------------------------------------------------------- |
| `id`                                  | UUID                                                                             |
| `number`                              | the `G-4` people read; ids stay UUIDs per the conventions                        |
| `title`, `brief`                      |                                                                                  |
| `leadAgentId`                         | fixed once the goal has started: the UI shows the lead as read-only when editing |
| `createdAt`, `createdBy`, `updatedAt` |                                                                                  |

A goal has no stored status. Its status is derived from its task tree:

| goal status     | when                                            |
| --------------- | ----------------------------------------------- |
| Waiting for you | any task in the tree is `input-required`        |
| Working         | otherwise, any task is `submitted` or `working` |
| Failed          | otherwise, a root task `failed`                 |
| Canceled        | otherwise, a root task was `canceled`           |
| Done            | every root task `completed`                     |

Creating a goal starts a root task on the lead, with the brief as its first message. Editing the brief of an open goal sends the new brief as a message on its active root tasks, and nothing is rewritten in place. So a goal's history is in its tasks' events.

### Context

A context is an A2A `contextId`: one conversation with one agent. Every message in a context continues the same conversation, and the agent remembers what was said (README). A context belongs to the agent that serves it.

| `context`   |                                                                                                                       |
| ----------- | --------------------------------------------------------------------------------------------------------------------- |
| `id`        | the A2A `contextId`                                                                                                   |
| `agentId`   |                                                                                                                       |
| `goalId`    | set on contexts that belong to a goal; repeated on each context so a goal's work can be read without walking the tree |
| `createdAt` |                                                                                                                       |

### Task

This is the A2A task, today in the SDK's `InMemoryTaskStore`, one per agent (`a2a-agent.ts`). Persisting it means a `TaskStore` with a database behind it, which the A2A SDK lets you swap in. The fields the UI needs on top of A2A's are noted below.

| `task`                   |                                                                                              |
| ------------------------ | -------------------------------------------------------------------------------------------- |
| `id`                     | the A2A task id                                                                              |
| `number`                 | the `T-220` people read                                                                      |
| `contextId`, `agentId`   |                                                                                              |
| `agentRevisionId`        | the revision the task started on; later turns keep it                                        |
| `state`                  | A2A's: `submitted` \| `working` \| `input-required` \| `completed` \| `failed` \| `canceled` |
| `title`                  | short; for root tasks, the goal's title                                                      |
| `goalId`                 | repeated from the context                                                                    |
| `parentTaskId`           | `null` for a task a person started; repeated from its delegation                             |
| `createdAt`, `updatedAt` |                                                                                              |

A task may run more than one turn. When it ends `input-required` and the answer arrives, the same task continues. Its agent revision doesn't change between turns.

### Task event

This is the steps list a task shows. It is a flattened view of what A2A already carries: the message history, `WORKING` status updates (the runner's `progress` events), the final status message and the answer artifact.

| `task_event`    |                                                                                                                                                             |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `taskId`, `seq` | unique together, in order                                                                                                                                   |
| `kind`          | `message` (from the caller) \| `progress` (text, or a tool call) \| `question` (`input-required`) \| `answer` (the artifact) \| `status` (failed, canceled) |
| `author`        | `user`, `agent`, or the parent task's agent for delegated tasks                                                                                             |
| `text`          |                                                                                                                                                             |
| `toolCall`      | JSON `{ server, tool, arguments }` on `progress` events that are calls; `null` otherwise                                                                    |
| `at`            |                                                                                                                                                             |

### Delegation

This links one task to the task it started on another agent. In the UI it is the parent's "→ T-221" and the task tree. In the code it exists only implicitly: the parent agent calls an `ask_` tool on the gateway, and the gateway's `AgentAsker` keeps a map from (registration, caller `contextId`) to (other `contextId`, waiting `taskId`). That map lets an answer continue the waiting task (`agent-asker.client.ts`).

| `delegation`                    |                                                                                      |
| ------------------------------- | ------------------------------------------------------------------------------------ |
| `id`                            |                                                                                      |
| `registrationId`                | which agent was asked                                                                |
| `callerContextId`               | from the `x-a2a-context-id` header the runners send                                  |
| `callerTaskId`                  | **not sent today**; see the gap below                                                |
| `childContextId`, `childTaskId` | the asked agent's                                                                    |
| `waiting`                       | true while the child task is `input-required`: the next question continues that task |
| `createdAt`, `updatedAt`        |                                                                                      |

This table persists the gateway's conversation map, and it is also the edge of the task tree. It belongs to the gateway, which is the only party that sees both sides.

> **What's needed for the task tree.** The gateway knows the caller's _context_ but not its _task_. A context can hold several tasks over time, so the gateway can't tell which task to hang a child under. Pass the task id in `TurnRequest` (the executor already has it, in `taskRef`), have both runners send it as an `x-a2a-task-id` header next to `x-a2a-context-id`, and record it in `callerTaskId`. Until then the tree can only be pieced together by matching tool-call progress text, which is what the canvas fakes.

## Runtime

### Session

This exists today as `SessionStore`, one per agent: `contextId` → SDK session id (a Claude session or a Codex thread). Each turn resumes the session of its context.

| `session`              |                                                                     |
| ---------------------- | ------------------------------------------------------------------- |
| `agentId`, `contextId` | unique together                                                     |
| `runner`               | the runner that made it: a Claude session can't be resumed on Codex |
| `sessionId`            |                                                                     |
| `updatedAt`            |                                                                     |

If an agent's revision moves to another runner, its old sessions can't be resumed on the new one. A context that continues after the move starts a fresh session, and the UI should say the agent won't remember what was said in that context.

## Which app owns what

The conventions say one DAO per table, created by the app that owns it. Ownership follows who writes:

| App                                                                     | Tables                                                                                                                   | Today                                                                             |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| `server`: serves agents over A2A, runs turns                            | `agent`, `agent_revision`, `tool_grant`, `agent_skill`, `context`, `task`, `task_event`, `task_skill_version`, `session` | agents are code; tasks are in `InMemoryTaskStore`; sessions are in `SessionStore` |
| `a2a-mcp`: the gateway                                                  | `registration`, `delegation`                                                                                             | `AgentDao` (in memory); `AgentAsker`'s conversation map                           |
| a control plane (new; it could live in `server` until it needs its own) | `goal`, `mcp_server`, `mcp_tool`, `skill`, `skill_version`                                                               | only in the canvas                                                                |

Reads that cross apps go through each app's API, never a shared database. For example, the gateway's "used by" for a tool is the server's `tool_grant` list filtered by tool. Writes that cross tables within an app are a service method in one transaction, as the conventions require. Examples:

- Saving an agent edit writes a revision, its grants and its skills, then moves `currentRevisionId`.
- Starting a goal writes the goal, a context, the root task and its first event.

## Derived values the UI shows

None of these is stored; each is a read over the tables above.

| UI                                               | Derived from                                         |
| ------------------------------------------------ | ---------------------------------------------------- |
| Goal status, "Who is doing what"                 | the goal's task tree (`task.goalId`, states, agents) |
| Agent busy / idle; working, waiting, done counts | the agent's tasks by state                           |
| Sidebar badges ("waiting for you")               | tasks in `input-required` whose caller is a person   |
| Server "Used by"                                 | grants on the server's tools                         |
| Skill "Used by"                                  | `agent_skill`                                        |
| Gateway tools                                    | registrations                                        |
| Skill version diff                               | two `skill_version.files['SKILL.md']`                |
