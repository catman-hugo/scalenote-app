//! The commands behind "Also in a folder on this phone" (Android, a test version). What has to be
//! copied is decided in `scalenote_core::sync::linked`; reading and writing the folder itself can
//! only be done by Android's own classes, so that is `FolderBridge.kt` (scripts/android-folder.mjs),
//! which this file calls. The files travel through the app's private cache folder, not through
//! memory shared with Java, so a large PDF does not hit Android's limit for one app.

use crate::AppState;
use scalenote_core::sync::linked::Preview;
use serde::Serialize;
use tauri::State;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LookReply {
    /// "done", "missing" (most files are gone from the folder) or "busy".
    status: &'static str,
    missing: usize,
    report: scalenote_core::sync::linked::Report,
}

/// What linking the chosen folder would mean, for the question beforehand.
#[tauri::command(async)]
pub fn linked_preview(app: tauri::AppHandle, state: State<AppState>) -> Result<Preview, String> {
    platform::preview(&app, &state)
}

/// Makes the folder and the notes the same. `missing` says what to do when most files are gone
/// from the folder: "ask", "put_back" or "remove_here".
#[tauri::command(async)]
pub fn linked_look(missing: String, app: tauri::AppHandle, state: State<AppState>) -> Result<LookReply, String> {
    platform::look(&missing, &app, &state)
}

/// Stops using the folder. Its files and the notes stay as they are.
#[tauri::command(async)]
pub fn linked_forget(state: State<AppState>) {
    scalenote_core::sync::linked::forget(&state.data_dir.join(STATE_FILE));
}

const STATE_FILE: &str = "linked-folder.json";

#[cfg(not(target_os = "android"))]
mod platform {
    use super::{AppState, LookReply, Preview};

    pub fn preview(_: &tauri::AppHandle, _: &AppState) -> Result<Preview, String> {
        Err("unsupported".to_string())
    }

    pub fn look(_: &str, _: &tauri::AppHandle, _: &AppState) -> Result<LookReply, String> {
        Err("unsupported".to_string())
    }
}

#[cfg(target_os = "android")]
mod platform {
    use super::{AppState, LookReply, Preview, STATE_FILE};
    use jni::objects::{GlobalRef, JObject, JString, JValue};
    use jni::{JNIEnv, JavaVM};
    use scalenote_core::logger::format_utc;
    use scalenote_core::sync::files::MAX_TRANSFER_BYTES;
    use scalenote_core::sync::linked::{self, Missing, Outcome, Outside, OutsideFile, Report};
    use std::io;
    use std::path::PathBuf;
    use std::sync::Mutex;
    use std::time::{Duration, SystemTime, UNIX_EPOCH};
    use tauri::{AppHandle, Manager};

    /// One look at a time: two at once would each take the other's writes for changes.
    static LOOKING: Mutex<()> = Mutex::new(());

    fn failed() -> io::Error {
        io::Error::other("the folder could not be reached")
    }

    /// The folder the person chose, reached through the app's activity.
    struct PhoneFolder {
        vm: JavaVM,
        activity: GlobalRef,
        /// Where a file waits on its way in or out. Only one is on its way at a time.
        parcel: PathBuf,
    }

    impl PhoneFolder {
        fn new(app: &AppHandle) -> io::Result<PhoneFolder> {
            let window = app.get_webview_window("main").ok_or_else(failed)?;
            let (sender, receiver) = std::sync::mpsc::channel();
            window
                .with_webview(move |webview| {
                    webview.jni_handle().exec(move |env, activity, _| {
                        let found = env.get_java_vm().and_then(|vm| Ok((vm, env.new_global_ref(activity)?)));
                        let _ = sender.send(found.ok());
                    });
                })
                .map_err(|_| failed())?;
            let (vm, activity) = receiver.recv_timeout(Duration::from_secs(5)).ok().flatten().ok_or_else(failed)?;
            let dir = app.path().app_cache_dir().map_err(|_| failed())?.join("folder");
            std::fs::create_dir_all(&dir)?;
            Ok(PhoneFolder { vm, activity, parcel: dir.join("parcel") })
        }

        /// Runs `work` on this thread, which is never Android's main thread: a folder can be slow.
        fn call<T>(&self, work: impl FnOnce(&mut JNIEnv, &JObject) -> jni::errors::Result<T>) -> io::Result<T> {
            let mut env = self.vm.attach_current_thread().map_err(|_| failed())?;
            let result = work(&mut env, self.activity.as_obj());
            if result.is_err() {
                let _ = env.exception_clear();
            }
            result.map_err(|_| failed())
        }

        fn text(&self, method: &str) -> io::Result<String> {
            self.call(|env, activity| {
                let reply = JString::from(env.call_method(activity, method, "()Ljava/lang/String;", &[])?.l()?);
                let text = env.get_string(&reply)?.into();
                Ok(text)
            })
        }

        /// Which folder it is; empty when there is none or Android took the access back.
        fn key(&self) -> io::Result<String> {
            self.text("folderKey").ok().filter(|key| !key.is_empty()).ok_or_else(failed)
        }

        fn parcel_text(&self) -> io::Result<&str> {
            self.parcel.to_str().ok_or_else(failed)
        }
    }

    impl Outside for PhoneFolder {
        fn list(&self) -> io::Result<Vec<OutsideFile>> {
            // An empty answer is how the other side says that the list is not complete.
            serde_json::from_str(&self.text("folderList")?).map_err(|_| failed())
        }

        fn read(&self, path: &str) -> io::Result<Vec<u8>> {
            let parcel = self.parcel_text()?;
            let done = self.call(|env, activity| {
                let (path, parcel) = (env.new_string(path)?, env.new_string(parcel)?);
                env.call_method(activity, "folderRead", "(Ljava/lang/String;Ljava/lang/String;)Z", &[JValue::Object(&path), JValue::Object(&parcel)])?.z()
            })?;
            if !done || std::fs::metadata(&self.parcel)?.len() > MAX_TRANSFER_BYTES {
                return Err(failed());
            }
            std::fs::read(&self.parcel)
        }

        fn write(&self, path: &str, bytes: &[u8], replace: bool) -> io::Result<i64> {
            std::fs::write(&self.parcel, bytes)?;
            let parcel = self.parcel_text()?;
            let time = self.call(|env, activity| {
                let (path, parcel) = (env.new_string(path)?, env.new_string(parcel)?);
                let arguments = [JValue::Object(&path), JValue::Object(&parcel), JValue::Bool(replace.into())];
                env.call_method(activity, "folderWrite", "(Ljava/lang/String;Ljava/lang/String;Z)J", &arguments)?.j()
            })?;
            if time < 0 { Err(failed()) } else { Ok(time) }
        }

        fn remove(&self, path: &str) -> io::Result<()> {
            let done = self.call(|env, activity| {
                let path = env.new_string(path)?;
                env.call_method(activity, "folderRemove", "(Ljava/lang/String;)Z", &[JValue::Object(&path)])?.z()
            })?;
            if done { Ok(()) } else { Err(failed()) }
        }
    }

    impl Drop for PhoneFolder {
        fn drop(&mut self) {
            // A page must not stay behind in the cache.
            let _ = std::fs::remove_file(&self.parcel);
        }
    }

    fn open(app: &AppHandle, state: &AppState) -> Result<(PhoneFolder, String), String> {
        let folder = PhoneFolder::new(app).map_err(|error| crate::sync_failed(&state.logger, "open the linked folder", error.into()))?;
        let key = folder.key().map_err(|_| "folder_gone".to_string())?;
        Ok((folder, key))
    }

    pub fn preview(app: &AppHandle, state: &AppState) -> Result<Preview, String> {
        let root = crate::vault_root(state)?;
        let (folder, _) = open(app, state)?;
        linked::preview(&root, &folder).map_err(|error| crate::sync_failed(&state.logger, "look into the linked folder", error))
    }

    pub fn look(missing: &str, app: &AppHandle, state: &AppState) -> Result<LookReply, String> {
        let missing = match missing {
            "put_back" => Missing::PutBack,
            "remove_here" => Missing::RemoveHere,
            _ => Missing::Ask,
        };
        let root = crate::vault_root(state)?;
        let Ok(_one) = LOOKING.try_lock() else {
            return Ok(LookReply { status: "busy", missing: 0, report: Report::default() });
        };
        let (folder, key) = open(app, state)?;
        let seconds = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs());
        let today: String = format_utc(seconds).chars().take(10).collect();
        match linked::run(&root, &folder, &state.data_dir.join(STATE_FILE), &key, &today, missing) {
            Ok(Outcome::Done(report)) => Ok(LookReply { status: "done", missing: 0, report }),
            Ok(Outcome::Missing(count)) => Ok(LookReply { status: "missing", missing: count, report: Report::default() }),
            Err(error) => Err(crate::sync_failed(&state.logger, "the linked folder", error)),
        }
    }
}
