import { config } from '@a2a-agent-example/eslint-config';

// The agents and the MCP servers know nothing of the Express app that serves them: no Express packages, and none of
// its blocks.
const expressSide = {
  paths: ['express', 'cors', 'http-errors', 'pino-http'],
  patterns: [
    {
      group: ['**/app.ts', '**/server.ts', '**/controllers/**', '**/middlewares/**', '**/app-context.model.ts', '**/config.*.ts'],
      message: 'Agents and MCP servers must not depend on the Express app; server.ts hands them what they need.'
    }
  ]
};

/**
 * no-restricted-imports set by a later entry replaces an earlier one, so each group repeats the Express ban, and the
 * ban on the other part: agents and MCP servers meet only over HTTP, at the URLs server.ts hands them.
 * @param {string} other the part this one must not import, `agents` or `mcp`
 * @param {...{ regex: string, message: string }} patterns
 */
function partImports(other, ...patterns) {
  const apart = {
    regex: String.raw`^(\.{1,2}/)+${other}/`,
    message: 'Agents and MCP servers never import each other: they meet over HTTP.'
  };
  return { 'no-restricted-imports': ['error', { paths: expressSide.paths, patterns: [...expressSide.patterns, apart, ...patterns] }] };
}

/**
 * The boundaries inside a part (agents/ or mcp/), the same for both: core serves every member, so it imports none, and a
 * member imports itself and core's entry point only, never core's insides, never another member.
 * @param {string} part `agents` or `mcp`
 * @param {string} other the other part
 * @param {string} coreEntry core's entry point, such as `a2a-agent.ts`
 */
function partRules(part, other, coreEntry) {
  const coreOnly = `core serves every member of ${part}/, so it imports none of them.`;
  const throughEntry = `A member of ${part}/ imports core only through core/${coreEntry}, and never another member.`;
  const entry = coreEntry.replaceAll('.', String.raw`\.`);
  return [
    { files: [`src/${part}/**/*.ts`], rules: partImports(other) },
    // From core/<block>/, nothing under ../../ but the shared logger.
    { files: [`src/${part}/core/**/*.ts`], rules: partImports(other, { regex: String.raw`^\.\./\.\./(?!\.\./)`, message: coreOnly }) },
    // core's entry point sits one level up, so the same rule reads one level shallower.
    { files: [`src/${part}/core/*.ts`], rules: partImports(other, { regex: String.raw`^\.\./(?!\.\./)`, message: coreOnly }) },
    {
      files: [`src/${part}/*/*/**/*.ts`],
      ignores: [`src/${part}/core/**`],
      rules: partImports(other, { regex: String.raw`^\.\./\.\./(?!core/${entry}$|\.\./)`, message: throughEntry })
    },
    {
      files: [`src/${part}/*/*.ts`],
      ignores: [`src/${part}/core/**`],
      rules: partImports(other, { regex: String.raw`^\.\./(?!core/${entry}$|\.\./)`, message: throughEntry })
    }
  ];
}

export default [
  ...config({ tsconfigRootDir: import.meta.dirname }),
  {
    // Every handler is async for one shape, even when nothing is awaited.
    files: ['**/*.controller.ts'],
    rules: { '@typescript-eslint/require-await': 'off' }
  },
  {
    // The app reaches an agent only through its <name>.agent.ts, and an MCP server only through its <name>.mcp.ts.
    files: ['src/**/*.ts'],
    ignores: ['src/agents/**', 'src/mcp/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: String.raw`^(\.{1,2}/)+agents/(?![^/]+/[^/]+\.agent\.ts$)`,
              message: 'The app reaches an agent only through its <name>.agent.ts, which hands back everything needed to serve it.'
            },
            {
              regex: String.raw`^(\.{1,2}/)+mcp/(?![^/]+/[^/]+\.mcp\.ts$)`,
              message: 'The app reaches an MCP server only through its <name>.mcp.ts, which hands back everything needed to serve it.'
            }
          ]
        }
      ]
    }
  },
  ...partRules('agents', 'mcp', 'a2a-agent.ts'),
  ...partRules('mcp', 'agents', 'mcp-server.ts')
];
