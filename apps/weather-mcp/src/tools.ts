import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { formatForecast, formatPlaces } from './format.ts';
import type { WeatherService } from './weather.ts';

/** A tool's text as an MCP result. A tool reports a failure by throwing: the MCP SDK hands its message to the model. */
function textResult(text: string) {
  return { content: [{ type: 'text' as const, text }] };
}

/**
 * Registers `find_city` (the places matching a name, so the model can pick one or ask which one the user means) and
 * `get_forecast` (the weather now and for the next days at one place). Open-Meteo's refusals are thrown as
 * `OpenMeteoError`s, which the MCP SDK hands to the model as failed calls it can explain.
 */
export function registerWeatherTools(server: McpServer, weather: WeatherService): void {
  server.registerTool(
    'find_city',
    {
      description:
        'Finds the places with a given name and returns their region, country, coordinates and time zone. Use it before get_forecast.',
      inputSchema: { name: z.string().min(1).describe('The city or place name, for example "Lisbon" or "Springfield"') }
    },
    async ({ name }) => {
      const places = await weather.findPlaces(name);
      return textResult(formatPlaces(name, places));
    }
  );
  server.registerTool(
    'get_forecast',
    {
      description: 'Gets the current weather and a daily forecast (up to 7 days, starting today) for coordinates found with find_city.',
      inputSchema: {
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
        days: z.number().int().min(1).max(7).describe('How many days to forecast, starting today')
      }
    },
    async ({ latitude, longitude, days }) => {
      const forecast = await weather.forecast(latitude, longitude, days);
      return textResult(formatForecast(forecast));
    }
  );
}
