// A temporary, read-only Browser Source. The renderer sees visual parameters
// and normalized bands only. No player commands, artwork, audio or track data.
use crate::audio::Audio;
use serde_json::{json, Value};
use std::{
    io::{self, Write},
    net::{TcpListener, TcpStream},
    sync::{mpsc, Arc, Mutex},
    time::Duration,
};
const PAGE: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/scene.html"));

#[derive(Default)]
pub struct Output(Mutex<Option<Server>>);
struct Server {
    url: String,
    scene: Arc<Mutex<Value>>,
    _stop: mpsc::Sender<()>,
}

fn route(request: &[u8], host: &str, path: &str) -> Option<bool> {
    let mut headers = [httparse::EMPTY_HEADER; 64];
    let mut parsed = httparse::Request::new(&mut headers);
    if !parsed.parse(request).ok()?.is_complete() || parsed.method != Some("GET") {
        return None;
    }
    let mut hosts = parsed
        .headers
        .iter()
        .filter(|h| h.name.eq_ignore_ascii_case("host"));
    if hosts.next()?.value != host.as_bytes() || hosts.next().is_some() {
        return None;
    }
    match parsed.path?.split('?').next()?.strip_prefix(path)? {
        "" => Some(false),
        "state.json" => Some(true),
        _ => None,
    }
}

fn serve(
    mut conn: TcpStream,
    host: &str,
    path: &str,
    frame: &impl Fn() -> Value,
) -> io::Result<()> {
    let request = crate::local_http::read(&mut conn)?;
    let data;
    let (kind, bytes) = match route(&request, host, path) {
        Some(true) => {
            data = frame().to_string();
            ("application/json", data.as_bytes())
        }
        Some(false) => ("text/html; charset=utf-8", PAGE),
        None => {
            return conn.write_all(
                b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
            )
        }
    };
    crate::local_http::reply(&mut conn, kind, bytes)
}

fn start(
    scene: Value,
    read: impl Fn() -> (
            tidelight_core::Levels,
            tidelight_core::Spectrum,
            tidelight_core::Features,
        ) + Send
        + 'static,
) -> Result<Server, String> {
    let listener = TcpListener::bind(("127.0.0.1", 0)).map_err(|e| e.to_string())?;
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    let host = listener
        .local_addr()
        .map_err(|e| e.to_string())?
        .to_string();
    let mut token = [0u8; 16];
    getrandom::fill(&mut token).map_err(|e| e.to_string())?;
    let path = format!("/{:032x}/", u128::from_le_bytes(token));
    let url = format!("http://{host}{path}#obs");
    let scene = Arc::new(Mutex::new(scene));
    let settings = scene.clone();
    let (stop, rx) = mpsc::channel();
    let worker = move || {
        let frame = || {
            let scene = settings.lock().unwrap();
            let (levels, bins, features) = if scene["paused"] == true {
                Default::default()
            } else {
                read()
            };
            json!({
                "scene": *scene,
                "levels": levels, "bins": bins, "features": features
            })
        };
        let mut delay = 4;
        while matches!(rx.try_recv(), Err(mpsc::TryRecvError::Empty)) {
            match listener.accept() {
                Ok((conn, _)) => {
                    delay = 4;
                    let _ = serve(conn, &host, &path, &frame);
                }
                Err(err) if err.kind() == io::ErrorKind::WouldBlock => {
                    let wait = rx.recv_timeout(Duration::from_millis(delay));
                    if !matches!(wait, Err(mpsc::RecvTimeoutError::Timeout)) {
                        break;
                    }
                    delay = (delay + 1).min(100);
                }
                Err(_) => break,
            }
        }
    };
    std::thread::Builder::new()
        .name("obs-output".into())
        .spawn(worker)
        .map_err(|e| e.to_string())?;
    Ok(Server {
        url,
        scene,
        _stop: stop,
    })
}

#[tauri::command]
pub fn obs_output(
    window: tauri::WebviewWindow,
    state: tauri::State<Output>,
    audio: tauri::State<Audio>,
    scene: Option<Value>,
) -> Result<String, String> {
    if window.label() != "main" {
        return Err("Недоступно в этом окне".into());
    }
    let mut server = state.0.lock().unwrap();
    let Some(scene) = scene else {
        *server = None;
        return Ok(String::new());
    };
    let Some(obj) = scene.as_object() else {
        return Err("Invalid OBS scene".into());
    };
    if scene.to_string().len() > 16384
        || obj.keys().any(|k| {
            !matches!(
                k.as_str(),
                "mode"
                    | "hue"
                    | "paused"
                    | "overlay"
                    | "appearance"
                    | "cover"
                    | "tuning"
                    | "routes"
                    | "cinematic"
                    | "direction"
            )
        })
    {
        return Err("Invalid OBS scene".into());
    }
    if let Some(active) = server.as_ref() {
        *active.scene.lock().unwrap() = scene;
        return Ok(active.url.clone());
    }
    let active = start(scene, audio.visual_reader())?;
    let url = active.url.clone();
    *server = Some(active);
    Ok(url)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;
    #[test]
    fn browser_source_streams_visual_state_on_loopback() {
        let reads = Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let counter = reads.clone();
        let server = start(json!({"overlay":4}), move || {
            counter.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
            ([0.; 7], [0.; 32], [0.; 8])
        })
        .unwrap();
        let url = url::Url::parse(&server.url).unwrap();
        assert_eq!(url.fragment(), Some("obs"));
        let host = format!("127.0.0.1:{}", url.port().unwrap());
        let get = |suffix: &str| {
            let mut stream = TcpStream::connect(&host).unwrap();
            stream
                .set_read_timeout(Some(Duration::from_secs(3)))
                .unwrap();
            write!(
                stream,
                "GET {}{} HTTP/1.1\r\nHost: {host}\r\n\r\n",
                url.path(),
                suffix
            )
            .unwrap();
            let mut output = String::new();
            stream.read_to_string(&mut output).unwrap();
            assert!(output.starts_with("HTTP/1.1 200"));
            output.split_once("\r\n\r\n").unwrap().1.to_owned()
        };
        let page = get("");
        assert!(page.contains("const obsView="));
        assert!(!page.contains("<script src="));
        *server.scene.lock().unwrap() = json!({"overlay":6});
        let frame: Value = serde_json::from_str(&get("state.json?t=2")).unwrap();
        assert_eq!(frame["scene"]["overlay"], 6);
        assert_eq!(frame["bins"].as_array().unwrap().len(), 32);
        assert_eq!(frame.as_object().unwrap().len(), 4);
        server.scene.lock().unwrap()["paused"] = json!(true);
        let paused: Value = serde_json::from_str(&get("state.json?t=3")).unwrap();
        assert_eq!(paused["scene"]["paused"], true);
        assert_eq!(reads.load(std::sync::atomic::Ordering::Relaxed), 1);
    }

    #[test]
    fn only_read_only_local_routes() {
        let host = "127.0.0.1:4321";
        let request = |method: &str, target: &str, authority: &str| {
            route(
                format!("{method} {target} HTTP/1.1\r\nHost: {authority}\r\n\r\n").as_bytes(),
                host,
                "/secret/",
            )
        };
        assert_eq!(request("GET", "/secret/", host), Some(false));
        assert_eq!(request("GET", "/secret/state.json?t=42", host), Some(true));
        assert_eq!(request("POST", "/secret/", host), None);
        assert_eq!(request("GET", "/secret/", "elsewhere"), None);
        assert_eq!(request("GET", "/state.json", host), None);
        assert_eq!(request("GET", "/secret/../", host), None);
    }
}
