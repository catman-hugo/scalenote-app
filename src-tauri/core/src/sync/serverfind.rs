//! Finding a home server, so nobody has to read an address off its terminal.
//!
//! The app asks "is there a ScaleNote server?" and each server answers once per vault. Unlike
//! `discovery.rs`, where a device shouts while its pairing screen is open, a server stays quiet
//! until it is asked, because it has no screen to open.
//!
//! The question goes to the local network's broadcast address and, where the caller knows them,
//! straight to single addresses (Tailscale devices, or a name the person typed): Tailscale does
//! not carry broadcasts.
//!
//! An answer gives no trust: it is only somewhere to try. Everything received is untrusted.

use super::device::clean_name;
use super::hex;
use super::identity::KEY_LEN;
use super::networks;
use super::tailscale::is_tailscale_ip;
use std::io;
use std::net::{IpAddr, Ipv4Addr, SocketAddr, UdpSocket};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

/// The port a server listens on for the question.
pub const PORT: u16 = 47823;
const QUESTION: &str = "SNWHO1\n";
const ANSWER: &str = "SNSERVER1";
/// A question is padded to this size and no answer is longer, so a forged sender address cannot
/// be used to send someone more than was sent here.
const PACKET: usize = 200;
const MAX_FOUND: usize = 32;

/// One vault of one server.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FoundServer {
    pub key: [u8; KEY_LEN],
    pub name: String,
    /// `ip:port`, from where the answer came and the port it named.
    pub address: String,
    /// No device is paired with it yet.
    pub fresh: bool,
}

/// Only addresses inside a home network or a Tailscale network are answered: a server that is
/// reachable from the internet by mistake says nothing to strangers.
pub fn is_private(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => v4.is_private() || v4.is_loopback() || v4.is_link_local() || is_tailscale_ip(v4),
        IpAddr::V6(v6) => v6.is_loopback(),
    }
}

fn question() -> [u8; PACKET] {
    let mut packet = [b' '; PACKET];
    packet[..QUESTION.len()].copy_from_slice(QUESTION.as_bytes());
    packet
}

fn answer(server: &Offered) -> Vec<u8> {
    let state = if server.fresh { "new" } else { "paired" };
    format!("{ANSWER}\n{}\n{}\n{}\n{state}", hex::encode(&server.key), server.name, server.port).into_bytes()
}

fn parse(bytes: &[u8], from: IpAddr) -> Option<FoundServer> {
    if bytes.len() > PACKET || !is_private(from) {
        return None;
    }
    let mut lines = std::str::from_utf8(bytes).ok()?.split('\n');
    if lines.next()? != ANSWER {
        return None;
    }
    let key = hex::decode::<KEY_LEN>(lines.next()?)?;
    let name = lines.next()?;
    if name.is_empty() || clean_name(name) != name {
        return None;
    }
    let port: u16 = lines.next()?.parse().ok()?;
    let fresh = match lines.next()? {
        "new" => true,
        "paired" => false,
        _ => return None,
    };
    if port == 0 || lines.next().is_some() {
        return None;
    }
    Some(FoundServer { key, name: name.to_string(), address: SocketAddr::new(from, port).to_string(), fresh })
}

/// What a server says about one of its vaults.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Offered {
    pub key: [u8; KEY_LEN],
    pub name: String,
    pub port: u16,
    pub fresh: bool,
}

/// Answers the question for as long as it lives.
pub struct Responder {
    stop: Arc<AtomicBool>,
    handle: Option<JoinHandle<()>>,
}

impl Responder {
    pub fn start(listen: SocketAddr, offered: impl Fn() -> Vec<Offered> + Send + 'static) -> io::Result<(Responder, u16)> {
        let socket = UdpSocket::bind(listen)?;
        let port = socket.local_addr()?.port();
        socket.set_read_timeout(Some(Duration::from_millis(200)))?;
        let stop = Arc::new(AtomicBool::new(false));
        let flag = stop.clone();
        let handle = thread::spawn(move || {
            let mut buffer = [0u8; PACKET + 1];
            while !flag.load(Ordering::SeqCst) {
                match socket.recv_from(&mut buffer) {
                    Ok((size, from)) => {
                        if size == PACKET && is_private(from.ip()) && buffer.starts_with(QUESTION.as_bytes()) {
                            for server in offered() {
                                let _ = socket.send_to(&answer(&server), from);
                            }
                        }
                    }
                    Err(error) if matches!(error.kind(), io::ErrorKind::WouldBlock | io::ErrorKind::TimedOut) => {}
                    Err(_) => thread::sleep(Duration::from_millis(20)),
                }
            }
        });
        Ok((Responder { stop, handle: Some(handle) }, port))
    }
}

impl Drop for Responder {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
        if let Some(handle) = self.handle.take() {
            let _ = handle.join();
        }
    }
}

/// The IPv4 addresses of this person's other Tailscale devices that are on, so each can be asked.
/// Empty where the Tailscale program cannot be run (Android, or Tailscale not installed).
pub fn tailscale_peers() -> Vec<IpAddr> {
    if cfg!(any(target_os = "android", target_os = "ios")) {
        return Vec::new();
    }
    let mut command = std::process::Command::new("tailscale");
    command.args(["status", "--json"]).stdin(std::process::Stdio::null()).stderr(std::process::Stdio::null());
    #[cfg(windows)]
    {
        // Without this a console window flashes up (CREATE_NO_WINDOW).
        std::os::windows::process::CommandExt::creation_flags(&mut command, 0x0800_0000);
    }
    let (sender, receiver) = std::sync::mpsc::channel();
    thread::spawn(move || {
        let _ = sender.send(command.output());
    });
    match receiver.recv_timeout(Duration::from_secs(3)) {
        Ok(Ok(output)) if output.status.success() => read_status(&output.stdout),
        _ => Vec::new(),
    }
}

/// Reads `tailscale status --json`: `Peer` is a map of devices, each with `Online` and
/// `TailscaleIPs` (ipn/ipnstate in Tailscale's source).
fn read_status(json: &[u8]) -> Vec<IpAddr> {
    if json.len() > 4 * 1024 * 1024 {
        return Vec::new();
    }
    let Ok(status) = serde_json::from_slice::<serde_json::Value>(json) else { return Vec::new() };
    let Some(peers) = status.get("Peer").and_then(|p| p.as_object()) else { return Vec::new() };
    peers
        .values()
        .filter(|peer| peer.get("Online").and_then(|o| o.as_bool()) == Some(true))
        .filter_map(|peer| peer.get("TailscaleIPs")?.as_array()?.iter().filter_map(|ip| ip.as_str()?.parse::<Ipv4Addr>().ok()).find(|ip| is_tailscale_ip(*ip)))
        .take(MAX_FOUND)
        .map(IpAddr::V4)
        .collect()
}

/// Where the question goes on a real network: every local network's broadcast address.
pub fn broadcast_targets() -> Vec<SocketAddr> {
    let mut targets = vec![SocketAddr::from((Ipv4Addr::BROADCAST, PORT))];
    targets.extend(networks::local_networks().iter().map(|net| SocketAddr::from((net.broadcast(), PORT))));
    targets
}

/// Asks `targets` and collects the answers for `wait`. The question is repeated once, because a
/// single UDP packet on Wi-Fi is easily lost.
pub fn find(targets: &[SocketAddr], wait: Duration) -> io::Result<Vec<FoundServer>> {
    let socket = UdpSocket::bind("0.0.0.0:0")?;
    socket.set_broadcast(true)?;
    let ask = |socket: &UdpSocket| {
        for target in targets {
            // An address that cannot be reached is simply not answered.
            let _ = socket.send_to(&question(), target);
        }
    };
    ask(&socket);
    let start = Instant::now();
    let mut asked_again = false;
    let mut found: Vec<FoundServer> = Vec::new();
    let mut buffer = [0u8; PACKET + 1];
    loop {
        let left = wait.saturating_sub(start.elapsed());
        if left.is_zero() {
            return Ok(found);
        }
        if !asked_again && start.elapsed() >= wait / 3 {
            asked_again = true;
            ask(&socket);
        }
        socket.set_read_timeout(Some(left.min(Duration::from_millis(100))))?;
        if let Ok((size, from)) = socket.recv_from(&mut buffer) {
            if let Some(server) = parse(&buffer[..size], from.ip()) {
                // The same server may answer on two of its addresses; one line is enough.
                if found.len() < MAX_FOUND && !found.iter().any(|f| f.key == server.key) {
                    found.push(server);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn offered(fresh: bool) -> Offered {
        Offered { key: [3; KEY_LEN], name: "alice-server".into(), port: 47821, fresh }
    }

    #[test]
    fn a_server_answers_the_question_and_only_the_question() {
        let (_responder, port) = Responder::start(SocketAddr::from(([127, 0, 0, 1], 0)), || vec![offered(true)]).expect("responder");
        let target = SocketAddr::from(([127, 0, 0, 1], port));
        let found = find(&[target], Duration::from_millis(600)).expect("find");
        assert_eq!(found, vec![FoundServer { key: [3; KEY_LEN], name: "alice-server".into(), address: "127.0.0.1:47821".into(), fresh: true }]);

        // A short question (an easy way to make a server shout) gets nothing.
        let socket = UdpSocket::bind("127.0.0.1:0").expect("bind");
        socket.set_read_timeout(Some(Duration::from_millis(300))).expect("timeout");
        socket.send_to(QUESTION.as_bytes(), target).expect("send");
        assert!(socket.recv_from(&mut [0u8; PACKET]).is_err());
    }

    #[test]
    fn answers_are_checked_like_anything_from_a_network() {
        let home: IpAddr = "192.168.1.5".parse().expect("ip");
        let good = answer(&offered(false));
        assert!(parse(&good, home).is_some_and(|s| !s.fresh && s.address == "192.168.1.5:47821"));
        assert!(parse(&good, "8.8.8.8".parse().expect("ip")).is_none(), "not from the internet");
        for bad in [&b"SNSERVER1"[..], b"SNSERVER1\nzz\nx\n1\nnew", &[b'a'; 300]] {
            assert!(parse(bad, home).is_none());
        }
        let mut extra = good.clone();
        extra.extend_from_slice(b"\nmore");
        assert!(parse(&extra, home).is_none());
    }

    #[test]
    fn tailscale_status_gives_the_devices_that_are_on() {
        let json = br#"{"Peer":{"a":{"Online":true,"TailscaleIPs":["100.64.0.7","fd7a::1"]},"b":{"Online":false,"TailscaleIPs":["100.64.0.8"]},"c":{"Online":true,"TailscaleIPs":["8.8.8.8"]}}}"#;
        assert_eq!(read_status(json), vec!["100.64.0.7".parse::<IpAddr>().expect("ip")]);
        assert!(read_status(b"not json").is_empty());
    }

    #[test]
    fn home_and_tailscale_addresses_are_private() {
        for ip in ["10.0.0.1", "192.168.0.9", "100.101.102.103", "127.0.0.1"] {
            assert!(is_private(ip.parse().expect("ip")), "{ip}");
        }
        for ip in ["8.8.8.8", "100.200.0.1"] {
            assert!(!is_private(ip.parse().expect("ip")), "{ip}");
        }
    }
}
