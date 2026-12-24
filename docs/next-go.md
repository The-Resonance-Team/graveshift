# Experimental native Go support

This repository uses Next.js 16.5.0. Its native language support is experimental.

- `apps/console`: Go routes enabled; `start` uses `next start --experimental-new-server` (Switchyard) with the app's existing port/args.

## Go route handlers

`experimental.goRoutes: true` allows `route.go` in the App Router. Existing TypeScript handlers and React rendering keep their current runtime. There are no Go handlers in this rollout, so normal builds do not need Go. Adding a handler requires Go 1.24 or newer on PATH (or `TURBOPACK_GO`) in development, CI, and Docker build stages, with Turbopack. Build on the deployment OS and architecture; Next.js disables CGO and does not support cross-compiling these routes.

Go routes cannot use ISR, `generateStaticParams`, `output: 'export'`, or JavaScript route configuration. A Go handler cannot share a URL with a page or another handler. Keep authorization and request contracts intact when porting an endpoint.

## Go production server (default `start`)

`start` now includes `--experimental-new-server`. The Go server forwards React and TypeScript requests to the JavaScript server; enabling it alone does not speed up these workloads. Existing ports and command arguments are preserved.

The published Next.js 16.5.0 package includes the launcher but omits the Switchyard binary. Build the matching release once on the target OS and architecture, then export its absolute path in each shell or deployment that runs `start`:

```sh
task_go_bin="${XDG_CACHE_HOME:-$HOME/.cache}/next-switchyard/16.5.0/$(go env GOOS)-$(go env GOARCH)"
mkdir -p "$task_go_bin"
CGO_ENABLED=0 GOBIN="$task_go_bin" go install github.com/vercel/next.js/packages/next/src/server/switchyard@v0.0.0-20261202142349-62f94d4a9a8f
export __NEXT_EXPERIMENTAL_SWITCHYARD_BINARY="$task_go_bin/switchyard"
```

The module revision matches the Next.js v16.5.0 tag (`62f94d4a9a8fc30e79a6295413cfeba462ab75ac`). Installation downloads the Go module and its checksum-verified dependencies. Pin a matching revision again when upgrading Next.js.

After building the app, run from its directory:

```sh
bun run start
```

No Go compiler is needed when running the resulting executables. Ordinary standalone output also supports compiled Go routes, but `node .next/standalone/server.js` does not opt into Switchyard merely because `start` contains `--experimental-new-server`. Production deployments must include a matching Switchyard binary and set `__NEXT_EXPERIMENTAL_SWITCHYARD_BINARY`; verify the deployment separately before rollout.

The initial Switchyard implementation sends requests through JavaScript routing when the app has a proxy, instrumentation, rewrites, custom headers, redirects, i18n, a base path, or unsupported route patterns. Keep these rules intact; the blog's direct-Go benchmark does not apply to every configured app.

## References

- [Native Languages in Next.js](https://nextjs.org/blog/native-languages-in-nextjs)
- [Go handler API and deployment limits](https://nextjs.org/docs/app/api-reference/file-conventions/route-go)
- [Production server CLI](https://nextjs.org/docs/app/api-reference/cli/next#next-start-options)
