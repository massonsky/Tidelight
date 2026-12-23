use ytdlp_bridge::{Client, Error};
fn main() -> Result<(), Error> {
    let client = Client::new(".")?;
    if let Some(url) = std::env::args().nth(1) {
        let info = client.probe(url).run()?;
        println!(
            "{:?} — {:?} ({:?} s), {} formats",
            info.artist,
            info.title,
            info.duration,
            info.formats.len()
        );
    } else {
        println!("{:#?}", client.check().run()?);
    }
    Ok(())
}
