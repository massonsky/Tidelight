// Single-request connections for the local visual output and phone controls.
use std::{
    io::{self, Read, Write},
    net::TcpStream,
    time::Duration,
};

pub fn read(conn: &mut TcpStream) -> io::Result<Vec<u8>> {
    // Winsock inherits the listener's nonblocking mode. Use timed blocking I/O for each request.
    conn.set_nonblocking(false)?;
    conn.set_write_timeout(Some(Duration::from_secs(1)))?;
    let deadline = std::time::Instant::now() + Duration::from_millis(500);
    let mut buf = [0; 8192];
    let mut used = 0;
    while used < buf.len() {
        let Some(timeout) = deadline.checked_duration_since(std::time::Instant::now()) else {
            return Ok(Vec::new());
        };
        conn.set_read_timeout(Some(timeout))?;
        let n = conn.read(&mut buf[used..])?;
        if n == 0 {
            return Ok(Vec::new());
        }
        used += n;
        if buf[..used].windows(4).any(|b| b == b"\r\n\r\n") {
            break;
        }
    }
    Ok(buf[..used].to_vec())
}

pub fn reply(conn: &mut TcpStream, kind: &str, bytes: &[u8]) -> io::Result<()> {
    write!(
        conn,
        "HTTP/1.1 200 OK\r\n\
        Content-Type: {kind}\r\n\
        Content-Length: {}\r\n\
        Cache-Control: no-store\r\n\
        Referrer-Policy: same-origin\r\n\
        X-Content-Type-Options: nosniff\r\n\
        Content-Security-Policy: default-src 'none'; connect-src 'self'; \
        script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; frame-ancestors 'none'\r\n\
        Connection: close\r\n\r\n",
        bytes.len()
    )?;
    conn.write_all(bytes)
}

#[test]
fn waits_for_headers_on_nonblocking_stream() {
    use std::net::TcpListener;
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let mut client = TcpStream::connect(listener.local_addr().unwrap()).unwrap();
    let (mut server, _) = listener.accept().unwrap();
    server.set_nonblocking(true).unwrap();
    let headers = b"GET / HTTP/1.1\r\nHost: localhost\r\n\r\n";
    let sender = std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(30));
        client.write_all(headers).unwrap();
    });
    assert_eq!(read(&mut server).unwrap(), headers);
    sender.join().unwrap();
}
