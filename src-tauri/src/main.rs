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

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            get_system_snapshot,
            open_terminal,
            get_wifi_ssid,
            open_file_manager,
            open_network_settings
        ])
        .run(tauri::generate_context!())
        .expect("error while running SYSTEM-V");
}
