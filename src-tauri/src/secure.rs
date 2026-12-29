// Where this device's private sync key is kept.
//
// Windows: the system's own secure storage (Credential Manager), so the key is protected by
// the user's account and never sits in a plain file.
// Everything else (Linux, Android): a file that only this user can read, inside the app's own
// private data folder, never in a vault. Linux's secret service and Android's keystore need
// extra system parts that a plain desktop or a phone may not have; connecting them is planned
// (Android in 0.5.4) and the choice is recorded in DECISIONS.md.

use scalenote_core::sync::identity::{FileSecretStore, SecretStore};
use std::path::Path;

#[cfg(windows)]
mod windows_store {
    use scalenote_core::sync::identity::SecretStore;
    use std::io;

    const SERVICE: &str = "ScaleNote";
    const ACCOUNT: &str = "sync-device-key";

    pub struct CredentialStore;

    // The error text of the library never contains the secret, but it is turned into a plain
    // message anyway so nothing else about the storage leaks into logs.
    fn failed(_: keyring::Error) -> io::Error {
        io::Error::other("the system's secure storage could not be used")
    }

    const URL_ACCOUNT_PREFIX: &str = "calendar-";

    pub struct CredentialUrlStore;

    impl scalenote_core::calsub::UrlStore for CredentialUrlStore {
        fn load(&self, id: &str) -> io::Result<Option<String>> {
            let entry = keyring::Entry::new(SERVICE, &format!("{URL_ACCOUNT_PREFIX}{id}")).map_err(failed)?;
            match entry.get_secret() {
                Ok(secret) => Ok(Some(String::from_utf8_lossy(&secret).into_owned())),
                Err(keyring::Error::NoEntry) => Ok(None),
                Err(other) => Err(failed(other)),
            }
        }

        fn save(&self, id: &str, url: &str) -> io::Result<()> {
            let entry = keyring::Entry::new(SERVICE, &format!("{URL_ACCOUNT_PREFIX}{id}")).map_err(failed)?;
            entry.set_secret(url.as_bytes()).map_err(failed)
        }

        fn delete(&self, id: &str) -> io::Result<()> {
            let entry = keyring::Entry::new(SERVICE, &format!("{URL_ACCOUNT_PREFIX}{id}")).map_err(failed)?;
            match entry.delete_credential() {
                Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
                Err(other) => Err(failed(other)),
            }
        }
    }

    const HUB_ACCOUNT: &str = "huggingface-token";

    pub struct CredentialHubStore;

    impl CredentialHubStore {
        fn entry() -> io::Result<keyring::Entry> {
            keyring::Entry::new(SERVICE, HUB_ACCOUNT).map_err(failed)
        }
    }

    impl SecretStore for CredentialHubStore {
        fn load(&self) -> io::Result<Option<Vec<u8>>> {
            match Self::entry()?.get_secret() {
                Ok(secret) => Ok(Some(secret)),
                Err(keyring::Error::NoEntry) => Ok(None),
                Err(other) => Err(failed(other)),
            }
        }

        fn save(&self, secret: &[u8]) -> io::Result<()> {
            Self::entry()?.set_secret(secret).map_err(failed)
        }
    }

    pub fn delete_hub() -> io::Result<()> {
        match CredentialHubStore::entry()?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(other) => Err(failed(other)),
        }
    }

    impl SecretStore for CredentialStore {
        fn load(&self) -> io::Result<Option<Vec<u8>>> {
            let entry = keyring::Entry::new(SERVICE, ACCOUNT).map_err(failed)?;
            match entry.get_secret() {
                Ok(secret) => Ok(Some(secret)),
                Err(keyring::Error::NoEntry) => Ok(None),
                Err(other) => Err(failed(other)),
            }
        }

        fn save(&self, secret: &[u8]) -> io::Result<()> {
            let entry = keyring::Entry::new(SERVICE, ACCOUNT).map_err(failed)?;
            entry.set_secret(secret).map_err(failed)
        }
    }
}

/// Where the secret addresses of subscribed calendars are kept (0.8.5), one entry for each.
/// Windows: Credential Manager, like the sync key above. Everywhere else: a private file for
/// each, in the app's own folder (see calsub::FileUrlStore).
pub fn make_url_store(data_dir: &Path) -> Box<dyn scalenote_core::calsub::UrlStore> {
    #[cfg(windows)]
    {
        let _ = data_dir;
        Box::new(windows_store::CredentialUrlStore)
    }
    #[cfg(not(windows))]
    {
        Box::new(scalenote_core::calsub::FileUrlStore::new(data_dir.join("keys").join("calendars")))
    }
}

/// Android: the token is encrypted with a key that lives in the system's Keystore and cannot be
/// read out of it (the Kotlin side is `SecretBox`, written by scripts/patch-android.mjs). Only
/// the encrypted bytes are in the app's private file.
#[cfg(target_os = "android")]
mod android_store {
    use scalenote_core::sync::identity::{FileSecretStore, SecretStore};
    use std::io;
    use std::time::Duration;
    use tauri::{AppHandle, Manager};

    pub struct KeystoreStore {
        pub app: AppHandle,
        pub file: FileSecretStore,
    }

    impl KeystoreStore {
        /// Calls one of the two methods on the activity. It runs on Android's main thread, so
        /// this must not be called from that thread.
        fn call(&self, method: &'static str, input: Vec<u8>) -> io::Result<Vec<u8>> {
            let failed = || io::Error::other("the system's secure storage could not be used");
            let window = self.app.get_webview_window("main").ok_or_else(failed)?;
            let (sender, receiver) = std::sync::mpsc::channel();
            window
                .with_webview(move |webview| {
                    webview.jni_handle().exec(move |env, activity, _| {
                        let output = (|| -> Result<Vec<u8>, jni::errors::Error> {
                            let input = env.byte_array_from_slice(&input)?;
                            let reply = env.call_method(activity, method, "([B)[B", &[(&input).into()])?.l()?;
                            env.convert_byte_array(jni::objects::JByteArray::from(reply))
                        })();
                        if output.is_err() {
                            let _ = env.exception_clear();
                        }
                        let _ = sender.send(output.unwrap_or_default());
                    });
                })
                .map_err(|_| failed())?;
            // An empty answer is how the other side says it could not.
            receiver.recv_timeout(Duration::from_secs(5)).ok().filter(|bytes| !bytes.is_empty()).ok_or_else(failed)
        }
    }

    impl SecretStore for KeystoreStore {
        fn load(&self) -> io::Result<Option<Vec<u8>>> {
            match self.file.load()? {
                Some(sealed) => self.call("scalenoteOpen", sealed).map(Some),
                None => Ok(None),
            }
        }

        fn save(&self, secret: &[u8]) -> io::Result<()> {
            let sealed = self.call("scalenoteSeal", secret.to_vec())?;
            self.file.save(&sealed)
        }
    }
}

/// The Hugging Face sign-in: Credential Manager on Windows, the Keystore on Android, a private
/// file on Linux. Never in the notes folder, which is all the assistant reads.
pub fn make_hub_store(app: &tauri::AppHandle, data_dir: &Path) -> Box<dyn SecretStore> {
    let _ = app;
    #[cfg(windows)]
    {
        let _ = data_dir;
        Box::new(windows_store::CredentialHubStore)
    }
    #[cfg(target_os = "android")]
    {
        Box::new(android_store::KeystoreStore { app: app.clone(), file: FileSecretStore::new(hub_file(data_dir)) })
    }
    #[cfg(not(any(windows, target_os = "android")))]
    {
        Box::new(FileSecretStore::new(hub_file(data_dir)))
    }
}

pub fn delete_hub_secret(data_dir: &Path) -> std::io::Result<()> {
    #[cfg(windows)]
    {
        let _ = data_dir;
        windows_store::delete_hub()
    }
    #[cfg(not(windows))]
    {
        match std::fs::remove_file(hub_file(data_dir)) {
            Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error),
            _ => Ok(()),
        }
    }
}

#[cfg(not(windows))]
fn hub_file(data_dir: &Path) -> std::path::PathBuf {
    data_dir.join("keys").join("huggingface.token")
}

pub fn make_store(data_dir: &Path) -> Box<dyn SecretStore> {
    #[cfg(windows)]
    {
        let _ = data_dir;
        Box::new(windows_store::CredentialStore)
    }
    #[cfg(not(windows))]
    {
        Box::new(FileSecretStore::new(data_dir.join("keys").join("device.key")))
    }
}

// On Windows the file store is not used; this keeps the import from being reported as unused.
#[cfg(windows)]
#[allow(dead_code)]
fn _file_store_is_the_fallback(path: &Path) -> FileSecretStore {
    FileSecretStore::new(path.to_path_buf())
}
