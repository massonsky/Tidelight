use ytdlp_bridge::{Client, Error};
fn main() -> Result<(), Error> {
    let url = std::env::args().nth(1).ok_or(Error::InvalidUrl)?;
    let file = Client::new("./music")?.download(url).run()?;
    println!("{}", file.path.display());
    Ok(())
}
