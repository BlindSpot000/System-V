#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::Serialize;
use std::process::Command;
use std::sync::{Mutex, OnceLock};
use std::time::Instant;
use sysinfo::{Components, Disks, Networks, System};

#[derive(Serialize, Clone)]
struct DiskInfo {
    name: String,
    mount_point: String,
    total_bytes: u64,
    available_bytes: u64,
}

#[derive(Serialize, Clone)]
struct ProcessInfo {
    pid: u32,
    name: String,
    cpu_usage: f32,
    memory_bytes: u64,
}

#[derive(Serialize, Clone)]
struct SystemSnapshot {
    os_name: Option<String>,
    host_name: Option<String>,
    cpu_name: String,
    cpu_usage: f32,
    cpu_frequency_mhz: u64,
    cpu_temperature_c: Option<f32>,
    memory_total_bytes: u64,
    memory_used_bytes: u64,
    swap_total_bytes: u64,
    swap_used_bytes: u64,
    disks: Vec<DiskInfo>,
    network_received_bytes: u64,
    network_transmitted_bytes: u64,
    network_receive_bytes_per_sec: u64,
    network_transmit_bytes_per_sec: u64,
    uptime_seconds: u64,
    processes: Vec<ProcessInfo>,
}

struct NetworkSample {
    received: u64,
    transmitted: u64,
    at: Instant,
}

#[tauri::command]
fn get_system_snapshot() -> SystemSnapshot {
    static SYSTEM: OnceLock<Mutex<System>> = OnceLock::new();
    static NETWORK_SAMPLE: OnceLock<Mutex<Option<NetworkSample>>> = OnceLock::new();

    let shared_system = SYSTEM.get_or_init(|| Mutex::new(System::new_all()));
    let mut system = shared_system.lock().expect("system metrics lock poisoned");
    system.refresh_all();

    let cpu_usage = if system.cpus().is_empty() {
        0.0
    } else {
        system.cpus().iter().map(|cpu| cpu.cpu_usage()).sum::<f32>()
            / system.cpus().len() as f32
    };
    let cpu_frequency_mhz = system.cpus().iter().map(|cpu| cpu.frequency()).sum::<u64>()
        / system.cpus().len().max(1) as u64;
    let cpu_name = system.cpus().first()
        .map(|cpu| cpu.brand().to_string())
        .filter(|name| !name.trim().is_empty())
        .unwrap_or_else(|| "Unknown processor".to_string());

    let components = Components::new_with_refreshed_list();
    let temperatures: Vec<f32> = components.iter()
        .filter_map(|component| component.temperature())
        .collect();
    let cpu_temperature_c = if temperatures.is_empty() {
        None
    } else {
        Some(temperatures.iter().sum::<f32>() / temperatures.len() as f32)
    };

    let disks = Disks::new_with_refreshed_list();
    let disk_info = disks.iter().map(|disk| DiskInfo {
        name: disk.name().to_string_lossy().into_owned(),
        mount_point: disk.mount_point().to_string_lossy().into_owned(),
        total_bytes: disk.total_space(),
        available_bytes: disk.available_space(),
    }).collect();

    let networks = Networks::new_with_refreshed_list();
    let network_received_bytes: u64 = networks.iter().map(|(_, data)| data.total_received()).sum();
    let network_transmitted_bytes: u64 = networks.iter().map(|(_, data)| data.total_transmitted()).sum();
    let now = Instant::now();
    let (network_receive_bytes_per_sec, network_transmit_bytes_per_sec) = {
        let sampler = NETWORK_SAMPLE.get_or_init(|| Mutex::new(None));
        let mut previous = sampler.lock().expect("network sampler lock poisoned");
        let rates = previous.as_ref().map(|sample| {
            let elapsed = now.duration_since(sample.at).as_secs_f64().max(0.001);
            (
                network_received_bytes.saturating_sub(sample.received) as f64 / elapsed,
                network_transmitted_bytes.saturating_sub(sample.transmitted) as f64 / elapsed,
            )
        }).unwrap_or((0.0, 0.0));
        *previous = Some(NetworkSample {
            received: network_received_bytes,
            transmitted: network_transmitted_bytes,
            at: now,
        });
        (rates.0 as u64, rates.1 as u64)
    };

    let mut processes: Vec<ProcessInfo> = system.processes().iter().map(|(pid, process)| ProcessInfo {
        pid: pid.as_u32(),
        name: process.name().to_string_lossy().into_owned(),
        cpu_usage: process.cpu_usage(),
        memory_bytes: process.memory(),
    }).collect();
    processes.sort_by(|a, b| b.cpu_usage.total_cmp(&a.cpu_usage));
    processes.truncate(12);

    SystemSnapshot {
        os_name: System::long_os_version().or_else(System::name),
        host_name: System::host_name(),
        cpu_name,
        cpu_usage,
        cpu_frequency_mhz,
        cpu_temperature_c,
        memory_total_bytes: system.total_memory(),
        memory_used_bytes: system.used_memory(),
        swap_total_bytes: system.total_swap(),
        swap_used_bytes: system.used_swap(),
        disks: disk_info,
        network_received_bytes,
        network_transmitted_bytes,
        network_receive_bytes_per_sec,
        network_transmit_bytes_per_sec,
        uptime_seconds: System::uptime(),
        processes,
    }
}

#[tauri::command]
fn open_terminal() -> Result<(), String> {
    #[cfg(target_os = "windows")]
    let result = Command::new("cmd").args(["/C", "start", "", "wt.exe"]).spawn();

    #[cfg(target_os = "macos")]
    let result = Command::new("open").args(["-a", "Terminal"]).spawn();

    #[cfg(all(unix, not(target_os = "macos")))]
    let result = Command::new("x-terminal-emulator").spawn()
        .or_else(|_| Command::new("gnome-terminal").spawn())
        .or_else(|_| Command::new("konsole").spawn());

    result.map(|_| ()).map_err(|error| format!("Could not open a terminal: {error}"))
}

#[tauri::command]
fn get_wifi_ssid() -> Option<String> {
    #[cfg(target_os = "windows")]
    {
        let output = Command::new("netsh").args(["wlan", "show", "interfaces"]).output().ok()?;
        let text = String::from_utf8_lossy(&output.stdout);
        return text.lines().find_map(|line| {
            let (key, value) = line.trim().split_once(':')?;
            if key.trim() == "SSID" && !value.trim().is_empty() {
                Some(value.trim().to_string())
            } else {
                None
            }
        });
    }

    #[cfg(target_os = "macos")]
    {
        let output = Command::new("networksetup").args(["-getairportnetwork", "en0"]).output().ok()?;
        let text = String::from_utf8_lossy(&output.stdout);
        return text.trim().strip_prefix("Current Wi-Fi Network:").map(|name| name.trim().to_string());
    }

    #[cfg(all(target_os = "linux", not(target_os = "macos")))]
    {
        let output = Command::new("nmcli").args(["-t", "-f", "active,ssid", "dev", "wifi"]).output().ok()?;
        let text = String::from_utf8_lossy(&output.stdout);
        return text.lines().find_map(|line| {
            let (active, ssid) = line.split_once(':')?;
            if active == "yes" && !ssid.trim().is_empty() {
                Some(ssid.trim().to_string())
            } else {
                None
            }
        });
    }

    #[allow(unreachable_code)]
    None
}

#[tauri::command]
fn open_file_manager() -> Result<(), String> {
    #[cfg(target_os = "windows")]
    let result = Command::new("explorer").spawn();

    #[cfg(target_os = "macos")]
    let result = Command::new("open").arg(".").spawn();

    #[cfg(all(unix, not(target_os = "macos")))]
    let result = Command::new("xdg-open").arg(".").spawn();

    result.map(|_| ()).map_err(|error| format!("Could not open file manager: {error}"))
}

#[tauri::command]
fn open_network_settings() -> Result<(), String> {
    #[cfg(target_os = "windows")]
    let result = Command::new("cmd").args(["/C", "start", "", "ms-settings:network-status"]).spawn();

    #[cfg(target_os = "macos")]
    let result = Command::new("open").args(["x-apple.systempreferences:com.apple.Network-Settings.extension"]).spawn();

    #[cfg(all(target_os = "linux", not(target_os = "macos")))]
    let result = Command::new("nm-connection-editor").spawn()
        .or_else(|_| Command::new("gnome-control-center").arg("network").spawn());

    result.map(|_| ()).map_err(|error| format!("Could not open network settings: {error}"))
}


#[derive(Serialize, Clone)]
struct GpuInfo {
    name: Option<String>,
    utilization_percent: Option<f32>,
    temperature_c: Option<f32>,
    memory_used_bytes: Option<u64>,
    memory_total_bytes: Option<u64>,
    source: String,
}

#[derive(Serialize, Clone)]
struct BatteryInfo {
    present: bool,
    charge_percent: Option<f32>,
    is_charging: Option<bool>,
    health_percent: Option<f32>,
    time_remaining_minutes: Option<u64>,
    source: String,
}

#[derive(Serialize, Clone)]
struct HardwareStatus {
    gpu: GpuInfo,
    battery: BatteryInfo,
}

fn command_text(program: &str, args: &[&str]) -> Option<String> {
    let output = Command::new(program).args(args).output().ok()?;
    if !output.status.success() { return None; }
    Some(String::from_utf8_lossy(&output.stdout).trim().to_string())
}

fn parse_nvidia_gpu() -> Option<GpuInfo> {
    let output = command_text("nvidia-smi", &["--query-gpu=name,utilization.gpu,temperature.gpu,memory.used,memory.total", "--format=csv,noheader,nounits"])?;
    let line = output.lines().next()?;
    let fields: Vec<&str> = line.split(',').map(str::trim).collect();
    if fields.len() < 5 { return None; }
    let number = |s: &str| s.parse::<f32>().ok();
    Some(GpuInfo {
        name: Some(fields[0].to_string()),
        utilization_percent: number(fields[1]),
        temperature_c: number(fields[2]),
        memory_used_bytes: number(fields[3]).map(|v| (v as u64) * 1024 * 1024),
        memory_total_bytes: number(fields[4]).map(|v| (v as u64) * 1024 * 1024),
        source: "NVIDIA System Management Interface".into(),
    })
}

fn detect_gpu() -> GpuInfo {
    if let Some(gpu) = parse_nvidia_gpu() { return gpu; }
    #[cfg(target_os = "windows")]
    let name = command_text("powershell", &["-NoProfile", "-Command", "(Get-CimInstance Win32_VideoController | Select-Object -First 1 -ExpandProperty Name)"]);
    #[cfg(target_os = "macos")]
    let name = command_text("sh", &["-c", "system_profiler SPDisplaysDataType | awk -F': ' '/Chipset Model:|Chip:/{print $2; exit}'"]);
    #[cfg(target_os = "linux")]
    let name = command_text("sh", &["-c", "lspci 2>/dev/null | grep -m1 -E 'VGA compatible controller|3D controller|Display controller' | sed 's/.*: //'"]);
    #[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
    let name: Option<String> = None;
    GpuInfo { name, utilization_percent: None, temperature_c: None, memory_used_bytes: None, memory_total_bytes: None, source: "Adapter detection only; vendor telemetry unavailable".into() }
}

fn parse_key(text: &str, key: &str) -> Option<f32> {
    text.lines().find_map(|line| {
        let (k, value) = line.split_once('=')?;
        if k.trim().trim_matches('"') == key { value.trim().parse::<f32>().ok() } else { None }
    })
}

fn detect_battery() -> BatteryInfo {
    #[cfg(target_os = "linux")]
    {
        use std::fs;
        let root = std::path::Path::new("/sys/class/power_supply");
        if let Ok(entries) = fs::read_dir(root) {
            for entry in entries.flatten() {
                let path = entry.path();
                let kind = fs::read_to_string(path.join("type")).unwrap_or_default();
                if kind.trim() != "Battery" { continue; }
                let read_num = |name: &str| fs::read_to_string(path.join(name)).ok()?.trim().parse::<f32>().ok();
                let charge = read_num("capacity");
                let full = read_num("energy_full").or_else(|| read_num("charge_full"));
                let design = read_num("energy_full_design").or_else(|| read_num("charge_full_design"));
                let health = full.zip(design).filter(|(_, d)| *d > 0.0).map(|(f,d)| (f/d*100.0).clamp(0.0,100.0));
                let status = fs::read_to_string(path.join("status")).unwrap_or_default().to_lowercase();
                return BatteryInfo { present: true, charge_percent: charge, is_charging: Some(status.contains("charging")), health_percent: health, time_remaining_minutes: None, source: "Linux power_supply".into() };
            }
        }
    }
    #[cfg(target_os = "macos")]
    {
        if let Some(output) = command_text("ioreg", &["-rn", "AppleSmartBattery"]) {
            let current = parse_key(&output, "CurrentCapacity");
            let max = parse_key(&output, "MaxCapacity");
            let design = parse_key(&output, "DesignCapacity");
            let charging = output.lines().find(|l| l.contains("\"IsCharging\"")).map(|l| l.contains("Yes") || l.contains("true"));
            let health = max.zip(design).filter(|(_,d)| *d > 0.0).map(|(m,d)| (m/d*100.0).clamp(0.0,100.0));
            if let Some(charge) = current.zip(max).filter(|(_,m)| *m > 0.0).map(|(c,m)| c/m*100.0) {
                return BatteryInfo { present: true, charge_percent: Some(charge), is_charging: charging, health_percent: health, time_remaining_minutes: None, source: "AppleSmartBattery".into() };
            }
        }
    }
    #[cfg(target_os = "windows")]
    {
        let script = "$b=Get-CimInstance Win32_Battery | Select-Object -First 1; if($b){$s=Get-CimInstance -Namespace root/wmi -ClassName BatteryFullChargedCapacity -ErrorAction SilentlyContinue | Select-Object -First 1; $d=Get-CimInstance -Namespace root/wmi -ClassName BatteryStaticData -ErrorAction SilentlyContinue | Select-Object -First 1; [pscustomobject]@{charge=$b.EstimatedChargeRemaining;status=$b.BatteryStatus;full=$s.FullChargedCapacity;design=$d.DesignedCapacity}|ConvertTo-Json -Compress}";
        if let Some(output) = command_text("powershell", &["-NoProfile", "-Command", script]) {
            if let Ok(value) = serde_json::from_str::<serde_json::Value>(&output) {
                let num = |key: &str| value.get(key).and_then(|v| v.as_f64()).map(|v| v as f32);
                let health = num("full").zip(num("design")).filter(|(_,d)| *d > 0.0).map(|(f,d)| (f/d*100.0).clamp(0.0,100.0));
                if let Some(charge) = num("charge") {
                    let status = num("status").map(|v| v as u32);
                    return BatteryInfo { present: true, charge_percent: Some(charge), is_charging: status.map(|s| s == 2 || s == 6 || s == 7 || s == 8 || s == 9), health_percent: health, time_remaining_minutes: None, source: "Windows battery/WMI".into() };
                }
            }
        }
    }
    BatteryInfo { present: false, charge_percent: None, is_charging: None, health_percent: None, time_remaining_minutes: None, source: "No supported battery telemetry detected".into() }
}

#[tauri::command]
fn get_hardware_status() -> HardwareStatus {
    HardwareStatus { gpu: detect_gpu(), battery: detect_battery() }
}

fn checked_power_command(result: std::io::Result<std::process::Output>, label: &str) -> Result<(), String> {
    let output = result.map_err(|e| format!("{label}: {e}"))?;
    if output.status.success() {
        Ok(())
    } else {
        let detail = String::from_utf8_lossy(&output.stderr).trim().to_string();
        Err(if detail.is_empty() {
            format!("{label} failed with status {}", output.status)
        } else {
            format!("{label}: {detail}")
        })
    }
}

#[tauri::command]
fn schedule_power_action(action: String) -> Result<(), String> {
    match action.as_str() {
        "shutdown" => {
            #[cfg(target_os = "windows")]
            let result = Command::new("shutdown").args(["/s", "/t", "30", "/c", "SYSTEM-V requested shutdown"]).output();
            #[cfg(target_os = "macos")]
            let result = Command::new("osascript").args(["-e", r#"do shell script "shutdown -h +1" with administrator privileges"#]).output();
            #[cfg(all(unix, not(target_os = "macos")))]
            let result = Command::new("shutdown").args(["-h", "+1"]).output();
            checked_power_command(result, "Could not schedule shutdown")
        }
        "restart" => {
            #[cfg(target_os = "windows")]
            let result = Command::new("shutdown").args(["/r", "/t", "30", "/c", "SYSTEM-V requested restart"]).output();
            #[cfg(target_os = "macos")]
            let result = Command::new("osascript").args(["-e", r#"do shell script "shutdown -r +1" with administrator privileges"#]).output();
            #[cfg(all(unix, not(target_os = "macos")))]
            let result = Command::new("shutdown").args(["-r", "+1"]).output();
            checked_power_command(result, "Could not schedule restart")
        }
        _ => Err("Unknown power action".into())
    }
}

#[tauri::command]
fn cancel_power_action() -> Result<(), String> {
    #[cfg(target_os = "windows")]
    let result = Command::new("shutdown").arg("/a").output();
    #[cfg(target_os = "macos")]
    let result = Command::new("osascript").args(["-e", r#"do shell script "shutdown -c" with administrator privileges"#]).output();
    #[cfg(all(unix, not(target_os = "macos")))]
    let result = Command::new("shutdown").arg("-c").output();
    checked_power_command(result, "Could not cancel scheduled power action")
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            get_system_snapshot,
            open_terminal,
            get_wifi_ssid,
            open_file_manager,
            open_network_settings,
            get_hardware_status,
            schedule_power_action,
            cancel_power_action
        ])
        .run(tauri::generate_context!())
        .expect("error while running SYSTEM-V");
}
