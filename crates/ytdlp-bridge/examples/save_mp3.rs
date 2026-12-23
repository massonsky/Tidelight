use ytdlp_bridge::{Audio, Client, Error};
#[tokio::main(flavor = "current_thread")]
async fn main() -> Result<(), Error> {
    let url = std::env::args().nth(1).ok_or(Error::InvalidUrl)?;
    let job = Client::new("./music")?
        .download(url)
        .audio(Audio::Mp3 { kbps: 192 })
        .metadata(true)
        .start()?;
    let updates = job.progress();
    let reader = tokio::spawn(async move {
        while let Some(p) = updates.recv().await {
            eprintln!("{p:?}");
        }
    });
    let file = job.wait_async().await?;
    reader.await.expect("progress task");
    println!("{}", file.path.display());
    Ok(())
}
