# a2a-agent-example

Two agents served over [A2A 1.0](https://a2a-protocol.org/v1.0.0/specification/) with [`@a2a-js/sdk`](https://github.com/a2aproject/a2a-js), on either of two agent SDKs, the [MCP](https://modelcontextprotocol.io) servers that hold their tools, and an interactive command line to talk to them, as four apps:

- a **weather agent**, which uses `find_city` and `get_forecast` from the **weather MCP server**, over [Open-Meteo](https://open-meteo.com). The weather MCP server is an app of its own, `apps/weather-mcp`, run in its own process, which any MCP client can use;
- a **trip planner**, which uses `ask_weather_agent` from the **A2A MCP gateway**, `apps/a2a-mcp`, an app of its own too. It has a REST API to register A2A agents by URL: it reads each agent's card, stores the agent, and offers it as an `ask_<agent>` tool over MCP from then on, named and described from the card; the tool asks the agent over A2A, as any A2A client would. It works for any published A2A agent, not only ours, and for any MCP client, not only our agents.

Agents define no tools. An agent names the MCP servers it uses and the tools on them it may call, and its runner connects the model to those servers over HTTP. Every tool call, on either SDK, is an MCP call to one of these servers.

Each agent runs on a **runner**, named in its code: the weather agent on the [Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk/overview), the trip planner on the [Codex SDK](https://github.com/openai/codex/tree/main/sdk/typescript). The runners are strategies of one interface: an agent is defined once (instructions, its MCP servers and tools, a step limit), either runner runs it, and both report a turn as the same events, so the A2A side does not know which SDK answers. Moving an agent to the other SDK is a one-line change in its entry point, and one contract test suite runs against both runners to keep that true.

It follows the shape of the a2a-js [`movie-agent`](https://github.com/a2aproject/a2a-js/tree/main/src/samples/agents/movie-agent) and [`cli.ts`](https://github.com/a2aproject/a2a-js/blob/main/src/samples/cli.ts) samples, with agent SDKs in place of Genkit and Open-Meteo, which needs no API key, in place of TMDB.

What it shows of A2A:

- **An Agent Card per agent**, at `/agents/weather/.well-known/agent-card.json` and `/agents/trip-planner/.well-known/agent-card.json`, each with one JSON-RPC interface and one skill.
- **An agent calling an agent**: the trip planner's `ask_weather_agent` tool, on the A2A MCP gateway, is an A2A client of the weather agent, found from its card.
- **Streaming**: the agent's tool calls arrive as `TASK_STATE_WORKING` updates while it works.
- **`input-required`**: when the question is ambiguous ("Springfield?"), the agent asks back, and the answer continues the same task. Through the trip planner, the weather agent's question reaches you, and your answer continues the weather agent's task.
- **Multi-turn conversations**: every message in a `contextId` resumes the same SDK session (a Claude session or a Codex thread), so the agent remembers what was said.
- **Cancellation**: `cancelTask` aborts the running turn and ends the task `TASK_STATE_CANCELED`; cancelling the trip planner also cancels the weather agent's task it is waiting on.

## Run it

You need Node 24 or newer and pnpm 11 or newer (`corepack enable` gives you the version `package.json` names).

```bash
pnpm install
```

```bash
cp .env.example .env
```

Each agent names its runner in its entry point: `weatherAgent` runs on `claudeRunner()`, `tripPlannerAgent` on `codexRunner()`. To move an agent to the other SDK, change that one line; to pin a model, pass it, as in `codexRunner({ model: 'gpt-5.5' })`. Each runner signs in its own way:

| Runner   | Signs in                                                                                                                       | Model                                                     |
| -------- | ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------- |
| `claude` | the way Claude Code does on this machine; or `ANTHROPIC_API_KEY` in `.env`                                                     | optional: a Claude model id, as `claudeRunner({ model })` |
| `codex`  | the way the Codex CLI installed with the SDK does: `codex login` (`pnpm --filter server exec codex login`); or `CODEX_API_KEY` | optional: an OpenAI model id, as `codexRunner({ model })` |

`.env.example` runs the weather MCP server on `WEATHER_MCP_PORT` (41242) and the A2A MCP gateway on `A2A_MCP_PORT` (41243), gives the server their URLs as `WEATHER_MCP_URL` and `A2A_MCP_URL`, Then start the two MCP servers and the server, with both agents, together:

```bash
pnpm dev
```

The gateway starts with no agents. In a second terminal, register the weather agent with it, so the trip planner can ask it:

```bash
curl -X POST http://localhost:41243/agents -H 'content-type: application/json' -d '{"url":"http://localhost:41241/agents/weather/"}'
```

The gateway reads the weather agent's card and answers `201` with the agent, its id and its tool, `ask_weather_agent`. Registrations are kept in memory, so register again after restarting the gateway. The registry follows the project's REST conventions:

| Request              | Does                                                                                                                          |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `POST /agents`       | registers the A2A agent at `{ "url" }`: `201`; `422` when no card can be read there, `409` when the URL or tool name is taken |
| `GET /agents`        | the registered agents, a page at a time: `?filter={"name":"…"}&sortField=name&sortDirection=ASC&page=1&pageSize=20`           |
| `GET /agents/:id`    | one agent: its URL, the name and description on its card, its tool name, and when it was registered and its card last read    |
| `DELETE /agents/:id` | removes the agent, and its tool from every MCP client connected: `204`                                                        |

A registered agent's tool appears in every MCP session at once, and the gateway tells connected clients their tool list changed; a deleted agent's tool disappears the same way. Any A2A agent can be registered, not only ours.

Then start the command line:

```bash
pnpm cli
```

`pnpm cli` is a general A2A terminal client: it connects to the trip planner on the `PORT` in `.env`, or to any A2A agent whose URL you pass. To talk to the weather agent directly:

```bash
pnpm cli http://localhost:41241/agents/weather/
```

`pnpm cli --help` lists its flags:

| Flag                 | Does                                                                                    |
| -------------------- | --------------------------------------------------------------------------------------- |
| `--verbose`          | Heads every event with its time, state, task and context, and says when a task is final |
| `--card-path <path>` | Reads the Agent Card from another path than `.well-known/agent-card.json`               |

In the session, `/help` lists the commands, `/new` starts a new conversation, `/exit` quits, and Ctrl+C cancels the answer in progress. Answers show every kind of A2A part: text as it is, links and raw bytes described, data as JSON.

A session with the trip planner looks like this, trimmed (what the model writes varies from run to run, and from runner to runner):

```text
Trip Planner v0.1.0
Helps you get ready for a trip: what to pack and wear, from the forecast the Weather Agent gives it.
  Endpoint:  JSON-RPC at http://localhost:41241/agents/trip-planner/a2a/jsonrpc (A2A 1.0)
  Streaming: yes
  Skills:
    Trip planning: A packing list and practical advice for a trip in the next 7 days, from the forecast where you are going.
      e.g. What should I pack for Lisbon this weekend?

Type a question, or /help for the commands.

Trip Planner > You: I'm in Springfield on Monday, what do I wear?
  … Looking into it…
  … Calling ask_weather_agent {"question":"What is the weather in Springfield on Monday?"}
Agent: There are several Springfields. Which one are you going to: Illinois, Missouri or Massachusetts?
  (answer to continue, or /new to start over)
Trip Planner > You: Illinois
  … Looking into it…
  … Calling ask_weather_agent {"question":"Springfield, Illinois"}
Agent: Monday in Springfield, Illinois looks cold and snowy: -4 to 3 °C, with a high chance of snow.
- A warm coat, a hat and gloves
- Waterproof boots
- Layers for indoors
  ✓ done
```

And one with the weather agent on its own:

```text
Weather Agent v0.1.0
Answers questions about the weather now and for the next 7 days anywhere in the world, from Open-Meteo forecasts.
  Endpoint:  JSON-RPC at http://localhost:41241/agents/weather/a2a/jsonrpc (A2A 1.0)
  Streaming: yes
  Skills:
    Weather forecast: The current weather and a daily forecast for a city: conditions, temperatures, rain and wind, with practical advice.
      e.g. Do I need an umbrella in Lisbon tomorrow?

Type a question, or /help for the commands.

Weather Agent > You: Will it rain in Springfield tomorrow?
  … Looking into it…
  … Calling find_city {"name":"Springfield"}
Agent: I found several places called Springfield. Which one do you mean?
- Springfield, Missouri
- Springfield, Illinois
- Springfield, Massachusetts
  (answer to continue, or /new to start over)
Weather Agent > You: Illinois
  … Looking into it…
  … Calling get_forecast {"latitude":39.80172,"longitude":-89.64371,"days":2}
Agent: It probably won't rain in Springfield, Illinois tomorrow, but heavy snow is very likely.
- Temperature: -4.1 to 3.8 °C
- Chance of snow: 96%, about 18.7 mm
Wear a warm coat, gloves and waterproof boots.
  ✓ done
```

## How a message runs

1. The CLI sends the line with `sendMessageStream`, in the conversation's `contextId`, and in its `taskId` when the agent is waiting for an answer.
2. `TurnAgentExecutor` publishes the task (`SUBMITTED`, then `WORKING`) and runs one turn on the agent's runner, resuming the SDK session the `SessionStore` holds for that `contextId`. It knows the `Runner` interface only.
3. The runner connects the model to the agent's MCP servers over HTTP, sending the turn's `contextId` in an `x-a2a-context-id` header, and allows only the tools the agent lists: no built-in tools, none of the machine's settings. Each tool call is an MCP call to one of those servers, streamed as a `WORKING` update worded the same on every runner (`Calling find_city {"name":"Lisbon"}`).
4. The model ends every turn with a structured answer, `{ outcome, text }`. Where the movie-agent sample reads a marker off the answer's last line, the outcome here is a field. `completed` publishes the answer as an artifact (`forecast`, `trip-plan`) and ends the task. `input-required` ends it `INPUT_REQUIRED`, with the agent's question on the status.

What each runner does to keep that contract:

|                | Claude Agent SDK                                                  | Codex SDK                                                                                         |
| -------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| **Tools**      | the agent's MCP servers over HTTP, as `mcpServers` with `headers` | the agent's MCP servers over HTTP, as `mcp_servers` with `enabled_tools` and `http_headers`       |
| **Answer**     | the SDK's JSON schema output format                               | the Codex CLI's output schema                                                                     |
| **Session**    | the Claude session, resumed                                       | the Codex thread, resumed                                                                         |
| **Step limit** | the SDK's `maxTurns`                                              | the runner counts tool calls and stops the run, since Codex has no limit of its own               |
| **Built-ins**  | `tools: []`, `settingSources: []`                                 | read-only sandbox in an empty folder, no network or web search (its shell cannot be switched off) |

When the trip planner calls `ask_weather_agent`, Codex sends the call to the A2A MCP gateway. The gateway named the tool from the weather agent's card when it was registered (`ask_` and the card's name), and keeps the name from then on; it reads the card again once it is a minute old, so the tool's description and the agent's endpoint follow the card. It sends the question to the weather agent over A2A and hands its answer back to the model. If the weather agent asks back ("Which Springfield?"), the tool hands back its question, and the model asks you. Your answer comes in the same `contextId`, so the next call carries the same `x-a2a-context-id` header; the model calls the tool again, and the gateway sends the answer in the weather agent's waiting task, so the weather agent carries on where it stopped. Each caller conversation keeps its own conversation with each agent; a client that sends no header gets one per MCP session.

## Layout

A pnpm workspace. The apps meet only over A2A and MCP and never import each other.

```text
apps/server/src          the server: an Express app, and the agents it serves
  server.ts              composition root: configuration (PORT, WEATHER_MCP_URL, A2A_MCP_URL), the two agents, the listener
  app.ts                 createApp(context): logging, /health, each agent's A2A card and JSON-RPC endpoint, 404 and errors
  controllers/           health.controller.ts
  middlewares/           not-found and error handlers
  models/, helpers/      AppContext, configuration
  agents/
    core/                what every agent shares
      a2a-agent.ts       its entry point: createA2aAgent; and what agents may use from core, the two runners among it
      executors/         turn-agent.executor.ts: the A2A AgentExecutor, on any runner
      runners/           claude.runner.ts, codex.runner.ts: one turn on an agent SDK, as turn events
      stores/            session.store.ts: the SDK session of each A2A context
      models/, helpers/  turn events, the Runner interface, AgentSpec and McpServerRef, the answer format, the context header, A2A messages
    weather/             the weather agent
      weather.agent.ts   its entry point: weatherAgent(options), on claudeRunner(), using find_city and get_forecast
      prompts/           weather.prompt.ts: the instructions
    trip-planner/        the trip planner
      trip-planner.agent.ts  its entry point: tripPlannerAgent(options), on codexRunner(), using ask_weather_agent
      prompts/           trip-planner.prompt.ts: the instructions
apps/weather-mcp/src     the weather MCP server, in a process of its own, at /mcp on WEATHER_MCP_PORT
  main.ts                entry point: the port, the HTTP server
  http.ts                the tools over MCP, stateless, at /mcp
  tools.ts               find_city and get_forecast
  open-meteo.ts          the Open-Meteo client
  weather.ts, format.ts, weather-codes.ts   places and forecasts, formatting, weather codes
apps/a2a-mcp/src         the A2A MCP gateway, in a process of its own: an Express app on A2A_MCP_PORT
  server.ts              composition root: the port, the agent store, the MCP gateway, the listener
  app.ts                 createApp(context): logging, /health, the /agents registry, /mcp, 404 and errors
  controllers/           agent.controller.ts (list, get, create, delete agents), health.controller.ts
  middlewares/           not-found and error handlers, the store's not-found and conflict errors among them
  daos/                  agent.dao.ts: the registered agents, in memory
  gateways/              mcp.gateway.ts: MCP at /mcp, one session per client, one ask_<agent> tool per registered agent
  clients/               agent-card.client.ts (reads a card), agent-asker.client.ts (AgentAsker: asks over A2A)
  models/, helpers/      the agent and its schemas, errors, AppContext; tool names, tool descriptions, A2A parts, configuration
apps/client/src          the A2A terminal client
  main.ts                entry point: flags, connection, the read loop
  args.ts                flags and usage
  card.ts                the Agent Card summary
  render.ts, parts.ts    events and parts as lines, compact or verbose
  conversation.ts        the task and context ids between messages
  commands.ts            /new, /help, /exit
  style.ts               terminal colours, or none
tooling/                 the shared tsconfig and ESLint config
```

The Express app and the agents are kept apart, and lint enforces it: the app reaches an agent only through its entry point, nothing in `agents/` imports Express, `core/` imports no agent, an agent reaches core only through `core/a2a-agent.ts`, and agents never import each other. Every tool is in an MCP app the server knows only by URL, and an agent reaches another agent only through the A2A MCP gateway. [`coding-conventions.md`](coding-conventions.md) says what each block may hold, and how to add an agent or a new kind of code.

## Checks

```bash
pnpm typecheck && pnpm lint && pnpm test && pnpm format:check
```

```bash
pnpm test:integration
```

`pnpm test` runs the unit tests of every package, the MCP apps' included; `pnpm test:integration` drives the server's and the gateway's endpoints over HTTP. Neither calls a model or Open-Meteo: the tests run on recorded samples and fakes. The runner contract (`tests/unit/agents/core/runners/runner-contract.ts`) plays the same turns on both runners, each through a fake of its SDK. The MCP apps test their tools through a real MCP client over HTTP; the gateway does so against fake A2A agents, registered through its API, follow-up answers and tools added to open sessions included. The server's API tests run the trip planner on a fake Codex that calls a stand-in for the gateway over HTTP, as the Codex CLI does.

## Notes

- **Open-Meteo's free API is rate-limited per IP.** When it refuses a request, the agent says so instead of guessing; try again later, or see Open-Meteo's terms for heavier use.
- **Behind an HTTPS proxy**, start the agent with `NODE_USE_ENV_PROXY=1`, since Node's built-in `fetch` does not read `HTTPS_PROXY` otherwise.
- **Everything is in memory**: tasks and the `contextId` to SDK session maps are lost when the server restarts, and the gateway's registered agents and conversations when it does. Claude and Codex keep their own sessions on disk (`~/.claude`, `~/.codex/sessions`).
- **Codex reads the machine's Codex config**: unlike the Claude runner, which loads none of the machine's settings, the Codex CLI reads `~/.codex/config.toml`. MCP servers configured there would reach an agent on Codex, so keep them out of the config on a machine that serves it.
- **No authentication**: anyone who can reach the server runs the models on your credentials through it, and calls the tools on the MCP servers directly, the gateway's included. Keep it on localhost.
- **A card's text reaches the model**: the gateway builds each tool's description from the agent's card, so whoever publishes an agent writes what the model reads about it (capped at 1,500 characters). Only register agents you trust, and keep the gateway on localhost: anyone who can reach it can register an agent, and make it fetch any URL. Agents whose cards require authentication are not supported yet.
