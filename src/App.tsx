import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Activity, Cpu, Database, HardDrive, MemoryStick, Monitor, Network,
  RefreshCw, Terminal, Wifi, Clock3, Gauge, CircleHelp, FolderOpen,
  ArrowDownToLine, ArrowUpFromLine, ListTree, BatteryCharging, Power, RotateCcw, Zap,
} from "lucide-react";

type DiskInfo = { name: string; mount_point: string; total_bytes: number; available_bytes: number };
type ProcessInfo = { pid: number; name: string; cpu_usage: number; memory_bytes: number };
type HardwareStatus = {\n  gpu: { name: string | null; utilization_percent: number | null; temperature_c: number | null; memory_used_bytes: number | null; memory_total_bytes: number | null; source: string };\n  battery: { present: boolean; charge_percent: number | null; is_charging: boolean | null; health_percent: number | null; time_remaining_minutes: number | null; source: string };\n};\ntype SystemSnapshot = {
  os_name: string | null;
  host_name: string | null;
  cpu_name: string;
  cpu_usage: number;
  cpu_frequency_mhz: number;
  cpu_temperature_c: number | null;
  memory_total_bytes: number;
  memory_used_bytes: number;
  swap_total_bytes: number;
  swap_used_bytes: number;
  disks: DiskInfo[];
  network_received_bytes: number;
  network_transmitted_bytes: number;
  network_receive_bytes_per_sec: number;
  network_transmit_bytes_per_sec: number;
  uptime_seconds: number;
  processes: ProcessInfo[];
};

const bytes = (value: number) => {
  if (!Number.isFinite(value)) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let n = value;
  let i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
};
const rate = (value: number) => `${bytes(value)}/s`;
const percent = (used: number, total: number) => total > 0 ? Math.min(100, Math.max(0, used / total * 100)) : 0;
const duration = (seconds: number) => {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
};

function Meter({ value, tone = "blue" }: { value: number; tone?: string }) {
  return <div className="meter"><span className={tone} style={{ width: `${value}%` }} /></div>;
}
function Sparkline({ values, tone = "blue" }: { values: number[]; tone?: string }) {
  const points = values.map((value, index) => `${(index / Math.max(values.length - 1, 1)) * 100},${36 - Math.min(100, Math.max(0, value)) * .34}`).join(" ");
  return <svg className="sparkline" viewBox="0 0 100 40" preserveAspectRatio="none" aria-label="Recent usage graph">
    <polyline points={points} className={tone} fill="none" strokeWidth="2" vectorEffect="non-scaling-stroke" />
  </svg>;
}
function StatCard({ title, value, detail, icon: Icon, tone, meter, history }: {
  title: string; value: string; detail: string; icon: typeof Cpu; tone: string; meter?: number; history?: number[];
}) {
  return <section className="stat-card">
    <div className="card-top"><span>{title}</span><Icon size={17} /></div>
    <div className="stat-value">{value}</div>
    <div className="stat-detail">{detail}</div>
    {meter !== undefined && <Meter value={meter} tone={tone} />}
    {history && <Sparkline values={history} tone={tone} />}
  </section>;
}

export default function App() {
  const [snapshot, setSnapshot] = useState<SystemSnapshot | null>(null);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [busy, setBusy] = useState(false);
  const [cpuHistory, setCpuHistory] = useState<number[]>([]);
  const [memoryHistory, setMemoryHistory] = useState<number[]>([]);
  const [activeSection, setActiveSection] = useState("Overview");
  const [wifiSsid, setWifiSsid] = useState<string | null>(null);\n  const [hardware, setHardware] = useState<HardwareStatus | null>(null);\n  const [powerPending, setPowerPending] = useState(false);

  const refresh = async () => {
    try {
      const data = await invoke<SystemSnapshot>("get_system_snapshot");
      setSnapshot(data);
      setError("");
      setLastUpdated(new Date());
      setCpuHistory(old => [...old.slice(-29), data.cpu_usage]);
      setMemoryHistory(old => [...old.slice(-29), percent(data.memory_used_bytes, data.memory_total_bytes)]);
    } catch (err) {
      setError(String(err));
    }
  };

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 2000);
    const loadWifi = () => invoke<string | null>("get_wifi_ssid").then(setWifiSsid).catch(() => setWifiSsid(null));\n    const loadHardware = () => invoke<HardwareStatus>("get_hardware_status").then(setHardware).catch(() => setHardware(null));
    void loadWifi();
    const wifiTimer = window.setInterval(loadWifi, 30000);
    return () => { window.clearInterval(timer); window.clearInterval(wifiTimer); window.clearInterval(hardwareTimer); };
  }, []);

  const memoryPercent = snapshot ? percent(snapshot.memory_used_bytes, snapshot.memory_total_bytes) : 0;
  const totalDisk = useMemo(() => snapshot?.disks.reduce((sum, disk) => sum + disk.total_bytes, 0) ?? 0, [snapshot]);
  const availableDisk = useMemo(() => snapshot?.disks.reduce((sum, disk) => sum + disk.available_bytes, 0) ?? 0, [snapshot]);

  const runPowerAction = async (action: "shutdown" | "restart") => {\n    const label = action === "shutdown" ? "shut down" : "restart";\n    if (!window.confirm(`Schedule this computer to ${label} in about 30–60 seconds? Save your work first. You can cancel from SYSTEM-V during the grace period.`)) return;\n    setBusy(true);\n    try { await invoke("schedule_power_action", { action }); setPowerPending(true); setError(""); }\n    catch (err) { setError(String(err)); }\n    finally { setBusy(false); }\n  };\n  const cancelPowerAction = async () => {\n    setBusy(true);\n    try { await invoke("cancel_power_action"); setPowerPending(false); setError(""); }\n    catch (err) { setError(String(err)); }\n    finally { setBusy(false); }\n  };\n\n  const runAction = async (action: string) => {
    setBusy(true);
    try { await invoke(action); setError(""); }
    catch (err) { setError(String(err)); }
    finally { setBusy(false); }
  };

  return <main className="app-shell">
    <aside className="sidebar">
      <div className="brand-mark">V</div>
      <div className="brand-copy"><strong>SYSTEM-V</strong><span>VITAL SYSTEMS</span></div>
      <div className="side-rule" />
      {[
        { name: "Overview", icon: Gauge },
        { name: "Performance", icon: Activity },
        { name: "Storage", icon: HardDrive },
        { name: "Network", icon: Network },
        { name: "Processes", icon: ListTree },\n        { name: "Hardware", icon: Zap },\n        { name: "Power", icon: Power },
      ].map(({ name, icon: Icon }) => <button key={name} className={`nav-item ${activeSection === name ? "active" : ""}`} onClick={() => setActiveSection(name)}><Icon size={18} /><span>{name}</span></button>)}
      <div className="sidebar-bottom"><span className="status-dot" />LOCAL DEVICE</div>
    </aside>

    <section className="workspace">
      <header className="topbar">
        <div><div className="eyebrow">SYSTEM OVERVIEW</div><h1>{activeSection === "Overview" ? "Control center" : activeSection}</h1></div>
        <div className="top-actions">
          <span className="live-pill"><i /> LIVE</span>
          <button className="icon-button" onClick={() => void refresh()} title="Refresh now"><RefreshCw size={16} /></button>
          <button className="terminal-button" onClick={() => void runAction("open_terminal")} disabled={busy}><Terminal size={16} /> Open terminal</button>
        </div>
      </header>

      {error && <div className="error-banner"><CircleHelp size={16} /> {error}</div>}

      {(activeSection === "Overview" || activeSection === "Performance") && <>
        <div className="section-heading"><div><span className="eyebrow">LIVE TELEMETRY</span><h2>Vital data</h2></div><span className="muted">{lastUpdated ? `Updated ${lastUpdated.toLocaleTimeString()}` : "Connecting…"}</span></div>
        <div className="stats-grid">
          <StatCard title="PROCESSOR" value={snapshot ? `${snapshot.cpu_usage.toFixed(0)}%` : "—"} detail={snapshot?.cpu_name || "Waiting for system data"} icon={Cpu} tone="blue" meter={snapshot?.cpu_usage ?? 0} history={cpuHistory} />
          <StatCard title="MEMORY" value={snapshot ? `${memoryPercent.toFixed(0)}%` : "—"} detail={snapshot ? `${bytes(snapshot.memory_used_bytes)} / ${bytes(snapshot.memory_total_bytes)}` : "Waiting for system data"} icon={MemoryStick} tone="violet" meter={memoryPercent} history={memoryHistory} />
          <StatCard title="STORAGE" value={snapshot && totalDisk ? `${percent(totalDisk - availableDisk, totalDisk).toFixed(0)}%` : "—"} detail={snapshot ? `${bytes(totalDisk - availableDisk)} used / ${bytes(totalDisk)}` : "Waiting for system data"} icon={HardDrive} tone="amber" meter={snapshot ? percent(totalDisk - availableDisk, totalDisk) : 0} />
          <StatCard title="SENSOR TEMPERATURE" value={snapshot?.cpu_temperature_c == null ? "N/A" : `${snapshot.cpu_temperature_c.toFixed(0)}°C`} detail="Average of available hardware sensors" icon={Gauge} tone="green" />
        </div>
      </>}

      {(activeSection === "Overview" || activeSection === "Network") && <section className="panel network-panel">
        <div className="panel-heading"><div><span className="eyebrow">NETWORK ACTIVITY</span><h3>Live traffic</h3></div><Network size={18} /></div>
        <div className="network-stats">
          <div><ArrowDownToLine size={16}/><span>Download</span><strong>{snapshot ? rate(snapshot.network_receive_bytes_per_sec) : "—"}</strong></div>
          <div><ArrowUpFromLine size={16}/><span>Upload</span><strong>{snapshot ? rate(snapshot.network_transmit_bytes_per_sec) : "—"}</strong></div>
          <div><span>Wi-Fi network</span><strong>{wifiSsid || "Unavailable / not connected"}</strong></div>
          <div><span>Received total</span><strong>{snapshot ? bytes(snapshot.network_received_bytes) : "—"}</strong></div>
          <div><span>Sent total</span><strong>{snapshot ? bytes(snapshot.network_transmitted_bytes) : "—"}</strong></div>
        </div>
        <button className="tool-row" onClick={() => void runAction("open_network_settings")} disabled={busy}><span className="tool-icon"><Wifi size={17}/></span><span><strong>Network settings</strong><small>Open your operating system's network settings</small></span><span className="tool-arrow">↗</span></button>
      </section>}

      {(activeSection === "Overview" || activeSection === "Processes") && <section className="panel processes-panel">
        <div className="panel-heading"><div><span className="eyebrow">RUNNING APPLICATIONS</span><h3>Top processes</h3></div><ListTree size={18}/></div>
        <div className="process-table">
          <div className="process-row process-header"><span>PROCESS</span><span>PID</span><span>CPU</span><span>MEMORY</span></div>
          {snapshot?.processes.map(process => <div className="process-row" key={process.pid}>
            <strong title={process.name}>{process.name || "Unknown process"}</strong><span>{process.pid}</span><span>{process.cpu_usage.toFixed(1)}%</span><span>{bytes(process.memory_bytes)}</span>
          </div>)}
          {!snapshot?.processes.length && <p className="muted empty-state">Waiting for process information…</p>}
        </div>
        <p className="muted process-note">Showing the 12 highest CPU-usage processes. Process termination is intentionally not enabled yet.</p>
      </section>}

      {(activeSection === "Overview" || activeSection === "Storage") && <section className="panel drives-panel">
        <div className="panel-heading"><div><span className="eyebrow">MOUNTED VOLUMES</span><h3>Storage overview</h3></div><HardDrive size={18} /></div>
        {snapshot?.disks.length ? snapshot.disks.map((disk) => {
          const used = disk.total_bytes - disk.available_bytes;
          return <div className="drive-row" key={disk.mount_point}>
            <div className="drive-info"><strong>{disk.name || disk.mount_point}</strong><span>{disk.mount_point}</span><b>{bytes(used)} / {bytes(disk.total_bytes)}</b></div>
            <Meter value={percent(used, disk.total_bytes)} tone="blue" />
          </div>;
        }) : <p className="muted empty-state">Storage information will appear when available.</p>}
      </section>}

      {(activeSection === "Overview" || activeSection === "Processes") && <section className="panel tools-panel">
        <div className="panel-heading"><div><span className="eyebrow">QUICK ACCESS</span><h3>System tools</h3></div><Terminal size={18} /></div>
        <button className="tool-row" onClick={() => void runAction("open_terminal")} disabled={busy}><span className="tool-icon"><Terminal size={17} /></span><span><strong>Open terminal</strong><small>Launch the default command-line app</small></span><span className="tool-arrow">↗</span></button>
        <button className="tool-row" onClick={() => void runAction("open_file_manager")} disabled={busy}><span className="tool-icon"><FolderOpen size={17}/></span><span><strong>File manager</strong><small>Browse files on this device</small></span><span className="tool-arrow">↗</span></button>
      </section>}

      {(activeSection === "Overview" || activeSection === "Performance") && <section className="panel">
        <div className="panel-heading"><div><span className="eyebrow">DEVICE DETAILS</span><h3>System information</h3></div><Monitor size={18} /></div>
        <div className="detail-row"><span>Operating system</span><strong>{snapshot?.os_name || "Detecting…"}</strong></div>
        <div className="detail-row"><span>Device name</span><strong>{snapshot?.host_name || "—"}</strong></div>
        <div className="detail-row"><span>CPU frequency</span><strong>{snapshot ? `${(snapshot.cpu_frequency_mhz / 1000).toFixed(2)} GHz` : "—"}</strong></div>
        <div className="detail-row"><span>System uptime</span><strong>{snapshot ? duration(snapshot.uptime_seconds) : "—"}</strong></div>
      </section>}


      {(activeSection === "Overview" || activeSection === "Hardware") && <section className="hardware-grid">
        <section className="panel">
          <div className="panel-heading"><div><span className="eyebrow">GRAPHICS ADAPTER</span><h3>GPU telemetry</h3></div><Zap size={18}/></div>
          <div className="detail-row"><span>Adapter</span><strong>{hardware?.gpu.name || "Detecting / unavailable"}</strong></div>
          <div className="detail-row"><span>Utilization</span><strong>{hardware?.gpu.utilization_percent == null ? "Unavailable" : `${hardware.gpu.utilization_percent.toFixed(0)}%`}</strong></div>
          <div className="detail-row"><span>Temperature</span><strong>{hardware?.gpu.temperature_c == null ? "Unavailable" : `${hardware.gpu.temperature_c.toFixed(0)}°C`}</strong></div>
          <div className="detail-row"><span>VRAM</span><strong>{hardware?.gpu.memory_used_bytes == null || hardware.gpu.memory_total_bytes == null ? "Unavailable" : `${bytes(hardware.gpu.memory_used_bytes)} / ${bytes(hardware.gpu.memory_total_bytes)}`}</strong></div>
          <p className="muted hardware-source">{hardware?.gpu.source || "Waiting for GPU detection"}</p>
        </section>
        <section className="panel">
          <div className="panel-heading"><div><span className="eyebrow">PORTABLE POWER</span><h3>Battery status</h3></div><BatteryCharging size={18}/></div>
          <div className="battery-charge">{hardware?.battery.charge_percent == null ? "N/A" : `${hardware.battery.charge_percent.toFixed(0)}%`}</div>
          <Meter value={hardware?.battery.charge_percent ?? 0} tone="green"/>
          <div className="detail-row"><span>State</span><strong>{!hardware?.battery.present ? "No battery detected" : hardware.battery.is_charging == null ? "Status unavailable" : hardware.battery.is_charging ? "Charging" : "On battery / not charging"}</strong></div>
          <div className="detail-row"><span>Battery health</span><strong>{hardware?.battery.health_percent == null ? "Unavailable" : `${hardware.battery.health_percent.toFixed(0)}%`}</strong></div>
          <div className="detail-row"><span>Time remaining</span><strong>{hardware?.battery.time_remaining_minutes == null ? "Unavailable" : `${hardware.battery.time_remaining_minutes} min`}</strong></div>
          <p className="muted hardware-source">{hardware?.battery.source || "Waiting for battery detection"}</p>
        </section>
      </section>}

      {(activeSection === "Overview" || activeSection === "Power") && <section className="panel power-panel">
        <div className="panel-heading"><div><span className="eyebrow">SYSTEM CONTROLS</span><h3>Power options</h3></div><Power size={18}/></div>
        <p className="muted">Save your work before using these controls. Actions are scheduled with a short grace period.</p>
        <div className="power-actions">
          <button className="power-button shutdown" onClick={() => void runPowerAction("shutdown")} disabled={busy}><Power size={17}/> Shut down</button>
          <button className="power-button restart" onClick={() => void runPowerAction("restart")} disabled={busy}><RotateCcw size={17}/> Restart</button>
          <button className="power-button cancel" onClick={() => void cancelPowerAction()} disabled={busy || !powerPending}>Cancel scheduled action</button>
        </div>
        {powerPending && <p className="power-warning">A power action was requested. Use cancel if you changed your mind; operating-system permissions may affect cancellation.</p>}
      </section>}
\n      <footer><span>SYSTEM-V <b>0.2.0</b></span><span><Clock3 size={13} /> Refreshes every 2 seconds</span></footer>
    </section>
  </main>;
}
