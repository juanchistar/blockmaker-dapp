# BlockMaker DApp

**BlockMaker DApp** is the decentralized 3D model registry, minting, and marketplace application of the **BlockMaker** ecosystem on **Soneium** (Soneium Minato Testnet). Creators can upload 3D assets to IPFS, register on-chain IP via `DesignRegistry3D`, and participate in quests and leaderboards.

**Live:** https://app.blockmaker.xyz

## Tech Stack

- **Frontend:** React 18, Vite 5, React Router 7, Tailwind CSS 3, `react-hot-toast`, `lucide-react`, `i18next`
- **3D Rendering:** Three.js, `@react-three/fiber`, `@react-three/drei`
- **Web3 & Wallet:** `wagmi` v2, `viem` v2, `@rainbow-me/rainbowkit`, `@tanstack/react-query`
- **Smart Contracts:** Hardhat 2, `@nomicfoundation/hardhat-toolbox`, `@openzeppelin/contracts` v5 (`DesignRegistry3D.sol`)
- **Backend & Storage:** Serverless API routes (`api/`), Supabase (`@supabase/supabase-js`), Pinata IPFS

## Project Structure

```text
.
├── frontend/          # Vite + React DApp (src/components, config, hooks, services, utils)
├── contracts/         # Hardhat workspace (DesignRegistry3D.sol, deploy scripts, tests)
├── api/               # Serverless functions (alchemy-webhook, pinata-token, sync-quest)
├── package.json       # Root monorepo scripts for frontend and contracts
└── vercel.json        # Vercel deployment and routing configuration
```

## Environment Variables

Configure environment variables using `frontend/.env.example` and `contracts/.env.example`:

**Frontend & Serverless (`frontend/.env.example`):**
- `VITE_PINATA_JWT`
- `VITE_PINATA_GATEWAY`
- `VITE_CONTRACT_ADDRESS`
- `VITE_HIDDEN_TOKENS`
- `ALCHEMY_SIGNING_KEY`
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`

**Smart Contracts (`contracts/.env.example`):**
- `SONEIUM_MINATO_RPC_URL`
- `PRIVATE_KEY`

## Local Development

Install dependencies in the workspaces and start the frontend:

```bash
npm install
npm --prefix frontend install
npm --prefix contracts install
npm run dev
```

Additional scripts from root `package.json`:

- `npm run build` — Build the frontend (`frontend`)
- `npm run compile` — Compile smart contracts (`contracts`)
- `npm run test` — Run Hardhat contract tests (`contracts`)

## Official Links & Contact

- **Live DApp:** https://app.blockmaker.xyz
- **Ecosystem Portal:** https://blockmaker.xyz
- **Contact:** blockmaker@cortantescreativos.com.ar
