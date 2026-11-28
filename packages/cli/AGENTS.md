# CLI development guide

- The product of this repository is the Electron desktop client; the CLI only starts the backend and local services. Do not grow interactive UI here.
- Use `@aicraft/client` for backend access; the interactive TUI has been removed.
- Keep the CLI non-interactive: it only starts the backend and local services. Point users at the desktop client for the interactive experience.
