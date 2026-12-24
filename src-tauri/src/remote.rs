// Short-lived, single-device controls on a user-selected private interface.
// HTTP is deliberately restricted to trusted LANs. No metadata or arbitrary IPC.
use crate::local_http;
use if_addrs::{IfAddr, Ifv4Addr};
use serde_json::{json, Value};
use std::{
    net::{Ipv4Addr, TcpListener},
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
const PAGE: &[u8] = include_bytes!("remote.html");
const MINUTE: Duration = Duration::from_secs(60);
#[derive(Default)]
pub struct Remote(Mutex<Option<Server>>);
struct Server {
    host: String,
    state: Arc<Mutex<Session>>,
}
impl Drop for Server {
    fn drop(&mut self) {
        self.state.lock().unwrap().closed = true;
    }
}
struct Session {
    deadline: Instant,
    closed: bool,
    phone: Option<Phone>,
    last_action: Option<Instant>,
    target: u32,
}
struct Phone {
    ip: Ipv4Addr,
    token: String,
    code: String,
    approved: bool,
}
impl Session {
    fn new() -> Self {
        Self {
            deadline: Instant::now() + MINUTE * 3,
            closed: false,
            phone: None,
            last_action: None,
            target: 0,
        }
    }
    fn active(&self) -> bool {
        !self.closed && Instant::now() < self.deadline
    }
    fn accept(&mut self, code: &str) -> bool {
        if !self.active() {
            return false;
        }
        let Some(phone) = self.phone.as_mut() else {
            return false;
        };
        if phone.approved || code != phone.code {
            return false;
        }
        phone.approved = true;
        self.deadline = Instant::now() + MINUTE * 120;
        true
    }
    fn request(
        &mut self,
        ip: Ipv4Addr,
        path: &str,
        token: &str,
        dispatch: impl FnOnce(&str),
    ) -> Value {
        if !self.active() {
            return json!({"status":"closed"});
        }
        if path == "/pair" && self.phone.is_none() {
            let mut bytes = [0; 4];
            if getrandom::fill(&mut bytes).is_err() {
                return json!({"status":"closed"});
            }
            let code = format!("{:06}", u32::from_le_bytes(bytes) % 1_000_000);
            self.phone = Some(Phone {
                ip,
                token: token.to_owned(),
                code,
                approved: false,
            });
            self.deadline = Instant::now() + MINUTE;
        }
        let Some(phone) = self
            .phone
            .as_ref()
            .filter(|p| p.ip == ip && p.token == token)
        else {
            return json!({"status":"denied"});
        };
        if path == "/stop" {
            self.closed = true;
            return json!({"status":"closed"});
        }
        if !phone.approved {
            return json!({"status":"pending","code":phone.code});
        }
        if let Some(action) = path.strip_prefix("/control/") {
            let name = if action.starts_with("media:") {
                let (name, revision) = action.split_once('@').unwrap_or((action, ""));
                if self.target == 0 || revision != self.target.to_string() {
                    return json!({"status":"stale","target":self.target});
                }
                name
            } else {
                action
            };
            if !allowed(name) {
                return json!({"status":"invalid"});
            }
            if self
                .last_action
                .is_some_and(|t| t.elapsed() < Duration::from_millis(100))
            {
                return json!({"status":"busy","target":self.target});
            }
            self.last_action = Some(Instant::now());
            dispatch(action);
        }
        json!({"status":"ready","target":self.target})
    }
}
fn allowed(action: &str) -> bool {
    match action {
        "media:previous" | "media:play" | "media:next" | "media:down" | "media:up"
        | "media:mute" | "pause:" => true,
        _ => {
            let Some((key, n)) = action.split_once(':') else {
                return false;
            };
            let max = match key {
                "scene" => 11,
                "overlay" => 10,
                "color" => 6,
                _ => return false,
            };
            n.parse::<u8>()
                .is_ok_and(|v| v <= max && v.to_string() == n)
        }
    }
}
fn interfaces() -> Result<Vec<Ifv4Addr>, String> {
    Ok(if_addrs::get_if_addrs()
        .map_err(|e| e.to_string())?
        .into_iter()
        .filter_map(|i| match i.addr {
            IfAddr::V4(v4) if v4.ip.is_private() && !i.is_p2p => Some(v4),
            _ => None,
        })
        .collect())
}
enum Request<'a> {
    Page,
    Post(&'a str, &'a str),
}
fn parse<'a>(bytes: &'a [u8], host: &str) -> Option<Request<'a>> {
    let mut headers = [httparse::EMPTY_HEADER; 48];
    let mut req = httparse::Request::new(&mut headers);
    if req.parse(bytes).ok()? != httparse::Status::Complete(bytes.len()) {
        return None;
    }
    let header = |name: &str| {
        let mut values = req
            .headers
            .iter()
            .filter(|h| h.name.eq_ignore_ascii_case(name));
        let v = std::str::from_utf8(values.next()?.value).ok()?;
        values.next().is_none().then_some(v)
    };
    if header("Host")? != host {
        return None;
    }
    match (req.method?, req.path?) {
        ("GET", "/") => Some(Request::Page),
        ("POST", path) if header("Origin")? == format!("http://{host}") => {
            let token = header("X-Tidelight")?;
            if token.len() != 64 || !token.bytes().all(|c| c.is_ascii_hexdigit()) {
                return None;
            }
            Some(Request::Post(path, token))
        }
        _ => None,
    }
}
fn start(addr: Ifv4Addr, send: impl Fn(&str) + Send + 'static) -> Result<Server, String> {
    let listener = TcpListener::bind((addr.ip, 0)).map_err(|e| e.to_string())?;
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    let host = listener
        .local_addr()
        .map_err(|e| e.to_string())?
        .to_string();
    let server = Server {
        host: host.clone(),
        state: Arc::new(Mutex::new(Session::new())),
    };
    let state = server.state.clone();
    let worker = move || {
        while state.lock().unwrap().active() {
            let (mut conn, peer) = match listener.accept() {
                Ok(pair) => pair,
                Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    std::thread::sleep(Duration::from_millis(35));
                    continue;
                }
                Err(_) => break,
            };
            let std::net::IpAddr::V4(ip) = peer.ip() else {
                continue;
            };
            if ip & addr.netmask != addr.ip & addr.netmask || !(ip.is_private() || ip.is_loopback())
            {
                continue;
            }
            let Ok(bytes) = local_http::read(&mut conn) else {
                continue;
            };
            match parse(&bytes, &host) {
                Some(Request::Page) => {
                    let _ = local_http::reply(&mut conn, "text/html; charset=utf-8", PAGE);
                }
                Some(Request::Post(path, token)) => {
                    // Release the session lock before crossing the WebView event loop.
                    let mut action = None;
                    let response = state
                        .lock()
                        .unwrap()
                        .request(ip, path, token, |value| action = Some(value.to_owned()));
                    if let Some(value) = action {
                        send(&value);
                    }
                    let _ = local_http::reply(
                        &mut conn,
                        "application/json",
                        response.to_string().as_bytes(),
                    );
                }
                None => {
                    let _ =
                        local_http::reply(&mut conn, "application/json", br#"{"status":"denied"}"#);
                }
            }
        }
        state.lock().unwrap().closed = true;
    };
    std::thread::Builder::new()
        .name("phone-controls".into())
        .spawn(worker)
        .map_err(|e| e.to_string())?;
    Ok(server)
}

#[tauri::command]
pub fn remote_control(
    window: tauri::WebviewWindow,
    state: tauri::State<Remote>,
    operation: String,
    value: String,
    target: u32,
) -> Result<Value, String> {
    if window.label() != "main" {
        return Err("Недоступно в этом окне".into());
    }
    let mut slot = state.0.lock().unwrap();
    match operation.as_str() {
        "list" => {
            return Ok(json!(interfaces()?
                .iter()
                .map(|i| i.ip)
                .collect::<Vec<_>>()))
        }
        "stop" => *slot = None,
        "start" => {
            let addr = interfaces()?
                .into_iter()
                .find(|i| i.ip.to_string() == value)
                .ok_or("Выберите локальный IPv4-адрес")?;
            *slot = Some(start(addr, move |action| {
                let message = json!(action);
                let _ = window.eval(format!("window.remoteAction?.({message})"));
            })?);
        }
        "allow" => {
            if !slot
                .as_ref()
                .is_some_and(|s| s.state.lock().unwrap().accept(&value))
            {
                return Err("Срок запроса истёк".into());
            }
        }
        "status" => {}
        _ => return Err("Неизвестное действие".into()),
    }
    if let Some(server) = slot.as_ref() {
        let mut session = server.state.lock().unwrap();
        if session.active() {
            session.target = target;
            let phone = session.phone.as_ref();
            return Ok(json!({"url":format!("http://{}/",server.host),
                "phone":phone.map(|p|p.ip),"code":phone.filter(|p|!p.approved).map(|p|&p.code),
                "expires":session.deadline.saturating_duration_since(Instant::now()).as_secs()}));
        }
    }
    *slot = None;
    Ok(Value::Null)
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use std::{
        io::{Read, Write},
        net::TcpStream,
        sync::mpsc,
    };

    #[test]
    fn pairing_and_session_expire() {
        let mut session = Session::new();
        let ip = Ipv4Addr::LOCALHOST;
        let token = "a".repeat(64);
        let code = session.request(ip, "/pair", &token, |_| panic!());
        assert_eq!(code["status"], "pending");
        assert!(!session.accept("wrong"));
        assert_eq!(
            session.request(ip, "/control/pause:", &token, |_| panic!())["status"],
            "pending"
        );
        session.deadline = Instant::now();
        assert!(!session.accept(code["code"].as_str().unwrap()));
        assert_eq!(
            session.request(ip, "/pair", &token, |_| panic!())["status"],
            "closed"
        );
    }

    #[test]
    fn only_known_controls_from_the_approved_phone() {
        let mut s = Session::new();
        let ip = Ipv4Addr::LOCALHOST;
        let code = s.request(ip, "/pair", "phone", |_| panic!());
        assert!(s.accept(code["code"].as_str().unwrap()));
        assert!(!s.accept(code["code"].as_str().unwrap()));
        for (peer, token) in [(ip, "other"), (Ipv4Addr::new(127, 0, 0, 2), "phone")] {
            assert_eq!(
                s.request(peer, "/control/media:play", token, |_| panic!())["status"],
                "denied"
            );
        }
        for action in ["pause:", "media:mute", "scene:11", "overlay:10", "color:6"] {
            assert!(allowed(action));
        }
        for action in [
            "source:system",
            "wallpaper:",
            "quit",
            "scene:12",
            "color:7",
            "overlay:11",
            "media:other",
        ] {
            assert!(!allowed(action));
        }
        s.deadline = Instant::now();
        assert_eq!(
            s.request(ip, "/control/media:play", "phone", |_| panic!())["status"],
            "closed"
        );
    }

    pub(crate) struct TestPhone {
        server: Server,
        actions: mpsc::Receiver<String>,
    }
    impl TestPhone {
        fn listen() -> Self {
            let (tx, rx) = mpsc::channel();
            let server = start(
                Ifv4Addr {
                    ip: Ipv4Addr::LOCALHOST,
                    netmask: Ipv4Addr::new(255, 0, 0, 0),
                    prefixlen: 8,
                    broadcast: None,
                },
                move |act| tx.send(act.to_owned()).unwrap(),
            )
            .unwrap();
            Self {
                server,
                actions: rx,
            }
        }
        pub(crate) fn pair() -> Self {
            let phone = Self::listen();
            assert_eq!(phone.post("pair", "other")["status"], "denied");
            let paired = phone.request("pair");
            assert_eq!(paired["status"], "pending");
            assert!(phone
                .server
                .state
                .lock()
                .unwrap()
                .accept(paired["code"].as_str().unwrap()));
            phone
        }

        pub(crate) fn bind(&self, target: u32) {
            self.server.state.lock().unwrap().target = target;
        }
        pub(crate) fn request(&self, path: &str) -> Value {
            self.post(path, &self.server.host)
        }
        fn post(&self, path: &str, origin: &str) -> Value {
            let host = &self.server.host;
            let mut stream = TcpStream::connect(host).unwrap();
            stream
                .set_read_timeout(Some(Duration::from_secs(3)))
                .unwrap();
            let token = "b".repeat(64);
            write!(stream,"POST /{path} HTTP/1.1\r\nHost: {host}\r\nOrigin: http://{origin}\r\nContent-Length: 0\r\nX-Tidelight: {token}\r\n\r\n").unwrap();
            let mut data = String::new();
            stream.read_to_string(&mut data).unwrap();
            serde_json::from_str(data.split_once("\r\n\r\n").unwrap().1).unwrap()
        }
        pub(crate) fn receive(&self) -> String {
            self.actions.recv_timeout(Duration::from_secs(1)).unwrap()
        }
    }

    #[test]
    #[ignore = "requires Node and local sockets"]
    fn phone_recovers_lost_reply() {
        use std::io::{BufRead, BufReader};
        use std::process::{Command, Stdio};

        let phone = TestPhone::listen();
        phone.bind(42);
        let mut client = Command::new("node")
            .arg(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../tests/remote-loopback.cjs"
            ))
            .arg(format!("http://{}", phone.server.host))
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let mut code = String::new();
        let mut output = BufReader::new(client.stdout.take().unwrap());
        let read = output.read_line(&mut code);
        let accepted = read.is_ok() && phone.server.state.lock().unwrap().accept(code.trim());
        let mut input = client.stdin.take().unwrap();
        if accepted {
            let _ = writeln!(input, "approved");
        }
        drop(input);
        let status = client.wait().unwrap();
        assert!(accepted && status.success());
        assert_eq!(phone.receive(), "media:play@42");
        assert!(phone.actions.try_recv().is_err());
        assert!(!phone.server.state.lock().unwrap().active());
    }

    #[test]
    fn phone_round_trip_on_loopback() {
        let phone = TestPhone::pair();
        assert_eq!(phone.request("control/scene:7")["status"], "ready");
        assert_eq!(phone.receive(), "scene:7");
        phone.bind(5);
        assert_eq!(
            phone.request("status"),
            json!({"status":"ready","target":5})
        );
        for path in [
            "control/media:play",
            "control/media:play@4",
            "control/media:mute@05",
        ] {
            assert_eq!(phone.request(path), json!({"status":"stale","target":5}));
        }
        phone.server.state.lock().unwrap().last_action = None;
        assert_eq!(phone.request("control/media:mute@5")["status"], "ready");
        assert_eq!(phone.receive(), "media:mute@5");
        assert!(phone.actions.try_recv().is_err());
        assert_eq!(phone.request("stop")["status"], "closed");
        assert!(!phone.server.state.lock().unwrap().active());
    }
}
