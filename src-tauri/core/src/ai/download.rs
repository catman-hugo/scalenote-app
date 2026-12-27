//! Fetching and checking model files.
//!
//! A release file on GitHub must be under 2 GiB, so a larger model is kept as plain pieces
//! (`name.part00`, `name.part01`, …) that are simply joined again. The whole file is then
//! checked against the publisher's SHA-256 before it gets its real name. A half-downloaded file
//! is kept and continued next time.

use std::fs::{File, OpenOptions};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use sha2::{Digest, Sha256};

use super::FileSpec;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Failure {
    Network,
    /// The server does not have the file (the models have not been published yet).
    Missing,
    /// The file is not the one in the list.
    Wrong,
    Disk,
    Stopped,
    /// Hugging Face wants the model's terms accepted by the signed-in account first.
    Refused,
}

impl Failure {
    pub fn code(self) -> &'static str {
        match self {
            Failure::Network => "ai_network",
            Failure::Missing => "ai_missing",
            Failure::Wrong => "ai_wrong_file",
            Failure::Disk => "ai_disk",
            Failure::Stopped => "ai_stopped",
            Failure::Refused => "ai_hf_terms",
        }
    }
}

/// The names of the pieces a file is kept as, and how long each is.
pub fn pieces(file: &FileSpec, part_size: u64) -> Vec<(String, u64)> {
    if part_size == 0 || file.size <= part_size {
        return vec![(file.asset.clone(), file.size)];
    }
    let count = file.size.div_ceil(part_size);
    (0..count).map(|i| (format!("{}.part{i:02}", file.asset), part_size.min(file.size - i * part_size))).collect()
}

fn partial(folder: &Path, file: &FileSpec) -> PathBuf {
    folder.join(format!("{}.partial", file.name))
}

/// True when the file is here. It was checked before it got this name.
pub fn present(folder: &Path, file: &FileSpec) -> bool {
    std::fs::metadata(folder.join(&file.name)).map(|m| m.len() == file.size).unwrap_or(false)
}

fn hash_of(path: &Path, stop: &AtomicBool) -> Result<String, Failure> {
    let mut reader = File::open(path).map_err(|_| Failure::Disk)?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; 1 << 20];
    loop {
        if stop.load(Ordering::Relaxed) {
            return Err(Failure::Stopped);
        }
        let read = reader.read(&mut buffer).map_err(|_| Failure::Disk)?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    Ok(hasher.finalize().iter().map(|b| format!("{b:02x}")).collect())
}

/// Gives a checked file its real name, or removes it.
fn finish(part: &Path, folder: &Path, file: &FileSpec, stop: &AtomicBool) -> Result<(), Failure> {
    if hash_of(part, stop)? != file.sha256 {
        let _ = std::fs::remove_file(part);
        return Err(Failure::Wrong);
    }
    std::fs::rename(part, folder.join(&file.name)).map_err(|_| Failure::Disk)
}

fn agent(https_only: bool) -> ureq::Agent {
    ureq::Agent::config_builder()
        .https_only(https_only)
        .max_redirects(5)
        // A download is often sent on to another server; the sign-in stays behind.
        .redirect_auth_headers(ureq::config::RedirectAuthHeaders::Never)
        .timeout_connect(Some(Duration::from_secs(20)))
        .timeout_recv_response(Some(Duration::from_secs(60)))
        .http_status_as_error(false)
        .user_agent("ScaleNote")
        .build()
        .into()
}

/// Downloads `file` from `base` (which ends in "/") into `folder`. `progress` hears how many
/// bytes of the whole file are there. `https_only` is off only in tests, against a local server.
/// `token` is the Hugging Face sign-in, sent to nobody else (hub::auth_header).
#[allow(clippy::too_many_arguments)]
pub fn fetch(
    base: &str,
    folder: &Path,
    file: &FileSpec,
    part_size: u64,
    https_only: bool,
    stop: &AtomicBool,
    progress: &mut dyn FnMut(u64),
    token: Option<&str>,
) -> Result<(), Failure> {
    std::fs::create_dir_all(folder).map_err(|_| Failure::Disk)?;
    if present(folder, file) {
        return Ok(());
    }
    let part = partial(folder, file);
    let mut have = std::fs::metadata(&part).map(|m| m.len()).unwrap_or(0);
    if have > file.size {
        let _ = std::fs::remove_file(&part);
        have = 0;
    }
    let agent = agent(https_only);
    let mut start = 0u64;
    for (name, length) in pieces(file, part_size) {
        let end = start + length;
        if have < end {
            fetch_piece(&agent, &format!("{base}{name}"), &part, start, length, stop, progress, token)?;
            have = end;
        }
        start = end;
    }
    finish(&part, folder, file, stop)
}

/// Gets one piece, asking again from where it was for as long as each try brings something new.
///
/// A try ends early when the connection drops, and also every 60 seconds: the library counts the
/// time allowed for the answer to start against the whole body too. Up to 1.0.2 that ended the
/// download of any large model on an ordinary connection.
#[allow(clippy::too_many_arguments)]
fn fetch_piece(
    agent: &ureq::Agent,
    url: &str,
    part: &Path,
    start: u64,
    length: u64,
    stop: &AtomicBool,
    progress: &mut dyn FnMut(u64),
    token: Option<&str>,
) -> Result<(), Failure> {
    let have = || std::fs::metadata(part).map(|m| m.len().saturating_sub(start)).unwrap_or(0);
    // The furthest any try has come. A server that keeps starting over never gets further.
    let mut best = have();
    loop {
        match fetch_once(agent, url, part, start, length, stop, progress, token) {
            Err(Failure::Network) if have() > best => best = have(),
            other => return other,
        }
    }
}

fn fetch_once(
    agent: &ureq::Agent,
    url: &str,
    part: &Path,
    start: u64,
    length: u64,
    stop: &AtomicBool,
    progress: &mut dyn FnMut(u64),
    token: Option<&str>,
) -> Result<(), Failure> {
    let out = OpenOptions::new().create(true).append(true).open(part).map_err(|_| Failure::Disk)?;
    let mut done = out.metadata().map_err(|_| Failure::Disk)?.len().saturating_sub(start);
    let mut request = agent.get(url);
    if done > 0 {
        request = request.header("Range", format!("bytes={done}-"));
    }
    let signed_in = super::hub::auth_header(url, token);
    if let Some(value) = &signed_in {
        request = request.header("Authorization", value);
    }
    let response = request.call().map_err(|_| Failure::Network)?;
    let status = response.status().as_u16();
    if status == 404 {
        return Err(Failure::Missing);
    }
    if matches!(status, 401 | 403) && signed_in.is_some() {
        return Err(Failure::Refused);
    }
    if status == 200 && done > 0 {
        // The server sends the whole piece again, so what was there of it is dropped.
        out.set_len(start).map_err(|_| Failure::Disk)?;
        done = 0;
    } else if status != 200 && status != 206 {
        return Err(Failure::Network);
    }
    let mut out = out;
    let mut reader = response.into_body().into_reader();
    let mut buffer = vec![0u8; 1 << 17];
    while done < length {
        if stop.load(Ordering::Relaxed) {
            return Err(Failure::Stopped);
        }
        let read = reader.read(&mut buffer).map_err(|_| Failure::Network)?;
        if read == 0 {
            return Err(Failure::Network);
        }
        let wanted = (read as u64).min(length - done) as usize;
        out.write_all(&buffer[..wanted]).map_err(|_| Failure::Disk)?;
        done += wanted as u64;
        progress(start + done);
    }
    Ok(())
}

/// Takes a file the person already has (from a USB stick, say). It is accepted only when it is
/// exactly one of `files`.
pub fn import<'a>(source: &Path, folder: &Path, files: &[&'a FileSpec], stop: &AtomicBool) -> Result<&'a FileSpec, Failure> {
    let size = std::fs::metadata(source).map_err(|_| Failure::Disk)?.len();
    let candidates: Vec<&&FileSpec> = files.iter().filter(|f| f.size == size).collect();
    if candidates.is_empty() {
        return Err(Failure::Wrong);
    }
    let hash = hash_of(source, stop)?;
    let file = candidates.into_iter().find(|f| f.sha256 == hash).ok_or(Failure::Wrong)?;
    std::fs::create_dir_all(folder).map_err(|_| Failure::Disk)?;
    let part = partial(folder, file);
    std::fs::copy(source, &part).map_err(|_| Failure::Disk)?;
    // The copy is checked too, so what is used is what was checked.
    finish(&part, folder, file, stop)?;
    Ok(file)
}

pub fn remove(folder: &Path, file: &FileSpec) {
    let _ = std::fs::remove_file(folder.join(&file.name));
    let _ = std::fs::remove_file(partial(folder, file));
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader};
    use std::net::TcpListener;

    fn temp(name: &str) -> PathBuf {
        let folder = std::env::temp_dir().join(format!("sn-ai-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&folder);
        std::fs::create_dir_all(&folder).expect("temp folder");
        folder
    }

    fn spec(data: &[u8]) -> FileSpec {
        let sha256 = Sha256::digest(data).iter().map(|b| format!("{b:02x}")).collect();
        FileSpec { asset: "m".into(), name: "m".into(), size: data.len() as u64, sha256 }
    }

    /// A small web server that knows "Range" and serves the pieces of `data`.
    fn serve(data: Vec<u8>, part_size: u64) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").expect("listen");
        let base = format!("http://{}/", listener.local_addr().expect("address"));
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let mut reader = BufReader::new(stream.try_clone().expect("clone"));
                let (mut path, mut from, mut line) = (String::new(), 0usize, String::new());
                while reader.read_line(&mut line).unwrap_or(0) > 2 {
                    if let Some(rest) = line.strip_prefix("GET /") {
                        path = rest.split(' ').next().unwrap_or("").to_string();
                    }
                    if let Some(rest) = line.to_ascii_lowercase().strip_prefix("range: bytes=") {
                        from = rest.trim().trim_end_matches('-').parse().unwrap_or(0);
                    }
                    line.clear();
                }
                let index: usize = path.rsplit("part").next().and_then(|n| n.parse().ok()).unwrap_or(0);
                let chunk = &data[index * part_size as usize..data.len().min((index + 1) * part_size as usize)];
                let body = &chunk[from..];
                let status = if from > 0 { "206 Partial Content" } else { "200 OK" };
                let mut out = stream;
                let _ = write!(out, "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len());
                let _ = out.write_all(body);
            }
        });
        base
    }

    #[test]
    fn a_file_in_pieces_is_joined_and_checked() {
        let data: Vec<u8> = (0..2500u32).map(|i| (i % 251) as u8).collect();
        let folder = temp("join");
        let base = serve(data.clone(), 1000);
        let file = spec(&data);
        assert_eq!(pieces(&file, 1000).len(), 3);
        // Half a download from last time, ending in the middle of the second piece.
        std::fs::write(folder.join("m.partial"), &data[..1300]).expect("partial");
        let mut last = 0;
        fetch(&base, &folder, &file, 1000, false, &AtomicBool::new(false), &mut |n| last = n, None).expect("downloaded");
        assert_eq!(std::fs::read(folder.join("m")).expect("file"), data);
        assert_eq!(last, 2500);
    }

    /// Like `serve`, but hangs up after `at_most` bytes of each answer.
    fn serve_in_bits(data: Vec<u8>, at_most: usize) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").expect("listen");
        let base = format!("http://{}/", listener.local_addr().expect("address"));
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let mut reader = BufReader::new(stream.try_clone().expect("clone"));
                let (mut from, mut line) = (0usize, String::new());
                while reader.read_line(&mut line).unwrap_or(0) > 2 {
                    if let Some(rest) = line.to_ascii_lowercase().strip_prefix("range: bytes=") {
                        from = rest.trim().trim_end_matches('-').parse().unwrap_or(0);
                    }
                    line.clear();
                }
                let body = &data[from..];
                let status = if from > 0 { "206 Partial Content" } else { "200 OK" };
                let mut out = stream;
                let _ = write!(out, "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len());
                let _ = out.write_all(&body[..body.len().min(at_most)]);
            }
        });
        base
    }

    #[test]
    fn a_download_that_keeps_being_cut_off_carries_on() {
        let data: Vec<u8> = (0..5000u32).map(|i| (i % 251) as u8).collect();
        let folder = temp("bits");
        let base = serve_in_bits(data.clone(), 700);
        fetch(&base, &folder, &spec(&data), 0, false, &AtomicBool::new(false), &mut |_| {}, None).expect("downloaded");
        assert_eq!(std::fs::read(folder.join("m")).expect("file"), data);
        // A server that gives nothing more is given up on.
        let base = serve_in_bits(data.clone(), 0);
        let result = fetch(&base, &temp("nothing"), &spec(&data), 0, false, &AtomicBool::new(false), &mut |_| {}, None);
        assert_eq!(result, Err(Failure::Network));
    }

    #[test]
    fn a_file_that_is_not_the_listed_one_is_thrown_away() {
        let data = vec![7u8; 500];
        let folder = temp("wrong");
        let base = serve(vec![8u8; 500], 1000);
        let result = fetch(&base, &folder, &spec(&data), 1000, false, &AtomicBool::new(false), &mut |_| {}, None);
        assert_eq!(result, Err(Failure::Wrong));
        assert!(!folder.join("m").exists() && !folder.join("m.partial").exists());
    }

    #[test]
    fn plain_http_is_refused_outside_tests() {
        let result = fetch("http://127.0.0.1:1/", &temp("http"), &spec(b"x"), 10, true, &AtomicBool::new(false), &mut |_| {}, None);
        assert_eq!(result, Err(Failure::Network));
    }

    #[test]
    fn only_a_listed_file_can_be_imported() {
        let folder = temp("import");
        let source = folder.join("from-a-stick");
        std::fs::write(&source, b"the model").expect("source");
        let good = spec(b"the model");
        let other = spec(b"the modem");
        let target = folder.join("models");
        let stop = AtomicBool::new(false);
        assert_eq!(import(&source, &target, &[&other], &stop).err(), Some(Failure::Wrong));
        assert_eq!(import(&source, &target, &[&other, &good], &stop).map(|f| f.sha256.clone()), Ok(good.sha256.clone()));
        assert!(present(&target, &good));
    }
}
