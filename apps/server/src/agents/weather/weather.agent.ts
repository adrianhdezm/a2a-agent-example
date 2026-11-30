import { claudeRunner, createA2aAgent } from '../core/a2a-agent.ts';
import type { A2aAgent, AgentCardBase, AgentSpec, Runner } from '../core/a2a-agent.ts';
import { weatherInstructions } from './prompts/weather.prompt.ts';

/** What the weather agent needs from the server that runs it. */
export interface WeatherAgentOptions {
  /** Where the server is reached, for the card's endpoint URL. */
  baseUrl: string;
  /** The weather MCP server's URL, where `find_city` and `get_forecast` are. */
  weatherMcpUrl: string;
  /** The runner on a fake SDK, unless a test hands in its own. */
  runner?: Runner;
}

const textModes = ['text/plain'];

// Enough round trips for a city lookup, a forecast or two and the answer, with room to ask back.
const maxSteps = 8;

const weatherCard: AgentCardBase = {
  name: 'Weather Agent',
  description: 'Answers questions about the weather now and for the next 7 days anywhere in the world, from Open-Meteo forecasts.',
  provider: undefined,
  version: '0.1.0',
  capabilities: { streaming: true, pushNotifications: false, extensions: [], extendedAgentCard: false },
  securitySchemes: {},
  securityRequirements: [],
  defaultInputModes: textModes,
  defaultOutputModes: textModes,
  skills: [
    {
      id: 'weather-forecast',
      name: 'Weather forecast',
      description: 'The current weather and a daily forecast for a city: conditions, temperatures, rain and wind, with practical advice.',
      tags: ['weather', 'forecast', 'travel'],
      examples: [
        'Do I need an umbrella in Lisbon tomorrow?',
        "What's the weather like in Springfield this weekend?",
        'Is it warmer in Rome or Madrid on Friday?'
      ],
      inputModes: textModes,
      outputModes: textModes,
      securityRequirements: []
    }
  ],
  signatures: []
};

/**
 * The weather agent, ready to serve: it runs on Claude, with `find_city` and `get_forecast` from the weather MCP
 * server, a prompt dated per turn, and its answer in a `forecast` artifact.
 */
export function weatherAgent({ baseUrl, weatherMcpUrl, runner = claudeRunner() }: WeatherAgentOptions): A2aAgent {
  const spec: AgentSpec = {
    instructions: weatherInstructions,
    mcpServers: [{ name: 'weather', url: weatherMcpUrl, tools: ['find_city', 'get_forecast'] }],
    maxSteps
  };
  return createA2aAgent(
    {
      id: 'weather',
      card: weatherCard,
      spec,
      runner,
      answerArtifact: { name: 'forecast', description: "The weather agent's answer" }
    },
    baseUrl
  );
}
