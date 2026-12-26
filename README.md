# SYSTEM-V

**Basic User-Friendly System Control and Vital Data**

SYSTEM-V is a lightweight, cross-platform desktop dashboard for monitoring essential system information and opening common system tools.

## Goals

- One simple dashboard for Windows, Linux, and macOS.
- Clear CPU, memory, storage, temperature, and network information.
- OS-aware actions behind a consistent interface.
- Graceful handling when hardware sensors or platform APIs are unavailable.

## Tech stack

- [Tauri 2](https://v2.tauri.app/) for the desktop shell
- Rust for native system access
- React + TypeScript + Vite for the interface
- `sysinfo` for cross-platform system metrics

## Current status

The initial foundation includes a live system dashboard, periodic metric refresh, and an OS-aware terminal launcher. Hardware temperature and some platform-specific metrics depend on the device, drivers, and permissions.

## Development

Prerequisites: Node.js, npm, Rust, and the Tauri platform prerequisites for your operating system.

```bash
npm install
npm run tauri dev
```

Build a distributable app:

```bash
npm run tauri build
```

## Project structure

```text
src/                 React UI
src-tauri/src/       Rust system layer
src-tauri/           Tauri configuration and capabilities
```

## Design principles

- **Readable first:** show useful information without overwhelming the user.
- **Cross-platform by design:** keep OS-specific behavior in the Rust system layer.
- **Safe controls:** destructive actions must be explicit and confirmed.
- **Honest telemetry:** unavailable readings should be shown as unavailable, never fabricated.

## License

License not selected yet.
