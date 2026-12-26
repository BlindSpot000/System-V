# SYSTEM-V

**Basic User-Friendly System Control and Vital Data**

SYSTEM-V is a lightweight desktop control center designed to make essential device information and everyday system tools easy to reach.

## Platform targets

- Windows
- Linux
- macOS

The app uses a shared React interface and a Rust/Tauri native layer. Platform-specific actions are isolated behind native commands, while system telemetry is collected through cross-platform APIs where possible.

## Current implementation — 0.2.0

- Live CPU utilization and processor identification
- CPU frequency where reported by the OS
- Available hardware sensor temperature readings
- Memory and swap usage
- Mounted volume capacity and free space
- Network receive/transmit totals and estimated per-second rates
- Top 12 processes by CPU utilization, including PID and memory use
- Rolling CPU and memory usage graphs
- OS version, hostname, and uptime
- OS-aware terminal, file manager, and network-settings launchers
- Responsive dark dashboard

## Important compatibility notes

Hardware sensor visibility varies by operating system, firmware, hardware, and permissions. Temperature is currently an average of sensors exposed by the platform sensor API; it is not guaranteed to be CPU package temperature.

GPU utilization, Wi-Fi SSID/signal details, process termination, and power controls are not implemented yet. The interface should display unavailable data honestly rather than invent readings.

## Tech stack

- [Tauri 2](https://v2.tauri.app/)
- Rust
- [sysinfo](https://crates.io/crates/sysinfo)
- React + TypeScript + Vite
- Lucide icons

## Development

Install Node.js, npm, Rust, and the Tauri prerequisites for your operating system.

```bash
npm install
npm run tauri dev
```

Build a distributable package:

```bash
npm run tauri build
```

Frontend type-check and production build:

```bash
npm run build
```

## Project layout

```text
src/                    React interface
src-tauri/src/          Rust system layer
src-tauri/capabilities/ Tauri permissions
src-tauri/              Desktop configuration
```

## Design principles

- **Readable first:** useful information without overwhelming the user.
- **Cross-platform by design:** OS-specific behavior belongs in the native layer.
- **Safe controls:** disruptive actions require clear confirmation.
- **Honest telemetry:** unsupported readings are shown as unavailable.
- **Least privilege:** avoid administrator permissions unless a feature truly needs them.

## License

License not selected yet.
