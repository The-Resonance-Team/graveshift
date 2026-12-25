# Graveshift console

The Graveshift web console, built with Next.js and Bun.

## Getting Started

Install dependencies from the repository root, then run the development server:

```bash
bun install
bun run --filter @graveshift/console dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

Build and start the production server:

```bash
bun run --filter @graveshift/console build
bun run --filter @graveshift/console start
```

Type-check the app:

```bash
bun run --filter @graveshift/console typecheck
```

The console reads the Graveshift API at the URL configured in its environment; see the root `README.md` and `.env.example`.

## Learn More

- [Next.js Documentation](https://nextjs.org/docs)
- [Bun Documentation](https://bun.sh/docs)
