// The guide that an app starts with: AGENTS.md, for the person or the AI that writes the app.

export const appGuide = (name: string) => `# ${name}

An application made with [vard-app](https://github.com/davidtoska/vard-app): a Node.js server on SQLite, and screens in React. You write in four places, and a command makes everything else.

## The four places

Write them in this order.

1. \`service.vard.ts\`: the data, the views, the commands, and who may see and do what. Nothing else protects the data.
2. \`src/handlers/<group>/<name>.ts\`: what a command does. A draft of each is written for you, with a first test in \`test/\`. Test through \`createTestApp\` in \`gen/testing.ts\`: the real application on a database in memory.
3. \`interface.vard-ui.ts\`: the screens, written with the names in \`service.ts\`.
4. \`web/styles.css\`: the look. It comes with the first screens.

Run \`npm run gen\` after a change in 1 or 3. A change starts in the earliest place that owns it: a field, a view, a command or an access rule in 1, what a command does in 2, what a screen shows in 3, colours and sizes in 4.

## The commands

- \`npm run gen\`: checks the service and the screens, and writes \`vard.json\`, \`service.ts\`, \`vard-ui.json\` and \`gen/\` again.
- \`npm run check\`: fails when a generated file is not up to date, and runs the types and the tests. Run it before you finish.
- \`npm run dev:api\` and \`npm run dev:web\`: the server on port 3000, and the screens on port 5173.

## How to write

- The service: \`node_modules/vard-spec/docs/\`, and the example \`node_modules/vard-spec/examples/tasks/service.vard.ts\`.
- The screens: \`node_modules/vard-ui-spec/docs/guide.md\`, and the example in \`node_modules/vard-ui-spec/examples/tasks/\`.
- The types show what a handler and a screen may use. When the editor or \`npm run gen\` says no, change what you wrote, and never what was generated.

## Rules

- Never edit \`gen/\`, \`vard.json\`, \`service.ts\` or \`vard-ui.json\` by hand.
- A screen shows only what a view returns, and runs only a command the service has. When a screen lacks something, add it to the service.
- Who is calling is yours to write, in \`src/auth.ts\`.
- Ask a person before a change to the service that \`vard diff\` reports as \`review\`.
- When a library is in the way, report it as an issue in its repository, and do not work around it. See "Reporting what was in the way" in \`node_modules/vard-ui-spec/docs/guide.md\`.
`;
