import { describe, expect, it } from 'vitest';
import { toolDescription } from '../../../src/helpers/tool-description.helper.ts';
import { card } from '../../utils/fake-a2a.ts';

describe('tool-description.helper', () => {
  it("describes asking the agent from its card's name, description and skills", () => {
    const weather = card('Weather Agent', 'Answers questions about the weather.', [
      { name: 'Weather forecast', description: 'A daily forecast for a city.', examples: ['Lisbon tomorrow?'] }
    ] as never);

    expect(toolDescription(weather)).toBe(
      [
        'Asks Weather Agent, an A2A agent, one question in plain words, and returns its answer or its question back.',
        'Answers questions about the weather.',
        'Skills:',
        '- Weather forecast: A daily forecast for a city. (e.g. "Lisbon tomorrow?")'
      ].join('\n')
    );
  });

  it("caps a card's text, which comes from whoever publishes the agent", () => {
    expect(toolDescription(card('Talker', 'blah '.repeat(1000)))).toHaveLength(1500);
  });
});
