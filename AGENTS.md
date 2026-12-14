# Workspace Rules (Strict Token Economy)
- Language: ALL UI labels in Ukrainian (`₴`, `$`, `€`, space thousand separators). Code/comments in English.
- Never read `node_modules/`, `dist/`, `package-lock.json`, or raw `.xlsx` files.
- Always read `STATE.md` first (if it exists) instead of scanning all files.
- Batch related file edits; do not make exploratory tool calls when types are already in `STATE.md`.
- Run tests with minimal output: `npx vitest run --reporter=dot`.
- Keep chat replies under 10 lines: list changed files + test result only.
- At the end of EVERY task, update `STATE.md` (max 30 lines): completed modules, key file paths, exported function/type names, and next task readiness.