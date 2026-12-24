// WLED UDP Realtime, DRGB. https://kno.wled.ge/interfaces/udp-realtime/
use if_addrs::IfAddr;
use std::{
    net::{Ipv4Addr, UdpSocket},
    sync::Mutex,
    time::{Duration, Instant},
};
const PORT: u16 = 21324;
struct Strip {
    socket: UdpSocket,
    count: usize,
    last: Option<Instant>,
}
#[derive(Default)]
pub struct Lighting(Mutex<Connection>);

#[derive(Default)]
struct Connection {
    id: u32,
    strip: Option<Strip>,
}

impl Connection {
    fn replace(&mut self, strip: Option<Strip>) -> u32 {
        self.id = self.id.wrapping_add(1);
        self.strip = strip;
        self.id
    }

    fn frame(&mut self, id: u32, rgb: &[u8]) -> Result<(), String> {
        // A delayed WebView packet must never go to a new controller, even
        // when it has the same LED count as the previous one.
        if id != self.id {
            return Ok(());
        }
        self.strip.as_mut().ok_or("Подсветка отключена")?.send(rgb)
    }
}

fn same_network(target: Ipv4Addr, ip: Ipv4Addr, mask: Ipv4Addr) -> bool {
    let network = ip & mask;
    target.is_private()
        && ip.is_private()
        && !mask.is_unspecified()
        && target != ip
        && target & mask == network
        && target != network
        && target != network | !mask
}
fn connect(target: Ipv4Addr, count: usize) -> Result<Strip, String> {
    if !(1..=490).contains(&count) {
        return Err("Укажите от 1 до 490 светодиодов".into());
    }
    let interface = if_addrs::get_if_addrs()
        .map_err(|e| e.to_string())?
        .into_iter()
        .find_map(|i| match i.addr {
            IfAddr::V4(v) if !i.is_p2p && same_network(target, v.ip, v.netmask) => Some(v.ip),
            _ => None,
        })
        .ok_or("Нужен частный IPv4-адрес WLED в локальной подсети")?;
    let socket = UdpSocket::bind((interface, 0)).map_err(|e| e.to_string())?;
    socket.connect((target, PORT)).map_err(|e| e.to_string())?;
    socket.set_nonblocking(true).map_err(|e| e.to_string())?;
    Ok(Strip {
        socket,
        count,
        last: None,
    })
}
impl Strip {
    fn send(&mut self, rgb: &[u8]) -> Result<(), String> {
        if rgb.len() != self.count * 3 {
            return Err("Неверное число цветов".into());
        }
        if self
            .last
            .is_some_and(|t| t.elapsed() < Duration::from_millis(50))
        {
            return Ok(());
        }
        let mut data = [0u8; 2 + 490 * 3];
        // DRGB id and timeout in seconds. WLED restores its previous mode when frames stop.
        data[..2].copy_from_slice(&[2, 2]);
        data[2..2 + rgb.len()].copy_from_slice(rgb);
        self.socket
            .send(&data[..2 + rgb.len()])
            .map_err(|e| e.to_string())?;
        self.last = Some(Instant::now());
        Ok(())
    }
}
#[tauri::command]
pub fn lighting_connect(
    window: tauri::WebviewWindow,
    state: tauri::State<Lighting>,
    address: Option<String>,
    count: usize,
) -> Result<u32, String> {
    if window.label() != "main" {
        return Err("Недоступно в этом окне".into());
    }
    let mut connection = state.0.lock().unwrap();
    connection.strip = None;
    let strip = address
        .map(|ip| connect(ip.parse().map_err(|_| "Проверьте IPv4-адрес WLED")?, count))
        .transpose()?;
    Ok(connection.replace(strip))
}
#[tauri::command]
pub fn lighting_frame(
    window: tauri::WebviewWindow,
    state: tauri::State<Lighting>,
    id: u32,
    rgb: Vec<u8>,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Недоступно в этом окне".into());
    }
    state.0.lock().unwrap().frame(id, &rgb)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_private_peers_in_subnet() {
        let valid = |s: &str| {
            same_network(
                s.parse().unwrap(),
                Ipv4Addr::new(192, 168, 4, 2),
                Ipv4Addr::new(255, 255, 255, 0),
            )
        };
        assert!(valid("192.168.4.7"));
        for s in [
            "192.168.4.255",
            "192.168.4.0",
            "192.168.4.2",
            "192.168.5.1",
            "127.0.0.1",
            "8.8.8.8",
        ] {
            assert!(!valid(s));
        }
    }
    #[test]
    fn wled_drgb_on_loopback() {
        let receiver = UdpSocket::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        receiver
            .set_read_timeout(Some(Duration::from_secs(1)))
            .unwrap();
        let socket = UdpSocket::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        socket.connect(receiver.local_addr().unwrap()).unwrap();
        let mut strip = Strip {
            socket,
            count: 490,
            last: None,
        };
        assert!(strip.send(&[0; 3]).is_err());
        let mut rgb = [30; 1470];
        rgb[..3].copy_from_slice(&[255, 0, 42]);
        strip.send(&rgb).unwrap();
        let mut buffer = [0; 1500];
        assert_eq!(receiver.recv(&mut buffer).unwrap(), 1472);
        assert_eq!(&buffer[..5], &[2, 2, 255, 0, 42]);
        assert_eq!(&buffer[2..1472], &rgb);
    }

    #[test]
    #[ignore = "requires RGB packets from the offscreen scene atlas"]
    fn rendered_strip_frames() {
        let frames = std::fs::read(std::env::var_os("TIDELIGHT_STRIP_FRAMES").unwrap()).unwrap();
        assert_eq!(frames.len(), 24 * 1470);
        let receiver = UdpSocket::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        receiver
            .set_read_timeout(Some(Duration::from_secs(1)))
            .unwrap();
        let open = || {
            let socket = UdpSocket::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
            socket.connect(receiver.local_addr().unwrap()).unwrap();
            Strip {
                socket,
                count: 490,
                last: None,
            }
        };
        let mut connection = Connection::default();
        let stale = connection.replace(Some(open()));
        connection.replace(None);
        let current = connection.replace(Some(open()));
        let mut received = [0; 1500];
        for rgb in frames.as_chunks::<1470>().0 {
            connection.frame(stale, &[0; 1470]).unwrap();
            connection.frame(current, rgb).unwrap();
            assert_eq!(receiver.recv(&mut received).unwrap(), 1472);
            assert_eq!(&received[..2], &[2, 2]);
            assert_eq!(&received[2..1472], rgb);
            std::thread::sleep(Duration::from_millis(67));
        }
    }
}
