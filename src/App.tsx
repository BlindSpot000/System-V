import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Activity, Cpu, Database, HardDrive, MemoryStick, Monitor, Network,
  RefreshCw, Terminal, Wifi, Clock3, Gauge, CircleHelp,
} from "lucide-react";

type DiskInfo = { name: string; mount_point: string; total_bytes: number; available_bytes: number };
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
  uptime_seconds: number;
};

const bytes = (value: number) => {
  if (!Number.isFinite(value)) return "—";
  const units = ["B", "KB", "GB", "TB"];
  let n = value;
  let i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
};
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
function StatCard({ title, value, detail, icon: Icon, tone, meter }: {
  title: string; value: string; detail: string; icon: typeof Cpu; tone: string; meter?: number;
}) {
  return <section className="stat-card">
    <div className="card-top"><span>{title}</span><Icon size={17} /></div>
    <div className="stat-value">{value}</div>
    <div className="stat-detail">{detail}</div>
    {meter !== undefined && <Meter value={meter} tone={tone} />}
  </section>;
}

export default function App() {
  const [snapshot, setSnapshot] = useState<SystemSnapshot | null>(null);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = async () => {
    try {
      const data = await invoke<SystemSnapshot>("get_system_snapshot");
      setSnapshot(data);
      setError("");
      setLastUpdated(new Date());
    } catch (err) {
      setError(String(err));
    }
  };

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 2000);
    return () => window.clearInterval(timer);
  }, []);

  const memoryPercent = snapshot ? percent(snapshot.memory_used_bytes, snapshot.memory_total_bytes) : 0;
  const totalDisk = useMemo(() => snapshot?.disks.reduce((sum, disk) => sum + disk.total_bytes, 0) ?? 0, [snapshot]);
  const availableDisk = useMemo(() => snapshot?.disks.reduce((sum, disk) => sum + disk.available_bytes, 0) ?? 0, [snapshot]);
  const diskPercent = totalDisk > 0 ? percent(totalDisk - availableDisk, totalDisk) : 0;

  const openTerminal = async () => {
    setBusy(true);
    try { await invoke("open_terminal"); }
    catch (err) { setError(String(err)); }
    finally { setBusy(false); }
  };

  return <main className="app-shell">
    <aside className="sidebar">
      <div className="brand-mark">V</div>
      <div className="brand-copy"><strong>SYSTEM-V</strong><span>VITAL SYSTEMS</span></div>
      <div className="side-rule" />
      <div className="nav-item active"><Gauge size={18} /><span>Overview</span></div>
      <div className="nav-item"><Activity size={18} /><span>Performance</span></div>
      <div className="nav-item"><HardDrive size={18} /><span>Storage</span></div>
      <div className="nav-item"><Network size={18} /><span>Network</span></div>
      <div className="sidebar-bottom"><span className="status-dot" />LOCAL DEVICE</div>
    </aside>

    <section className="workspace">
      <header className="topbar">
        <div><div className="eyebrow">SYSTEM OVERVIEW</div><h1>Control center</h1></div>
        <div className="top-actions">
          <span className="live-pill"><i /> LIVE</span>
          <button className="icon-button" onClick={() => void refresh()} title="Refresh now"><RefreshCw size={16} /></button>
          <button className="terminal-button" onClick={() => void openTerminal()} disabled={busy}><Terminal size={16} /> Open terminal</button>
        </div>
      </header>

      {error && <div className="error-banner"><CircleHelp size={16} /> {error}</div>}

      <div className="section-heading"><div><span className="eyebrow">LIVE TELEMETRY</span><h2>Vital data</h2></div><span className="muted">{lastUpdated ? `Updated ${lastUpdated.toLocaleTimeString()}` : "Connecting…"}</span></div>

      <div className="stats-grid">
        <StatCard title="PROCESSOR" value={snapshot ? `${snapshot.cpu_usage.toFixed(0)}%` : "—"} detail={snapshot?.cpu_name || "Waiting for system data"} icon={Cpu} tone="blue" meter={snapshot?.cpu_usage ?? 0} />
        <StatCard title="MEMORY" value={snapshot ? `${memoryPercent.toFixed(0)}%` : "—"} detail={snapshot ? `${bytes(snapshot.memory_used_bytes)} / ${bytes(snapshot.memory_total_bytes)}` : "Waiting for system data"} icon={MemoryStick} tone="violet" meter={memoryPercent} />
        <StatCard title="STORAGE" value={snapshot && totalDisk ? `${diskPercent.toFixed(0)}%` : "—"} detail={snapshot ? `${bytes(totalDisk - availableDisk)} used / ${bytes(totalDisk)}` : "Waiting for system data"} icon={HardDrive} tone="amber" meter={diskPercent} />
        <StatCard title="SENSOR TEMPERATURE" value={snapshot?.cpu_temperature_c == null ? "N/A" : `${snapshot.cpu_temperature_c.toFixed(0)}°C`} detail="Average of available hardware sensors" icon={Gauge} tone="green" />
      </div>

      <div className="content-grid">
        <section className="panel">
          <div className="panel-heading"><div><span className="eyebrow">DEVICE DETAILS</span><h3>System information</h3></div><Monitor size={18} /></div>
          <div className="detail-row"><span>Operating system</span><strong>{snapshot?.os_name || "Detecting…"}</strong></div>
          <div className="detail-row"><span>Device name</span><strong>{snapshot?.host_name || "—"}</strong></div>
          <div className="detail-row"><span>CPU frequency</span><strong>{snapshot ? `${(snapshot.cpu_frequency_mhz / 1000).toFixed(2)} GHz` : "—"}</strong></div>
          <div className="detail-row"><span>System uptime</span><strong>{snapshot ? duration(snapshot.uptime_seconds) : "—"}</strong></div>
        </section>

        <section className="panel">
          <div className="panel-heading"><div><span className="eyebrow">QUICK ACCESS</span><h3>System tools</h3></div><Terminal size={18} /></div>
          <button className="tool-row" onClick={() => void openTerminal()} disabled={busy}><span className="tool-icon"><Terminal size={17} /></span><span><strong>Open terminal</strong><small>Launch the default command-line app</small></span><span className="tool-arrow">↗</span></button>
          <div className="tool-row disabled"><span className="tool-icon"><Wifi size={17} /></span><span><strong>Network tools</strong><small>Coming in a future update</small></span><span className="soon">SOON</span></div>
          <div className="tool-row disabled"><span className="tool-icon"><Database size={17} /></span><span><strong>Storage manager</strong><small>Coming in a future update</small></span><span className="soon">SOON</span></div>
        </section>
      </div>

      <section className="panel drives-panel">
        <div className="panel-heading"><div><span className="eyebrow">MOUNTED VOLUMES</span><h3>Storage overview</h3></div><HardDrive size={18} /></div>
        {snapshot?.disks.length ? snapshot.disks.map((disk) => {
          const used = disk.total_bytes - disk.available_bytes;
          return <div className="drive-row" key={disk.mount_point}>
            <div className="drive-info"><strong>{disk.name || disk.mount_point}</strong><span>{disk.mount_point}</span><b>{bytes(used)} / {bytes(disk.total_bytes)}</b></div>
            <Meter value={percent(used, disk.total_bytes)} tone="blue" />
          </div>;
        }) : <p className="muted empty-state">Storage information will appear when available.</p>}
      </section>

      <footer><span>SYSTEM-V <b>0.1.0</b></span><span><Clock3 size={13} /> Refreshes every 2 seconds</span></footer>
    </section>
  </main>;
}
