import { describe, expect, it } from 'vitest';
import { formatForecast, formatPlaces } from '../../../../../src/mcp/weather/helpers/weather-format.helper.ts';
import { OpenMeteoError } from '../../../../../src/mcp/weather/models/weather.model.ts';
import type { Forecast, Place, WeatherService } from '../../../../../src/mcp/weather/models/weather.model.ts';
import { registerWeatherTools } from '../../../../../src/mcp/weather/tools/weather.tool.ts';
import { connectTools } from '../../../../utils/mcp-client.ts';

const lisbon: Place = {
  name: 'Lisbon',
  latitude: 38.72509,
  longitude: -9.1498,
  country: 'Portugal',
  admin1: 'Lisbon District',
  timezone: 'Europe/Lisbon'
};

const forecast: Forecast = {
  timezone: 'Europe/Lisbon',
  current: { time: '2026-11-24T10:00', temperatureC: 15.2, feelsLikeC: 13.9, humidityPercent: 81, weatherCode: 61, windKmh: 18.4 },
  days: [
    { date: '2026-11-24', weatherCode: 61, maxC: 16.8, minC: 11.3, precipitationChancePercent: 85, precipitationMm: 6.2, maxWindKmh: 27.5 },
    { date: '2026-11-25', weatherCode: 2, maxC: 18.1, minC: 10.9, precipitationMm: 0, maxWindKmh: 14 }
  ]
};

function fakeWeather(overrides: Partial<WeatherService> = {}): WeatherService {
  return { findPlaces: () => Promise.resolve([lisbon]), forecast: () => Promise.resolve(forecast), ...overrides };
}

describe('weather.tool', () => {
  async function tools(weather: WeatherService) {
    return connectTools((server) => {
      registerWeatherTools(server, weather);
    });
  }

  it('offers find_city and get_forecast', async () => {
    const client = await tools(fakeWeather());

    expect(await client.toolNames()).toEqual(['find_city', 'get_forecast']);
    await client.close();
  });

  describe('find_city', () => {
    it('answers the matching places as text', async () => {
      const client = await tools(fakeWeather());

      expect(await client.call('find_city', { name: 'Lisbon' })).toEqual({ text: formatPlaces('Lisbon', [lisbon]), isError: false });
      await client.close();
    });

    it('refuses an empty name before asking Open-Meteo', async () => {
      const asked: string[] = [];
      const client = await tools(
        fakeWeather({
          findPlaces: (name) => {
            asked.push(name);
            return Promise.resolve([]);
          }
        })
      );

      const result = await client.call('find_city', { name: '' });
      await client.close();

      expect(result.isError).toBe(true);
      expect(asked).toEqual([]);
    });
  });

  describe('get_forecast', () => {
    it('forecasts the coordinates for the days asked', async () => {
      const asked: number[][] = [];
      const client = await tools(
        fakeWeather({
          forecast: (latitude, longitude, days) => {
            asked.push([latitude, longitude, days]);
            return Promise.resolve(forecast);
          }
        })
      );

      const result = await client.call('get_forecast', { latitude: 38.72, longitude: -9.13, days: 2 });
      await client.close();

      expect(asked).toEqual([[38.72, -9.13, 2]]);
      expect(result).toEqual({ text: formatForecast(forecast), isError: false });
    });

    it("hands Open-Meteo's refusal to the model as a failed call it can explain", async () => {
      const client = await tools(
        fakeWeather({ forecast: () => Promise.reject(new OpenMeteoError('Open-Meteo forecast refused the request: limit exceeded')) })
      );

      const result = await client.call('get_forecast', { latitude: 38.72, longitude: -9.13, days: 2 });
      await client.close();

      expect(result).toEqual({ text: 'Open-Meteo forecast refused the request: limit exceeded', isError: true });
    });
  });
});
