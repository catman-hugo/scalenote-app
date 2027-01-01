//! Turning what the panel sends into a request for the engine.
//!
//! The request is built here, not in the interface, so only known parts reach the engine. A
//! picture must be inside the message itself (`data:`): an address would make the engine fetch
//! it from somewhere else.

use serde_json::{json, Value};

pub const MAX_MESSAGES: usize = 40;
pub const MAX_IMAGES: usize = 3;
const MAX_TEXT_BYTES: usize = 200 * 1024;

#[derive(Debug, Clone, serde::Deserialize)]
pub struct Message {
    pub role: String,
    pub text: String,
    #[serde(default)]
    pub images: Vec<String>,
}

fn picture_is_inline(address: &str) -> bool {
    ["data:image/png;base64,", "data:image/jpeg;base64,"].iter().any(|start| {
        address.strip_prefix(start).map(|rest| !rest.is_empty() && rest.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'/' | b'='))).unwrap_or(false)
    })
}

/// `propose` asks for an answer in a fixed shape that can hold one change to the open page.
/// Nothing is changed by it: the person sees the change and accepts or rejects it.
pub fn request(messages: &[Message], vision: bool, think: bool, propose: bool) -> Result<Value, &'static str> {
    if messages.is_empty() || messages.len() > MAX_MESSAGES {
        return Err("ai_too_long");
    }
    let mut pictures = 0;
    let mut bytes = 0;
    let mut out = Vec::new();
    for message in messages {
        if !matches!(message.role.as_str(), "system" | "user" | "assistant") {
            return Err("ai_bad_request");
        }
        bytes += message.text.len();
        if message.images.is_empty() {
            out.push(json!({"role": message.role, "content": message.text}));
            continue;
        }
        pictures += message.images.len();
        if !vision || message.role != "user" || !message.images.iter().all(|i| picture_is_inline(i)) {
            return Err("ai_bad_request");
        }
        let mut content = vec![json!({"type": "text", "text": message.text})];
        content.extend(message.images.iter().map(|i| json!({"type": "image_url", "image_url": {"url": i}})));
        out.push(json!({"role": message.role, "content": content}));
    }
    if pictures > MAX_IMAGES || bytes > MAX_TEXT_BYTES {
        return Err("ai_too_long");
    }
    let mut body = json!({
        "messages": out,
        "stream": true,
        "temperature": 0.3,
        // Enough for a long sum with its steps: with half of this, models were cut off in the middle of one.
        // The engine ends an answer by itself when there is no room left.
        "max_tokens": if think { 4096 } else { 2048 },
        "chat_template_kwargs": {"enable_thinking": think},
    });
    if propose {
        body["response_format"] = json!({"type": "json_schema", "json_schema": {"name": "change", "strict": true, "schema": {
            "type": "object",
            "properties": {
                "reply": {"type": "string"},
                "action": {"type": "string", "enum": ["replace", "append", "none"]},
                "find": {"type": "string"},
                "text": {"type": "string"}
            },
            "required": ["reply", "action", "find", "text"],
            "additionalProperties": false
        }}});
    }
    Ok(body)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn user(text: &str, images: &[&str]) -> Message {
        Message { role: "user".into(), text: text.into(), images: images.iter().map(|s| s.to_string()).collect() }
    }

    #[test]
    fn a_picture_must_be_inside_the_message() {
        assert!(request(&[user("x", &["data:image/png;base64,AAAA"])], true, false, false).is_ok());
        for bad in ["http://example.local/a.png", "file:///etc/passwd", "data:image/png;base64,", "data:image/svg+xml;base64,AAAA"] {
            assert_eq!(request(&[user("x", &[bad])], true, false, false).err(), Some("ai_bad_request"), "{bad}");
        }
        assert!(request(&[user("x", &["data:image/png;base64,AAAA"])], false, false, false).is_err());
    }

    #[test]
    fn roles_and_sizes_are_checked() {
        let mut tool = user("x", &[]);
        tool.role = "tool".into();
        assert!(request(&[tool], false, false, false).is_err());
        assert!(request(&[], false, false, false).is_err());
        assert_eq!(request(&[user(&"a".repeat(MAX_TEXT_BYTES + 1), &[])], false, false, false).err(), Some("ai_too_long"));
    }

    #[test]
    fn a_change_is_asked_for_in_a_fixed_shape() {
        let body = request(&[user("fix it", &[])], false, true, true).expect("request");
        assert_eq!(body["response_format"]["type"], "json_schema");
        assert_eq!(body["chat_template_kwargs"]["enable_thinking"], true);
        assert!(request(&[user("hi", &[])], false, false, false).expect("request").get("response_format").is_none());
    }
}
