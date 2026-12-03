//! The 3DS app speaks Noise in its own C code (clients/3ds/source/noise.c). This records a
//! handshake and a few messages made by snow, the library this app uses, with fixed test keys, in
//! `clients/3ds/tests/noise-vectors.txt`; the 3DS tests must produce exactly the same bytes. The
//! test fails when the file no longer matches what snow makes, so the two can never drift apart.
//! To write the file again: `SCALENOTE_WRITE_NOISE_VECTORS=1 cargo test noise_vectors`.

use super::hex;
use super::identity::NOISE_PARAMS;
use snow::{Builder, HandshakeState};
use std::fmt::Write as _;

use super::channel::PSK_PARAMS;

fn key(byte: u8) -> [u8; 32] {
    // Fixed test keys only: never used outside this test.
    let mut k = [0u8; 32];
    for (i, b) in k.iter_mut().enumerate() {
        *b = byte.wrapping_add(i as u8);
    }
    k
}

fn side<'a>(params: &str, s: &'a [u8; 32], e: &'a [u8; 32], psk: Option<&'a [u8; 32]>, initiator: bool) -> HandshakeState {
    let mut b = Builder::new(params.parse().unwrap()).local_private_key(s).unwrap().fixed_ephemeral_key_for_testing_only(e);
    if let Some(psk) = psk {
        b = b.psk(3, psk).unwrap();
    }
    if initiator { b.build_initiator() } else { b.build_responder() }.unwrap()
}

fn record(out: &mut String, label: &str, params: &str, psk: Option<&[u8; 32]>) {
    let (is, ie, rs, re) = (key(0x10), key(0x20), key(0x30), key(0x40));
    let mut i = side(params, &is, &ie, psk, true);
    let mut r = side(params, &rs, &re, psk, false);
    let mut buf = [0u8; 1024];
    let mut scratch = [0u8; 1024];
    let mut line = |name: &str, bytes: &[u8]| {
        let _ = writeln!(out, "{label}.{name} {}", hex::encode(bytes));
    };
    let n = i.write_message(&[], &mut buf).unwrap();
    line("msg1", &buf[..n]);
    r.read_message(&buf[..n], &mut scratch).unwrap();
    let n = r.write_message(&[], &mut buf).unwrap();
    line("msg2", &buf[..n]);
    i.read_message(&buf[..n], &mut scratch).unwrap();
    let n = i.write_message(&[], &mut buf).unwrap();
    line("msg3", &buf[..n]);
    r.read_message(&buf[..n], &mut scratch).unwrap();
    let mut it = i.into_transport_mode().unwrap();
    let mut rt = r.into_transport_mode().unwrap();
    for (k, text) in [&b"hello from the 3ds"[..], &b""[..]].iter().enumerate() {
        let n = it.write_message(text, &mut buf).unwrap();
        line(&format!("send{k}"), &buf[..n]);
        rt.read_message(&buf[..n], &mut scratch).unwrap();
    }
    for (k, text) in [&b"hello from the laptop"[..], &[7u8; 300][..]].iter().enumerate() {
        let n = rt.write_message(text, &mut buf).unwrap();
        line(&format!("recv{k}"), &buf[..n]);
    }
}

#[test]
fn noise_vectors_for_the_3ds_match_snow() {
    let mut out = String::from("# Made by src-tauri/core/src/sync/tests_noise3ds.rs. Fixed test keys only.\n");
    record(&mut out, "xx", NOISE_PARAMS, None);
    record(&mut out, "psk", PSK_PARAMS, Some(&key(0x50)));
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../clients/3ds/tests/noise-vectors.txt");
    if std::env::var_os("SCALENOTE_WRITE_NOISE_VECTORS").is_some() {
        std::fs::write(&path, &out).unwrap();
    }
    // Git on Windows may check the file out with "\r\n" line endings; the bytes are the same.
    let kept = std::fs::read_to_string(&path).unwrap_or_default().replace("\r\n", "\n");
    assert_eq!(kept, out, "clients/3ds/tests/noise-vectors.txt is out of date");
}
