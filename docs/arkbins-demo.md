# ArkBins demo

The deployed site uses Hono RPC and a separate D1 database per stage. Booking and dashboard links open the same demo panel. Each browser owns a synthetic 100-bin fleet. Only Alex and Sam are accepted. A random browser credential scopes reads and updates. Clearing site data loses access. This is not identity verification. Orders persist until removed by an operator. Do not enter real customer data. No live checkout, dispatch, messages or shared staff view.

The original local workflow is available only in Vite development. Starter web files are archived under docs/starter. The auth and PlanetScale scaffolds are retained in starter.ts files and excluded from the demo deployment.

From packages/infra use the same machine and state directory for both stages.

```sh
export ALCHEMY_DIR="$HOME/.alchemy/arkbins-demo"
bunx alchemy deploy --stage preview --dry-run
bunx alchemy deploy --stage preview
```

Stage demo uses the unsuffixed names. Preserve local state and review the plan before each release. Never adopt or replace existing databases blindly. The account-wide Cloudflare state service is not used.
