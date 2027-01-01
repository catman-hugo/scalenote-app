//! What this computer has: memory, processor cores, free disk space and graphics memory.
//!
//! Only the system's own calls are used, so the assistant adds no library to the program.
//! Anything that cannot be read is 0, and the screens say "unknown" for it.

use std::path::Path;

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Hardware {
    pub total_ram: u64,
    pub available_ram: u64,
    pub cores: u32,
    /// Memory of a separate graphics card. 0 when there is none, or before the engine is there to ask.
    pub vram: u64,
    pub gpu: String,
    pub free_disk: u64,
}

/// How many tokens a model is started with: what it can hold in mind at once, and that costs memory.
pub fn context_for(total_ram: u64) -> u32 {
    if total_ram >= 15_000_000_000 {
        8192
    } else {
        4096
    }
}

pub fn probe(folder: &Path) -> Hardware {
    let (total_ram, available_ram) = memory();
    Hardware {
        total_ram,
        available_ram,
        cores: std::thread::available_parallelism().map(|n| n.get() as u32).unwrap_or(1),
        vram: 0,
        gpu: String::new(),
        free_disk: free_disk(folder),
    }
}

/// Reads "MemTotal" and "MemAvailable" (both in KiB) from the text of /proc/meminfo.
pub fn parse_meminfo(text: &str) -> (u64, u64) {
    let value = |key: &str| {
        text.lines()
            .find_map(|line| line.strip_prefix(key))
            .and_then(|rest| rest.split_whitespace().next())
            .and_then(|number| number.parse::<u64>().ok())
            .map(|kib| kib.saturating_mul(1024))
            .unwrap_or(0)
    };
    (value("MemTotal:"), value("MemAvailable:"))
}

/// Picks the separate graphics card with the most memory from what `llama-server --list-devices`
/// prints, for example `  Vulkan0: NVIDIA GeForce RTX 3060 (12288 MiB, 11000 MiB free)`.
/// Graphics built into the processor shares the normal memory, so it is not counted a second time.
pub fn parse_devices(text: &str) -> (u64, String) {
    let mut best = (0u64, String::new());
    for line in text.lines() {
        let line = line.trim();
        let Some((_, rest)) = line.split_once(": ") else { continue };
        let Some((name, memory)) = rest.rsplit_once(" (") else { continue };
        let lower = name.to_ascii_lowercase();
        let shared = ["llvmpipe", "uhd graphics", "iris", "radeon graphics", "radeon(tm) graphics", "integrated", "intel(r) graphics"];
        if shared.iter().any(|word| lower.contains(word)) {
            continue;
        }
        let Some(mib) = memory.split_whitespace().next().and_then(|n| n.parse::<u64>().ok()) else { continue };
        let bytes = mib.saturating_mul(1024 * 1024);
        if bytes > best.0 {
            best = (bytes, name.to_string());
        }
    }
    best
}

/// Reads `nvidia-smi` lines such as `NVIDIA GeForce RTX 3060, 12288` (the number is in MiB).
pub fn parse_nvidia(text: &str) -> (u64, String) {
    text.lines()
        .filter_map(|line| {
            let (name, mib) = line.rsplit_once(',')?;
            Some((mib.trim().parse::<u64>().ok()?.saturating_mul(1024 * 1024), name.trim().to_string()))
        })
        .max_by_key(|card| card.0)
        .unwrap_or_default()
}

/// The graphics card as the system knows it, for before the engine is there to ask: NVIDIA
/// cards through `nvidia-smi`, and AMD cards on Linux through the driver's own file.
pub fn system_graphics() -> (u64, String) {
    let mut command = std::process::Command::new("nvidia-smi");
    command.args(["--query-gpu=name,memory.total", "--format=csv,noheader,nounits"]).env_remove("LD_LIBRARY_PATH");
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        // No black console window.
        command.creation_flags(0x0800_0000);
    }
    if let Ok(output) = command.output() {
        let found = parse_nvidia(&String::from_utf8_lossy(&output.stdout));
        if output.status.success() && found.0 > 0 {
            return found;
        }
    }
    amd_graphics()
}

#[cfg(target_os = "linux")]
fn amd_graphics() -> (u64, String) {
    let Ok(cards) = std::fs::read_dir("/sys/class/drm") else { return (0, String::new()) };
    let bytes = cards
        .flatten()
        .filter_map(|card| std::fs::read_to_string(card.path().join("device/mem_info_vram_total")).ok())
        .filter_map(|text| text.trim().parse::<u64>().ok())
        .max()
        .unwrap_or(0);
    // Graphics built into the processor sets a small part of the normal memory aside.
    if bytes >= 3 * 1024 * 1024 * 1024 {
        (bytes, "AMD graphics card".to_string())
    } else {
        (0, String::new())
    }
}

#[cfg(not(target_os = "linux"))]
fn amd_graphics() -> (u64, String) {
    (0, String::new())
}

// Android is Linux underneath and answers both of these the same way.
#[cfg(any(target_os = "linux", target_os = "android"))]
fn memory() -> (u64, u64) {
    std::fs::read_to_string("/proc/meminfo").map(|text| parse_meminfo(&text)).unwrap_or((0, 0))
}

#[cfg(target_os = "windows")]
fn memory() -> (u64, u64) {
    #[repr(C)]
    struct MemoryStatus {
        length: u32,
        load: u32,
        total_physical: u64,
        available_physical: u64,
        total_page_file: u64,
        available_page_file: u64,
        total_virtual: u64,
        available_virtual: u64,
        available_extended: u64,
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GlobalMemoryStatusEx(status: *mut MemoryStatus) -> i32;
    }
    // SAFETY: the structure has the layout Windows documents, and its length is set first.
    unsafe {
        let mut status: MemoryStatus = std::mem::zeroed();
        status.length = std::mem::size_of::<MemoryStatus>() as u32;
        if GlobalMemoryStatusEx(&mut status) == 0 {
            return (0, 0);
        }
        (status.total_physical, status.available_physical)
    }
}

#[cfg(not(any(target_os = "linux", target_os = "android", target_os = "windows")))]
fn memory() -> (u64, u64) {
    (0, 0)
}

#[cfg(any(target_os = "linux", target_os = "android"))]
fn free_disk(folder: &Path) -> u64 {
    // `df` is part of every Linux system; -P keeps one line per disk, -k counts in KiB.
    let output = std::process::Command::new("df").arg("-Pk").arg(folder).env_remove("LD_LIBRARY_PATH").output();
    let Ok(output) = output else { return 0 };
    String::from_utf8_lossy(&output.stdout)
        .lines()
        .nth(1)
        .and_then(|line| line.split_whitespace().nth(3))
        .and_then(|n| n.parse::<u64>().ok())
        .map(|kib| kib.saturating_mul(1024))
        .unwrap_or(0)
}

#[cfg(target_os = "windows")]
fn free_disk(folder: &Path) -> u64 {
    use std::os::windows::ffi::OsStrExt;
    #[link(name = "kernel32")]
    extern "system" {
        fn GetDiskFreeSpaceExW(folder: *const u16, available: *mut u64, total: *mut u64, free: *mut u64) -> i32;
    }
    let wide: Vec<u16> = folder.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
    let (mut available, mut total, mut free) = (0u64, 0u64, 0u64);
    // SAFETY: the path ends in a zero and the three numbers live as long as the call.
    let done = unsafe { GetDiskFreeSpaceExW(wide.as_ptr(), &mut available, &mut total, &mut free) };
    if done == 0 {
        0
    } else {
        available
    }
}

#[cfg(not(any(target_os = "linux", target_os = "android", target_os = "windows")))]
fn free_disk(_folder: &Path) -> u64 {
    0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn memory_is_read_from_the_system_text() {
        let text = "MemTotal:        8000000 kB\nMemFree:          100 kB\nMemAvailable:    4000000 kB\n";
        assert_eq!(parse_meminfo(text), (8_192_000_000, 4_096_000_000));
        assert_eq!(parse_meminfo("nonsense"), (0, 0));
    }

    #[test]
    fn only_a_separate_graphics_card_counts() {
        let text = "Available devices:\n  Vulkan0: Intel(R) UHD Graphics 620 (7000 MiB, 6000 MiB free)\n  Vulkan1: NVIDIA GeForce RTX 3060 (12288 MiB, 11000 MiB free)\n";
        let (vram, name) = parse_devices(text);
        assert_eq!(vram, 12288 * 1024 * 1024);
        assert_eq!(name, "NVIDIA GeForce RTX 3060");
        assert_eq!(parse_devices("Available devices:\n  (none)\n"), (0, String::new()));
    }

    #[test]
    fn the_largest_nvidia_card_is_read() {
        let text = "NVIDIA GeForce GTX 1650, 4096\nNVIDIA GeForce RTX 3060, 12288\n";
        assert_eq!(parse_nvidia(text), (12288 * 1024 * 1024, "NVIDIA GeForce RTX 3060".to_string()));
        assert_eq!(parse_nvidia("NVIDIA-SMI has failed"), (0, String::new()));
    }

    #[test]
    fn this_computer_can_be_probed() {
        let found = probe(&std::env::temp_dir());
        assert!(found.cores >= 1);
        if cfg!(any(target_os = "linux", target_os = "windows")) {
            assert!(found.total_ram > 0 && found.free_disk > 0);
        }
    }
}
