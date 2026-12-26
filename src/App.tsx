import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Activity, Cpu, Database, HardDrive, MemoryStick, Monitor, Network,
  RefreshCw, Terminal, Wifi, Clock3, Gauge, CircleHelp, FolderOpen,
  ArrowDownToLine, ArrowUpFromLine, ListTree,
} from "lucide-react";

type DiskInfo = { name: string; mount_point: string; total_bytes: number; available_bytes: number };
type ProcessInfo = { pid: number; name: string; cpu_usage: number; memory_bytes: number };
type SystemSnapshot = {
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
  const [wifiSsid, setWifiSsid] = useState<string | null>(null);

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
    const loadWifi = () => invoke<string | null>("get_wifi_ssid").then(setWifiSsid).catch(() => setWifiSsid(null));
    void loadWifi();
    const wifiTimer = window.setInterval(loadWifi, 30000);
    return () => { window.clearInterval(timer); window.clearInterval(wifiTimer); };
  }, []);

  const memoryPercent = snapshot ? percent(snapshot.memory_used_bytes, snapshot.memory_total_bytes) : 0;
  const totalDisk = useMemo(() => snapshot?.disks.reduce((sum, disk) => sum + disk.total_bytes, 0) ?? 0, [snapshot]);
  const availableDisk = useMemo(() => snapshot?.disks.reduce((sum, disk) => sum + disk.available_bytes, 0) ?? 0, [snapshot]);

  const runAction = async (action: string) => {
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
        { name: "Processes", icon: ListTree },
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

      <footer><span>SYSTEM-V <b>0.2.0</b></span><span><Clock3 size={13} /> Refreshes every 2 seconds</span></footer>
    </section>
  </main>;
}
