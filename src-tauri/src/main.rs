#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::Serialize;
use std::process::Command;
use std::sync::{Mutex, OnceLock};
use sysinfo::{Components, Disks, Networks, System};

#[derive(Serialize)]
struct DiskInfo {
    name: String,
    mount_point: String,
    total_bytes: u64,
    available_bytes: u64,
}

#[derive(Serialize)]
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
    uptime_seconds: u64,
}

#[tauri::command]
fn get_system_snapshot() -> SystemSnapshot {
    static SYSTEM: OnceLock<Mutex<System>> = OnceLock::new();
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
    let network_received_bytes = networks.iter().map(|(_, data)| data.total_received()).sum();
    let network_transmitted_bytes = networks.iter().map(|(_, data)| data.total_transmitted()).sum();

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
        uptime_seconds: System::uptime(),
    }
}

#[tauri::command]
fn open_terminal() -> Result<(), String> {
    #[cfg(target_os = "windows")]
    let result = Command::new("cmd")
        .args(["/C", "start", "", "wt.exe"])
        .spawn();

    #[cfg(target_os = "macos")]
    let result = Command::new("open").args(["-a", "Terminal"]).spawn();

    #[cfg(all(unix, not(target_os = "macos")))]
    let result = Command::new("x-terminal-emulator").spawn()
        .or_else(|_| Command::new("gnome-terminal").spawn())
        .or_else(|_| Command::new("konsole").spawn());

    result.map(|_| ()).map_err(|error| format!("Could not open a terminal: {error}"))
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![get_system_snapshot, open_terminal])
        .run(tauri::generate_context!())
        .expect("error while running SYSTEM-V");
}
