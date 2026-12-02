import type { AgentCard } from '@a2a-js/sdk';

// A card is written by whoever publishes the agent, and its text becomes what the model reads: kept short.
const maxLength = 1500;

/** What the model is told about asking an agent: from its card's name, description and skills, and nothing else. */
export function toolDescription(card: AgentCard): string {
  const skills = card.skills.map(({ name, description, examples }) => {
    const example = examples[0] === undefined ? '' : ` (e.g. "${examples[0]}")`;
    return `- ${name}: ${description}${example}`;
  });
  const text = [
    `Asks ${card.name}, an A2A agent, one question in plain words, and returns its answer or its question back.`,
    card.description,
    ...(skills.length === 0 ? [] : ['Skills:', ...skills])
  ].join('\n');
  return text.length <= maxLength ? text : `${text.slice(0, maxLength - 1)}…`;
}
