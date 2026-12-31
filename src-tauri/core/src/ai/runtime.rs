//! Running the engine (llama.cpp's `llama-server`) and talking to it.
//!
//! The engine is a separate program, so a broken model file or graphics driver ends it and not
//! ScaleNote. It listens on this computer only, on a free port, and wants a random key that is
//! made at each start. It gets no tools, no web page and no internet (`--offline`); it can only
//! answer with text. It never writes to the notes.

use std::io::{BufRead, BufReader, Read};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use serde_json::Value;

use super::hardware;

/// The longest request that is sent: the words of a few pages and two shrunken pictures.
pub const MAX_REQUEST_BYTES: usize = 12 * 1024 * 1024;
const MAX_ANSWER_BYTES: usize = 200 * 1024;
const START_TIMEOUT: Duration = Duration::from_secs(600);

pub fn server_path(engine_folder: &Path) -> PathBuf {
    engine_folder.join(if cfg!(target_os = "windows") { "llama-server.exe" } else { "llama-server" })
}

fn quiet_command(program: &Path) -> Command {
    let mut command = Command::new(program);
    // An AppImage sets this for itself; the engine must use its own libraries.
    command.env_remove("LD_LIBRARY_PATH").stdin(Stdio::null());
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        // No black console window.
        command.creation_flags(0x0800_0000);
    }
    command
}

/// Unpacks the checked engine archive into `target` with the system's own `tar` (Windows ships
/// one that also reads zip files).
pub fn unpack(archive: &Path, target: &Path) -> Result<(), &'static str> {
    let _ = std::fs::remove_dir_all(target);
    std::fs::create_dir_all(target).map_err(|_| "ai_disk")?;
    let tar = if cfg!(target_os = "windows") {
        PathBuf::from(std::env::var_os("SystemRoot").ok_or("ai_engine")?).join("System32").join("tar.exe")
    } else {
        PathBuf::from("tar")
    };
    let mut command = quiet_command(&tar);
    command.arg("-xf").arg(archive).arg("-C").arg(target);
    // The Linux archive holds one folder; the Windows one has the files at the top.
    if !cfg!(target_os = "windows") {
        command.arg("--strip-components=1");
    }
    let done = command.status().map_err(|_| "ai_disk")?.success();
    // The part of llama.cpp that takes work from other computers is never wanted here.
    for name in ["ggml-rpc-server", "ggml-rpc-server.exe", "rpc-server", "rpc-server.exe"] {
        let _ = std::fs::remove_file(target.join(name));
    }
    if done && server_path(target).is_file() {
        Ok(())
    } else {
        let _ = std::fs::remove_dir_all(target);
        Err("ai_engine")
    }
}

/// The separate graphics card the engine can use: (bytes of memory, name).
pub fn graphics(engine_folder: &Path) -> (u64, String) {
    let program = server_path(engine_folder);
    if !program.is_file() {
        return (0, String::new());
    }
    match quiet_command(&program).arg("--list-devices").output() {
        Ok(output) => hardware::parse_devices(&String::from_utf8_lossy(&output.stdout)),
        Err(_) => (0, String::new()),
    }
}

pub struct Server {
    child: Child,
    port: u16,
    key: String,
    key_file: PathBuf,
}

pub struct Start<'a> {
    pub engine_folder: &'a Path,
    pub model: &'a Path,
    pub vision: Option<&'a Path>,
    /// How much text the model can hold at once, in tokens.
    pub context: u32,
    /// Where the key file is written; only this user can read it.
    pub private_folder: &'a Path,
}

impl Server {
    /// Starts the engine and waits until the model is loaded. A graphics driver that fails is
    /// tried once more without the graphics card.
    pub fn start(start: &Start, stop: &AtomicBool) -> Result<Server, &'static str> {
        match Server::launch(start, false, stop) {
            Err("ai_engine") => Server::launch(start, true, stop),
            other => other,
        }
    }

    fn launch(start: &Start, processor_only: bool, stop: &AtomicBool) -> Result<Server, &'static str> {
        let port = TcpListener::bind("127.0.0.1:0").and_then(|l| l.local_addr()).map_err(|_| "ai_engine")?.port();
        let mut bytes = [0u8; 24];
        getrandom::fill(&mut bytes).map_err(|_| "ai_engine")?;
        let key: String = bytes.iter().map(|b| format!("{b:02x}")).collect();
        std::fs::create_dir_all(start.private_folder).map_err(|_| "ai_disk")?;
        // In a file, so the key does not show in the list of running programs.
        let key_file = start.private_folder.join("engine-key");
        write_private(&key_file, &key).map_err(|_| "ai_disk")?;

        let mut command = quiet_command(&server_path(start.engine_folder));
        command
            .current_dir(start.engine_folder)
            .arg("--model")
            .arg(start.model)
            .args(["--host", "127.0.0.1", "--port", &port.to_string()])
            .arg("--api-key-file")
            .arg(&key_file)
            .args(["--ctx-size", &start.context.to_string(), "--parallel", "1", "--no-ui", "--no-slots", "--offline"])
            // The engine otherwise keeps earlier questions in memory, up to 8 GB on top of the model. One
            // conversation at a time gains nothing by it: what it shares with the last question is still reused.
            .args(["--cache-ram", "0"])
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        if let Some(vision) = start.vision {
            // The models need this many pieces per picture to read labels in it.
            command.arg("--mmproj").arg(vision).args(["--image-min-tokens", "1024"]);
        }
        if processor_only {
            command.args(["--device", "none", "--no-mmproj-offload"]);
        }
        let child = command.spawn().map_err(|_| "ai_engine")?;
        let mut server = Server { child, port, key, key_file };

        let began = Instant::now();
        let agent = local_agent(Some(Duration::from_secs(5)));
        loop {
            if stop.load(Ordering::Relaxed) {
                return Err("ai_stopped");
            }
            if !server.alive() || began.elapsed() > START_TIMEOUT {
                return Err("ai_engine");
            }
            if let Ok(response) = agent.get(server.url("health")).call() {
                if response.status().as_u16() == 200 {
                    return Ok(server);
                }
            }
            std::thread::sleep(Duration::from_millis(250));
        }
    }

    fn url(&self, path: &str) -> String {
        format!("http://127.0.0.1:{}/{path}", self.port)
    }

    pub fn alive(&mut self) -> bool {
        matches!(self.child.try_wait(), Ok(None))
    }

    /// What is needed to ask a question, so the engine is not held locked while it answers.
    pub fn address(&self) -> (String, String) {
        (self.url("v1/chat/completions"), self.key.clone())
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
        let _ = std::fs::remove_file(&self.key_file);
    }
}

fn write_private(path: &Path, text: &str) -> std::io::Result<()> {
    use std::io::Write;
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    options.open(path)?.write_all(text.as_bytes())
}

/// For this computer only: a proxy set up for the internet must never see these requests.
fn local_agent(timeout: Option<Duration>) -> ureq::Agent {
    ureq::Agent::config_builder()
        .proxy(None)
        .max_redirects(0)
        .timeout_global(timeout)
        .http_status_as_error(false)
        .build()
        .into()
}

#[derive(Debug, Default, Clone, PartialEq)]
pub struct Answer {
    pub text: String,
    /// Words-like pieces per second, as the engine measured it. 0 when it did not say.
    pub speed: f64,
    /// True when the model ran out of room before it was finished.
    pub cut_off: bool,
}

/// Sends `request` (the JSON of a chat request) and reads the answer as it is written.
/// `piece` hears each new bit: (is it thinking, text).
///
/// The engine cannot hold every model to a fixed shape of answer (EuroLLM's word list makes it refuse).
/// Such a request is sent once more without it: the model was also told the shape in words.
pub fn ask(address: &(String, String), request: &Value, stop: &AtomicBool, piece: &mut dyn FnMut(bool, &str)) -> Result<Answer, &'static str> {
    match send(address, request, stop, piece) {
        Err(Refused::Shape) => {
            let mut free = request.clone();
            if let Some(fields) = free.as_object_mut() {
                fields.remove("response_format");
            }
            send(address, &free, stop, piece).map_err(Refused::code)
        }
        other => other.map_err(Refused::code),
    }
}

enum Refused {
    Shape,
    Code(&'static str),
}

impl Refused {
    fn code(self) -> &'static str {
        match self {
            Refused::Shape => "ai_engine",
            Refused::Code(code) => code,
        }
    }
}

fn send(address: &(String, String), request: &Value, stop: &AtomicBool, piece: &mut dyn FnMut(bool, &str)) -> Result<Answer, Refused> {
    let body = request.to_string();
    if body.len() > MAX_REQUEST_BYTES {
        return Err(Refused::Code("ai_too_long"));
    }
    let response = local_agent(None)
        .post(&address.0)
        .header("Authorization", format!("Bearer {}", address.1))
        .header("Content-Type", "application/json")
        .send(body)
        .map_err(|_| Refused::Code("ai_engine"))?;
    match response.status().as_u16() {
        200 => {}
        400 => {
            let mut why = String::new();
            let _ = response.into_body().into_reader().take(64 * 1024).read_to_string(&mut why);
            // The text does not fit in what the model can hold.
            if why.contains("exceed_context_size") {
                return Err(Refused::Code("ai_too_long"));
            }
            return Err(if request.get("response_format").is_some() { Refused::Shape } else { Refused::Code("ai_engine") });
        }
        _ => return Err(Refused::Code("ai_engine")),
    }
    read_stream(response.into_body().into_reader(), stop, piece).map_err(Refused::Code)
}

/// Reads the engine's event stream: lines of `data: {json}`, ended by `data: [DONE]`.
pub fn read_stream(source: impl Read, stop: &AtomicBool, piece: &mut dyn FnMut(bool, &str)) -> Result<Answer, &'static str> {
    let mut answer = Answer::default();
    let mut finished = false;
    for line in BufReader::new(source.take(8 * 1024 * 1024)).lines() {
        if stop.load(Ordering::Relaxed) {
            return Err("ai_stopped");
        }
        let line = line.map_err(|_| "ai_engine")?;
        let Some(data) = line.strip_prefix("data: ") else { continue };
        if data == "[DONE]" {
            finished = true;
            break;
        }
        let Ok(value) = serde_json::from_str::<Value>(data) else { continue };
        let choice = &value["choices"][0];
        if let Some(thought) = choice["delta"]["reasoning_content"].as_str() {
            piece(true, thought);
        }
        if let Some(text) = choice["delta"]["content"].as_str() {
            if answer.text.len() + text.len() > MAX_ANSWER_BYTES {
                return Err("ai_too_long");
            }
            answer.text.push_str(text);
            piece(false, text);
        }
        if choice["finish_reason"].as_str() == Some("length") {
            answer.cut_off = true;
        }
        if let Some(speed) = value["timings"]["predicted_per_second"].as_f64() {
            answer.speed = speed;
        }
    }
    if finished {
        Ok(answer)
    } else {
        Err("ai_engine")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_answer_is_put_together_from_the_stream() {
        let stream = concat!(
            "data: {\"choices\":[{\"delta\":{\"reasoning_content\":\"hm\"}}]}\n\n",
            "data: {\"choices\":[{\"delta\":{\"content\":\"Hel\"}}]}\n\n",
            "data: {\"choices\":[{\"delta\":{\"content\":\"lo\"},\"finish_reason\":\"length\"}],\"timings\":{\"predicted_per_second\":12.5}}\n\n",
            "data: [DONE]\n\n",
        );
        let mut heard = Vec::new();
        let answer = read_stream(stream.as_bytes(), &AtomicBool::new(false), &mut |thinking, text| heard.push((thinking, text.to_string()))).expect("answer");
        assert_eq!(answer, Answer { text: "Hello".into(), speed: 12.5, cut_off: true });
        assert_eq!(heard, vec![(true, "hm".into()), (false, "Hel".into()), (false, "lo".into())]);
    }

    /// An engine that says what `answer` says to each request it gets, one after another.
    fn engine(answers: Vec<(&'static str, &'static str)>) -> ((String, String), std::thread::JoinHandle<Vec<String>>) {
        use std::io::Write;
        let listener = TcpListener::bind("127.0.0.1:0").expect("port");
        let address = format!("http://{}/v1/chat/completions", listener.local_addr().expect("address"));
        let heard = std::thread::spawn(move || {
            let mut bodies = Vec::new();
            for (status, text) in answers {
                let (mut stream, _) = listener.accept().expect("request");
                let mut reader = BufReader::new(stream.try_clone().expect("stream"));
                let mut length = 0;
                loop {
                    let mut line = String::new();
                    reader.read_line(&mut line).expect("line");
                    if let Some(n) = line.to_lowercase().strip_prefix("content-length:") {
                        length = n.trim().parse().expect("length");
                    }
                    if line.trim().is_empty() {
                        break;
                    }
                }
                let mut body = vec![0; length];
                reader.read_exact(&mut body).expect("body");
                bodies.push(String::from_utf8(body).expect("text"));
                write!(stream, "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{text}", text.len()).expect("answer");
            }
            bodies
        });
        ((address, "key".into()), heard)
    }

    #[test]
    fn a_model_that_cannot_be_held_to_a_shape_is_asked_without_it() {
        let refused = r#"{"error":{"code":400,"message":"Failed to initialize samplers: std::exception","type":"invalid_request_error"}}"#;
        let request = serde_json::json!({"messages": [], "response_format": {"type": "json_schema"}});
        let (address, heard) = engine(vec![("400 Bad Request", refused), ("200 OK", "data: {\"choices\":[{\"delta\":{\"content\":\"Hi\"}}]}\n\ndata: [DONE]\n\n")]);
        let answer = ask(&address, &request, &AtomicBool::new(false), &mut |_, _| {}).expect("answer");
        assert_eq!(answer.text, "Hi");
        let bodies = heard.join().expect("heard");
        assert!(bodies[0].contains("response_format") && !bodies[1].contains("response_format"));
        // Without a shape there is nothing to leave out, and it is not a matter of length.
        let (address, _heard) = engine(vec![("400 Bad Request", refused)]);
        assert_eq!(ask(&address, &serde_json::json!({"messages": []}), &AtomicBool::new(false), &mut |_, _| {}), Err("ai_engine"));
        let (address, _heard) = engine(vec![("400 Bad Request", r#"{"error":{"type":"exceed_context_size_error"}}"#)]);
        assert_eq!(ask(&address, &request, &AtomicBool::new(false), &mut |_, _| {}), Err("ai_too_long"));
    }

    #[test]
    fn a_stream_that_breaks_off_is_an_error() {
        let stream = "data: {\"choices\":[{\"delta\":{\"content\":\"Hel\"}}]}\n\n";
        assert_eq!(read_stream(stream.as_bytes(), &AtomicBool::new(false), &mut |_, _| {}), Err("ai_engine"));
    }

    /// Run by hand with a real engine and model:
    /// SN_AI_ENGINE=<archive> SN_AI_MODEL=<file.gguf> cargo test real_engine -- --ignored --nocapture
    #[test]
    #[ignore]
    fn real_engine() {
        let archive = PathBuf::from(std::env::var("SN_AI_ENGINE").expect("SN_AI_ENGINE"));
        let model = PathBuf::from(std::env::var("SN_AI_MODEL").expect("SN_AI_MODEL"));
        let folder = std::env::temp_dir().join(format!("sn-ai-real-{}", std::process::id()));
        let engine = folder.join("engine");
        unpack(&archive, &engine).expect("unpacked");
        println!("graphics: {:?}", graphics(&engine));
        let stop = AtomicBool::new(false);
        let vision = std::env::var_os("SN_AI_VISION").map(PathBuf::from);
        let server = Server::start(&Start { engine_folder: &engine, model: &model, vision: vision.as_deref(), context: 4096, private_folder: &folder }, &stop).expect("started");
        let request = serde_json::json!({"messages": [{"role": "user", "content": "Say hello."}], "max_tokens": 20, "stream": true, "chat_template_kwargs": {"enable_thinking": false}});
        let answer = ask(&server.address(), &request, &stop, &mut |_, _| {}).expect("answered");
        println!("{answer:?}");
        assert!(!answer.text.is_empty());
        let change = super::super::chat::request(
            &[super::super::chat::Message { role: "user".into(), text: "Page:\nThe mitocondria make enrgy.\nFix the spelling. Put the wrong sentence in find and the right one in text.".into(), images: vec![] }],
            false,
            false,
            true,
        )
        .expect("request");
        let answer = ask(&server.address(), &change, &stop, &mut |_, _| {}).expect("change");
        println!("{}", answer.text);
        let value: Value = serde_json::from_str(&answer.text).expect("the fixed shape");
        assert!(value["action"].is_string());
        // Without the key nothing is answered.
        assert!(ask(&(server.address().0, "wrong".into()), &request, &stop, &mut |_, _| {}).is_err());
    }
}
