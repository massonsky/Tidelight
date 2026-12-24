// Single-request connections for the local visual output and phone controls.
use std::{
    io::{self, Read, Write},
    net::TcpStream,
    time::Duration,
};

pub fn read(conn: &mut TcpStream) -> io::Result<Vec<u8>> {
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
