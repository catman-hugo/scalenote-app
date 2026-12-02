//! Tests for readers (reader.rs): pairing by QR code, and that a reader gets only what was chosen
//! for it and can change nothing. A real service on a loopback port, and a test reader that
//! speaks the same Noise handshake as the 3DS app.

use super::channel::Channel;
use super::exchange::{self, KIND_BYE, KIND_FILE, KIND_GET, KIND_LIST, KIND_LISTING, KIND_MISSING, KIND_NO, KIND_PUT};
use super::hex;
use super::identity::{Identity, KEY_LEN};
use super::manifest::hash_bytes;
use super::reader::{self, KIND_READER_PAIR, KIND_READER_PAIRED, QR_PREFIX};
use super::service::Service;
use std::fs;
use std::net::TcpStream;
use std::path::PathBuf;

struct Dir(PathBuf);

impl Dir {
    fn new(label: &str) -> Dir {
        let path = std::env::temp_dir().join(format!("sn-reader-{label}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&path);
        fs::create_dir_all(&path).expect("make test dir");
        Dir(path)
    }
}

impl Drop for Dir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

/// What a QR code says: the port, the laptop's key and the secret (the address is the real
/// network one; the test service listens on loopback only).
struct Qr {
    port: u16,
    public: [u8; KEY_LEN],
    secret: [u8; KEY_LEN],
}

fn read_qr(text: &str) -> Qr {
    let parts: Vec<&str> = text.split(' ').collect();
    assert_eq!(parts.len(), 4, "{text}");
    assert_eq!(parts[0], QR_PREFIX);
    let port = parts[1].rsplit_once(':').expect("address").1.parse().expect("port");
    Qr { port, public: hex::decode(parts[2]).expect("key"), secret: hex::decode(parts[3]).expect("secret") }
}

fn laptop(dir: &Dir) -> Service {
    let service = Service::with_bind(&dir.0.join("sync"), Identity::generate().expect("identity"), "Laptop", true, "127.0.0.1", 0).expect("service");
    service.set_vault(Some(dir.0.join("vault")));
    service
}

fn stream(port: u16) -> TcpStream {
    TcpStream::connect(("127.0.0.1", port)).expect("connect")
}

/// Pairs a test reader with the laptop, as the 3DS does after scanning the code.
fn pair_reader(service: &Service, reader: &Identity) -> Qr {
    let qr = read_qr(&service.start_reader_pairing().expect("qr code"));
    let mut channel = Channel::connect_with_secret(stream(qr.port), reader, &qr.secret).expect("handshake");
    assert_eq!(channel.remote(), &qr.public, "the reader checks the key from the code");
    let mut hello = vec![KIND_READER_PAIR];
    hello.extend_from_slice(b"Test 3DS");
    channel.send(&hello).expect("send");
    let answer = channel.recv().expect("answer");
    assert_eq!(answer.first(), Some(&KIND_READER_PAIRED));
    assert_eq!(&answer[1..], b"Laptop");
    qr
}

fn write(root: &std::path::Path, path: &str, text: &str) {
    let file = root.join(path);
    fs::create_dir_all(file.parent().expect("parent")).expect("dirs");
    fs::write(file, text).expect("write");
}

fn listing(channel: &mut Channel<TcpStream>) -> Vec<String> {
    exchange::send_blob(channel, KIND_LIST, &[], &[]).expect("list");
    let blob = exchange::recv_blob(channel, 10 << 20).expect("listing");
    assert_eq!(blob.kind, KIND_LISTING);
    let (manifest, _) = exchange::decode_listing(&blob.body).expect("decode");
    manifest.files.into_keys().collect()
}

#[test]
fn a_reader_pairs_with_the_qr_code_once_and_shows_as_a_reader() {
    let dir = Dir::new("pair");
    let service = laptop(&dir);
    let reader_id = Identity::generate().expect("reader");
    assert!(!service.status().reader_pairing);
    let qr = pair_reader(&service, &reader_id);
    let status = service.status();
    let peer = status.peers.iter().find(|p| p.id == hex::encode(reader_id.public())).expect("paired");
    assert!(peer.reader);
    assert_eq!(peer.name, "Test-3DS", "names are cleaned as for every device");
    // The code closed with the pairing: the same secret no longer starts anything.
    assert!(!service.reader_pairing_open());
    let other = Identity::generate().expect("other");
    assert!(Channel::connect_with_secret(stream(qr.port), &other, &qr.secret).and_then(|mut c| c.recv()).is_err());
    assert_eq!(service.status().peers.len(), 1);
    // The laptop never starts a sync with a reader: the 3DS does not listen.
    assert!(service.sync_peer(&peer.id, true, &mut |_| {}).is_err());
    // Unpairing forgets its choices too.
    service.choose_for_reader(&peer.id, "Notes", true).expect("choose");
    assert!(service.remove_peer(&peer.id).expect("remove"));
    assert!(!reader::is_reader(&dir.0.join("sync"), reader_id.public()));
}

#[test]
fn a_wrong_secret_or_no_open_code_pairs_nothing() {
    let dir = Dir::new("wrong");
    let service = laptop(&dir);
    let qr = read_qr(&service.start_reader_pairing().expect("qr code"));
    let reader_id = Identity::generate().expect("reader");
    let mut wrong = qr.secret;
    wrong[0] ^= 1;
    let failed = Channel::connect_with_secret(stream(qr.port), &reader_id, &wrong).and_then(|mut c| {
        c.send(&[KIND_READER_PAIR])?;
        c.recv()
    });
    assert!(failed.is_err());
    assert!(service.status().peers.is_empty());
    // With the code closed, even the right secret is refused.
    service.stop_reader_pairing().expect("stop");
    // The port stays open only while something may connect; open it with a normal pairing code.
    service.start_pairing().expect("code");
    let port = service.status().listening_port.expect("listening");
    let refused = Channel::connect_with_secret(stream(port), &reader_id, &qr.secret).and_then(|mut c| {
        c.send(&[KIND_READER_PAIR])?;
        c.recv()
    });
    assert!(refused.is_err());
    assert!(service.status().peers.is_empty());
    // And a reader pairing message on a normal connection from a stranger is refused.
    let mut normal = Channel::connect(stream(port), &reader_id).expect("handshake");
    normal.send(&[KIND_READER_PAIR]).expect("send");
    assert_ne!(normal.recv().ok().and_then(|a| a.first().copied()), Some(KIND_READER_PAIRED));
    assert!(service.status().peers.is_empty());
}

#[test]
fn a_reader_lists_and_fetches_only_what_was_chosen_and_changes_nothing() {
    let dir = Dir::new("scope");
    let root = dir.0.join("vault");
    write(&root, "Year 1/Biology.md", "# Cells\n\n![](attachments/cell.png)\n");
    write(&root, "Year 1/Biology.canvas.json", "{}");
    write(&root, "Year 1/Chemistry.md", "# Not chosen");
    write(&root, "Year 2/Physics.md", "# Not chosen either");
    write(&root, "attachments/cell.png", "not really a png");
    write(&root, "attachments/other.png", "not linked");
    write(&root, ".scalenote/folder-icons.json", "{\"format\":1}");
    let service = laptop(&dir);
    let reader_id = Identity::generate().expect("reader");
    let qr = pair_reader(&service, &reader_id);
    let id = hex::encode(reader_id.public());

    // Nothing chosen yet: only the folder colours.
    let mut channel = Channel::connect(stream(qr.port), &reader_id).expect("connect");
    assert_eq!(listing(&mut channel), vec![".scalenote/folder-icons.json".to_string()]);
    exchange::send_blob(&mut channel, KIND_BYE, &[], &[]).expect("bye");

    assert_eq!(service.choose_for_reader(&id, "Year 1/Biology.md", true).expect("choose"), vec!["Year 1/Biology.md".to_string()]);
    let mut channel = Channel::connect(stream(qr.port), &reader_id).expect("connect");
    let files = listing(&mut channel);
    assert_eq!(files, vec![".scalenote/folder-icons.json", "Year 1/Biology.canvas.json", "Year 1/Biology.md", "attachments/cell.png"]);

    exchange::send_blob(&mut channel, KIND_GET, b"Year 1/Biology.md", &[]).expect("get");
    let file = exchange::recv_blob(&mut channel, 1 << 20).expect("file");
    assert_eq!(file.kind, KIND_FILE);
    assert_eq!(file.meta, hash_bytes(&file.body).into_bytes());
    assert_eq!(file.body, b"# Cells\n\n![](attachments/cell.png)\n");
    // Anything not chosen is "missing", even when it exists.
    for path in ["Year 1/Chemistry.md", "attachments/other.png", "../outside.md"] {
        exchange::send_blob(&mut channel, KIND_GET, path.as_bytes(), &[]).expect("get");
        assert_eq!(exchange::recv_blob(&mut channel, 1 << 20).expect("answer").kind, KIND_MISSING, "{path}");
    }
    // Changing anything is refused, and the file is left as it was.
    let body = b"overwritten";
    let meta = format!("{}\n{}\nYear 1/Biology.md", hash_bytes(b"# Cells\n\n![](attachments/cell.png)\n"), hash_bytes(body));
    exchange::send_blob(&mut channel, KIND_PUT, meta.as_bytes(), body).expect("put");
    assert_eq!(exchange::recv_blob(&mut channel, 1 << 20).expect("answer").kind, KIND_NO);
    exchange::send_blob(&mut channel, KIND_BYE, &[], &[]).expect("bye");
    assert_eq!(fs::read_to_string(root.join("Year 1/Biology.md")).expect("read"), "# Cells\n\n![](attachments/cell.png)\n");

    // A whole folder can be chosen, and choices can be taken back.
    service.choose_for_reader(&id, "Year 1/Biology.md", false).expect("unchoose");
    service.choose_for_reader(&id, "Year 2", true).expect("choose folder");
    let mut channel = Channel::connect(stream(qr.port), &reader_id).expect("connect");
    assert_eq!(listing(&mut channel), vec![".scalenote/folder-icons.json", "Year 2/Physics.md"]);
    // A device that is not a reader cannot be given reader choices.
    assert!(service.choose_for_reader(&hex::encode(&[7u8; KEY_LEN]), "Year 2", true).is_err());
}
